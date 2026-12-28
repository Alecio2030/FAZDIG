// Contas a pagar: apoio às telas de títulos (situação, prazo, encargos por atraso).
import { doBanco, hojeBanco } from './datas';
import { formatarMoeda } from './formatos';
import { diasEntre } from './reproducao';
import { comSigla } from './numeroCompra';

export const CAMPOS_TITULO =
  'id, numero, tipo, descricao, documento, valor, valor_pago, situacao, data_emissao, data_vencimento, vencimento_original, previsto, agendado_para, parcela, total_parcelas, intermediaria, compra_id, venda_id, colheita_id, fech_colheita_id, vale_colheita_id, cafe_secagem_id, cafe_pilagem_id, cafe_movimento_id, recorrencia_id, sanidade_id, trato_cobranca_id, competencia, abertura, fazenda_id, financiamento_id, pessoa_id, financiamento:financiamentos!lancamentos_financiamento_id_fkey ( tipo ), pessoa:pessoas ( nome, tipos ), conta:plano_contas!lancamentos_conta_contabil_id_fkey ( nome )';

export type Titulo = {
  id: string;
  numero: number;
  descricao: string | null;
  documento: string | null;
  valor: number | string;
  valor_pago: number | string | null;
  situacao: 'aberto' | 'parcial' | 'pago' | 'cancelado';
  data_emissao: string;
  data_vencimento: string;
  vencimento_original: string | null;
  previsto: boolean;
  /** operação anterior ao início do sistema: contrapartida no Patrimônio Líquido */
  abertura?: boolean;
  agendado_para: string | null;
  parcela: number;
  total_parcelas: number;
  /** V170: parcela intermediária (série própria: intermediária 2/5) */
  intermediaria?: boolean;
  compra_id: string | null;
  venda_id?: string | null;
  colheita_id?: string | null;
  fech_colheita_id?: string | null;
  vale_colheita_id?: string | null;
  cafe_secagem_id?: string | null;
  cafe_pilagem_id?: string | null;
  cafe_movimento_id?: string | null;
  recorrencia_id: string | null;
  /** V290: remédio aplicado em gado de parceiro */
  sanidade_id?: string | null;
  /** V291: trato do mês do gado de parceiro */
  trato_cobranca_id?: string | null;
  competencia: string | null;
  pessoa?: any;
  /** V232: para agrupar por fornecedor/cliente e por tipo (conta) */
  pessoa_id?: string | null;
  conta?: any;
  financiamento_id?: string | null;
  /** V317: o contrato é financiamento de banco ou empréstimo particular */
  financiamento?: any;
  /** unidade de origem: a fazenda ou, em branco, a Administração (sede) */
  fazenda_id?: string | null;
};

export const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
export const r2 = (x: number) => Math.round(x * 100) / 100;

/** V317: parcela de empréstimo particular (não é de banco). */
export const eEmprestimo = (t: { financiamento?: any }) => um(t.financiamento)?.tipo === 'emprestimo';
/** V298: dívida com banco: parcela de financiamento ou credor cadastrado como Banco. */
export const tituloDeBanco = (t: { financiamento_id?: string | null; financiamento?: any; pessoa?: any }) => (!!t.financiamento_id && !eEmprestimo(t)) || ((um(t.pessoa)?.tipos ?? []) as string[]).includes('banco');
export type FiltroBancos = 'com' | 'sem' | 'so';
export const filtrarBancos = <T extends { financiamento_id?: string | null; financiamento?: any; pessoa?: any }>(l: T[], f: FiltroBancos) => (f === 'com' ? l : l.filter((t) => tituloDeBanco(t) === (f === 'so')));

/** V315: a consulta com os títulos em aberto (abertos e pagos), sem eles (só os pagos) ou só eles. */
export type FiltroAbertos = 'com' | 'sem' | 'so';
export const filtrarAbertos = <T extends { situacao: string }>(l: T[], f: FiltroAbertos) =>
  l.filter((t) => t.situacao !== 'cancelado' && (f === 'com' || (t.situacao === 'pago') === (f === 'sem')));

