// V283: contas contábeis de grau 4 do lançamento, mostradas na seção "Classificação" das consultas
// (título, compra, venda e atividade). Só mostra: a conta continua sendo definida pelo sistema.
import { consulta, supabase } from './supabase';

export type Conta = { codigo: string; nome: string };
export type ContaValor = Conta & { valor: number };

const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/** "4.01.10.003 Energia Elétrica" */
export function textoConta(c: any): string | null {
  const x = um(c);
  return x ? `${x.codigo ?? ''} ${x.nome ?? ''}`.trim() || null : null;
}

/** Conta do título. Saldo de abertura: vale a natureza de origem (a conta gravada é a contrapartida no Patrimônio Líquido). */
export const contaDoTitulo = (t: any): Conta | null => (t?.abertura ? um(t.origem_conta) ?? um(um(t.compra)?.conta) ?? um(t.conta) : um(t?.conta));

/** Soma por conta, em ordem de código. */
export function somarContas(linhas: { conta: Conta | null; valor: number }[]): ContaValor[] {
  const m = new Map<string, ContaValor>();
  for (const { conta, valor } of linhas) {
    if (!conta?.codigo) continue;
    const g = m.get(conta.codigo) ?? { codigo: conta.codigo, nome: conta.nome, valor: 0 };
    g.valor = Math.round((g.valor + valor) * 100) / 100;
    m.set(conta.codigo, g);
  }
  return [...m.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
}

/** Conta do estoque pela categoria do produto. Espelha a regra de eventos_patrimonial (banco): mudou lá, mude aqui. */
export function codigoEstoque(categoria: string | null | undefined): string {
  const c = (categoria ?? '').toLowerCase();
  if (c === 'defensivo') return '1.01.03.001';
  if (['fertilizante', 'adubo', 'corretivo'].includes(c)) return '1.01.03.002';
  if (c === 'semente') return '1.01.03.003';
  if (['racao', 'sal_mineral', 'nucleo_mineral', 'sal', 'proteinado', 'suplemento', 'silagem', 'volumoso'].includes(c)) return '1.01.03.004';
  if (['medicamento', 'vacina', 'semen', 'embriao'].includes(c)) return '1.01.03.005';
  return '1.01.03.006';
}

export async function contasPorCodigo(codigos: string[]): Promise<Conta[]> {
  if (!codigos.length) return [];
  return consulta<Conta[]>(supabase.from('plano_contas').select('codigo, nome').in('codigo', [...new Set(codigos)]));
}

/** Contas de custo dos produtos consumidos numa atividade (já descontado o que voltou ao estoque). */
export async function contasDaAtividade(id: string): Promise<ContaValor[]> {
  const l = await consulta<{ conta_id: string | null; valor: number }[]>(
    supabase.from('v_consumos_classificados').select('conta_id, valor').eq('origem', 'atividade').eq('origem_id', id),
  );
  const ids = [...new Set(l.map((x) => x.conta_id).filter(Boolean))] as string[];
  if (!ids.length) return [];
  const cs = await consulta<(Conta & { id: string })[]>(supabase.from('plano_contas').select('id, codigo, nome').in('id', ids));
  return somarContas(l.map((x) => ({ conta: cs.find((c) => c.id === x.conta_id) ?? null, valor: Number(x.valor) })));
}
