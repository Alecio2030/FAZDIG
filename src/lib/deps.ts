// DEPs oficiais: programas de avaliação genética e leitura/gravação das DEPs do animal.
import { consulta, supabase, traduzirErro } from './supabase';

export const PROGRAMAS_DEP = [
  { valor: 'PMGZ', rotulo: 'PMGZ (ABCZ)' },
  { valor: 'ANCP', rotulo: 'ANCP' },
  { valor: 'Geneplus', rotulo: 'Geneplus (Embrapa)' },
];

/** Como cada programa classifica o animal: DECA (1 a 10) no PMGZ, TOP % nos outros. */
export const rotuloClasse = (programa: string | null) => (programa === 'PMGZ' ? 'DECA' : 'TOP %');

export type Caracteristica = { id: string; programa: string; sigla: string; nome: string; unidade: string | null; indice: boolean; menor_melhor?: boolean };
export type ValorDep = { dep: string; ac: string; classe: string };
export type ValoresDep = Record<string, ValorDep>;

export async function caracteristicasDep(programa: string): Promise<Caracteristica[]> {
  return consulta<Caracteristica[]>(
    supabase.from('dep_caracteristicas').select('*').eq('programa', programa).eq('ativo', true).order('ordem'),
  );
}

/** "-1,25" ou "−1.25" -> -1.25 (DEP pode ser negativa). Vazio ou inválido -> null. */
export function lerDep(texto: string): number | null {
  const t = texto.trim().replace('−', '-').replace(/\./g, ',').replace(',', '.').replace(/,/g, '');
  if (!t || t === '-') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const paraCampo = (v: number | string | null | undefined) => (v == null ? '' : String(Number(v)).replace('.', ','));

export async function lerDepsAnimal(animalId: string): Promise<ValoresDep> {
  const d = await consulta<any[]>(supabase.from('animal_deps').select('caracteristica_id, dep, acuracia, classe').eq('animal_id', animalId));
  return Object.fromEntries(d.map((x) => [x.caracteristica_id, { dep: paraCampo(x.dep), ac: paraCampo(x.acuracia), classe: paraCampo(x.classe) }]));
}

/** Grava as DEPs informadas (só as do programa escolhido; linha vazia não é gravada). */
/** V270: salvar sem mexer nas DEPs não pode contar como alteração (Senha Master). */
const chaveDeps = (l: any[]) =>
  l.map((x) => [x.caracteristica_id, ...[x.dep, x.acuracia, x.classe].map((v) => (v == null ? '' : Number(v)))].join('|')).sort().join(';');
async function depsIguais(tabela: string, chave: string, ids: string[], linhas: any[]): Promise<boolean> {
  const { data, error } = await supabase.from(tabela).select('*').in(chave, ids);
  if (error || !data) return false;
  return ids.every((id) => chaveDeps(data.filter((x: any) => x[chave] === id)) === chaveDeps(linhas.filter((x) => x[chave] === id)));
}

export async function gravarDepsAnimal(animalId: string, programa: string | null, valores: ValoresDep): Promise<string | null> {
  return gravarDeps('animal_deps', 'animal_id', [animalId], programa, valores);
}

async function gravarDeps(tabela: string, chave: string, ids: string[], programa: string | null, valores: ValoresDep): Promise<string | null> {
  if (!ids.length) return null;
  const doPrograma = new Set(programa ? (await caracteristicasDep(programa)).map((c) => c.id) : []);
  const base = Object.entries(valores)
    .filter(([id]) => doPrograma.has(id))
    .map(([id, v]) => ({ caracteristica_id: id, dep: lerDep(v.dep), acuracia: lerDep(v.ac), classe: lerDep(v.classe) }))
    .filter((l) => l.dep != null || l.acuracia != null || l.classe != null);
  const linhas = ids.flatMap((id) => base.map((l) => ({ ...l, [chave]: id })));
  if (await depsIguais(tabela, chave, ids, linhas)) return null;
  const { error: e1 } = await supabase.from(tabela).delete().in(chave, ids);
  if (e1) return traduzirErro(e1);
  if (!linhas.length) return null;
  const { error } = await supabase.from(tabela).insert(linhas);
  return error ? traduzirErro(error) : null;
}

/** Confere o que foi digitado; devolve o texto do erro ou null. */
export function validarDeps(valores: ValoresDep): string | null {
  for (const v of Object.values(valores)) {
    if (v.dep.trim() && lerDep(v.dep) == null) return 'há DEP com número inválido';
    const ac = v.ac.trim() ? lerDep(v.ac) : null;
    if (v.ac.trim() && (ac == null || ac < 0 || ac > 100)) return 'a acurácia (AC) vai de 0 a 100';
    if (v.classe.trim() && lerDep(v.classe) == null) return 'há DECA/TOP com número inválido';
  }
  return null;
}

// ---------- V253: DEPs do sêmen (insumo_deps) e do embrião (embriao_deps) ----------
type TabelaDeps = { tabela: 'insumo_deps' | 'embriao_deps'; chave: 'insumo_id' | 'embriao_id' };
export const DEPS_SEMEN: TabelaDeps = { tabela: 'insumo_deps', chave: 'insumo_id' };
export const DEPS_EMBRIAO: TabelaDeps = { tabela: 'embriao_deps', chave: 'embriao_id' };

export async function lerDepsDe(t: TabelaDeps, id: string): Promise<ValoresDep> {
  const d = await consulta<any[]>(supabase.from(t.tabela).select('caracteristica_id, dep, acuracia, classe').eq(t.chave, id));
  return Object.fromEntries(d.map((x) => [x.caracteristica_id, { dep: paraCampo(x.dep), ac: paraCampo(x.acuracia), classe: paraCampo(x.classe) }]));
}

/** Grava as DEPs de um ou mais registros (ex.: os embriões de uma coleta saem com as mesmas DEPs). */
export async function gravarDepsDe(t: TabelaDeps, ids: string[], programa: string | null, valores: ValoresDep): Promise<string | null> {
  return gravarDeps(t.tabela, t.chave, ids, programa, valores);
}

export const temDepPreenchida = (v: ValoresDep) => Object.values(v).some((x) => x.dep.trim() || x.ac.trim() || x.classe.trim());
