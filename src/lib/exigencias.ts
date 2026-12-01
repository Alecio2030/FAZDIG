// V221: exigências nutricionais do gado de corte, pelo animal e pelo ganho desejado.
//
// Consumo de MS: equações do BR-CORTE (zebuínos e cruzados), em função do peso médio e do GMD.
// Energia, proteína, cálcio e fósforo: modelo do NRC Gado de Corte (1996) — mantença pelo peso metabólico
// e ganho pela composição do ganho, com o peso adulto de referência por sexo e grupo genético
// (é por aí que o sexo muda a exigência: o macho inteiro gasta menos energia por kg de ganho, a fêmea mais).
// Demais minerais: concentrações recomendadas na MS (NRC 1996), com os limites máximos tolerados.
//
// São valores de REFERÊNCIA para a formulação: todas as metas podem ser alteradas na dieta,
// e não substituem a avaliação do nutricionista.

import type { ChaveNutriente } from './nutrientes';

export type Sexo = 'inteiro' | 'castrado' | 'femea';
export type GrupoGenetico = 'zebu' | 'cruzado' | 'europeu';

export const SEXOS = [
  { valor: 'inteiro', rotulo: 'Macho inteiro' },
  { valor: 'castrado', rotulo: 'Macho castrado' },
  { valor: 'femea', rotulo: 'Fêmea' },
];
export const GRUPOS_GENETICOS = [
  { valor: 'zebu', rotulo: 'Zebu (Nelore etc.)' },
  { valor: 'cruzado', rotulo: 'Cruzado' },
  { valor: 'europeu', rotulo: 'Europeu' },
];

/** Meta de um nutriente: mínimo e/ou máximo na MS (% ou mg/kg). */
export type Meta = { min?: number | null; max?: number | null };
export type MetasNutri = Partial<Record<ChaveNutriente, Meta>>;

export type Exigencia = {
  cms: number; // kg de MS/cab/dia
  cmsPercPv: number;
  ndt: number; // % da MS
  pb: number; // % da MS
  metas: MetasNutri;
  detalhe: {
    elm: number; // Mcal/dia (mantença)
    elg: number; // Mcal/dia (ganho)
    pbKg: number; // kg de PB/dia
    caG: number; // g/dia
    pG: number; // g/dia
    ndtKg: number; // kg de NDT/dia
  };
  avisos: string[];
};

const r = (x: number, c = 2) => Math.round(x * 10 ** c) / 10 ** c;

/** Peso adulto (de abate) de referência, kg em jejum: muda a exigência de energia do ganho. */
function pesoAdulto(sexo: Sexo, grupo: GrupoGenetico): number {
  const base = sexo === 'inteiro' ? 560 : sexo === 'femea' ? 420 : 500;
  return base + (grupo === 'zebu' ? 0 : grupo === 'cruzado' ? 40 : 60);
}

/** Energia líquida da dieta (Mcal/kg de MS) a partir do NDT (% da MS). */
export function energiaDaDieta(ndt: number) {
  const ed = 0.04409 * ndt; // energia digestível
  const em = 0.82 * ed; // energia metabolizável
  const elm = 1.37 * em - 0.138 * em ** 2 + 0.0105 * em ** 3 - 1.12;
  const elg = 1.42 * em - 0.174 * em ** 2 + 0.0122 * em ** 3 - 1.65;
  return { em, elm, elg };
}

/** FDN mínima (% da MS) para a saúde do rúmen, conforme o desempenho. */
export function fdnMinima(gmd: number): number {
  if (gmd >= 1.2) return 20;
  if (gmd >= 0.5) return 28;
  return 35;
}

