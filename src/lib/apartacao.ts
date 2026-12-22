// V265 · Formação de lotes parelhos (apartação). Puro, sem nada do Expo: dá para testar no Node.
//
// Como funciona: sexo (e raça, se pedido) nunca se misturam. Dentro de cada um, o sistema procura a "janela" de peso,
// idade e escore em que cabem mais animais, forma um lote com eles, tira da lista e repete até não sobrar grupo do
// tamanho mínimo. Se a janela tem mais gente do que cabe no curral, divide em lotes do mesmo tamanho, do mais leve ao mais pesado.
// Quem não combina com ninguém fica em "sem par", com o lote mais próximo como sugestão.
// V287: antes disso, `filtrar` separa quem pode entrar (sexo, escores e raças marcados, adaptado ou em adaptação) e
// `formarUmLote` monta um lote de cada vez; os que sobram ficam para o próximo.
import { chaveRaca } from './racaChave';

export type AnimalApartar = {
  id: string;
  brinco: string | null;
  numero: number;
  sexo: 'M' | 'F' | null;
  raca: string | null;
  meses: number | null;
  escore: number | null;
  peso: number | null;
  lote: string | null;
  dono: string | null;
};
export type CriterioRaca = 'tanto' | 'grupo' | 'igual';
export type Regras = {
  /** diferença máxima dentro do lote, do menor ao maior (null = não considera) */
  peso: number | null;
  meses: number | null;
  escore: number | null;
  raca: CriterioRaca;
  /** separar o gado próprio do de cada parceiro */
  separarDono: boolean;
  /** V287: machos e fêmeas podem ir juntos */
  misturarSexo?: boolean;
  maximo: number;
  minimo: number;
};
export const REGRAS_PADRAO: Regras = { peso: 40, meses: 8, escore: null, raca: 'tanto', separarDono: false, misturarSexo: false, maximo: 30, minimo: 3 };

export type GrupoRaca = 'zebuino' | 'europeu' | 'leiteiro' | 'cruzado' | 'bufalo' | 'sem';
export const ROTULO_GRUPO_RACA: Record<GrupoRaca, string> = { zebuino: 'Zebuínos', europeu: 'Europeus', leiteiro: 'Leiteiros', cruzado: 'Cruzados', bufalo: 'Búfalos', sem: 'Raça não informada' };

const limpo = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Grupo pela raça escrita. Cruzamento (x, F1, 1/2, meio-sangue) é sempre Cruzado. */
export function grupoRaca(raca: string | null | undefined): GrupoRaca {
  const r = limpo(raca ?? '').trim();
  if (!r) return 'sem';
  if (/bufal|murrah|jafarabad|carabao/.test(r)) return 'bufalo';
  if (/girol|sindoland|holand|jersey|jersol|pardo|guzerando|gabiru|mestic.* leite/.test(r)) return 'leiteiro';
  if (/\bx\b|\+|\/|\bf1\b|meio|cruz|mestic|tricross|brangus|braford|bonsmara|santa gertrudis|canchim|montana|composto|simbrasil/.test(r)) return 'cruzado';
  if (/nelor|guzer|\bgir\b|tabapu|brahman|sindi|indubrasil|zebu|cangaian|bosmara/.test(r)) return 'zebuino';
  if (/angus|aberdin|aberden|hereford|senepol|caracu|simental|charol|limousin|devon|shorthorn|wagyu|blonde|marchigiana|europe|taurin/.test(r)) return 'europeu';
  return 'cruzado';
}

export type Faixa = { min: number; max: number } | null;
export type GrupoFormado = {
  chave: string;
  animais: AnimalApartar[];
  /** X = machos e fêmeas */
  sexo: 'M' | 'F' | 'X';
  peso: Faixa;
  pesoMedio: number | null;
  /** coeficiente de variação do peso, em % (até 10% é um lote bem parelho) */
  cv: number | null;
  meses: Faixa;
  escore: Faixa;
  racas: string[];
  donos: (string | null)[];
};
export type SemPar = { animal: AnimalApartar; falta: string | null; perto: { chave: string; motivo: string } | null };
export type Resultado = { grupos: GrupoFormado[]; semPar: SemPar[] };

