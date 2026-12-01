// V221: nutrientes da dieta e dos alimentos.
// Base de cálculo: tudo na MATÉRIA SECA (MS). Os % (PB, NDT, FDN, EE e macrominerais) em % da MS;
// os microminerais em mg por kg de MS (ppm). A MS em % do alimento como vai no cocho.
import { formatarNumero } from './formatos';

// V222: entram FDA, fibra bruta, matéria mineral, NNP (equivalente proteico), cromo, ferro, flúor,
// vitaminas A, D3 e E (UI/kg da MS) e os aditivos (ionóforos, levedura, MOS e betaglucanas), que vêm nos rótulos.
export type ChaveNutriente =
  | 'pb' | 'ndt' | 'fdn' | 'ee'
  | 'fda' | 'fb' | 'mm' | 'nnp'
  | 'ca' | 'p' | 'mg' | 'k' | 'na' | 's'
  | 'co' | 'cu' | 'iodo' | 'mn' | 'se' | 'zn' | 'cr' | 'fe' | 'fluor'
  | 'vit_a' | 'vit_d' | 'vit_e'
  | 'monensina' | 'lasalocida' | 'virginiamicina' | 'levedura' | 'mos' | 'betaglucana';

export type Grupo = 'principal' | 'composicao' | 'macro' | 'micro' | 'vitamina' | 'aditivo';

export type Unidade = '%' | 'mg/kg' | 'UI/kg' | 'UFC/kg';

export type Nutriente = {
  chave: ChaveNutriente;
  rotulo: string;
  nome: string;
  unidade: Unidade;
  grupo: Grupo;
  casas: number;
};

export const NUTRIENTES: Nutriente[] = [
  { chave: 'pb', rotulo: 'PB', nome: 'Proteína bruta', unidade: '%', grupo: 'principal', casas: 1 },
  { chave: 'ndt', rotulo: 'NDT', nome: 'Nutrientes digestíveis totais', unidade: '%', grupo: 'principal', casas: 1 },
  { chave: 'fdn', rotulo: 'FDN', nome: 'Fibra em detergente neutro', unidade: '%', grupo: 'principal', casas: 1 },
  { chave: 'ee', rotulo: 'EE', nome: 'Extrato etéreo (gordura)', unidade: '%', grupo: 'principal', casas: 1 },
  { chave: 'fda', rotulo: 'FDA', nome: 'Fibra em detergente ácido', unidade: '%', grupo: 'composicao', casas: 1 },
  { chave: 'fb', rotulo: 'FB', nome: 'Fibra bruta', unidade: '%', grupo: 'composicao', casas: 1 },
  { chave: 'mm', rotulo: 'MM', nome: 'Matéria mineral (cinzas)', unidade: '%', grupo: 'composicao', casas: 1 },
  { chave: 'nnp', rotulo: 'NNP', nome: 'NNP – equivalente proteico (ureia)', unidade: '%', grupo: 'composicao', casas: 2 },
  { chave: 'ca', rotulo: 'Ca', nome: 'Cálcio', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 'p', rotulo: 'P', nome: 'Fósforo', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 'mg', rotulo: 'Mg', nome: 'Magnésio', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 'k', rotulo: 'K', nome: 'Potássio', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 'na', rotulo: 'Na', nome: 'Sódio', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 's', rotulo: 'S', nome: 'Enxofre', unidade: '%', grupo: 'macro', casas: 2 },
  { chave: 'co', rotulo: 'Co', nome: 'Cobalto', unidade: 'mg/kg', grupo: 'micro', casas: 2 },
  { chave: 'cu', rotulo: 'Cu', nome: 'Cobre', unidade: 'mg/kg', grupo: 'micro', casas: 1 },
  { chave: 'iodo', rotulo: 'I', nome: 'Iodo', unidade: 'mg/kg', grupo: 'micro', casas: 2 },
  { chave: 'mn', rotulo: 'Mn', nome: 'Manganês', unidade: 'mg/kg', grupo: 'micro', casas: 1 },
  { chave: 'se', rotulo: 'Se', nome: 'Selênio', unidade: 'mg/kg', grupo: 'micro', casas: 2 },
  { chave: 'zn', rotulo: 'Zn', nome: 'Zinco', unidade: 'mg/kg', grupo: 'micro', casas: 1 },
  { chave: 'cr', rotulo: 'Cr', nome: 'Cromo', unidade: 'mg/kg', grupo: 'micro', casas: 2 },
  { chave: 'fe', rotulo: 'Fe', nome: 'Ferro', unidade: 'mg/kg', grupo: 'micro', casas: 0 },
  { chave: 'fluor', rotulo: 'F', nome: 'Flúor', unidade: 'mg/kg', grupo: 'micro', casas: 1 },
  { chave: 'vit_a', rotulo: 'Vit. A', nome: 'Vitamina A', unidade: 'UI/kg', grupo: 'vitamina', casas: 0 },
  { chave: 'vit_d', rotulo: 'Vit. D3', nome: 'Vitamina D3', unidade: 'UI/kg', grupo: 'vitamina', casas: 0 },
  { chave: 'vit_e', rotulo: 'Vit. E', nome: 'Vitamina E', unidade: 'UI/kg', grupo: 'vitamina', casas: 1 },
  { chave: 'monensina', rotulo: 'Monensina', nome: 'Monensina sódica', unidade: 'mg/kg', grupo: 'aditivo', casas: 1 },
  { chave: 'lasalocida', rotulo: 'Lasalocida', nome: 'Lasalocida sódica', unidade: 'mg/kg', grupo: 'aditivo', casas: 1 },
  { chave: 'virginiamicina', rotulo: 'Virginiamicina', nome: 'Virginiamicina', unidade: 'mg/kg', grupo: 'aditivo', casas: 1 },
  { chave: 'levedura', rotulo: 'Levedura viva', nome: 'Levedura viva (Saccharomyces cerevisiae)', unidade: 'UFC/kg', grupo: 'aditivo', casas: 0 },
  { chave: 'mos', rotulo: 'MOS', nome: 'Mananoligossacarídeo (MOS)', unidade: 'mg/kg', grupo: 'aditivo', casas: 1 },
  { chave: 'betaglucana', rotulo: 'Betaglucanas', nome: 'Betaglucanas', unidade: 'mg/kg', grupo: 'aditivo', casas: 1 },
];

