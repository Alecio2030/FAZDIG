// Cálculos das dietas: consumo estimado, metas de referência, balanço da mistura, alertas e ficha do trato.
// As metas são referências médias e EDITÁVEIS; não substituem o cálculo de exigências do BR-CORTE/NASEM
// nem a avaliação do técnico.

import { formatarMoeda, formatarNumero } from './formatos';
import { ADITIVOS, ESSENCIAIS, IONOFOROS, NUTRIENTES, NUTRI, sufixo, textoValor, type ChaveNutriente, type Composicao } from './nutrientes';
import type { MetasNutri } from './exigencias';

export type Aptidao = 'corte' | 'leite' | 'genetica';
export type TipoGenetica = 'receptoras' | 'doadoras' | 'touros';

export const APTIDOES = [
  { valor: 'corte', rotulo: 'Gado de Corte' },
  { valor: 'leite', rotulo: 'Gado de Leite' },
  { valor: 'genetica', rotulo: 'Genética' },
];
export const ROTULO_APTIDAO: Record<string, string> = { corte: 'Gado de Corte', leite: 'Gado de Leite', genetica: 'Genética' };

export const TIPOS_GENETICA = [
  { valor: 'receptoras', rotulo: 'Receptoras' },
  { valor: 'doadoras', rotulo: 'Doadoras' },
  { valor: 'touros', rotulo: 'Touros' },
];
export const ROTULO_GENETICA: Record<string, string> = { receptoras: 'Receptoras', doadoras: 'Doadoras', touros: 'Touros' };

export const TIPOS_ALIMENTO = [
  { valor: 'volumoso', rotulo: 'Volumoso' },
  { valor: 'concentrado', rotulo: 'Concentrado' },
  { valor: 'mineral', rotulo: 'Mineral' },
  { valor: 'aditivo', rotulo: 'Aditivo' },
];
export const ROTULO_TIPO_ALIMENTO: Record<string, string> = { volumoso: 'Volumoso', concentrado: 'Concentrado', mineral: 'Mineral', aditivo: 'Aditivo' };

export type Item = {
  chave: string;
  alimento_id: string | null;
  nome: string;
  tipo: string;
  kg_mn: number; // kg de matéria natural por cabeça por dia (como vai no cocho)
  ms: number; // % da matéria natural
  pb: number; // % da MS
  ndt: number; // % da MS
  fdn: number; // % da MS
  preco_kg_mn: number | null;
  /** V221: EE e minerais (na MS); null = sem dado */
  nutri?: Composicao | null;
  /** V221: preço por kg sem a margem/ajuste (custo médio do estoque) */
  custo_kg_mn?: number | null;
};

export type Metas = { pb: number; ndt: number; fdnMin: number };

/** % do peso vivo usado quando não há equação (corte e genética). */
export function cmsPercPadrao(aptidao: Aptidao): number {
  return aptidao === 'corte' ? 2.3 : 2.0;
}

/**
 * Consumo de matéria seca estimado (kg/cab/dia).
 * Leite: equação do NRC 2001 (vacas em lactação), com a produção corrigida para 4% de gordura
 * e o ajuste pelas semanas de lactação. Corte e Genética: % do peso vivo (editável).
 */
export function cmsEstimado(x: { aptidao: Aptidao; pv: number | null; leite?: number | null; gordura?: number | null; del?: number | null; percPv?: number | null }): number | null {
  if (!x.pv || x.pv <= 0) return null;
  if (x.aptidao === 'leite' && x.leite != null && x.leite > 0) {
    const g = x.gordura ?? 3.5;
    const lcg = 0.4 * x.leite + 15 * x.leite * (g / 100);
    const semanas = (x.del ?? 100) / 7;
    return (0.372 * lcg + 0.0968 * Math.pow(x.pv, 0.75)) * (1 - Math.exp(-0.192 * (semanas + 3.67)));
  }
  const perc = x.percPv ?? cmsPercPadrao(x.aptidao);
  return (x.pv * perc) / 100;
}

