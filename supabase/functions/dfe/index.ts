// V223: Notas recebidas — busca na Sefaz (Ambiente Nacional) as NF-e e CT-e emitidas para o CPF/CNPJ de cada fazenda,
// com o certificado A1 já guardado para a emissão de NF-e. Faz a Ciência da Operação sozinha (para vir o XML completo)
// e a manifestação do destinatário pedida no app.
// Ações: "buscar" (botão do app), "manifestar" (app) e "automatico" (de hora em hora, chamado pelo próprio banco).
// A Sefaz pede 1 hora de intervalo quando não há nada novo para o CPF/CNPJ: o sistema respeita (senão bloqueia).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { lerCertificado, type Certificado } from './certificado.ts';
import { decifrar } from './cifra.ts';
import { CODIGO_UF } from './sefaz.ts';
import { distribuir, interpretar, manifestar, tag, type FazendaIE, type Registro, type TipoDfe, type TipoManifestacao } from './distribuicao.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const URL_PROJETO = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_PROJETO, SERVICO, { auth: { persistSession: false } });

const soNum = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');
const UMA_HORA = 61 * 60 * 1000;
const horaBR = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString().slice(11, 16);

/** Cada CPF/CNPJ das fazendas com certificado: as fazendas dele (com a IE), a UF e o certificado. */
type Interessado = { documento: string; uf: string; fazendas: (FazendaIE & { nome: string })[]; certFazenda: string; certFazendas: string[] };

async function interessados(soFazendas?: string[]): Promise<Interessado[]> {
  const { data: fz } = await admin.from('fazendas').select('id, nome, cpf_cnpj, inscricao_estadual, uf, ativa');
  const { data: cs } = await admin.from('nfe_certificados').select('fazenda_id');
  const comCert = new Set(((cs as any[]) ?? []).map((c) => c.fazenda_id));
  const mapa = new Map<string, Interessado>();
  for (const f of (fz as any[]) ?? []) {
    const doc = soNum(f.cpf_cnpj);
    if (doc.length !== 11 && doc.length !== 14) continue;
    const it = mapa.get(doc) ?? { documento: doc, uf: '', fazendas: [], certFazenda: '', certFazendas: [] as string[] };
    it.fazendas.push({ id: f.id, ie: soNum(f.inscricao_estadual), nome: f.nome });
    if (comCert.has(f.id)) {
      it.certFazendas.push(f.id);
      if (!it.certFazenda) {
        it.certFazenda = f.id;
        it.uf = (f.uf ?? '').toUpperCase();
      }
    }
    mapa.set(doc, it);
  }
  return [...mapa.values()].filter((i) => i.certFazenda && CODIGO_UF[i.uf] && (!soFazendas || i.fazendas.some((f) => soFazendas.includes(f.id))));
}

const certs = new Map<string, Certificado>();
async function certificadoDa(fazendaId: string): Promise<Certificado> {
  if (certs.has(fazendaId)) return certs.get(fazendaId)!;
  const { data: g } = await admin.from('nfe_certificados').select('pfx_cifrado, senha_cifrada').eq('fazenda_id', fazendaId).maybeSingle();
  if (!g) throw new Error('Fazenda sem certificado A1.');
  const c = lerCertificado(await decifrar(g.pfx_cifrado), new TextDecoder().decode(await decifrar(g.senha_cifrada)));
  if (c.validoAte.getTime() < Date.now()) throw new Error(`O certificado A1 venceu em ${c.validoAte.toLocaleDateString('pt-BR')}. Envie o novo em Mais › Notas fiscais.`);
  certs.set(fazendaId, c);
  return c;
}

/** O certificado do CPF/CNPJ: qualquer fazenda dele com certificado A1 dentro da validade (o mais novo vale). */
async function certificadoDo(it: Interessado): Promise<Certificado> {
  let erro: Error | null = null;
  let melhor: Certificado | null = null;
  for (const fid of it.certFazendas) {
    try {
      const c = await certificadoDa(fid);
      if (!melhor || c.validoAte > melhor.validoAte) melhor = c;
    } catch (e) {
      erro = e as Error;
    }
  }
  if (melhor) return melhor;
  throw erro ?? new Error('Sem certificado A1 para este CPF/CNPJ.');
}

type Resultado = { documento: string; tipo: TipoDfe; novos: number; situacao: 'ok' | 'aguardando' | 'erro'; mensagem: string; proxima?: string | null };

