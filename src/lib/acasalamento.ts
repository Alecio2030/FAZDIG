// V253 – Acasalamento pelas DEPs: pela matriz (procura touros do rebanho e sêmen em estoque) ou pelo touro/sêmen
// (procura as matrizes). A DEP esperada da cria é a média das DEPs do pai e da mãe; quem não tem DEP no
// programa entra como 0 (a média da base) e fica marcado. Parentesco próximo é avisado.
import { consulta, supabase } from './supabase';
import { caracteristicasDep, type Caracteristica } from './deps';
import { genealogias } from './reproducaoDados';
import { parentesco, LIMITE_CONSANGUINIDADE, type Genealogia } from './reproducao';
import { rotuloAnimal } from '../componentes/CampoAnimal';

export type Genitor = {
  /** 'a:<id>' animal do rebanho, 's:<id>' sêmen do estoque */
  chave: string;
  tipo: 'animal' | 'semen';
  id: string;
  nome: string;
  detalhe: string;
  programa: string | null;
  deps: Record<string, number>; // caracteristica_id -> DEP
  registro?: string | null;
  saldo?: number;
};

export type Sugestao = {
  outro: Genitor;
  cria: Record<string, number | null>;
  nota: number;
  semDep: boolean;
  parentesco: { perc: number; motivo: string } | null;
};

const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

async function depsDeAnimais(ids: string[]): Promise<Record<string, Record<string, number>>> {
  const r: Record<string, Record<string, number>> = {};
  for (let i = 0; i < ids.length; i += 300) {
    const d = await consulta<any[]>(supabase.from('animal_deps').select('animal_id, caracteristica_id, dep').in('animal_id', ids.slice(i, i + 300)));
    for (const x of d) if (x.dep != null) (r[x.animal_id] ??= {})[x.caracteristica_id] = Number(x.dep);
  }
  return r;
}

/** Animais ativos da fazenda de um sexo (machos: touros; fêmeas: matrizes a partir de ~14 meses). */
export async function animaisGenitores(fazendaId: string, sexo: 'M' | 'F'): Promise<Genitor[]> {
  const d = await consulta<any[]>(
    supabase
      .from('animais')
      .select('id, numero_interno, brinco, nome, registro, data_nascimento, categoria, dep_programa, raca:racas ( nome )')
      .eq('fazenda_id', fazendaId)
      .eq('situacao', 'ativo')
      .eq('sexo', sexo)
      .limit(5000),
  );
  const limite = new Date();
  limite.setMonth(limite.getMonth() - (sexo === 'F' ? 14 : 12));
  const lista = d.filter((x) => !x.data_nascimento || new Date(x.data_nascimento) <= limite);
  const deps = await depsDeAnimais(lista.map((x) => x.id));
  return lista.map((x) => ({
    chave: `a:${x.id}`,
    tipo: 'animal' as const,
    id: x.id,
    nome: rotuloAnimal(x),
    detalhe: [um(x.raca)?.nome, x.categoria, x.registro].filter(Boolean).join(' · '),
    programa: x.dep_programa ?? null,
    deps: deps[x.id] ?? {},
    registro: x.registro,
  }));
}