export const NUTRI: Record<ChaveNutriente, Nutriente> = Object.fromEntries(NUTRIENTES.map((x) => [x.chave, x])) as any;
/** Tudo o que não é PB, NDT e FDN (cada um é uma coluna do cadastro de alimentos). */
export const CHAVES_EXTRAS: ChaveNutriente[] = NUTRIENTES.filter((n) => !['pb', 'ndt', 'fdn'].includes(n.chave)).map((n) => n.chave);
export const COMPOSICAO: ChaveNutriente[] = ['fda', 'fb', 'mm', 'nnp'];
export const MACROS: ChaveNutriente[] = ['ca', 'p', 'mg', 'k', 'na', 's'];
export const MICROS: ChaveNutriente[] = ['co', 'cu', 'iodo', 'mn', 'se', 'zn', 'cr', 'fe', 'fluor'];
export const VITAMINAS: ChaveNutriente[] = ['vit_a', 'vit_d', 'vit_e'];
export const ADITIVOS: ChaveNutriente[] = ['monensina', 'lasalocida', 'virginiamicina', 'levedura', 'mos', 'betaglucana'];
/** Nutrientes que toda dieta precisa ter com dado (os demais: só confere se algum alimento trouxer). */
export const ESSENCIAIS: ChaveNutriente[] = ['pb', 'ndt', 'fdn', 'ca', 'p', 'mg', 'k', 'na', 's', 'co', 'cu', 'iodo', 'mn', 'se', 'zn'];
/** Ionóforos: não se usa mais de um na mesma dieta. */
export const IONOFOROS: ChaveNutriente[] = ['monensina', 'lasalocida'];

/** Sufixo da unidade para mostrar depois do número ("%", " mg/kg"...). */
export const sufixo = (n: Nutriente) => (n.unidade === '%' ? '%' : ` ${n.unidade}`);

/** Número grande da levedura (3,59 × 10⁹) e os demais com as casas do nutriente. */
export function textoValor(n: Nutriente, v: number): string {
  if (n.unidade === 'UFC/kg') return textoCientifico(v);
  return formatarNumero(v, n.casas);
}
export function textoCientifico(v: number): string {
  if (!(v > 0)) return '0';
  const e = Math.floor(Math.log10(v));
  if (e < 6) return formatarNumero(v, 0);
  return `${formatarNumero(v / 10 ** e, 2)} × 10^${e}`;
}

