// V265 · Lote de confinamento: fase (Adaptação ou Fechado) e a lista de animais que vem por foto, pesagem ou Excel.
import { supabase } from './supabase';
import { diasEntre } from './lotes';
import { compararBrinco, mesesAtras } from './rebanho';
import { lerNumero, numeroParaCampo } from './formatos';
import { hojeBanco } from './datas';
import type { AnimalLido, Sexo } from './planilhaGado';

export type FaseConf = 'adaptacao' | 'fechado' | 'hospital';
export const FASES_CONF = [
  { valor: 'adaptacao', rotulo: 'Adaptação' },
  { valor: 'fechado', rotulo: 'Fechado' },
];
/** Dias de adaptação sugeridos (editável): os mesmos dos modelos de adaptação da dieta. */
export const DIAS_ADAPTACAO = 15;
/** Sexo do lote na tela: X = machos e fêmeas (no banco fica sem sexo definido). */
export const MISTO = 'X';

export const textoSexoLote = (sexo?: string | null) => (sexo?.trim() === 'M' ? 'Machos' : sexo?.trim() === 'F' ? 'Fêmeas' : 'Machos e fêmeas');

type LoteConf = { finalidade?: string | null; conf_fase?: string | null; conf_adaptacao_em?: string | null; conf_adaptacao_dias?: number | null; conf_fechado_em?: string | null };

/** "Adaptação · 12º dia de 15" / "Adaptação · 18º dia (previstos 15: passar para Fechado)" / "Fechado há 40 dias". */
export function textoFase(l: LoteConf, hoje = hojeBanco()): string | null {
  if (l.finalidade !== 'confinamento' || !l.conf_fase) return null;
  if (l.conf_fase === 'hospital') return 'Hospital';
  if (l.conf_fase === 'adaptacao') {
    if (!l.conf_adaptacao_em) return 'Adaptação';
    const d = diasEntre(l.conf_adaptacao_em, hoje) + 1;
    if (d < 1) return 'Adaptação';
    const p = l.conf_adaptacao_dias;
    return `Adaptação · ${d}º dia${p ? (d > p ? ` (previstos ${p}: passar para Fechado)` : ` de ${p}`) : ''}`;
  }
  if (!l.conf_fechado_em) return 'Fechado';
  const d = diasEntre(l.conf_fechado_em, hoje);
  return d > 0 ? `Fechado há ${d} ${d === 1 ? 'dia' : 'dias'}` : 'Fechado';
}

/** Uma linha da conferência (textos dos campos). nasc = data exata que veio da planilha; some se a idade for digitada. */
export type LinhaConf = { chave: string; brinco: string; sexo: Sexo | null; meses: string; nasc: string | null; peso: string; raca: string; escore: number | null; /** 'proprio' ou o id do parceiro; null = o dono do lote */ dono: string | null; /** nome do dono que veio na planilha e ainda não foi achado */ donoTexto: string | null };
let seq = 1;
export const linhaConf = (a?: Partial<AnimalLido>): LinhaConf => ({
  chave: `a${seq++}`,
  brinco: (a?.brinco ?? '').trim().toUpperCase(),
  sexo: a?.sexo ?? null,
  meses: a?.meses != null ? String(a.meses) : '',
  nasc: a?.nasc ?? null,
  peso: a?.peso != null ? numeroParaCampo(Math.round(a.peso * 100) / 100) : '',
  raca: (a?.raca ?? '').trim(),
  escore: a?.escore ?? null,
  dono: null,
  donoTexto: a?.dono?.trim() || null,
});