/** O que falta pagar do título. */
export const saldoTitulo = (t: { valor: any; valor_pago: any }) => r2(Number(t.valor) - Number(t.valor_pago ?? 0));

export const ROTULO_SITUACAO: Record<string, string> = { aberto: 'Em aberto', parcial: 'Pago em parte', pago: 'Pago', cancelado: 'Cancelado' };
export const ROTULO_SITUACAO_RECEBER: Record<string, string> = { aberto: 'Em aberto', parcial: 'Recebido em parte', pago: 'Recebido', cancelado: 'Cancelado' };

export type TipoTitulo = 'pagar' | 'receber';
/** Palavras que mudam entre o contas a pagar e o contas a receber (as telas são as mesmas). */
export function textosTitulo(tipo: TipoTitulo) {
  const r = tipo === 'receber';
  return {
    receber: r,
    modulo: r ? 'Contas a receber' : 'Contas a pagar',
    abaBaixa: r ? 'Receber' : 'Pagar',
    pessoa: r ? 'Cliente / devedor' : 'Fornecedor / credor',
    tipoPessoa: r ? 'cliente' : 'fornecedor',
    pagamento: r ? 'recebimento' : 'pagamento',
    Pagamento: r ? 'Recebimento' : 'Pagamento',
    pagamentos: r ? 'recebimentos' : 'pagamentos',
    Pagamentos: r ? 'Recebimentos' : 'Pagamentos',
    pago: r ? 'recebido' : 'pago',
    Pago: r ? 'Recebido' : 'Pago',
    pagar: r ? 'receber' : 'pagar',
    situacao: r ? ROTULO_SITUACAO_RECEBER : ROTULO_SITUACAO,
  };
}
export const ROTULO_BAIXA: Record<string, string> = {
  pendente: 'Aguardando aprovação',
  confirmada: 'Aprovado',
  rejeitada: 'Rejeitado',
  estornada: 'Estornado',
};

/** Dias de atraso (positivo = vencido) em relação a uma data (padrão: hoje). */
export const diasAtraso = (vencimento: string, ate: string = hojeBanco()) => diasEntre(vencimento, ate);

/** "Vencido há 3 dias", "Vence hoje", "Vence em 5 dias" ou a situação, se já pago. */
export function textoPrazo(t: { situacao: string; data_vencimento: string; tipo?: string }): string {
  if (t.situacao === 'pago' || t.situacao === 'cancelado') return (t.tipo === 'receber' ? ROTULO_SITUACAO_RECEBER : ROTULO_SITUACAO)[t.situacao];
  const d = diasAtraso(t.data_vencimento);
  if (d > 0) return d === 1 ? 'Vencido ontem' : `Vencido há ${d} dias`;
  if (d === 0) return 'Vence hoje';
  return d === -1 ? 'Vence amanhã' : `Vence em ${-d} dias`;
}

/** V170: "parcela 7/36" ou "intermediária 2/5" (vazio se for parcela única). */
export function textoParcela(t: { parcela?: number | null; total_parcelas?: number | null; intermediaria?: boolean | null }): string {
  if (t.intermediaria) return `intermediária ${t.parcela ?? 1}/${t.total_parcelas ?? 1}`;
  return Number(t.total_parcelas) > 1 ? `parcela ${t.parcela}/${t.total_parcelas}` : '';
}