const faixa = (v: (number | null)[]): Faixa => {
  const n = v.filter((x): x is number => x != null);
  return n.length ? { min: Math.min(...n), max: Math.max(...n) } : null;
};

/** Números de um grupo (refeitos quando um animal é trocado à mão). */
export function resumirGrupo(chave: string, animais: AnimalApartar[]): GrupoFormado {
  const pesos = animais.map((a) => a.peso).filter((p): p is number => p != null);
  const medio = pesos.length ? pesos.reduce((s, p) => s + p, 0) / pesos.length : null;
  const dp = medio && pesos.length > 1 ? Math.sqrt(pesos.reduce((s, p) => s + (p - medio) ** 2, 0) / (pesos.length - 1)) : null;
  return {
    chave,
    animais: [...animais].sort((a, b) => (a.peso ?? 0) - (b.peso ?? 0)),
    sexo: new Set(animais.map((a) => a.sexo)).size > 1 ? 'X' : animais[0]?.sexo ?? 'M',
    peso: faixa(pesos),
    pesoMedio: medio,
    cv: medio && dp != null ? (dp / medio) * 100 : null,
    meses: faixa(animais.map((a) => a.meses)),
    escore: faixa(animais.map((a) => a.escore)),
    racas: [...new Set(animais.map((a) => a.raca ?? 'sem raça'))].sort(),
    donos: [...new Set(animais.map((a) => a.dono))],
  };
}

/** A maior turma que cabe nas tolerâncias (empate: a de menor diferença de peso). Idade ou escore não informados não impedem. */
function melhorJanela(l: AnimalApartar[], r: Regras): AnimalApartar[] {
  const inicios = (v: (number | null)[], tol: number | null): (number | null)[] => (tol == null ? [null] : [...new Set(v.filter((x): x is number => x != null))].sort((a, b) => a - b).concat(v.every((x) => x == null) ? [NaN] : []));
  let melhor: AnimalApartar[] = [];
  let larg = Infinity;
  for (const m0 of inicios(l.map((a) => a.meses), r.meses)) {
    for (const e0 of inicios(l.map((a) => a.escore), r.escore)) {
      const ok = l.filter(
        (a) =>
          (m0 == null || Number.isNaN(m0) || a.meses == null || (a.meses >= m0 && a.meses <= m0 + r.meses!)) &&
          (e0 == null || Number.isNaN(e0) || a.escore == null || (a.escore >= e0 && a.escore <= e0 + r.escore!)),
      );
      if (ok.length < melhor.length) continue;
      if (r.peso == null) {
        if (ok.length > melhor.length) melhor = ok;
        continue;
      }
      // ok já vem em ordem de peso
      let i = 0;
      for (let j = 0; j < ok.length; j++) {
        while (ok[j].peso! - ok[i].peso! > r.peso) i++;
        const n = j - i + 1;
        const w = ok[j].peso! - ok[i].peso!;
        if (n > melhor.length || (n === melhor.length && w < larg)) {
          melhor = ok.slice(i, j + 1);
          larg = w;
        }
      }
    }
  }
  return melhor;
}

/** O que um animal estoura num grupo: texto, ou null se cabe. */
function estoura(a: AnimalApartar, g: GrupoFormado, r: Regras): { motivo: string; custo: number } | null {
  const pt: string[] = [];
  let custo = 0;
  const ver = (v: number | null, f: Faixa, tol: number | null, texto: (dif: number, menor: boolean) => string) => {
    if (v == null || !f || tol == null) return;
    const largura = Math.max(f.max, v) - Math.min(f.min, v);
    if (largura <= tol) return;
    pt.push(texto(Math.round(v < f.min ? f.min - v : v - f.max), v < f.min));
    custo += (largura - tol) / Math.max(tol, 1);
  };
  ver(a.peso, g.peso, r.peso, (d, menor) => `${d} kg mais ${menor ? 'leve' : 'pesado'}`);
  ver(a.meses, g.meses, r.meses, (d, menor) => `${d} ${d === 1 ? 'mês' : 'meses'} mais ${menor ? 'novo' : 'velho'}`);
  ver(a.escore, g.escore, r.escore, () => 'escore diferente');
  if (!pt.length) return null;
  return { motivo: pt.join(', '), custo };
}

