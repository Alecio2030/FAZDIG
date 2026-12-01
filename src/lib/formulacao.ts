// V175: formulação da dieta pelo menor custo. O operador escolhe os alimentos que quer usar e informa o
// ganho de peso (ou a produção); o sistema calcula quantos kg de cada um vão no cocho para chegar ao
// consumo de matéria seca e às metas de energia (NDT), proteína (PB) e fibra (FDN mínima), gastando o menos possível.
// V221: as metas passam a valer para todos os nutrientes (EE, macro e microminerais), com mínimo e máximo.
// O mineral com composição cadastrada entra na conta (o sistema acha quanto precisa); sem composição,
// entra com a quantidade informada (ou a usual dos Parâmetros). A ureia fica limitada a 1% da MS.
// É uma sugestão: o operador pode mudar os % para seguir a fórmula do profissional.
import type { Item, Metas } from './dietas';
import { ESSENCIAIS, NUTRI, NUTRIENTES, type ChaveNutriente } from './nutrientes';
import type { MetasNutri } from './exigencias';

type Restricao = { coef: number[]; tipo: '<=' | '>=' | '='; valor: number };

/**
 * Simplex (método do "M grande") para: minimizar custo·x, com as restrições e x >= 0.
 * Problemas pequenos (até uns 20 alimentos e 35 restrições): tabela cheia, regra de Bland para não ciclar.
 */
function simplex(custo: number[], rs: Restricao[]): number[] | null {
  const n = custo.length;
  // lado direito sempre >= 0
  const R = rs.map((r) => (r.valor < 0 ? { coef: r.coef.map((c) => -c), tipo: (r.tipo === '<=' ? '>=' : r.tipo === '>=' ? '<=' : '=') as Restricao['tipo'], valor: -r.valor } : r));
  const m = R.length;
  const nFolga = R.filter((r) => r.tipo !== '=').length;
  const nArt = R.filter((r) => r.tipo !== '<=').length;
  const total = n + nFolga + nArt;
  const M = 1e9;
  const T: number[][] = [];
  const base: number[] = [];
  let f = n;
  let a = n + nFolga;
  const cAll = new Array(total).fill(0);
  for (let j = 0; j < n; j++) cAll[j] = custo[j];
  R.forEach((r, i) => {
    const linha = new Array(total + 1).fill(0);
    for (let j = 0; j < n; j++) linha[j] = r.coef[j] ?? 0;
    if (r.tipo === '<=') {
      linha[f] = 1;
      base[i] = f++;
    } else if (r.tipo === '>=') {
      linha[f++] = -1;
      linha[a] = 1;
      cAll[a] = M;
      base[i] = a++;
    } else {
      linha[a] = 1;
      cAll[a] = M;
      base[i] = a++;
    }
    linha[total] = r.valor;
    T.push(linha);
  });
  for (let it = 0; it < 4000; it++) {
    // custo reduzido de cada coluna
    let entra = -1;
    for (let j = 0; j < total; j++) {
      let z = 0;
      for (let i = 0; i < m; i++) z += cAll[base[i]] * T[i][j];
      if (cAll[j] - z < -1e-9) {
        entra = j;
        break; // Bland: o primeiro que melhora
      }
    }
    if (entra < 0) break;
    let sai = -1;
    let melhor = Infinity;
    for (let i = 0; i < m; i++) {
      if (T[i][entra] > 1e-12) {
        const q = T[i][total] / T[i][entra];
        if (q < melhor - 1e-12 || (Math.abs(q - melhor) <= 1e-12 && base[i] < base[sai])) {
          melhor = q;
          sai = i;
        }
      }
    }
    if (sai < 0) return null; // sem limite (não acontece aqui: a soma da MS é fixa)
    const p = T[sai][entra];
    for (let j = 0; j <= total; j++) T[sai][j] /= p;
    for (let i = 0; i < m; i++) {
      if (i === sai) continue;
      const k = T[i][entra];
      if (Math.abs(k) < 1e-15) continue;
      for (let j = 0; j <= total; j++) T[i][j] -= k * T[sai][j];
    }
    base[sai] = entra;
  }
  // artificial que ficou na base com valor: sem solução
  for (let i = 0; i < m; i++) if (base[i] >= n + nFolga && T[i][total] > 1e-6) return null;
  const x = new Array(n).fill(0);
  for (let i = 0; i < m; i++) if (base[i] < n) x[base[i]] = T[i][total];
  return x;
}

const ehUreia = (nome: string) => nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes('ureia');

