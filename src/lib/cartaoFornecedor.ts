// V273: compra paga com cartão de crédito. O cartão é um fornecedor (Pessoas › "É cartão de crédito");
// a compra continua sendo de quem vendeu e o título do Contas a pagar fica no nome do cartão, a prazo,
// com o vencimento da fatura (calculado pelos dias de fechamento e vencimento, se informados).
import { consulta, supabase, traduzirErro } from './supabase';
import { doBanco, paraBanco } from './datas';
import type { ItemLista } from '../componentes/SeletorLista';

export type Cartao = { id: string; nome: string; final: string | null; fech: number | null; venc: number | null; ativo: boolean };

export async function listarCartoes(): Promise<Cartao[]> {
  const d = await consulta<any[]>(
    supabase.from('pessoas').select('id, nome, nome_fantasia, ativo, cartao_final, cartao_dia_fechamento, cartao_dia_vencimento').eq('cartao_credito', true).order('nome'),
  );
  return d.map((p) => ({ id: p.id, nome: p.nome, final: p.cartao_final, fech: p.cartao_dia_fechamento, venc: p.cartao_dia_vencimento, ativo: p.ativo !== false }));
}

export function detalheCartao(c: Cartao): string {
  const partes = [c.final ? `final ${c.final}` : null, c.fech ? `fecha dia ${c.fech}` : null, c.venc ? `vence dia ${c.venc}` : null].filter(Boolean);
  return partes.length ? partes.join(' · ') : 'Sem os dias da fatura: informe o vencimento (ou complete o cadastro em Pessoas)';
}

export const itensCartoes = (cs: Cartao[]): ItemLista[] => cs.map((c) => ({ id: c.id, titulo: c.nome, detalhe: detalheCartao(c), oculto: !c.ativo }));

const p2 = (n: number) => String(n).padStart(2, '0');
function diaNoMes(ano: number, mes0: number, dia: number) {
  const ult = new Date(Date.UTC(ano, mes0 + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes0, Math.min(dia, ult)));
}
const iso = (d: Date) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;

/**
 * Vencimento da fatura em que cai a compra (dd/mm/aaaa), mais `parcela` meses (parcelado no cartão).
 * Compra no dia do fechamento ou depois vai para a fatura seguinte. Sem os dias do cartão: '' (informar à mão).
 */
export function vencimentoFatura(dataCompraBR: string, c: Pick<Cartao, 'fech' | 'venc'> | null | undefined, parcela = 0): string {
  const b = paraBanco(dataCompraBR);
  if (!b || !c?.venc) return '';
  const [y, m, d] = b.split('-').map(Number);
  let ano = y;
  let mes0 = m - 1;
  if (c.fech) {
    // mês do fechamento desta compra
    if (d >= c.fech) mes0 += 1;
    // vencimento no mesmo mês do fechamento, ou no seguinte se o dia de vencer for antes (ou igual) ao de fechar
    if (c.venc <= c.fech) mes0 += 1;
  } else if (d >= c.venc) {
    mes0 += 1; // sem fechamento: o próximo vencimento depois da compra
  }
  mes0 += parcela;
  ano += Math.floor(mes0 / 12);
  mes0 = ((mes0 % 12) + 12) % 12;
  return doBanco(iso(diaNoMes(ano, mes0, c.venc)));
}

/** Próximos vencimentos, um por mês a partir do 1º (dd/mm/aaaa). */
export function vencimentosMensais(primeiroBR: string, qt: number): string[] {
  const b = paraBanco(primeiroBR);
  if (!b) return [];
  const [y, m, d] = b.split('-').map(Number);
  return Array.from({ length: qt }, (_, i) => doBanco(iso(diaNoMes(y + Math.floor((m - 1 + i) / 12), (m - 1 + i) % 12, d))));
}

/** Depois de gravar a compra: põe (ou tira) o cartão e passa os títulos para o nome dele. Devolve o erro, se houver. */
export async function aplicarCartaoCompra(compraId: string | null | undefined, cartaoId: string | null): Promise<string | null> {
  if (!compraId) return cartaoId ? 'A compra não foi encontrada para pôr no cartão.' : null;
  const { error } = await supabase.rpc('compra_no_cartao', { p_compra: compraId, p_cartao: cartaoId });
  return error ? traduzirErro(error) : null;
}