/** O que nunca se mistura: sexo (se pedido), raça (se pedido; búfalo com boi, nunca) e dono (se pedido). */
export const chaveFixa = (a: AnimalApartar, r: Regras) =>
  [r.misturarSexo ? '' : a.sexo, r.raca === 'igual' ? chaveDaRaca(a.raca) : r.raca === 'grupo' ? grupoRaca(a.raca) : especie(a), r.separarDono ? a.dono ?? 'proprio' : ''].join('|');
const especie = (a: AnimalApartar) => (grupoRaca(a.raca) === 'bufalo' ? 'bufalo' : '');

export type Adaptacao = 'adaptado' | 'adaptacao' | 'ambos';
export type Filtro = {
  /** null = os dois */
  sexo: 'M' | 'F' | null;
  /** escores que podem ir juntos (os cinco = não olha o escore) */
  escores: number[];
  /** raças (chave) desmarcadas */
  racasFora: string[];
  adaptacao: Adaptacao;
};
export const ESCORES = [1, 2, 3, 4, 5];
/** Junta também a vogal dobrada ("cruzaada" = "Cruzado"). Vazio = sem raça. */
export const chaveDaRaca = (raca: string | null) => (raca?.trim() ? chaveRaca(raca).replace(/([aeiou])\1+/g, '$1') : '');

/** V287: quem pode entrar nos lotes desta vez, e por que os outros ficam para depois (motivo → cabeças). */
export function filtrar(animais: AnimalApartar[], f: Filtro, faseDe: (a: AnimalApartar) => string | null | undefined): { usar: AnimalApartar[]; fora: Record<string, number> } {
  const fora: Record<string, number> = {};
  const usar = animais.filter((a) => {
    const fase = faseDe(a);
    const motivo =
      f.sexo && a.sexo !== f.sexo
        ? a.sexo === 'F' ? 'fêmeas' : a.sexo === 'M' ? 'machos' : 'sem sexo'
        : f.adaptacao === 'adaptado' && fase !== 'fechado'
          ? fase === 'adaptacao' ? 'em adaptação' : 'lote sem fase informada'
          : f.adaptacao === 'adaptacao' && fase !== 'adaptacao'
            ? fase === 'fechado' ? 'já adaptados' : 'lote sem fase informada'
            : f.racasFora.includes(chaveDaRaca(a.raca))
              ? 'raça não marcada'
              : f.escores.length < 5 && (a.escore == null || !f.escores.includes(a.escore))
                ? a.escore == null ? 'sem escore' : 'escore não marcado'
                : null;
    if (motivo) fora[motivo] = (fora[motivo] ?? 0) + 1;
    return !motivo;
  });
  return { usar, fora };
}

/** V287: um lote só, o maior possível até o máximo; cabendo mais gente do que o máximo, fica com a turma mais parelha no peso. */
export function formarUmLote(animais: AnimalApartar[], r: Regras): Resultado {
  const semPar: SemPar[] = [];
  const turmas = new Map<string, AnimalApartar[]>();
  for (const a of animais) {
    const falta = !a.sexo ? 'sem sexo' : r.peso != null && a.peso == null ? 'sem peso' : null;
    if (falta) semPar.push({ animal: a, falta, perto: null });
    else turmas.set(chaveFixa(a, r), [...(turmas.get(chaveFixa(a, r)) ?? []), a]);
  }
  const maximo = Math.max(1, r.maximo);
  const largura = (l: AnimalApartar[]) => (l[l.length - 1].peso ?? 0) - (l[0].peso ?? 0);
  let melhor: AnimalApartar[] = [];
  let chave = '';
  for (const [k, l0] of [...turmas].sort(([a], [b]) => a.localeCompare(b))) {
    const l = [...l0].sort((a, b) => (a.peso ?? 0) - (b.peso ?? 0) || (a.meses ?? 0) - (b.meses ?? 0) || a.numero - b.numero);
    let j = melhorJanela(l, r);
    if (j.length > maximo) {
      let ini = 0;
      for (let i = 1; i + maximo <= j.length; i++) if (largura(j.slice(i, i + maximo)) < largura(j.slice(ini, ini + maximo))) ini = i;
      j = j.slice(ini, ini + maximo);
    }
    if (j.length && (j.length > melhor.length || (j.length === melhor.length && largura(j) < largura(melhor)))) [melhor, chave] = [j, k];
  }
  if (!melhor.length) return { grupos: [], semPar };
  const g = resumirGrupo('g1', melhor);
  const dentro = new Set(melhor.map((a) => a.id));
  const cheio = melhor.length >= maximo;
  for (const [k, l] of turmas)
    for (const a of l)
      if (!dentro.has(a.id)) semPar.push({ animal: a, falta: null, perto: k === chave ? { chave: 'g1', motivo: [estoura(a, g, r)?.motivo, cheio ? 'lote já cheio' : null].filter(Boolean).join(', ') } : null });
  return { grupos: [g], semPar };
}