/** Busca de um CPF/CNPJ e tipo, respeitando o intervalo da Sefaz. */
async function buscarTipo(it: Interessado, tipo: TipoDfe, maxChamadas: number, prazo: number): Promise<Resultado> {
  const { data: ctrl } = await admin.from('dfe_controle').select('*').eq('documento', it.documento).eq('tipo', tipo).maybeSingle();
  const agora = Date.now();
  if (ctrl?.proxima_em && new Date(ctrl.proxima_em).getTime() > agora) {
    return { documento: it.documento, tipo, novos: 0, situacao: 'aguardando', mensagem: `A Sefaz só deixa consultar de novo às ${horaBR(ctrl.proxima_em)}.`, proxima: ctrl.proxima_em };
  }
  const cert = await certificadoDo(it);
  let ult: string = ctrl?.ult_nsu ?? '000000000000000';
  let max: string | null = ctrl?.max_nsu ?? null;
  let novos = 0;
  let cStat = '';
  let motivo = '';
  let proxima: string | null = new Date(agora + UMA_HORA).toISOString();
  let situacao: Resultado['situacao'] = 'ok';
  try {
    for (let i = 0; i < maxChamadas; i++) {
      if (Date.now() > prazo) {
        proxima = null; // acabou o tempo desta rodada: continua na próxima
        break;
      }
      const r = await distribuir(tipo, it.documento, CODIGO_UF[it.uf], ult, cert.certPem, cert.chavePem);
      cStat = r.cStat;
      motivo = r.motivo;
      if (r.ultNSU) ult = r.ultNSU;
      if (r.maxNSU) max = r.maxNSU;
      if (cStat === '138') {
        const regs: Registro[] = [];
        for (const d of r.docs) {
          const l = interpretar(tipo, it.documento, it.fazendas, d);
          if (l.registro?.chave && String(l.registro.chave).length === 44) regs.push(l.registro);
          if (l.cancelada && l.cancelada.length === 44) await admin.rpc('dfe_cancelada', { p_documento: it.documento, p_tipo: tipo, p_chave: l.cancelada });
        }
        if (regs.length) {
          const { error } = await admin.rpc('dfe_gravar', { p: regs });
          if (error) throw new Error(error.message);
          novos += regs.length;
        }
        if (max && BigInt(ult) < BigInt(max)) {
          proxima = null;
          continue; // há mais: segue buscando
        }
        proxima = new Date(Date.now() + UMA_HORA).toISOString();
        break;
      }
      // 137 = nada novo; 656 = consumo indevido (consultou antes da hora): espera 1 hora
      proxima = new Date(Date.now() + UMA_HORA).toISOString();
      if (cStat !== '137' && cStat !== '656') situacao = 'erro';
      break;
    }
  } catch (e) {
    situacao = 'erro';
    motivo = String((e as Error)?.message ?? e);
    proxima = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  }
  await admin.from('dfe_controle').upsert({
    documento: it.documento,
    tipo,
    ult_nsu: ult,
    max_nsu: max,
    proxima_em: proxima,
    ultimo_em: new Date().toISOString(),
    ultimo_cstat: cStat || null,
    ultimo_motivo: motivo || null,
  });
  return {
    documento: it.documento,
    tipo,
    novos,
    situacao,
    mensagem: situacao === 'erro' ? motivo : novos ? `${novos} documento(s) recebido(s).` : cStat === '656' ? 'A Sefaz pediu para esperar 1 hora.' : 'Nada novo.',
    proxima,
  };
}

/** Ciência da Operação sozinha nas NF-e que chegaram só com o resumo (para o XML completo vir na próxima busca). */
async function cienciaAutomatica(it: Interessado, prazo: number): Promise<number> {
  let feitas = 0;
  for (let lote = 0; lote < 3 && Date.now() < prazo; lote++) {
    const { data: pend } = await admin
      .from('dfe_documentos')
      .select('id, chave')
      .eq('documento', it.documento)
      .eq('tipo', 'nfe')
      .eq('completo', false)
      .eq('situacao_sefaz', 'autorizada')
      .is('manifestacao', null)
      .is('manifestacao_erro', null)
      .neq('natureza', 'emitida')
      .order('data_emissao', { ascending: false })
      .limit(20);
    const lista = (pend as any[]) ?? [];
    if (!lista.length) break;
    const cert = await certificadoDo(it);
    const r = await manifestar(it.documento, 'ciencia', lista.map((x) => x.chave), null, cert.certPem, cert.chavePem);
    for (const x of lista) {
      const res = r[x.chave];
      if (res?.ok) {
        feitas++;
        await admin.from('dfe_documentos').update({ manifestacao: 'ciencia', manifestacao_em: new Date().toISOString(), manifestacao_erro: null }).eq('id', x.id);
      } else {
        await admin.from('dfe_documentos').update({ manifestacao_erro: `${res?.cStat ?? ''} ${res?.motivo ?? 'sem resposta'}`.trim() }).eq('id', x.id);
      }
    }
    if (lista.length < 20) break;
  }
  return feitas;
}