/** Sêmen do cadastro (com o saldo da fazenda). Só os que têm saldo, a não ser que peça todos. */
export async function semenEmEstoque(fazendaId: string, todos = false): Promise<Genitor[]> {
  const ins = await consulta<any[]>(supabase.from('insumos').select('id, nome, atributos, dep_programa').eq('categoria', 'semen').eq('ativo', true).order('nome'));
  if (!ins.length) return [];
  const movs = await consulta<any[]>(supabase.from('estoque_movimentos').select('insumo_id, tipo, quantidade').eq('fazenda_id', fazendaId).in('insumo_id', ins.map((x) => x.id)).limit(50000));
  const saldo: Record<string, number> = {};
  for (const m of movs) saldo[m.insumo_id] = (saldo[m.insumo_id] ?? 0) + (m.tipo === 'saida' ? -1 : 1) * Number(m.quantidade ?? 0);
  const deps: Record<string, Record<string, number>> = {};
  const dd = await consulta<any[]>(supabase.from('insumo_deps').select('insumo_id, caracteristica_id, dep').in('insumo_id', ins.map((x) => x.id)));
  for (const x of dd) if (x.dep != null) (deps[x.insumo_id] ??= {})[x.caracteristica_id] = Number(x.dep);
  return ins
    .map((x) => {
      const a = x.atributos ?? {};
      return {
        chave: `s:${x.id}`,
        tipo: 'semen' as const,
        id: x.id,
        nome: a.touro ? `${a.touro} (sêmen)` : x.nome,
        detalhe: [a.raca, a.tipo, a.central, a.registro].filter(Boolean).join(' · '),
        programa: x.dep_programa ?? null,
        deps: deps[x.id] ?? {},
        registro: a.registro ?? null,
        saldo: Math.round((saldo[x.id] ?? 0) * 100) / 100,
      };
    })
    .filter((x) => todos || (x.saldo ?? 0) > 0);
}

export { caracteristicasDep };

/**
 * Ordena os candidatos para um genitor fixo.
 * criterio: ids das características escolhidas (o índice do programa, ou as que quer melhorar).
 * Cada característica pesa igual, padronizada pelo desvio entre os candidatos; "menor é melhor" inverte o sinal.
 */
export function ordenar(fixo: Genitor, candidatos: Genitor[], criterio: Caracteristica[]): Omit<Sugestao, 'parentesco'>[] {
  const linhas = candidatos.map((c) => {
    const cria: Record<string, number | null> = {};
    let semDep = false;
    for (const k of criterio) {
      const a = fixo.deps[k.id];
      const b = c.deps[k.id];
      if (b == null) semDep = true;
      cria[k.id] = a == null && b == null ? null : ((a ?? 0) + (b ?? 0)) / 2;
    }
    return { outro: c, cria, semDep, nota: 0 };
  });
  for (const k of criterio) {
    const vals = linhas.map((l) => l.cria[k.id]).filter((v): v is number => v != null);
    if (!vals.length) continue;
    const media = vals.reduce((s, v) => s + v, 0) / vals.length;
    const dp = Math.sqrt(vals.reduce((s, v) => s + (v - media) ** 2, 0) / vals.length) || 1;
    for (const l of linhas) {
      const v = l.cria[k.id];
      if (v == null) continue;
      l.nota += ((k.menor_melhor ? -1 : 1) * (v - media)) / dp;
    }
  }
  return linhas.sort((x, y) => Number(x.semDep) - Number(y.semDep) || y.nota - x.nota);
}

/** Parentesco entre a fêmea e o macho (animal do rebanho ou touro do sêmen pelo registro). */
export async function conferirParentescos(femeas: string[], machos: Genitor[]): Promise<Record<string, { perc: number; motivo: string } | null>> {
  const ids = [...new Set([...femeas, ...machos.filter((m) => m.tipo === 'animal').map((m) => m.id)])];
  const g = await genealogias(ids).catch(() => ({} as Record<string, Genealogia>));
  const r: Record<string, { perc: number; motivo: string } | null> = {};
  for (const f of femeas) {
    for (const m of machos) {
      const gf = g[f];
      if (!gf) continue;
      const gm: Genealogia | undefined = m.tipo === 'animal' ? g[m.id] : ({ id: m.id, pai_id: null, mae_id: null, registro: m.registro ?? null } as Genealogia);
      r[`${f}|${m.chave}`] = gm ? parentesco(gf, gm) : null;
    }
  }
  return r;
}

export { LIMITE_CONSANGUINIDADE };

/** Texto da DEP com sinal, ex.: +12,4 / −0,8 */
export function textoDep(v: number | null | undefined): string {
  if (v == null) return '—';
  const t = Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 2 });
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${t}`;
}