export function formarLotes(animais: AnimalApartar[], r: Regras): Resultado {
  const semPar: SemPar[] = [];
  const turmas = new Map<string, AnimalApartar[]>();
  for (const a of animais) {
    const falta = !a.sexo ? 'sem sexo' : r.peso != null && a.peso == null ? 'sem peso' : null;
    if (falta) {
      semPar.push({ animal: a, falta, perto: null });
      continue;
    }
    const k = chaveFixa(a, r);
    turmas.set(k, [...(turmas.get(k) ?? []), a]);
  }
  const grupos: GrupoFormado[] = [];
  const chaveDe = new Map<string, string>(); // grupo → chave fixa
  let n = 0;
  const sobras: { a: AnimalApartar; k: string }[] = [];
  const maximo = Math.max(1, r.maximo);
  const minimo = Math.max(1, Math.min(r.minimo, maximo));
  for (const [k, l0] of [...turmas].sort(([a], [b]) => a.localeCompare(b))) {
    let l = [...l0].sort((a, b) => (a.peso ?? 0) - (b.peso ?? 0) || (a.meses ?? 0) - (b.meses ?? 0) || a.numero - b.numero);
    for (;;) {
      const j = melhorJanela(l, r);
      if (j.length < minimo || !j.length) break;
      let partes = Math.ceil(j.length / maximo);
      while (partes > 1 && Math.floor(j.length / partes) < minimo) partes--;
      const usar = partes * maximo < j.length ? j.slice(0, partes * maximo) : j; // sem espaço para o mínimo: o excesso tenta de novo
      let ini = 0;
      for (let p = 0; p < partes; p++) {
        const tam = Math.floor(usar.length / partes) + (p < usar.length % partes ? 1 : 0);
        const g = resumirGrupo(`g${++n}`, usar.slice(ini, ini + tam));
        ini += tam;
        grupos.push(g);
        chaveDe.set(g.chave, k);
      }
      const usados = new Set(usar.map((a) => a.id));
      l = l.filter((a) => !usados.has(a.id));
    }
    l.forEach((a) => sobras.push({ a, k }));
  }
  for (const { a, k } of sobras) {
    let perto: SemPar['perto'] = null;
    let menor = Infinity;
    for (const g of grupos) {
      if (chaveDe.get(g.chave) !== k) continue;
      const e = estoura(a, g, r);
      const cheio = g.animais.length >= maximo;
      const custo = (e?.custo ?? 0) + (cheio ? 0.5 : 0);
      if (custo < menor) {
        menor = custo;
        perto = { chave: g.chave, motivo: [e?.motivo, cheio ? 'lote já cheio' : null].filter(Boolean).join(', ') };
      }
    }
    semPar.push({ animal: a, falta: null, perto });
  }
  grupos.sort((a, b) => a.sexo.localeCompare(b.sexo) || (a.pesoMedio ?? 0) - (b.pesoMedio ?? 0));
  return { grupos, semPar };
}

/** Aproveita os lotes abertos: cada grupo fica no lote de onde vem a maior parte dele, para mexer no menor nº de animais. */
export function destinosComMenosTroca(grupos: GrupoFormado[], lotes: string[]): Record<string, string | null> {
  const pares: { g: string; l: string; n: number }[] = [];
  for (const g of grupos) for (const l of lotes) {
    const n = g.animais.filter((a) => a.lote === l).length;
    if (n) pares.push({ g: g.chave, l, n });
  }
  pares.sort((a, b) => b.n - a.n);
  const out: Record<string, string | null> = Object.fromEntries(grupos.map((g) => [g.chave, null]));
  const usados = new Set<string>();
  for (const p of pares) if (!out[p.g] && !usados.has(p.l)) {
    out[p.g] = p.l;
    usados.add(p.l);
  }
  return out;
}

