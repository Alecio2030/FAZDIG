/**
 * V216 · Acerto final da parceria de ENGORDA (pelo ganho de carcaça).
 * Conta pura (sem tela), usada no lançamento da saída e na consulta da parceria.
 *
 * Passo a passo (igual à planilha de cálculos do acerto):
 *  1. Peso líquido inicial  = peso bruto inicial − barriga (kg por animal × cabeças)
 *  2. Carcaça inicial       = peso líquido inicial × % de conversão (usual 50%)
 *  3. Ganho de carcaça      = carcaça final (frigorífico) − carcaça inicial
 *  4. O ganho se divide pelos % do lucro; o parceiro fica com a carcaça inicial (o capital dele) + a parte dele no ganho
 *  5. Valor do kg de carcaça = arroba ÷ 15; Total apurado = carcaça final × valor do kg
 *  6. Dieta e medicamentos dividem-se pelos % do custo; os impostos, pela divisão escolhida
 *  7. Resultado líquido de cada um = parte bruta − parte na dieta − parte nos impostos
 *  8. Acerto do dinheiro: quem recebeu a venda e quem pagou a dieta e os impostos → quem paga a quem
 *     (quem pagou é reembolsado da parte do outro)
 */

export const KG_ARROBA_CARCACA = 15;
export const CONVERSAO_PADRAO = 50;

export type Lado = 'fazenda' | 'parceiro';

export type EntradaAcerto = {
  cabecas: number;
  pesoBrutoInicial: number;
  barrigaKgCab: number;
  /** % de conversão do peso líquido em carcaça (usual 50) */
  percConversao: number;
  pesoBrutoFinal: number;
  pesoCarcaca: number;
  /** % do lucro (ganho de carcaça) que fica para a fazenda; o parceiro fica com o resto */
  percLucroFazenda: number;
  /** % do custo (dieta e medicamentos) que é da fazenda */
  percCustoFazenda: number;
  valorArroba: number;
  custoDieta: number;
  dietaPagaPor: Lado;
  temImposto: boolean;
  /** % sobre o total apurado; se 0, vale o valor digitado */
  impostoPerc: number;
  impostoValor: number;
  /** como dividir o imposto: pelo % do custo (como na planilha) ou sobre o resultado bruto de cada um */
  impostoDivisao: 'custo' | 'resultado';
  /** quem recebe o dinheiro da venda do gado */
  quemRecebeVenda: Lado;
  /** V220: quem pagou os impostos (o outro reembolsa a parte dele no acerto); sem informar = quem recebe a venda */
  impostoPagoPor?: Lado;
  /** dias entre a entrada e o acerto (opcional, para os índices) */
  dias?: number;
};

export type ResultadoAcerto = {
  // peso
  barrigaTotal: number;
  pesoLiquidoInicial: number;
  carcacaInicial: number;
  rendimentoCarcacaPerc: number | null; // carcaça ÷ peso bruto final
  ganhoKg: number;
  ganhoPerc: number | null;
  ganhoArrobas: number;
  ganhoKgCab: number | null;
  ganhoArrobasCab: number | null;
  arrobasCabMes: number | null;
  gmdCarcaca: number | null; // kg de carcaça por cabeça por dia
  // divisão do ganho (kg de carcaça)
  percLucroParceiro: number;
  ganhoFazendaKg: number;
  ganhoParceiroKg: number;
  capitalFinalParceiroKg: number;
  // dinheiro
  valorKg: number;
  totalApurado: number;
  percCustoParceiro: number;
  dietaFazenda: number;
  dietaParceiro: number;
  impostoTotal: number;
  impostoPercEfetivo: number | null;
  impostoFazenda: number;
  impostoParceiro: number;
  valorLiquido: number;
  // resultado de cada um
  brutoFazenda: number;
  brutoParceiro: number;
  resultadoFazenda: number;
  resultadoParceiro: number;
  capitalInicialParceiroValor: number;
  // acerto do dinheiro
  recebeuFazenda: number;
  recebeuParceiro: number;
  pagouFazenda: number;
  pagouParceiro: number;
  /** positivo: o parceiro paga à fazenda; negativo: a fazenda paga ao parceiro */
  saldoFazenda: number;
  receberFazenda: number;
  receberParceiro: number;
};

const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const div = (a: number, b: number) => (b ? a / b : null);