export const chaveTexto = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** V267: chave da raça: "Cruzada", "cruzadda" e "Cruzado" são a mesma (a mesma regra está no banco: raca_chave). */
export const chaveRaca = (t: string) => chaveTexto(t).replace(/([b-df-hj-np-tv-z])\1+/g, '$1').replace(/[oa]s?$/, '');
/** Liga o nome do dono que veio na planilha: "próprio"/"fazenda" ou o parceiro cadastrado com esse nome. */
export function ligarDonos(linhas: LinhaConf[], parceiros: { id: string; nome: string }[]): LinhaConf[] {
  return linhas.map((l) => {
    if (!l.donoTexto || l.dono) return l;
    const t = chaveTexto(l.donoTexto);
    if (/^(proprio|propria|fazenda|nosso|propriedade)$/.test(t)) return { ...l, dono: 'proprio', donoTexto: null };
    const iguais = parceiros.filter((p) => chaveTexto(p.nome) === t);
    const achados = iguais.length ? iguais : parceiros.filter((p) => ` ${chaveTexto(p.nome)} `.includes(` ${t} `));
    return achados.length === 1 ? { ...l, dono: achados[0].id, donoTexto: null } : l;
  });
}

/** Junta a leitura nova com a lista: o mesmo brinco não repete, só completa o que faltava (o peso novo vale). */
export function juntarLinhas(atual: LinhaConf[], lidos: LinhaConf[]): { linhas: LinhaConf[]; novas: number; completadas: number } {
  const linhas = atual.filter((l) => l.brinco || l.peso || l.sexo || l.meses || l.nasc);
  const pos = new Map(linhas.map((l, i) => [l.brinco, i] as [string, number]).filter(([b]) => b));
  let novas = 0;
  let completadas = 0;
  for (const n of lidos) {
    const i = n.brinco ? pos.get(n.brinco) : undefined;
    if (i == null) {
      if (n.brinco) pos.set(n.brinco, linhas.length);
      linhas.push(n);
      novas++;
    } else {
      const a = linhas[i];
      const temIdade = a.meses || a.nasc;
      linhas[i] = { ...a, sexo: a.sexo ?? n.sexo, meses: temIdade ? a.meses : n.meses, nasc: temIdade ? a.nasc : n.nasc, peso: n.peso || a.peso, raca: a.raca || n.raca, escore: n.escore ?? a.escore, dono: a.dono ?? n.dono, donoTexto: a.dono ? null : a.donoTexto ?? n.donoTexto };
      completadas++;
    }
  }
  return { linhas, novas, completadas };
}

export type NoRebanho = { id: string; brinco: string; sexo: Sexo | null; situacao: string; loteId: string | null; loteNumero: number | null; lotePrefixo: string | null };

/** Os brincos da lista que já existem na fazenda. */
export async function acharBrincos(fazendaId: string, brincos: string[]): Promise<Record<string, NoRebanho>> {
  const out: Record<string, NoRebanho> = {};
  const unicos = [...new Set(brincos.filter(Boolean))];
  for (let i = 0; i < unicos.length; i += 150) {
    const { data, error } = await supabase
      .from('animais')
      .select('id, brinco, sexo, situacao, lote_id, lote:lotes!animais_lote_id_fkey ( numero, prefixo )')
      .eq('fazenda_id', fazendaId)
      .in('brinco', unicos.slice(i, i + 150).flatMap((b) => (b === b.toLowerCase() ? [b] : [b, b.toLowerCase()])));
    if (error) throw error;
    for (const a of (data ?? []) as any[]) {
      const b = String(a.brinco).trim().toUpperCase();
      const lote = Array.isArray(a.lote) ? a.lote[0] : a.lote;
      if (out[b]?.situacao === 'ativo') continue;
      out[b] = { id: a.id, brinco: b, sexo: (a.sexo?.trim() || null) as Sexo | null, situacao: a.situacao, loteId: a.lote_id, loteNumero: lote?.numero ?? null, lotePrefixo: lote?.prefixo ?? null };
    }
  }
  return out;
}

/** misturaSexo = confinamento: entrando o outro sexo, o lote passa a ser de machos e fêmeas */
export type Padrao = { sexo: Sexo | null; nascIso: string | null; misturaSexo?: boolean };
export type Destino = 'erro' | 'ja' | 'vem' | 'identifica' | 'novo';
export type Conferida = { destino: Destino; texto: string };

/**
 * O que vai acontecer com cada linha, na mesma ordem e com a mesma regra do banco (confinamento_incluir_animais):
 * brinco do lote → só o peso; brinco de outro lote → vem para este; brinco novo → um animal sem brinco do lote, do mesmo sexo;
 * se não houver, animal novo (precisa de sexo e idade).
 */