/** Lê "3,59E+09", "3,59e9", "3.590.000.000" ou "3,59 x 10^9". */
export function lerNumeroLongo(t: string): number | null {
  const x = t.trim().replace(/\s/g, '');
  if (!x) return null;
  const m = /^([\d.,]+)(?:[eE]\+?(\d+)|[xX×]10\^?(\d+))$/.exec(x);
  if (m) {
    const base = Number(m[1].replace(/\./g, '').replace(',', '.'));
    const e = Number(m[2] ?? m[3]);
    return Number.isFinite(base) ? base * 10 ** e : null;
  }
  const n = Number(x.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Composição de um alimento: valores na MS (null = sem dado). */
export type Composicao = Partial<Record<ChaveNutriente, number | null>>;

/** Faixa de referência de um nutriente (mínimo, médio e máximo das tabelas). */
export type Faixa = { min?: number | null; med?: number | null; max?: number | null };
export type Faixas = Partial<Record<ChaveNutriente | 'ms', Faixa>>;
export type QualValor = 'min' | 'med' | 'max';

/** Valor do nutriente para usar: o da faixa escolhida, se houver; senão o valor do cadastro. */
export function valorDaFaixa(f: Faixa | undefined, qual: QualValor, atual: number | null | undefined): number | null {
  if (!f) return atual ?? null;
  const v = f[qual];
  return v != null ? v : f.med ?? atual ?? null;
}

/**
 * Ração pronta: o rótulo traz os níveis de garantia na matéria natural (como vem no saco).
 * Converte para a matéria seca: valor ÷ MS × 100 (umidade máxima → MS = 100 − umidade).
 */
export function rotuloParaMs(valorMn: number | null | undefined, ms: number): number | null {
  if (valorMn == null || !(ms > 0)) return null;
  return (valorMn / ms) * 100;
}

/**
 * NDT estimado pela fórmula somativa simplificada, quando o rótulo não traz o NDT:
 * NDT ≈ 0,98 × CNF + 0,87 × PB + 2,18 × EE + 0,40 × FDN − 7  (tudo em % da MS),
 * com CNF = 100 − (FDN + PB + EE + MM). É uma estimativa: o operador confirma ou corrige.
 */
export function ndtEstimado(x: { pb: number; ee: number; fdn: number; mm: number; nnp?: number | null }): number {
  // V222: a proteína da ureia (NNP) não dá energia: sai da conta, e a ureia (equivalente ÷ 2,81) ocupa o lugar dela
  const nnp = Math.max(0, Math.min(x.nnp ?? 0, x.pb));
  const pbVerdadeira = x.pb - nnp;
  const ureia = nnp / 2.81;
  const cnf = Math.max(0, 100 - (x.fdn + pbVerdadeira + ureia + x.ee + x.mm));
  const v = 0.98 * cnf + 0.87 * pbVerdadeira + 2.18 * x.ee + 0.4 * x.fdn - 7;
  return Math.round(Math.max(0, Math.min(v, 100)) * 10) / 10;
}

/**
 * Ração própria (mistura feita na fazenda): composição da mistura pela receita
 * (% de cada componente na matéria natural).
 */
export function composicaoDaMistura(comp: { perc: number; ms: number; nutri: Composicao }[]): { ms: number; nutri: Composicao; faltam: ChaveNutriente[] } {
  const totPerc = comp.reduce((s, c) => s + (c.perc > 0 ? c.perc : 0), 0);
  if (!totPerc) return { ms: 0, nutri: {}, faltam: [] };
  let kgMs = 0;
  const soma: Record<string, number> = {};
  const temDado: Record<string, boolean> = {};
  for (const c of comp) {
    if (!(c.perc > 0)) continue;
    const ms = (c.perc / totPerc) * (c.ms / 100); // kg de MS em 1 kg de mistura
    kgMs += ms;
    for (const n of NUTRIENTES) {
      const v = c.nutri[n.chave];
      if (v != null) {
        soma[n.chave] = (soma[n.chave] ?? 0) + ms * v;
        temDado[n.chave] = true;
      }
    }
  }
  const nutri: Composicao = {};
  const faltam: ChaveNutriente[] = [];
  for (const n of NUTRIENTES) {
    if (temDado[n.chave]) nutri[n.chave] = kgMs ? Math.round((soma[n.chave] / kgMs) * 1000) / 1000 : 0;
    else nutri[n.chave] = null;
    // componente com quantidade e sem dado: o valor da mistura fica por baixo
    if (comp.some((c) => c.perc > 0 && c.nutri[n.chave] == null) && (n.grupo === 'principal' || n.grupo === 'macro')) faltam.push(n.chave);
  }
  return { ms: Math.round(kgMs * 1000) / 10, nutri, faltam };
}