export function exigencias(x: {
  pv: number;
  gmd: number;
  sexo: Sexo;
  grupo: GrupoGenetico;
  ecc?: number | null;
  idadeMeses?: number | null;
}): Exigencia | null {
  const pv = x.pv;
  const gmd = Math.max(0, x.gmd);
  if (!(pv > 0)) return null;
  const avisos: string[] = [];

  // ---- consumo de MS (BR-CORTE) ----
  const pm = Math.pow(pv, 0.75);
  let cms =
    x.grupo === 'zebu'
      ? -1.7824 + 0.07765 * pm + 4.0415 * gmd - 0.8973 * gmd ** 2
      : -2.6073 + 0.08559 * pm + 5.2132 * gmd - 1.3882 * gmd ** 2;
  // animal gordo come menos
  if (x.ecc != null && x.ecc >= 5) cms *= 0.9;
  else if (x.ecc != null && x.ecc >= 4) cms *= 0.95;
  // limites de bom senso (1,2% a 3,2% do peso vivo)
  const minC = pv * 0.012;
  const maxC = pv * 0.032;
  if (cms < minC) cms = minC;
  if (cms > maxC) cms = maxC;

  // ---- energia (NRC 1996) ----
  const pj = 0.96 * pv; // peso em jejum
  const pcvz = 0.891 * pj; // peso de corpo vazio
  const fElm = x.grupo === 'zebu' ? 0.075 : 0.077;
  const elm = fElm * Math.pow(pcvz, 0.75);
  const pa = pesoAdulto(x.sexo, x.grupo);
  const pjEq = pj * (478 / pa);
  const pcvzEq = 0.891 * pjEq;
  const gpcvz = 0.956 * gmd;
  const elg = gmd > 0 ? 0.0635 * Math.pow(pcvzEq, 0.75) * Math.pow(gpcvz, 1.097) : 0;

  // NDT da dieta que fecha a energia com o consumo: ELm/elm(dieta) + ELg/elg(dieta) = CMS
  const precisa = (ndt: number) => {
    const e = energiaDaDieta(ndt);
    if (e.elm <= 0) return Infinity;
    const kgMant = elm / e.elm;
    if (gmd <= 0) return kgMant;
    if (e.elg <= 0) return Infinity;
    return kgMant + elg / e.elg;
  };
  let lo = 40;
  let hi = 92;
  if (precisa(hi) > cms) {
    avisos.push(`Com o consumo de ${r(cms)} kg de MS, nem uma dieta de ${hi}% de NDT dá o GMD de ${r(gmd)} kg: o ganho desejado está alto para este animal.`);
    lo = hi;
  } else if (precisa(lo) <= cms) {
    hi = lo;
  } else {
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (precisa(mid) > cms) lo = mid;
      else hi = mid;
    }
  }
  const ndt = r((lo + hi) / 2, 1);

  // ---- proteína (NRC 1996) ----
  const pmMant = 3.8 * Math.pow(pj, 0.75); // g de proteína metabolizável
  const ganhoJejum = 0.96 * gmd;
  const npg = ganhoJejum > 0 ? Math.max(0, ganhoJejum * (268 - 29.4 * (elg / ganhoJejum))) : 0; // g de proteína retida
  const efic = pjEq <= 300 ? 0.834 - 0.00114 * pjEq : 0.492;
  const pmGanho = npg / efic;
  const pbKg = (pmMant + pmGanho) / 0.64 / 1000; // PB ≈ PM ÷ 0,64
  let pb = (pbKg / cms) * 100;
  if (pb < 7) pb = 7; // mínimo para o rúmen funcionar

  // ---- cálcio e fósforo (NRC 1996; absorção de 50% e 68%) ----
  const caG = (0.0154 * pj + 0.071 * npg) / 0.5;
  const pG = (0.016 * pj + 0.039 * npg) / 0.68;
  const ca = Math.max((caG / 1000 / cms) * 100, 0.2);
  const p = Math.max((pG / 1000 / cms) * 100, 0.15);

  if (x.idadeMeses != null && x.idadeMeses > 0 && x.idadeMeses < 8 && gmd > 1) avisos.push('Bezerro com ganho alto: confira com o nutricionista (o modelo é para recria e terminação).');

  const metas: MetasNutri = {
    pb: { min: r(pb, 1), max: r(Math.max(pb * 1.35, pb + 3), 1) },
    ndt: { min: ndt },
    fdn: { min: fdnMinima(gmd) },
    ee: { max: 7 },
    ca: { min: r(ca, 2), max: 1.5 },
    p: { min: r(p, 2), max: 0.7 },
    mg: { min: 0.1, max: 0.4 },
    k: { min: 0.6, max: 3 },
    na: { min: 0.07 },
    s: { min: 0.15, max: 0.4 },
    co: { min: 0.1, max: 10 },
    cu: { min: 10, max: 40 },
    iodo: { min: 0.5, max: 50 },
    mn: { min: 20, max: 1000 },
    se: { min: 0.1, max: 2 },
    zn: { min: 30, max: 500 },
    // V222: outros microminerais, ureia (NNP), vitaminas (NRC) e aditivos (doses usuais) — tudo editável
    cr: { max: 1000 },
    fe: { min: 50, max: 500 },
    fluor: { max: 40 },
    nnp: { max: 2.81 },
    vit_a: { min: 2200 },
    vit_d: { min: 275, max: 2200 },
    vit_e: { min: 15 },
    monensina: { max: 40 },
    lasalocida: { max: 40 },
    virginiamicina: { max: 30 },
  };

  return {
    cms: r(cms, 2),
    cmsPercPv: r((cms / pv) * 100, 2),
    ndt,
    pb: r(pb, 1),
    metas,
    detalhe: { elm: r(elm), elg: r(elg), pbKg: r(pbKg, 3), caG: r(caG, 1), pG: r(pG, 1), ndtKg: r((cms * ndt) / 100, 2) },
    avisos,
  };
}

/** Metas para quem informa os % desejados (ou para leite e genética): só o que for informado vale. */
export function metasMinerais(): MetasNutri {
  return {
    ee: { max: 7 },
    ca: { min: 0.35, max: 1.5 },
    p: { min: 0.2, max: 0.7 },
    mg: { min: 0.1, max: 0.4 },
    k: { min: 0.6, max: 3 },
    na: { min: 0.07 },
    s: { min: 0.15, max: 0.4 },
    co: { min: 0.1, max: 10 },
    cu: { min: 10, max: 40 },
    iodo: { min: 0.5, max: 50 },
    mn: { min: 20, max: 1000 },
    se: { min: 0.1, max: 2 },
    zn: { min: 30, max: 500 },
    cr: { max: 1000 },
    fe: { min: 50, max: 500 },
    fluor: { max: 40 },
    nnp: { max: 2.81 },
    vit_a: { min: 2200 },
    vit_d: { min: 275, max: 2200 },
    vit_e: { min: 15 },
    monensina: { max: 40 },
    lasalocida: { max: 40 },
    virginiamicina: { max: 30 },
  };
}