/** Metas de referência (% da MS) conforme a aptidão e o desempenho. Todas podem ser alteradas. */
export function metasPadrao(x: { aptidao: Aptidao; gmd?: number | null; leite?: number | null; genetica?: string | null }): Metas {
  if (x.aptidao === 'leite') {
    const l = x.leite ?? 0;
    if (l >= 25) return { pb: 16, ndt: 70, fdnMin: 28 };
    if (l >= 15) return { pb: 15, ndt: 67, fdnMin: 30 };
    return { pb: 13, ndt: 63, fdnMin: 32 };
  }
  if (x.aptidao === 'genetica') {
    if (x.genetica === 'doadoras') return { pb: 14, ndt: 65, fdnMin: 30 };
    if (x.genetica === 'touros') return { pb: 12, ndt: 65, fdnMin: 30 };
    return { pb: 12, ndt: 62, fdnMin: 30 };
  }
  const g = x.gmd ?? 0;
  if (g >= 1.2) return { pb: 13, ndt: 72, fdnMin: 20 };
  if (g >= 0.5) return { pb: 12, ndt: 65, fdnMin: 28 };
  return { pb: 9, ndt: 55, fdnMin: 35 };
}

export type Balanco = {
  kgMn: number;
  kgMs: number;
  pb: number; // % MS
  ndt: number; // % MS
  fdn: number; // % MS
  volumosoPerc: number; // % da MS
  custoCab: number; // R$/cab/dia
  custoKgMs: number | null;
  semPreco: string[];
  ureiaKg: number;
  temMineral: boolean;
  /** V221: todos os nutrientes na MS (% ou mg/kg); null = nenhum alimento com dado */
  nut: Partial<Record<ChaveNutriente, number | null>>;
  /** V221: nutrientes em que algum alimento da dieta está sem dado (o valor fica por baixo) */
  incompletos: ChaveNutriente[];
  /** V222: de quais alimentos vem cada aditivo (para avisar quando vem de dois lugares) */
  fontes: Partial<Record<ChaveNutriente, string[]>>;
  /** V222: nomes dos alimentos com quantidade */
  nomes: string[];
};

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const temUreia = (nome: string) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('ureia');

export function balanco(itens: Item[]): Balanco {
  let kgMn = 0, kgMs = 0, pb = 0, ndt = 0, fdn = 0, vol = 0, custo = 0, ureia = 0;
  const semPreco: string[] = [];
  for (const i of itens) {
    const ms = (i.kg_mn * i.ms) / 100;
    kgMn += i.kg_mn;
    kgMs += ms;
    pb += ms * i.pb;
    ndt += ms * i.ndt;
    fdn += ms * i.fdn;
    if (i.tipo === 'volumoso') vol += ms;
    if (i.preco_kg_mn != null) custo += i.kg_mn * i.preco_kg_mn;
    else if (i.kg_mn > 0) semPreco.push(i.nome);
    if (temUreia(i.nome)) ureia += i.kg_mn;
  }
  // V221: todos os nutrientes
  const nut: Partial<Record<ChaveNutriente, number | null>> = {};
  const incompletos: ChaveNutriente[] = [];
  const fontes: Partial<Record<ChaveNutriente, string[]>> = {};
  for (const n of NUTRIENTES) {
    let soma = 0;
    let tem = false;
    let falta = false;
    for (const i of itens) {
      if (!(i.kg_mn > 0)) continue;
      const v = n.chave === 'pb' || n.chave === 'ndt' || n.chave === 'fdn' ? i[n.chave] : i.nutri?.[n.chave];
      const ms = (i.kg_mn * i.ms) / 100;
      if (v == null) {
        if (i.tipo === 'volumoso' || i.tipo === 'concentrado') falta = true;
        continue;
      }
      tem = true;
      soma += ms * Number(v);
    }
    nut[n.chave] = tem && kgMs ? soma / kgMs : null;
    if (n.grupo === 'aditivo') fontes[n.chave] = itens.filter((i) => i.kg_mn > 0 && Number(i.nutri?.[n.chave] ?? 0) > 0).map((i) => i.nome);
    if (tem && falta && n.grupo === 'macro') incompletos.push(n.chave);
  }
  return {
    nut,
    incompletos,
    fontes,
    nomes: itens.filter((i) => i.kg_mn > 0).map((i) => i.nome),
    kgMn,
    kgMs,
    pb: kgMs ? pb / kgMs : 0,
    ndt: kgMs ? ndt / kgMs : 0,
    fdn: kgMs ? fdn / kgMs : 0,
    volumosoPerc: kgMs ? (vol / kgMs) * 100 : 0,
    custoCab: custo,
    custoKgMs: kgMs ? custo / kgMs : null,
    semPreco,
    ureiaKg: ureia,
    // V222: núcleo, ração ou mistura com microminerais no rótulo também contam como mineral
    temMineral: itens.some((i) => i.kg_mn > 0 && (i.tipo === 'mineral' || (i.nutri?.co ?? 0) > 0 || (i.nutri?.se ?? 0) > 0 || (i.nutri?.iodo ?? 0) > 0)),
  };
}