async function rodar(lista: Interessado[], maxChamadas: number, segundos: number) {
  const prazo = Date.now() + segundos * 1000;
  const resultados = await Promise.all(
    lista.map(async (it) => {
      const out: Resultado[] = [];
      for (const tipo of ['nfe', 'cte'] as TipoDfe[]) {
        try {
          out.push(await buscarTipo(it, tipo, maxChamadas, prazo));
        } catch (e) {
          out.push({ documento: it.documento, tipo, novos: 0, situacao: 'erro', mensagem: String((e as Error)?.message ?? e) });
        }
      }
      let ciencias = 0;
      try {
        ciencias = await cienciaAutomatica(it, prazo + 20000);
      } catch (e) {
        out.push({ documento: it.documento, tipo: 'nfe', novos: 0, situacao: 'erro', mensagem: 'Ciência da Operação: ' + String((e as Error)?.message ?? e) });
      }
      return { documento: it.documento, fazendas: it.fazendas.map((f) => f.nome), resultados: out, ciencias };
    }),
  );
  return resultados;
}

type Corpo = { acao?: string; fazenda_ids?: string[]; id?: string; tipo?: TipoManifestacao; justificativa?: string; xmls?: string[]; conferidas?: boolean };

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Use POST.' }, 405);
  let corpo: Corpo;
  try {
    corpo = await req.json();
  } catch {
    return resposta({ erro: 'Pedido inválido.' }, 400);
  }

  try {
    // ---- busca automática (o banco chama de hora em hora com a chave guardada no cofre) ----
    if (corpo.acao === 'automatico') {
      const chave = req.headers.get('x-dfe-chave') ?? '';
      const { data: ok } = await admin.rpc('dfe_chave_cron_ok', { p: chave });
      if (ok !== true) return resposta({ erro: 'Sem permissão.' }, 403);
      return resposta({ ok: true, interessados: await rodar(await interessados(), 8, 100) });
    }

    // ---- pedidos do app: precisa estar logado ----
    const usuario = createClient(URL_PROJETO, ANON, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false } });
    const { data: quem } = await usuario.auth.getUser();
    if (!quem?.user) return resposta({ erro: 'Entre no app para buscar as notas.' }, 401);

    if (corpo.acao === 'buscar') {
      const pedidas = (corpo.fazenda_ids ?? []).filter(Boolean);
      const liberadas: string[] = [];
      for (const fid of pedidas) {
        const { data: tem } = await usuario.rpc('acesso_fazenda', { fid });
        if (tem === true) liberadas.push(fid);
      }
      if (!liberadas.length) return resposta({ erro: 'Sem acesso a estas fazendas.' }, 403);
      const lista = await interessados(liberadas);
      if (!lista.length) return resposta({ erro: 'Nenhuma destas fazendas tem o certificado A1 enviado (Mais › Notas fiscais) ou o CPF/CNPJ e a UF no cadastro.' }, 422);
      return resposta({ ok: true, interessados: await rodar(lista, 10, 110) });
    }

    // ---- V255: importar XMLs (notas antigas exportadas pela contabilidade ou baixadas do portal) ----
    if (corpo.acao === 'importar') {
      const xmls = (corpo.xmls ?? []).filter((x) => typeof x === 'string').slice(0, 100);
      if (!xmls.length) return resposta({ erro: 'Nenhum XML de NF-e ou CT-e nos arquivos.' }, 400);
      // as fazendas que a pessoa vê (o RLS limita) agrupadas por CPF/CNPJ
      const { data: fz } = await usuario.from('fazendas').select('id, cpf_cnpj, inscricao_estadual, tipo');
      const porDoc = new Map<string, FazendaIE[]>();
      for (const f of (fz as any[]) ?? []) {
        const d = soNum(f.cpf_cnpj);
        if ((d.length !== 11 && d.length !== 14) || f.tipo === 'particular') continue;
        porDoc.set(d, [...(porDoc.get(d) ?? []), { id: f.id, ie: soNum(f.inscricao_estadual) }]);
      }
      if (!porDoc.size) return resposta({ erro: 'As fazendas estão sem CPF/CNPJ no cadastro.' }, 422);
      const docDe = (b: string | null) => soNum(tag(b, 'CNPJ') ?? tag(b, 'CPF'));
      const regs: Registro[] = [];
      let fora = 0;
      let invalidos = 0;
      const cancelar: { tipo: TipoDfe; chave: string }[] = [];
      for (const xml of xmls) {
        try {
          if (/<(?:\w+:)?infNFe\b/.test(xml)) {
            const emit = docDe(tag(xml, 'emit'));
            const dest = docDe(tag(xml, 'dest'));
            const documento = porDoc.has(dest) ? dest : porDoc.has(emit) ? emit : null;
            if (!documento) {
              fora++;
              continue;
            }
            const l = interpretar('nfe', documento, porDoc.get(documento)!, { nsu: 'importado', schema: 'procNFe', xml });
            if (l.registro?.chave && String(l.registro.chave).length === 44) regs.push(l.registro);
            else invalidos++;
          } else if (/<(?:\w+:)?infCte\b/.test(xml)) {
            const partes = ['emit', 'rem', 'dest', 'exped', 'receb', 'toma4', 'toma'].map((b) => docDe(tag(xml, b))).filter(Boolean);
            const documento = partes.find((d) => porDoc.has(d)) ?? null;
            if (!documento) {
              fora++;
              continue;
            }
            const l = interpretar('cte', documento, porDoc.get(documento)!, { nsu: 'importado', schema: 'procCTe', xml });
            if (l.registro?.chave && String(l.registro.chave).length === 44) regs.push(l.registro);
            else invalidos++;
          } else if (tag(xml, 'tpEvento') === '110111') {
            const ch = soNum(tag(xml, 'chNFe') ?? tag(xml, 'chCTe'));
            if (ch.length === 44) cancelar.push({ tipo: tag(xml, 'chCTe') ? 'cte' : 'nfe', chave: ch });
            else invalidos++;
          } else invalidos++;
        } catch {
          invalidos++;
        }
      }
      // novas × já existentes
      const chaves = [...new Set(regs.map((r) => r.chave))];
      const { data: ja } = chaves.length ? await admin.from('dfe_documentos').select('chave').in('chave', chaves) : { data: [] as any[] };
      const existentes = new Set(((ja as any[]) ?? []).map((x) => x.chave));
      for (let i = 0; i < regs.length; i += 50) {
        const { error } = await admin.rpc('dfe_gravar', { p: regs.slice(i, i + 50) });
        if (error) throw new Error(error.message);
      }
      const novas = chaves.filter((c) => !existentes.has(c));
      if (corpo.conferidas && novas.length) await admin.from('dfe_documentos').update({ situacao: 'conferida' }).in('chave', novas).eq('situacao', 'nova');
      let canceladas = 0;
      for (const c of cancelar) {
        const { data: alvo } = await admin.from('dfe_documentos').select('documento').eq('tipo', c.tipo).eq('chave', c.chave);
        for (const a of (alvo as any[]) ?? []) {
          if (!porDoc.has(a.documento)) continue;
          await admin.rpc('dfe_cancelada', { p_documento: a.documento, p_tipo: c.tipo, p_chave: c.chave });
          canceladas++;
        }
      }
      return resposta({ ok: true, novas: novas.length, atualizadas: chaves.length - novas.length, canceladas, fora, invalidos });
    }

    if (corpo.acao === 'manifestar') {
      const tipo = corpo.tipo;
      if (!tipo || !['confirmacao', 'desconhecimento', 'nao_realizada', 'ciencia'].includes(tipo)) return resposta({ erro: 'Escolha a manifestação.' }, 400);
      const { data: d } = await admin.from('dfe_documentos').select('id, documento, tipo, chave, fazenda_id, manifestacao').eq('id', corpo.id ?? '').maybeSingle();
      if (!d) return resposta({ erro: 'Nota não encontrada.' }, 404);
      const { data: pode } = await usuario.rpc('dfe_pode_ver', { p_documento: d.documento, p_fazenda: d.fazenda_id });
      if (pode !== true) return resposta({ erro: 'Sem acesso a esta nota.' }, 403);
      if (d.tipo !== 'nfe') return resposta({ erro: 'A manifestação é só da NF-e.' }, 400);
      if (tipo === 'nao_realizada' && (corpo.justificativa ?? '').trim().length < 15) return resposta({ erro: 'Escreva o motivo (pelo menos 15 letras).' }, 400);
      const it = (await interessados()).find((x) => x.documento === d.documento);
      if (!it) return resposta({ erro: 'Sem certificado A1 para este CPF/CNPJ.' }, 422);
      const cert = await certificadoDo(it);
      const r = (await manifestar(d.documento, tipo, [d.chave], corpo.justificativa ?? null, cert.certPem, cert.chavePem))[d.chave];
      if (!r?.ok) return resposta({ erro: `A Sefaz não registrou: ${r?.cStat ?? ''} ${r?.motivo ?? ''}`.trim() }, 422);
      await admin
        .from('dfe_documentos')
        .update({ manifestacao: tipo, manifestacao_em: new Date().toISOString(), manifestacao_erro: null, situacao: tipo === 'desconhecimento' || tipo === 'nao_realizada' ? 'ignorada' : undefined, observacao: corpo.justificativa ?? null })
        .eq('id', d.id);
      return resposta({ ok: true, cStat: r.cStat, motivo: r.motivo });
    }

    return resposta({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) {
    return resposta({ erro: String((e as Error)?.message ?? e) }, 422);
  }
});
