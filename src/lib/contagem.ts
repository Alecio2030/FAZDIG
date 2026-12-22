// V292 · Contagem de estoque (insumos e gado). Puro: contas e textos; o banco guarda e acerta (contagem_*).
import { formatarNumero, formatarQtd } from './formatos';
import { ROTULO_CATEGORIA_INSUMO } from './insumos';
import { nomeLote } from './rebanho';

export type ItemContagem = {
  id: string; insumo: string | null; nome: string | null; categoria: string | null; unidade: string | null;
  lote: string | null; lote_numero: number | null; lote_descricao: string | null; curral: string | null; sexo: 'M' | 'F' | null;
  contado: number | null; ajustado: boolean; saldo: number | null; custo: number | null;
};
export type Contagem = {
  id: string; fazenda_id: string; numero: number; tipo: 'insumos' | 'gado'; data: string; cega: boolean;
  situacao: 'contando' | 'comparando' | 'encerrada'; observacoes: string | null; ve_saldo: boolean; itens: ItemContagem[];
};
export const SITUACAO_CONTAGEM: Record<Contagem['situacao'], string> = { contando: 'Contando', comparando: 'Conferindo as diferenças', encerrada: 'Encerrada' };

export const nomeItem = (i: ItemContagem, sigla?: string | null) =>
  i.insumo ? i.nome ?? '' : `${i.lote ? nomeLote({ numero: i.lote_numero, descricao: i.lote_descricao }, sigla) : 'Sem lote'} · ${i.sexo === 'M' ? 'machos' : 'fêmeas'}`;
export const grupoItem = (i: ItemContagem) => (i.insumo ? ROTULO_CATEGORIA_INSUMO[i.categoria ?? ''] ?? i.categoria ?? 'Outros' : i.curral ?? (i.lote ? 'Sem curral ou manga' : 'Animais sem lote'));
export const qtdItem = (v: number | null, i: ItemContagem) => (v == null ? '' : i.insumo ? `${formatarQtd(v, 3)} ${i.unidade ?? ''}`.trim() : formatarNumero(v));

/** Contado menos o do sistema; nulo = não contado (ou saldo escondido). */
export function diferenca(i: ItemContagem): number | null {
  if (i.contado == null || i.saldo == null) return null;
  const d = Math.round((i.contado - i.saldo) * 1000) / 1000;
  return Math.abs(d) < 0.0005 ? 0 : d;
}

export function agruparItens(itens: ItemContagem[]): { grupo: string; itens: ItemContagem[] }[] {
  const m = new Map<string, ItemContagem[]>();
  for (const i of itens) m.set(grupoItem(i), [...(m.get(grupoItem(i)) ?? []), i]);
  return [...m.entries()].map(([grupo, l]) => ({ grupo, itens: l })).sort((a, b) => a.grupo.localeCompare(b.grupo, 'pt-BR', { numeric: true }));
}

export type ResumoContagem = { contados: number; naoContados: number; iguais: number; faltou: number; sobrou: number; valorFalta: number; valorSobra: number; semPreco: number; naoContadosComSaldo: number };
/** `so` = itens marcados para acertar (nulo = todos); `zerar` = o não contado vale zero. */
export function resumir(itens: ItemContagem[], so?: Set<string> | null, zerar = false): ResumoContagem {
  const r: ResumoContagem = { contados: 0, naoContados: 0, iguais: 0, faltou: 0, sobrou: 0, valorFalta: 0, valorSobra: 0, semPreco: 0, naoContadosComSaldo: 0 };
  for (const i of itens) {
    if (i.contado == null) {
      r.naoContados++;
      if (i.saldo) r.naoContadosComSaldo++;
    } else r.contados++;
    const d = diferenca(zerar && i.contado == null ? { ...i, contado: 0 } : i);
    if (d == null) continue;
    if (d === 0) {
      if (i.contado != null) r.iguais++;
      continue;
    }
    if (d < 0) r.faltou++;
    else r.sobrou++;
    if (so && !so.has(i.id)) continue;
    if (i.insumo && !i.custo) r.semPreco++;
    if (d < 0) r.valorFalta -= d * (i.custo ?? 0);
    else r.valorSobra += d * (i.custo ?? 0);
  }
  return r;
}

/** Linhas da folha para levar ao depósito ou ao curral. */
export function linhasFolha(c: Contagem, comSaldo: boolean, sigla?: string | null): (string | number | null)[][] {
  return agruparItens(c.itens).flatMap((g) =>
    g.itens.map((i) => [g.grupo, nomeItem(i, sigla), i.insumo ? i.unidade : 'cab.', ...(comSaldo ? [i.saldo == null ? '' : i.insumo ? formatarQtd(i.saldo, 3) : formatarNumero(i.saldo)] : []), i.contado == null ? '______________' : i.insumo ? formatarQtd(i.contado, 3) : formatarNumero(i.contado), '']),
  );
}