const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Valores do cadastro que não parecem certos para o tipo de alimento (MS, NDT, PB fora do usual). */
export function conferirAlimento(i: { nome: string; tipo: string; ms: number; pb: number; ndt: number; fdn: number }): string | null {
  const nm = sem(i.nome);
  const prob: string[] = [];
  const silagem = nm.includes('silagem');
  const graoUmido = silagem && (nm.includes('grao') || nm.includes('reidratad'));
  const milho = nm.includes('milho') && (nm.includes('moid') || nm.includes('muid') || nm.includes('grao'));
  if (silagem && !graoUmido && (i.ms < 20 || i.ms > 50)) prob.push(`MS de ${i.ms}% (silagem costuma ter 25 a 40%)`);
  else if (i.tipo === 'volumoso' && i.ms < 12) prob.push(`MS de ${i.ms}%`);
  if (milho && !silagem && i.ndt < 70) prob.push(`NDT de ${i.ndt}% (milho moído tem cerca de 85%)`);
  else if (i.tipo !== 'mineral' && !ehUreia(i.nome) && i.ndt < 35 && !nm.includes('sulfato')) prob.push(`NDT de ${i.ndt}%`);
  if (i.tipo === 'volumoso' && i.ms >= 80 && i.fdn < 25) prob.push('parece grão: confira se o tipo não é concentrado');
  else if (i.tipo === 'volumoso' && i.fdn < 25) prob.push(`FDN de ${i.fdn}% (volumoso costuma ter mais de 40%)`);
  if (!ehUreia(i.nome) && !nm.includes('sulfato') && i.pb > 70) prob.push(`PB de ${i.pb}%`);
  return prob.length ? `${i.nome}: ${[...new Set(prob)].join(', ')}` : null;
}

/** Valor do nutriente no item (na MS); null = sem dado. */
export function valorItem(i: Item, k: ChaveNutriente): number | null {
  if (k === 'pb' || k === 'ndt' || k === 'fdn') return i[k];
  const v = i.nutri?.[k];
  return v == null ? null : Number(v);
}

/** O mineral só entra na conta quando tem composição cadastrada (pelo menos um macro ou micro). */
export function mineralComComposicao(i: Item): boolean {
  return NUTRIENTES.some((n) => (n.grupo === 'macro' || n.grupo === 'micro') && (valorItem(i, n.chave) ?? 0) > 0);
}

export type ResultadoFormulacao = {
  /** kg de matéria natural por cabeça por dia, na mesma ordem dos itens */
  kgMn: number[];
  /** metas que não deu para alcançar só com estes alimentos */
  faltou: string[];
  semPreco: string[];
  /** alimentos com valores de cadastro fora do usual (o formulado pode sair errado por causa deles) */
  suspeitos: string[];
  /** nutrientes com meta e sem nenhum alimento com dado (não entram na conta) */
  semFonte: string[];
  erro?: string;
};

/** Junta as metas antigas (PB, NDT, FDN mín.) às metas por nutriente. */
export function metasCompletas(m: Metas, extra?: MetasNutri | null): MetasNutri {
  const pbMax = Math.max(m.pb * 1.35, m.pb + 3);
  return {
    ...(extra ?? {}),
    pb: { min: m.pb, max: extra?.pb?.max ?? pbMax },
    ndt: { min: m.ndt, max: extra?.ndt?.max ?? null },
    fdn: { min: m.fdnMin, max: extra?.fdn?.max ?? null },
  };
}

// peso da falta (ou da sobra) de cada nutriente na conta: energia e proteína pesam mais
const PESO: Partial<Record<ChaveNutriente, number>> = { ndt: 1.2, pb: 1, fdn: 0.8, ee: 0.6 };
const pesoDe = (k: ChaveNutriente) => PESO[k] ?? 0.35;

/**
 * Calcula os kg de cada alimento.
 * cmsKg: consumo de MS por cabeça por dia; mineralKg: kg do mineral sem composição e sem quantidade.
 * metas: mínimo e máximo de cada nutriente na MS (% ou mg/kg).
 */