export function calcularAcerto(e: EntradaAcerto): ResultadoAcerto {
  const conv = (e.percConversao > 0 ? e.percConversao : CONVERSAO_PADRAO) / 100;
  const barrigaTotal = e.barrigaKgCab * e.cabecas;
  const pesoLiquidoInicial = e.pesoBrutoInicial - barrigaTotal;
  const carcacaInicial = pesoLiquidoInicial * conv;
  const ganhoKg = e.pesoCarcaca - carcacaInicial;

  const pLF = e.percLucroFazenda / 100;
  const ganhoFazendaKg = ganhoKg * pLF;
  const ganhoParceiroKg = ganhoKg - ganhoFazendaKg;
  const capitalFinalParceiroKg = carcacaInicial + ganhoParceiroKg;

  const valorKg = e.valorArroba / KG_ARROBA_CARCACA;
  const totalApurado = r2(e.pesoCarcaca * valorKg);
  const brutoFazenda = r2(ganhoFazendaKg * valorKg);
  const brutoParceiro = r2(totalApurado - brutoFazenda);

  const pCF = e.percCustoFazenda / 100;
  const dietaFazenda = r2(e.custoDieta * pCF);
  const dietaParceiro = r2(e.custoDieta - dietaFazenda);

  const impostoTotal = !e.temImposto ? 0 : e.impostoPerc > 0 ? r2((totalApurado * e.impostoPerc) / 100) : r2(e.impostoValor);
  const impostoFazenda =
    e.impostoDivisao === 'resultado' ? r2(totalApurado ? (impostoTotal * brutoFazenda) / totalApurado : 0) : r2(impostoTotal * pCF);
  const impostoParceiro = r2(impostoTotal - impostoFazenda);

  const valorLiquido = r2(totalApurado - e.custoDieta - impostoTotal);
  const resultadoFazenda = r2(brutoFazenda - dietaFazenda - impostoFazenda);
  const resultadoParceiro = r2(valorLiquido - resultadoFazenda);

  // dinheiro que já passou pela mão de cada um
  const fazRecebe = e.quemRecebeVenda === 'fazenda';
  const recebeuFazenda = fazRecebe ? totalApurado : 0;
  const recebeuParceiro = fazRecebe ? 0 : totalApurado;
  const impPor: Lado = e.impostoPagoPor ?? e.quemRecebeVenda;
  const pagouFazenda = r2((e.dietaPagaPor === 'fazenda' ? e.custoDieta : 0) + (impPor === 'fazenda' ? impostoTotal : 0));
  const pagouParceiro = r2((e.dietaPagaPor === 'parceiro' ? e.custoDieta : 0) + (impPor === 'parceiro' ? impostoTotal : 0));
  // a fazenda tem que terminar com o resultado dela: o que falta (ou sobra) é o acerto entre os dois
  const saldoFazenda = r2(resultadoFazenda - recebeuFazenda + pagouFazenda);

  const cab = e.cabecas > 0 ? e.cabecas : 0;
  const dias = e.dias && e.dias > 0 ? e.dias : 0;
  return {
    barrigaTotal: r2(barrigaTotal),
    pesoLiquidoInicial: r2(pesoLiquidoInicial),
    carcacaInicial: r2(carcacaInicial),
    rendimentoCarcacaPerc: e.pesoBrutoFinal > 0 ? r2((e.pesoCarcaca / e.pesoBrutoFinal) * 100) : null,
    ganhoKg: r2(ganhoKg),
    ganhoPerc: carcacaInicial > 0 ? r2((ganhoKg / carcacaInicial) * 100) : null,
    ganhoArrobas: r2(ganhoKg / KG_ARROBA_CARCACA),
    ganhoKgCab: cab ? r2(ganhoKg / cab) : null,
    ganhoArrobasCab: cab ? r2(ganhoKg / KG_ARROBA_CARCACA / cab) : null,
    arrobasCabMes: cab && dias ? r2((ganhoKg / KG_ARROBA_CARCACA / cab / dias) * 30) : null,
    gmdCarcaca: cab && dias ? r2(ganhoKg / cab / dias) : null,
    percLucroParceiro: r2(100 - e.percLucroFazenda),
    ganhoFazendaKg: r2(ganhoFazendaKg),
    ganhoParceiroKg: r2(ganhoParceiroKg),
    capitalFinalParceiroKg: r2(capitalFinalParceiroKg),
    valorKg,
    totalApurado,
    percCustoParceiro: r2(100 - e.percCustoFazenda),
    dietaFazenda,
    dietaParceiro,
    impostoTotal,
    impostoPercEfetivo: div(impostoTotal * 100, totalApurado),
    impostoFazenda,
    impostoParceiro,
    valorLiquido,
    brutoFazenda,
    brutoParceiro,
    resultadoFazenda,
    resultadoParceiro,
    capitalInicialParceiroValor: r2(carcacaInicial * valorKg),
    recebeuFazenda,
    recebeuParceiro,
    pagouFazenda,
    pagouParceiro,
    saldoFazenda,
    receberFazenda: saldoFazenda > 0 ? saldoFazenda : 0,
    receberParceiro: saldoFazenda < 0 ? -saldoFazenda : 0,
  };
}