export function conferirLinhas(linhas: LinhaConf[], achados: Record<string, NoRebanho>, loteId: string | null, semBrinco: { M: number; F: number }, padrao: Padrao, baseIso: string): Conferida[] {
  const saida: Conferida[] = new Array(linhas.length);
  const livres = { ...semBrinco };
  const vistos = new Set<string>();
  const ordem = linhas.map((_, i) => i).sort((a, b) => Number(!linhas[a].brinco) - Number(!linhas[b].brinco) || a - b);
  for (const i of ordem) {
    const l = linhas[i];
    const erro = (texto: string) => (saida[i] = { destino: 'erro', texto });
    const peso = l.peso.trim() ? lerNumero(l.peso) : null;
    if (l.peso.trim() && (peso == null || peso <= 0 || peso > 2000)) { erro('Peso inválido.'); continue; }
    const meses = l.meses.trim() ? Number(l.meses) : null;
    if (meses != null && (!Number.isInteger(meses) || meses > 360)) { erro('Idade em meses inválida.'); continue; }
    if (l.donoTexto && !l.dono) { erro(`Dono "${l.donoTexto}" não achado entre os parceiros: escolha em "raça, escore e dono".`); continue; }
    if (l.nasc && l.nasc > baseIso) { erro('Nascimento depois da data de entrada.'); continue; }
    if (l.brinco) {
      if (vistos.has(l.brinco)) { erro('Brinco repetido na lista.'); continue; }
      vistos.add(l.brinco);
      const a = achados[l.brinco];
      if (a) {
        if (a.situacao !== 'ativo') erro('Brinco de animal que já saiu do rebanho.');
        else if (l.sexo && a.sexo && l.sexo !== a.sexo) erro(`No rebanho este brinco é ${a.sexo === 'M' ? 'macho' : 'fêmea'}.`);
        else if (a.loteId && a.loteId === loteId) saida[i] = { destino: 'ja', texto: peso ? 'Já está no lote: lança o peso.' : 'Já está no lote.' };
        else if (!padrao.misturaSexo && padrao.sexo && a.sexo && a.sexo !== padrao.sexo) erro(`É ${a.sexo === 'M' ? 'macho' : 'fêmea'} e o lote é só de ${padrao.sexo === 'M' ? 'machos' : 'fêmeas'}.`);
        else saida[i] = { destino: 'vem', texto: a.loteId ? `Vem do lote ${[a.lotePrefixo, String(a.loteNumero ?? '').padStart(3, '0')].filter(Boolean).join(' ')}.` : 'Está no rebanho sem lote: vem para este.' };
        continue;
      }
    }
    if (!padrao.misturaSexo && l.sexo && padrao.sexo && l.sexo !== padrao.sexo) { erro(`O lote é só de ${padrao.sexo === 'M' ? 'machos' : 'fêmeas'}.`); continue; }
    const sx = l.sexo ?? padrao.sexo;
    const pega: Sexo | null = sx ? (livres[sx] > 0 ? sx : null) : livres.M > 0 ? 'M' : livres.F > 0 ? 'F' : null;
    if (!sx && livres.M > 0 && livres.F > 0) { erro('Informe o sexo.'); continue; }
    if (pega) {
      livres[pega]--;
      saida[i] = { destino: 'identifica', texto: l.brinco ? 'Um animal sem brinco do lote recebe este brinco.' : 'Vai para um animal sem brinco do lote.' };
    } else if (!sx) erro('Informe o sexo.');
    else if (meses == null && !l.nasc && !padrao.nascIso) erro('Informe a idade.');
    else saida[i] = { destino: 'novo', texto: 'Animal novo.' };
  }
  return saida;
}

export const contar = (c: Conferida[], d: Destino) => c.filter((x) => x.destino === d).length;

/** Para o banco. */
export function linhasParaBanco(linhas: LinhaConf[], baseIso: string) {
  return linhas.map((l) => ({
    brinco: l.brinco || null,
    sexo: l.sexo,
    nascimento: l.nasc ?? (l.meses.trim() ? mesesAtras(baseIso, Number(l.meses)) : null),
    aprox: !l.nasc,
    peso: l.peso.trim() ? lerNumero(l.peso) : null,
    raca: l.raca.trim() || null,
    escore: l.escore,
    dono: l.dono,
  }));
}

