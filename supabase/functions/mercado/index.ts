// V263: Mercado dos Dados Econômicos.
// Busca o preço recebido pelo produtor da Conab (PrecosSemanalUF.txt, R$/kg, por semana e UF) e as séries do Banco Central
// (SGS: Selic meta, CDI, IPCA, INPC, IGP-M, dólar PTAX) e grava em mercado_conab e mercado_indices.
// Chamada pelo pg_cron (cabeçalho x-mercado-chave, conferido no cofre) ou pelo app ("Buscar agora", só Produtores).
// Falhou uma fonte (o portal da Conab às vezes apresenta certificado inválido)? Ficam os últimos valores bons.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-mercado-chave',
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_PROJETO = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_PROJETO, SERVICO, { auth: { persistSession: false } });

const CONAB = 'https://portaldeinformacoes.conab.gov.br/downloads/arquivos/PrecosSemanalUF.txt';
const SERIES: { serie: number; nome: string; unidade: string }[] = [
  { serie: 432, nome: 'Selic (meta)', unidade: '% ao ano' },
  { serie: 4389, nome: 'CDI', unidade: '% ao ano' },
  { serie: 433, nome: 'IPCA (mês)', unidade: '% no mês' },
  { serie: 13522, nome: 'IPCA (12 meses)', unidade: '% em 12 meses' },
  { serie: 188, nome: 'INPC (mês)', unidade: '% no mês' },
  { serie: 189, nome: 'IGP-M (mês)', unidade: '% no mês' },
  { serie: 1, nome: 'Dólar comercial (PTAX venda)', unidade: 'R$' },
];

const dataIso = (br: string) => {
  const m = br.match(/(\d{2})[-/](\d{2})[-/](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const numBR = (s: string) => Number(s.trim().replace(/\./g, '').replace(',', '.'));

async function registrar(fonte: string, ok: boolean, detalhe: string) {
  await admin.from('mercado_buscas').insert({ fonte, ok, detalhe: detalhe.slice(0, 500) });
}

/** Conab: última e penúltima semana de cada produto e UF, no preço recebido pelo produtor. */
async function buscarConab(): Promise<string> {
  const r = await fetch(CONAB, { headers: { 'User-Agent': 'FazendaDigital/1.0 (gerencial agropecuario)' } });
  if (!r.ok) throw new Error(`Conab respondeu ${r.status}`);
  const texto = new TextDecoder('windows-1252').decode(new Uint8Array(await r.arrayBuffer()));
  type Reg = { id: number; uf: string; produto: string; classificacao: string; ini: string | null; fim: string; preco: number };
  const porChave = new Map<string, Reg[]>();
  for (const linha of texto.split(/\r?\n/)) {
    const c = linha.split(';').map((x) => x.trim());
    if (c.length < 11 || !/RECEB/i.test(c[9])) continue;
    const id = Number(c[2]);
    const datas = c[7].match(/\d{2}[-/]\d{2}[-/]\d{4}/g) ?? [];
    const fim = dataIso(datas[datas.length - 1] ?? '');
    const preco = numBR(c[10]);
    if (!id || !c[3] || !fim || !(preco > 0)) continue;
    const k = `${id}|${c[3]}`;
    const l = porChave.get(k) ?? [];
    l.push({ id, uf: c[3], produto: c[0], classificacao: c[1], ini: dataIso(datas[0] ?? ''), fim, preco });
    porChave.set(k, l);
  }
  const linhas = [...porChave.values()].map((l) => {
    l.sort((a, b) => (a.fim < b.fim ? 1 : a.fim > b.fim ? -1 : 0));
    const ult = l[0];
    const ant = l.find((x) => x.fim < ult.fim);
    return {
      id_produto: ult.id, uf: ult.uf, produto: ult.produto, classificacao: ult.classificacao || null,
      semana_inicio: ult.ini, semana_fim: ult.fim, preco_kg: ult.preco, preco_kg_anterior: ant?.preco ?? null,
      atualizado_em: new Date().toISOString(),
    };
  });
  if (linhas.length < 50) throw new Error(`arquivo da Conab com poucas linhas de preço recebido (${linhas.length}); formato novo?`);
  for (let i = 0; i < linhas.length; i += 500) {
    const { error } = await admin.from('mercado_conab').upsert(linhas.slice(i, i + 500), { onConflict: 'id_produto,uf' });
    if (error) throw new Error(error.message);
  }
  return `${linhas.length} produtos/UF`;
}

/** Banco Central: os 2 últimos valores de cada série. */
async function buscarIndices(): Promise<string> {
  let n = 0;
  const falhas: string[] = [];
  for (const s of SERIES) {
    try {
      const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${s.serie}/dados/ultimos/2?formato=json`, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as { data: string; valor: string }[];
      if (!Array.isArray(d) || !d.length) throw new Error('vazio');
      // V300: o Banco Central ora manda da mais antiga para a mais nova, ora o contrário (CDI)
      d.sort((a, b) => (dataIso(a.data) ?? '').localeCompare(dataIso(b.data) ?? ''));
      const ult = d[d.length - 1];
      const ant = d.length > 1 ? d[d.length - 2] : null;
      const { error } = await admin.from('mercado_indices').upsert(
        {
          serie: s.serie, nome: s.nome, unidade: s.unidade, data: dataIso(ult.data), valor: Number(ult.valor),
          data_anterior: ant ? dataIso(ant.data) : null, valor_anterior: ant ? Number(ant.valor) : null, atualizado_em: new Date().toISOString(),
        },
        { onConflict: 'serie' },
      );
      if (error) throw new Error(error.message);
      n++;
    } catch (e) {
      falhas.push(`${s.nome}: ${(e as Error).message}`);
    }
  }
  if (!n) throw new Error(falhas.join('; '));
  return `${n} séries${falhas.length ? ` (falharam: ${falhas.join('; ')})` : ''}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const chave = req.headers.get('x-mercado-chave');
    let autorizado = false;
    if (chave) {
      const { data } = await admin.rpc('mercado_chave_confere', { p_chave: chave });
      autorizado = data === true;
    } else {
      const auth = req.headers.get('Authorization') ?? '';
      if (auth) {
        const usuario = createClient(URL_PROJETO, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
        const { data } = await usuario.rpc('meu_papel_acesso');
        autorizado = data === 'sistema' || data === 'master' || data === 'produtor';
      }
    }
    if (!autorizado) return resposta({ erro: 'Sem permissão.' }, 401);

    const res: Record<string, { ok: boolean; detalhe: string }> = {};
    for (const [fonte, f] of [['conab', buscarConab], ['bcb', buscarIndices]] as const) {
      try {
        const d = await f();
        res[fonte] = { ok: true, detalhe: d };
        await registrar(fonte, true, d);
      } catch (e) {
        const d = (e as Error).message ?? String(e);
        res[fonte] = { ok: false, detalhe: d };
        await registrar(fonte, false, d);
      }
    }
    return resposta(res);
  } catch (e) {
    return resposta({ erro: (e as Error).message ?? String(e) }, 500);
  }
});
