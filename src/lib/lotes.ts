// V200 · Lote: finalidade, origem "De outro lote" e controle individual.
// V212 · Lote refeito: número com as letras da fazenda (ou do parceiro), origem Compra/Parceria/Interno,
//        pesagens do lote com GMD e extinção (automática quando o lote fica sem animais).

import { codigoLote } from './rebanho';

/** V212: finalidades do lote. */
export const FINALIDADES = [
  { valor: 'engorda', rotulo: 'Engorda' },
  { valor: 'confinamento', rotulo: 'Confinamento' },
  { valor: 'recria', rotulo: 'Recria' },
  { valor: 'reproducao', rotulo: 'Reprodução' },
  { valor: 'apascentamento', rotulo: 'Apascentamento' },
  { valor: 'outra', rotulo: 'Outra' },
];
/** Rótulos também dos valores antigos (lotes gravados antes da V212). */
export const ROTULO_FINALIDADE: Record<string, string> = {
  cria: 'Cria',
  engorda_pasto: 'Engorda a pasto',
  semiconfinamento: 'Semiconfinamento',
  descarte: 'Descarte',
  ...Object.fromEntries(FINALIDADES.map((f) => [f.valor, f.rotulo])),
};

export function textoFinalidade(finalidade?: string | null, outra?: string | null): string | null {
  if (!finalidade) return null;
  if (finalidade === 'outra') return outra ? `Outra: ${outra}` : 'Outra';
  return ROTULO_FINALIDADE[finalidade] ?? finalidade;
}

/** V212: origem do lote. Interno = criado com animais que já estão na propriedade. */
export const ORIGENS_LOTE = [
  { valor: 'compra', rotulo: 'Compra' },
  { valor: 'parceria', rotulo: 'Parceria' },
  { valor: 'interno', rotulo: 'Interno' },
];
const ROTULO_ORIGEM: Record<string, string> = {
  compra: 'Compra',
  parceria: 'Parceria',
  interno: 'Interno (animais já na propriedade)',
  outros_lotes: 'Interno (de outros lotes)',
  cria: 'Interno (crias da fazenda)',
  outra: 'Outra',
};
export function textoOrigem(origem?: string | null, outra?: string | null): string | null {
  if (!origem) return null;
  if (origem === 'outra' && outra) return `Outra: ${outra}`;
  return ROTULO_ORIGEM[origem] ?? origem;
}

/** V212: motivos da extinção informada à mão (a automática grava o motivo sozinha). */
export const MOTIVOS_EXTINCAO = ['Venda', 'Morte', 'Fim da parceria', 'Junção com outro lote', 'Transferência para outra fazenda', 'Outro'];

/** V212: código do lote com as letras dele (fazenda ou parceiro); sem letras, as da fazenda. */
export function codigoDoLote(l: { numero?: number | null; prefixo?: string | null } | null | undefined, sigla?: string | null): string {
  if (!l) return '';
  return codigoLote(l.numero, l.prefixo || sigla);
}
export function nomeDoLote(l: { numero?: number | null; prefixo?: string | null; descricao?: string | null } | null | undefined, sigla?: string | null): string {
  if (!l) return '';
  const cod = codigoDoLote(l, sigla);
  return l.descricao ? `${cod} – ${l.descricao}` : cod;
}

/** V212: 2 letras de um nome (ex.: "João da Silva" → JS; "Constantino" → CO). Igual à função do banco. */
export function letrasDoNome(nome?: string | null): string {
  const palavras = (nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((p) => p && !['DA', 'DE', 'DO', 'DAS', 'DOS', 'E'].includes(p));
  if (palavras.length >= 2) return palavras[0][0] + palavras[1][0];
  return palavras[0]?.slice(0, 2) ?? '';
}

/** V212: uma pesagem do lote (Inicial ou parcial) e o GMD médio desde a anterior. */
export type PesoLote = {
  id: string | null; // null = veio de uma pesagem de controle do lote ainda não registrada no lote
  data: string; // aaaa-mm-dd
  cabecas: number | null;
  total: number | null;
  medio: number | null;
  pesagemId: string | null;
  pesagemNumero: number | null;
  inicial: boolean;
};

export function diasEntre(deIso: string, ateIso: string): number {
  const [a1, m1, d1] = deIso.split('-').map(Number);
  const [a2, m2, d2] = ateIso.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000);
}

/** GMD (kg/dia) entre dois pesos médios; null se não der para calcular. */
export function gmd(pesoAntes: number | null | undefined, dataAntes: string | null | undefined, pesoDepois: number | null | undefined, dataDepois: string | null | undefined): number | null {
  if (pesoAntes == null || pesoDepois == null || !dataAntes || !dataDepois) return null;
  const dias = diasEntre(dataAntes, dataDepois);
  if (dias <= 0) return null;
  return (pesoDepois - pesoAntes) / dias;
}

/** Na lista de origens, o rebanho individual (animais sem lote) usa este id. */
export const SEM_LOTE = '__sem_lote__';

/** Linha da grade individual: brinco, ferro e peso (kg, texto do campo). */
export type LinhaIndividual = { brinco: string; ferroId: string | null; peso: string };
export const LINHA_VAZIA: LinhaIndividual = { brinco: '', ferroId: null, peso: '' };

/** Máximo de linhas na grade individual (acima disso, identifique depois, pelo lote). */
export const MAX_INDIVIDUAL = 500;
