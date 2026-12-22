// V291 · O que faltar no estoque da fazenda sai sozinho de outra (o banco faz a baixa: gatilho trg_estoque_suprir).
import { consulta, supabase } from './supabase';

export type EstoqueOutras = Record<string, { saldo: number; onde: string }>;

/** Saldo de cada produto nas outras fazendas. Sem resposta, a tela segue só com o da fazenda. */
export async function lerEstoqueOutras(fazendaId: string, insumos: string[]): Promise<EstoqueOutras> {
  if (!insumos.length) return {};
  try {
    const d = await consulta<any[]>(supabase.rpc('estoque_outras', { p_fazenda: fazendaId, p_insumos: insumos }));
    return Object.fromEntries((d ?? []).map((x) => [x.insumo, { saldo: Number(x.saldo), onde: x.onde }]));
  } catch {
    return {};
  }
}