export type Alerta = { nivel: 'vermelho' | 'amarelo'; texto: string };

export function alertas(b: Balanco, x: { metas: Metas; cms: number | null; pv: number | null; aptidao: Aptidao; metasNutri?: MetasNutri | null; adaptacao?: boolean | null }): Alerta[] {
  const a: Alerta[] = [];
  if (b.kgMs <= 0) return a;
  // V221: gordura, minerais e relação Ca:P
  const ee = b.nut.ee;
  if (ee != null && ee > 7) a.push({ nivel: 'vermelho', texto: `Gordura (EE) com ${formatarNumero(ee, 1)}% da MS: acima de 7% atrapalha o rúmen.` });
  const ca = b.nut.ca;
  const p = b.nut.p;
  if (ca != null && p != null && p > 0 && ca / p < 1.2) a.push({ nivel: 'vermelho', texto: `Relação cálcio:fósforo de ${formatarNumero(ca / p, 1)}:1 — abaixo de 1,2:1 (risco de cálculo urinário em machos).` });
  for (const n of NUTRIENTES) {
    if (n.grupo === 'principal' || n.chave === 'nnp') continue; // NNP: alerta da ureia, mais abaixo
    const m = x.metasNutri?.[n.chave];
    const v = b.nut[n.chave];
    if (!m) continue;
    const un = sufixo(n);
    if (v == null) {
      // V222: vitaminas e aditivos sem dado não viram alerta (aparecem como "sem dado" na tabela)
      if (m.min && ESSENCIAIS.includes(n.chave)) a.push({ nivel: 'amarelo', texto: `${n.nome} (${n.rotulo}): nenhum alimento da dieta tem esse dado no cadastro.` });
      continue;
    }
    if (m.min != null && v < m.min * 0.9) a.push({ nivel: n.grupo === 'macro' ? 'vermelho' : 'amarelo', texto: `${n.nome} (${n.rotulo}) com ${textoValor(n, v)}${un}: abaixo do mínimo (${textoValor(n, m.min)}${un}).` });
    else if (m.max != null && v > m.max) a.push({ nivel: 'vermelho', texto: `${n.nome} (${n.rotulo}) com ${textoValor(n, v)}${un}: acima do máximo tolerado (${textoValor(n, m.max)}${un}).` });
  }
  // V222: aditivos — dois ionóforos juntos, o mesmo aditivo vindo de dois produtos, cuidado com equinos
  const ion = IONOFOROS.filter((k) => (b.nut[k] ?? 0) > 0);
  if (ion.length > 1) a.push({ nivel: 'vermelho', texto: `Dois ionóforos na mesma dieta (${ion.map((k) => NUTRI[k].nome).join(' e ')}): use só um.` });
  for (const k of ADITIVOS) {
    const f = b.fontes[k] ?? [];
    if (f.length > 1) a.push({ nivel: 'amarelo', texto: `${NUTRI[k].nome} vem de ${f.join(' e de ')}: some as doses e confira o total.` });
  }
  if (ion.length) a.push({ nivel: 'amarelo', texto: `Dieta com ${NUTRI[ion[0]].nome.toLowerCase()}: é tóxica para cavalos, burros e mulas. Não deixe que comam do cocho nem da sobra.` });
  // V222: alto grão e ureia pedem adaptação
  const conc = 100 - b.volumosoPerc;
  if (x.adaptacao === false) {
    if (conc >= 70) a.push({ nivel: 'amarelo', texto: `Dieta com ${formatarNumero(conc, 0)}% de concentrado na MS: faça a adaptação (no mínimo 14 dias) para evitar acidose. Veja "Adaptação" mais abaixo.` });
    else if ((b.nut.nnp ?? 0) > 0.5 || b.ureiaKg > 0) a.push({ nivel: 'amarelo', texto: 'Dieta com ureia (NNP): o gado precisa de adaptação gradual para não intoxicar. Veja "Adaptação" mais abaixo.' });
  }
  if (b.incompletos.length) a.push({ nivel: 'amarelo', texto: `Sem dado em algum alimento: ${b.incompletos.map((k) => NUTRI[k].rotulo).join(', ')}. O valor da dieta pode estar por baixo.` });
  // V222: dieta de grão inteiro sem volumoso é feita assim de propósito (o grão inteiro faz o papel da fibra)
  const graoInteiro = b.volumosoPerc < 1 && b.nomes.some((nm) => semAcento(nm).includes('grao inteiro'));
  if (b.fdn < x.metas.fdnMin) {
    if (graoInteiro) a.push({ nivel: 'amarelo', texto: `Dieta de grão inteiro sem volumoso (FDN de ${formatarNumero(b.fdn, 1)}%): só funciona com o grão inteiro (não moído), adaptação completa e cocho sempre com comida. Siga o fabricante.` });
    else a.push({ nivel: 'vermelho', texto: `FDN de ${formatarNumero(b.fdn, 1)}% abaixo do mínimo (${formatarNumero(x.metas.fdnMin, 0)}%). Risco de acidose ruminal.` });
  }
  // V222: a ureia pode vir dentro do núcleo/ração (NNP do rótulo): conta pelo equivalente proteico (ureia ≈ NNP ÷ 2,81)
  const ureiaNnp = b.nut.nnp != null ? b.nut.nnp / 2.81 : 0;
  const ureiaPercMs = Math.max((b.ureiaKg / b.kgMs) * 100, ureiaNnp);
  if (ureiaPercMs > 1) a.push({ nivel: 'vermelho', texto: `Ureia com ${formatarNumero(ureiaPercMs, 2)}% da MS${ureiaNnp > (b.ureiaKg / b.kgMs) * 100 ? ' (pelo NNP dos rótulos)' : ''}: acima de 1%. Risco de intoxicação.` });
  if (x.pv && b.ureiaKg > 0) {
    const g100 = (b.ureiaKg * 1000) / (x.pv / 100);
    if (g100 > 40) a.push({ nivel: 'vermelho', texto: `Ureia com ${formatarNumero(g100, 0)} g por 100 kg de peso vivo: acima de 40 g.` });
  }
  if (b.pb < x.metas.pb * 0.9) a.push({ nivel: 'vermelho', texto: `Proteína (PB) de ${formatarNumero(b.pb, 1)}%, bem abaixo da meta (${formatarNumero(x.metas.pb, 1)}%).` });
  else if (b.pb < x.metas.pb * 0.97) a.push({ nivel: 'amarelo', texto: `Proteína (PB) um pouco abaixo da meta.` });
  else if (b.pb > x.metas.pb * 1.25) a.push({ nivel: 'amarelo', texto: `Proteína (PB) muito acima da meta: custo sem retorno.` });
  if (b.ndt < x.metas.ndt * 0.93) a.push({ nivel: 'vermelho', texto: `Energia (NDT) de ${formatarNumero(b.ndt, 1)}%, bem abaixo da meta (${formatarNumero(x.metas.ndt, 1)}%).` });
  else if (b.ndt < x.metas.ndt * 0.98) a.push({ nivel: 'amarelo', texto: `Energia (NDT) um pouco abaixo da meta.` });
  if (x.cms) {
    const r = b.kgMs / x.cms;
    if (r < 0.9) a.push({ nivel: 'amarelo', texto: `Oferta de ${formatarNumero(b.kgMs, 2)} kg MS: abaixo do consumo estimado (${formatarNumero(x.cms, 2)} kg).` });
    else if (r > 1.1) a.push({ nivel: 'amarelo', texto: `Oferta de ${formatarNumero(b.kgMs, 2)} kg MS: acima do consumo estimado (${formatarNumero(x.cms, 2)} kg). Pode sobrar no cocho.` });
  }
  if (!b.temMineral) a.push({ nivel: 'amarelo', texto: 'Nenhum mineral na dieta.' });
  if (b.semPreco.length) a.push({ nivel: 'amarelo', texto: `Sem preço: ${b.semPreco.join(', ')}. O custo está incompleto.` });
  return a;
}