/** Linhas de detalhe de um título numa lista. */
export function linhasTitulo(t: Titulo): (string | null)[] {
  return [
    [um(t.pessoa)?.nome, t.documento ? `Doc. ${t.documento}` : null].filter(Boolean).join(' · ') || null,
    `${doBanco(t.data_vencimento)} · ${textoPrazo(t)}${textoParcela(t) ? ` · ${textoParcela(t)}` : ''}`,
    [
      t.abertura ? 'Saldo de abertura (Patrimônio Líquido)' : null,
      t.previsto ? 'Valor previsto (conta contínua)' : null,
      t.situacao === 'parcial' ? `Já ${(t as any).tipo === 'receber' ? 'recebido' : 'pago'} ${formatarMoeda(Number(t.valor_pago))}` : null,
      t.agendado_para ? `Agendado para ${doBanco(t.agendado_para)}` : null,
      t.compra_id ? 'De compra' : null,
      t.venda_id ? 'De venda' : null,
      t.fech_colheita_id ? 'Fechamento da colheita' : t.vale_colheita_id ? 'Vale da colheita' : t.colheita_id ? 'Da colheita' : null,
      t.cafe_secagem_id ? 'Da secagem' : t.cafe_pilagem_id ? 'Da pilagem' : t.cafe_movimento_id ? 'Armazenagem de café' : null,
    ]
      .filter(Boolean)
      .join(' · ') || null,
  ];
}

/**
 * Encargos por atraso sobre o valor que está sendo pago: multa (% uma vez) e juros (% ao mês, proporcional aos dias).
 * Sem atraso ou sem percentuais no título, dá zero.
 */
export function encargosAtraso(principal: number, vencimento: string, pagamento: string, multaPerc: number | null | undefined, jurosMesPerc: number | null | undefined) {
  const dias = Math.max(0, diasEntre(vencimento, pagamento));
  if (!dias || principal <= 0) return { dias, multa: 0, juros: 0 };
  return {
    dias,
    multa: r2((principal * Number(multaPerc ?? 0)) / 100),
    juros: r2((principal * Number(jurosMesPerc ?? 0) * dias) / 100 / 30),
  };
}

/** "2026-10" -> "10/2026" */
export const textoCompetencia = (c: string | null | undefined) => (c && /^\d{4}-\d{2}$/.test(c) ? `${c.slice(5)}/${c.slice(0, 4)}` : '');

/** Primeiro e último dia do mês de uma data aaaa-mm-dd. */
export function limitesMes(iso: string): { inicio: string; fim: string } {
  const [a, m] = iso.split('-').map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  const mm = String(m).padStart(2, '0');
  return { inicio: `${a}-${mm}-01`, fim: `${a}-${mm}-${String(ultimo).padStart(2, '0')}` };
}
/** Anda meses a partir de um dia 1º (aaaa-mm-01). */
export function somarMeses(iso: string, n: number): string {
  const [a, m] = iso.split('-').map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (iso: string) => `${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;

/** V232: de onde vem a dívida (a origem do título). */
export function origemTitulo(t: Titulo): string {
  if (t.compra_id) return 'Compra';
  if (t.venda_id) return 'Venda';
  if (t.financiamento_id) return eEmprestimo(t) ? 'Empréstimo' : 'Financiamento';
  if (t.fech_colheita_id || t.vale_colheita_id || t.colheita_id) return 'Colheita';
  if (t.cafe_secagem_id || t.cafe_pilagem_id || t.cafe_movimento_id) return 'Café';
  if (t.sanidade_id) return 'Sanidade';
  if (t.trato_cobranca_id) return 'Trato do gado';
  if (t.recorrencia_id) return 'Conta contínua';
  if (t.abertura) return 'Saldo de abertura';
  return 'Lançamento direto';
}

/**
 * V232: o título na lista com o fornecedor (ou cliente) primeiro e, abaixo, a origem da dívida:
 * nº, descrição e documento; depois o vencimento e as marcas.
 */
export function cabecalhoTitulo(t: Titulo): { titulo: string; linhas: (string | null)[] } {
  const l = linhasTitulo(t);
  const pessoa = um(t.pessoa)?.nome as string | undefined;
  return {
    titulo: pessoa ?? comSigla(t.descricao, { id: t.fazenda_id }) ?? 'Título',
    linhas: [[`Nº ${t.numero}`, pessoa ? comSigla(t.descricao, { id: t.fazenda_id }) : null, t.documento ? `Doc. ${t.documento}` : null].filter(Boolean).join(' · '), l[1], l[2]],
  };
}