/** Manda a foto (ou PDF) para a IA ler a relação de animais. Só o que está escrito: nada é estimado pela imagem do animal. */
export async function lerFotoGado(base64: string, formato: string): Promise<{ animais: AnimalLido[]; data: string | null; avisos: string[] } | { erro: string }> {
  const { data: d, error } = await supabase.functions.invoke('ler-gado', { body: { imagem: base64, formato } });
  if (error) {
    let msg = 'Não foi possível ler a foto agora.';
    try {
      const j = await (error as any).context?.json();
      if (j?.erro) msg = j.erro;
    } catch {
      /* mantém a mensagem padrão */
    }
    return { erro: msg };
  }
  const r = d?.dados ?? {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const iso = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const animais: AnimalLido[] = (Array.isArray(r.animais) ? r.animais : [])
    .map((a: any) => ({
      brinco: String(a?.brinco ?? '').trim().toUpperCase(),
      sexo: a?.sexo === 'M' || a?.sexo === 'F' ? a.sexo : null,
      meses: num(a?.idade_meses) != null ? Math.round(a.idade_meses) : null,
      nasc: iso(a?.nascimento),
      peso: num(a?.peso),
      raca: typeof a?.raca === 'string' ? a.raca.trim() || null : null,
      escore: num(a?.escore) != null && a.escore >= 1 && a.escore <= 5 ? Math.round(a.escore) : null,
    }))
    .filter((a: AnimalLido) => a.brinco || a.peso || a.sexo);
  if (!animais.length) return { erro: 'Não achei brinco nem peso na foto. Fotografe a relação inteira, de frente e com boa luz, ou o brinco e o visor da balança de perto.' };
  return { animais, data: iso(r.data), avisos: (Array.isArray(r.duvidas) ? r.duvidas : []).map(String).slice(0, 10) };
}

/** Um animal do confinamento, como vem do banco (confinamento_animais). */
export type AnimalConf = {
  id: string; brinco: string | null; numero: number; sexo: Sexo | null; raca: string | null; meses: number | null; aprox?: boolean | null; escore: number | null;
  peso: number | null; peso_data: string | null; lote: string; dono: string | null; dono_nome: string | null; parceria: number | null;
  no_lote_desde: string | null; motivo: string | null; conf_desde: string | null; dias_conf: number | null; hospital: number | null;
  peso_ini: number | null; gmd: number | null; volta: { id: string; numero: number; prefixo: string | null } | null;
  dieta: number | null; dieta_cobrada: number | null; medicamentos: number | null;
};
const nn = (v: unknown) => (v == null ? null : Number(v));
export async function lerAnimaisConf(fazendaId: string, loteId?: string | null, custos = false): Promise<AnimalConf[]> {
  const { data, error } = await supabase.rpc('confinamento_animais', { p_fazenda: fazendaId, p_lote: loteId ?? null, p_custos: custos });
  if (error) throw error;
  return ((data ?? []) as any[]).map((a) => ({ ...a, escore: nn(a.escore), peso: nn(a.peso), peso_ini: nn(a.peso_ini), gmd: nn(a.gmd), dieta: nn(a.dieta), dieta_cobrada: nn(a.dieta_cobrada), medicamentos: nn(a.medicamentos) })).sort(compararBrinco);
}
/** V266: idade como foi informada: pela última faixa = "+ 36"; senão, os meses. */
export const textoMeses = (a: { meses: number | null; aprox?: boolean | null }) => (a.meses == null ? '–' : a.aprox && a.meses > 36 ? '+ 36' : String(a.meses));
export const nomeAnimal = (a: { brinco: string | null; numero: number }) => a.brinco || `nº ${a.numero}`;
export const MOTIVOS_TROCA: Record<string, string> = { apartacao: 'formação de lotes', readaptacao: 'readaptação', hospital: 'hospital', alta: 'alta do hospital', fechamento: 'lote fechado', troca: 'troca de lote' };