/**
 * Pelo nº de currais: reparte TODOS os animais no nº de lotes pedido, o mais parelho possível (confinamento pequeno, gado variado).
 * Sexo não se mistura (nem dono, se pedido). As diferenças máximas das regras servem de régua: quanto menor a diferença aceita,
 * mais aquele item pesa na escolha. Quem fica fora delas aparece marcado na tela.
 */
export function formarPorCurrais(animais: AnimalApartar[], r: Regras, currais: number): Resultado | { erro: string } {
  const semPar: SemPar[] = [];
  const turmas = new Map<string, AnimalApartar[]>();
  for (const a of animais) {
    const falta = !a.sexo ? 'sem sexo' : r.peso != null && a.peso == null ? 'sem peso' : null;
    if (falta) semPar.push({ animal: a, falta, perto: null });
    else {
      const k = [r.misturarSexo ? '' : a.sexo, r.separarDono ? a.dono ?? 'proprio' : '', especie(a)].join('|');
      turmas.set(k, [...(turmas.get(k) ?? []), a]);
    }
  }
  const chaves = [...turmas.keys()].sort();
  if (!chaves.length) return { grupos: [], semPar };
  const total = chaves.reduce((s, k) => s + turmas.get(k)!.length, 0);
  if (currais < chaves.length) return { erro: `São precisos pelo menos ${chaves.length} currais para não misturar ${[r.misturarSexo ? null : 'machos com fêmeas', r.separarDono ? 'donos' : null, chaves.some((k) => k.endsWith('bufalo')) ? 'búfalos com bois' : null].filter(Boolean).join(', nem ')}.` };
  const minimoCurrais = chaves.reduce((s, k) => s + Math.ceil(turmas.get(k)!.length / Math.max(1, r.maximo)), 0);
  if (currais < minimoCurrais) return { erro: `${total} animais em ${currais} ${currais === 1 ? 'curral' : 'currais'} passam do máximo de ${r.maximo} por lote. São precisos ${minimoCurrais}, ou aumente o máximo.` };

  const media = (v: (number | null)[]) => {
    const n = v.filter((x): x is number => x != null);
    return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null;
  };
  const raca = (a: AnimalApartar) => (r.raca === 'igual' ? chaveDaRaca(a.raca) : r.raca === 'grupo' ? grupoRaca(a.raca) : '');
  type Centro = { peso: number | null; meses: number | null; escore: number | null; racas: Map<string, number>; n: number };
  const centro = (l: AnimalApartar[]): Centro => {
    const racas = new Map<string, number>();
    l.forEach((a) => racas.set(raca(a), (racas.get(raca(a)) ?? 0) + 1));
    return { peso: media(l.map((a) => a.peso)), meses: media(l.map((a) => a.meses)), escore: media(l.map((a) => a.escore)), racas, n: l.length };
  };
  const dist = (a: AnimalApartar, c: Centro) => {
    const q = (v: number | null, m: number | null, tol: number | null) => (v == null || m == null || tol == null ? 0 : ((v - m) / Math.max(tol, 0.5)) ** 2);
    return q(a.peso, c.peso, r.peso) + q(a.meses, c.meses, r.meses) + q(a.escore, c.escore, r.escore) + (r.raca === 'tanto' || !c.n ? 0 : 0.25 * (1 - (c.racas.get(raca(a)) ?? 0) / c.n));
  };
  const perda = (gs: AnimalApartar[][]) => gs.reduce((s, g) => { const c = centro(g); return s + g.reduce((t, a) => t + dist(a, c), 0); }, 0);

  function dividir(l: AnimalApartar[], k: number): AnimalApartar[][] {
    const n = Math.min(k, l.length);
    if (n <= 1) return [l];
    const teto = Math.max(r.maximo, Math.ceil(l.length / n));
    const ordens = [
      (a: AnimalApartar, b: AnimalApartar) => (a.peso ?? 0) - (b.peso ?? 0),
      (a: AnimalApartar, b: AnimalApartar) => (a.meses ?? 0) - (b.meses ?? 0) || (a.peso ?? 0) - (b.peso ?? 0),
      (a: AnimalApartar, b: AnimalApartar) => raca(a).localeCompare(raca(b)) || (a.peso ?? 0) - (b.peso ?? 0),
    ];
    let melhor: AnimalApartar[][] | null = null;
    let menor = Infinity;
    for (const ord of ordens) {
      const s = [...l].sort((a, b) => ord(a, b) || a.numero - b.numero);
      let gs: AnimalApartar[][] = Array.from({ length: n }, (_, i) => s.slice(Math.floor((i * s.length) / n), Math.floor(((i + 1) * s.length) / n)));
      for (let v = 0; v < 25; v++) {
        const cs = gs.map(centro);
        const pares = l.flatMap((a) => cs.map((c, i) => ({ a, i, d: dist(a, c) }))).sort((x, y) => x.d - y.d || x.a.numero - y.a.numero || x.i - y.i);
        const novo: AnimalApartar[][] = Array.from({ length: n }, () => []);
        const posto = new Set<string>();
        for (const x of pares) if (!posto.has(x.a.id) && novo[x.i].length < teto) {
          novo[x.i].push(x.a);
          posto.add(x.a.id);
        }
        // curral vazio: puxa o mais diferente do maior grupo
        for (const g of novo) if (!g.length) {
          const maior = novo.reduce((x, y) => (y.length > x.length ? y : x));
          const c = centro(maior);
          const longe = maior.reduce((x, y) => (dist(y, c) > dist(x, c) ? y : x));
          maior.splice(maior.indexOf(longe), 1);
          g.push(longe);
        }
        const igual = novo.every((g, i) => g.length === gs[i].length && g.every((a) => gs[i].includes(a)));
        gs = novo;
        const p = perda(gs);
        if (p < menor - 1e-9) {
          menor = p;
          melhor = gs;
        }
        if (igual) break;
      }
    }
    return melhor ?? [l];
  }

  // Reparte os currais: o mínimo de cada turma e os que sobram onde mais melhoram
  const qtd = new Map(chaves.map((k) => [k, Math.ceil(turmas.get(k)!.length / Math.max(1, r.maximo))]));
  const feito = new Map(chaves.map((k) => [k, dividir(turmas.get(k)!, qtd.get(k)!)]));
  for (let sobra = currais - minimoCurrais; sobra > 0; sobra--) {
    let alvo: string | null = null;
    let ganho = 1e-9;
    let gsAlvo: AnimalApartar[][] = [];
    for (const k of chaves) {
      if (qtd.get(k)! >= turmas.get(k)!.length) continue;
      const gs = dividir(turmas.get(k)!, qtd.get(k)! + 1);
      const g = perda(feito.get(k)!) - perda(gs);
      if (g > ganho) [alvo, ganho, gsAlvo] = [k, g, gs];
    }
    if (!alvo) break;
    qtd.set(alvo, qtd.get(alvo)! + 1);
    feito.set(alvo, gsAlvo);
  }
  let n = 0;
  const grupos = chaves.flatMap((k) => feito.get(k)!.filter((g) => g.length).map((g) => resumirGrupo(`g${++n}`, g)));
  grupos.sort((a, b) => a.sexo.localeCompare(b.sexo) || (a.pesoMedio ?? 0) - (b.pesoMedio ?? 0));
  return { grupos, semPar };
}

/** O que passa da diferença máxima num grupo, para marcar na tela ("peso 62 kg (máx. 40)"). */
export function foraDaRegra(g: GrupoFormado, r: Regras): string[] {
  const l: string[] = [];
  const ver = (f: Faixa, tol: number | null, nome: string, un: string) => f && tol != null && f.max - f.min > tol && l.push(`${nome}: diferença de ${Math.round(f.max - f.min)}${un} (aceita ${tol})`);
  ver(g.peso, r.peso, 'peso', ' kg');
  ver(g.meses, r.meses, 'idade', ' meses');
  ver(g.escore, r.escore, 'escore', '');
  return l;
}
