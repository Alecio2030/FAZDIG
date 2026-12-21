// V143: as 3 últimas compras de cada produto (Consulta do estoque), pela função do banco
// ultimas_compras_insumos, que respeita os acessos de quem consulta.
// V284: o que cada fornecedor vendeu saiu da consulta de pessoas (componentes/FornecedoresInsumos).
import { supabase } from './supabase';
import { doBanco } from './datas';
import { formatarMoeda, formatarQtd } from './formatos';
import { nomeUnidade as nomeUnidadeMedida } from './insumos';

export type CompraDoProduto = {
  insumo_id: string;
  compra_id: string;
  numero: number | null;
  data: string;
  fazenda_id: string | null;
  fornecedor: string;
  quantidade: number | null;
  unidade: string | null;
  conteudo_embalagem: number | null;
  valor_unitario: number | null;
  custo_unitario: number | null;
  prazo: string | null;
  situacao: string;
};

const agrupar = <T extends Record<string, any>>(l: T[], chave: keyof T) =>
  l.reduce<Record<string, T[]>>((m, x) => {
    const k = String(x[chave]);
    (m[k] = m[k] ?? []).push(x);
    return m;
  }, {});

/** insumo_id -> até 3 compras, da mais nova para a mais antiga. Se falhar, a consulta segue sem elas. */
export async function ultimasComprasDosProdutos(ids: string[]): Promise<Record<string, CompraDoProduto[]>> {
  if (!ids.length) return {};
  const { data, error } = await supabase.rpc('ultimas_compras_insumos', { p_insumos: ids, p_qtd: 3 });
  if (error || !data) return {};
  return agrupar(data as CompraDoProduto[], 'insumo_id');
}

/** "10 Sacos (25 kg)" */
export function textoQuantidade(qtd: number | null, unidade: string | null, conteudo?: number | null, medida?: string | null): string {
  if (qtd == null) return 'qtde. não informada';
  const u = nomeUnidadeMedida(unidade);
  const emb = conteudo ? ` (${formatarQtd(conteudo)}${medida ? ` ${medida}` : ''} cada)` : '';
  return `${formatarQtd(qtd)}${u ? ` ${u}` : ''}${emb}`;
}

/** "R$ 100,00 por Saco" e, se o custo (com frete, despesas e créditos) for diferente, "· custo R$ 104,50" */
export function textoPreco(valor: number | null, custo: number | null, unidade: string | null): string {
  if (valor == null) return 'preço a completar';
  const u = nomeUnidadeMedida(unidade);
  const base = `${formatarMoeda(Number(valor))}${u ? ` por ${u}` : ''}`;
  const v = Number(valor);
  const c = custo == null ? null : Number(custo);
  return c != null && v > 0 && Math.abs(c - v) / v > 0.005 ? `${base} · custo ${formatarMoeda(c)}` : base;
}

/** Uma linha de "últimas compras" do produto. */
export function linhaCompraDoProduto(c: CompraDoProduto, medida: string | null, unidadeDaCompra?: string): string {
  return [
    `• ${doBanco(c.data)}`,
    textoQuantidade(c.quantidade, c.unidade, c.conteudo_embalagem, medida),
    textoPreco(c.valor_unitario, c.custo_unitario, c.unidade),
    c.fornecedor,
    c.prazo ? `Prazo: ${c.prazo}` : c.situacao === 'a_completar' ? 'Prazo a completar' : 'Prazo não informado',
    unidadeDaCompra,
  ]
    .filter(Boolean)
    .join(' · ');
}
