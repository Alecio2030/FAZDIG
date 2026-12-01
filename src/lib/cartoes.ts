// V210 – Cartões de crédito: o título pago no cartão vai para o vencimento da fatura e é baixado quando a fatura é paga.
// Assim a despesa não conta duas vezes e o dinheiro só sai do banco no dia da fatura.

export type Cartao = {
  id: string;
  nome: string;
  bandeira: string | null;
  final: string | null;
  emissor: string | null;
  dia_fechamento: number;
  dia_vencimento: number;
  conta_bancaria_id: string | null;
  ativo: boolean;
};

export const BANDEIRAS = ['Visa', 'Mastercard', 'Elo', 'American Express', 'Hipercard', 'Cabal', 'Outra'].map((b) => ({ valor: b, rotulo: b }));

export const nomeCartao = (c: Pick<Cartao, 'nome' | 'bandeira' | 'final'> | null | undefined) =>
  c ? [c.nome, c.bandeira && !c.nome.toLowerCase().includes(c.bandeira.toLowerCase()) ? c.bandeira : null, c.final ? `final ${c.final}` : null].filter(Boolean).join(' · ') : '';

const iso = (a: number, m: number, d: number) => {
  const ult = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ult))).toISOString().slice(0, 10);
};

/** Vencimento da fatura em que cai uma compra feita no cartão nesta data (igual à função fatura_vencimento do banco). */
export function vencimentoFatura(c: Pick<Cartao, 'dia_fechamento' | 'dia_vencimento'>, dataIso: string): string {
  let a = Number(dataIso.slice(0, 4));
  let m = Number(dataIso.slice(5, 7)) - 1;
  // comprou no dia do fechamento ou depois: vai para a fatura do mês seguinte
  if (dataIso >= iso(a, m, c.dia_fechamento)) {
    m += 1;
    if (m > 11) { m = 0; a += 1; }
  }
  // vence no mês do fechamento se o dia do vencimento for depois dele; senão no mês seguinte
  if (c.dia_vencimento <= c.dia_fechamento) {
    m += 1;
    if (m > 11) { m = 0; a += 1; }
  }
  return iso(a, m, c.dia_vencimento);
}