/** kg de ganho (corte) ou litros (leite) por kg de MS consumida. */
export function eficiencia(b: Balanco, x: { aptidao: Aptidao; gmd?: number | null; leite?: number | null }): string | null {
  if (!b.kgMs) return null;
  if (x.aptidao === 'leite' && x.leite) return `${formatarNumero(x.leite / b.kgMs, 2)} L de leite por kg de MS`;
  if (x.aptidao === 'corte' && x.gmd) return `${formatarNumero(x.gmd / b.kgMs, 3)} kg de ganho por kg de MS`;
  return null;
}

/** Texto da ficha do trato para mandar ao tratador (WhatsApp etc.). */
export function textoFicha(x: { titulo: string; data: string; cabecas: number; itens: Item[]; b: Balanco; tratos?: number }): string {
  const cab = Math.max(x.cabecas, 0);
  const linhas = x.itens
    .filter((i) => i.kg_mn > 0)
    .map((i) => `• ${i.nome}: ${formatarNumero(i.kg_mn, 2)} kg/cab${cab ? ` → ${formatarNumero(i.kg_mn * cab, 1)} kg no total` : ''}`);
  return [
    `FICHA DO TRATO – ${x.titulo}`,
    `Data: ${x.data}${cab ? ` · ${formatarNumero(cab)} cabeças` : ''}`,
    '',
    ...linhas,
    '',
    `Total: ${formatarNumero(x.b.kgMn, 2)} kg/cab${cab ? ` · ${formatarNumero(x.b.kgMn * cab, 1)} kg por dia` : ''} (matéria natural)`,
    // V175: quanto vai em cada trato
    ...(x.tratos && x.tratos > 1
      ? ['', `EM CADA TRATO (${x.tratos} por dia):`, ...x.itens.filter((i) => i.kg_mn > 0).map((i) => `• ${i.nome}: ${formatarNumero((i.kg_mn * (cab || 1)) / x.tratos!, cab ? 1 : 2)} kg${cab ? '' : '/cab'}`)]
      : []),
    x.b.custoCab ? `Custo: ${formatarMoeda(x.b.custoCab)}/cab/dia${cab ? ` · ${formatarMoeda(x.b.custoCab * cab)}/dia no lote` : ''}` : '',
  ]
    .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
    .join('\n')
    .trim();
}

/** Linha de composição de um alimento: "MS 32% · PB 7,5% · NDT 64% · FDN 52%" */
export function textoComposicao(a: { ms: any; pb: any; ndt: any; fdn: any }): string {
  const f = (v: any) => formatarNumero(Number(v), Number.isInteger(Number(v)) ? 0 : 1);
  return `MS ${f(a.ms)}% · PB ${f(a.pb)}% · NDT ${f(a.ndt)}% · FDN ${f(a.fdn)}%`;
}