export function formular(itens: Item[], cmsKg: number | null, metasBase: Metas, mineralKg: number, metasExtra?: MetasNutri | null): ResultadoFormulacao {
  const metas = metasCompletas(metasBase, metasExtra);
  const suspeitos = itens.map(conferirAlimento).filter((x): x is string => !!x);
  const vazio = { kgMn: itens.map((i) => i.kg_mn), faltou: [] as string[], semPreco: [] as string[], suspeitos, semFonte: [] as string[] };
  if (!cmsKg || cmsKg <= 0) return { ...vazio, erro: 'Informe o peso vivo (e o consumo) para formular.' };

  // mineral sem composição: quantidade fixa (a informada ou a usual dividida entre eles)
  const fixos = itens.map((i) => i.tipo === 'mineral' && !mineralComComposicao(i));
  const livres = itens.map((_, k) => k).filter((k) => !fixos[k] && itens[k].ms > 0);
  if (!livres.some((k) => itens[k].tipo !== 'mineral')) return { ...vazio, erro: 'Escolha pelo menos um volumoso ou concentrado.' };
  const minerais = itens.map((_, k) => k).filter((k) => fixos[k]);
  const semQtd = minerais.filter((k) => !(itens[k].kg_mn > 0));
  const kgMn = itens.map((i) => i.kg_mn);
  semQtd.forEach((k) => (kgMn[k] = Math.round((mineralKg / semQtd.length) * 1000) / 1000));
  const fixo: Record<string, number> = {};
  let msF = 0;
  minerais.forEach((k) => {
    const ms = (kgMn[k] * itens[k].ms) / 100;
    msF += ms;
    for (const n of NUTRIENTES) {
      const v = valorItem(itens[k], n.chave);
      if (v != null) fixo[n.chave] = (fixo[n.chave] ?? 0) + ms * (n.unidade === '%' ? v / 100 : v);
    }
  });
  const resto = cmsKg - msF;
  if (resto <= 0) return { ...vazio, kgMn, erro: 'O mineral já passa do consumo de matéria seca. Confira os kg do mineral.' };

  // custo por kg de MS; sem preço, entra caro (para só ser usado se for preciso) e avisa
  const precos = livres.map((k) => (itens[k].preco_kg_mn != null ? itens[k].preco_kg_mn! / (itens[k].ms / 100) : null));
  const conhecidos = precos.filter((p): p is number => p != null);
  const caro = (conhecidos.length ? Math.max(...conhecidos) : 1) * 1.5;
  const custo = precos.map((p) => p ?? caro);
  const semPreco = livres.filter((_, j) => precos[j] == null).map((k) => itens[k].nome);
  const pena = Math.max(...custo, 1) * 400;

  // restrições: uma folga (cara) para cada mínimo e cada máximo, para sempre ter resposta
  type Lim = { k: ChaveNutriente; lado: 'min' | 'max'; alvo: number; coefs: number[] };
  const lims: Lim[] = [];
  const semFonte: string[] = [];
  for (const n of NUTRIENTES) {
    const m = metas[n.chave];
    if (!m || (m.min == null && m.max == null) || n.unidade === 'UFC/kg') continue;
    const esc = n.unidade === '%' ? 1 / 100 : 1;
    const coefs = livres.map((k) => (valorItem(itens[k], n.chave) ?? 0) * esc);
    const temDado = livres.some((k) => valorItem(itens[k], n.chave) != null) || fixo[n.chave] != null;
    if (!temDado) {
      if (m.min != null && m.min > 0 && ESSENCIAIS.includes(n.chave)) semFonte.push(n.rotulo);
      continue;
    }
    const f = fixo[n.chave] ?? 0;
    if (m.min != null && m.min > 0) lims.push({ k: n.chave, lado: 'min', alvo: m.min * esc * cmsKg - f, coefs });
    if (m.max != null && m.max > 0) lims.push({ k: n.chave, lado: 'max', alvo: m.max * esc * cmsKg - f, coefs });
  }
  const nl = livres.length;
  const nv = nl + lims.length;
  const rs: Restricao[] = [{ coef: [...livres.map(() => 1), ...lims.map(() => 0)], tipo: '=', valor: resto }];
  lims.forEach((l, j) => {
    const c = new Array(nv).fill(0);
    l.coefs.forEach((v, i) => (c[i] = v));
    c[nl + j] = l.lado === 'min' ? 1 : -1;
    rs.push({ coef: c, tipo: l.lado === 'min' ? '>=' : '<=', valor: l.alvo });
  });
  // ureia até 1% da MS; mineral com composição até 4% da MS
  livres.forEach((k, j) => {
    const teto = ehUreia(itens[k].nome) ? 0.0098 : itens[k].tipo === 'mineral' ? 0.04 : null;
    if (teto == null) return;
    const c = new Array(nv).fill(0);
    c[j] = 1;
    rs.push({ coef: c, tipo: '<=', valor: teto * cmsKg });
  });
  const custoFolgas = lims.map((l) => (pena * pesoDe(l.k) * (l.lado === 'max' ? 0.7 : 1)) / Math.max(Math.abs(l.alvo), 1e-6));
  const x = simplex([...custo, ...custoFolgas], rs);
  if (!x) return { ...vazio, kgMn, semFonte, erro: 'Não deu para formular com estes alimentos. Acrescente um volumoso e um concentrado.' };
  livres.forEach((k, j) => (kgMn[k] = Math.round((x[j] / (itens[k].ms / 100)) * 1000) / 1000));

  const faltou: string[] = [];
  lims.forEach((l, j) => {
    const d = x[nl + j];
    if (d <= Math.abs(l.alvo) * 0.01 + 1e-9) return; // até 1% de diferença: atendido
    const n = NUTRI[l.k];
    const perc = n.unidade === '%';
    const qtd = perc ? `${(d * 1000).toFixed(0)} g` : `${d.toFixed(d < 10 ? 2 : 0)} ${n.unidade === 'UI/kg' ? 'UI' : 'mg'}`;
    if (l.lado === 'min') faltou.push(`${n.nome} (${n.rotulo}): faltam ${qtd} por cabeça`);
    else faltou.push(`${n.nome} (${n.rotulo}) acima do máximo: sobram ${qtd} por cabeça`);
  });
  return { kgMn, faltou, semPreco, suspeitos, semFonte };
}
