import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { KG_ARROBA_CARCACA, type EntradaAcerto, type ResultadoAcerto } from '../lib/acertoEngorda';
import { formatarMoeda, formatarNumero } from '../lib/formatos';
import { cores, tam } from '../tema';

/**
 * V216 · Folha do acerto final da engorda, em passos numerados, cada linha com a conta feita.
 * Usada no lançamento (Parcerias › Saída) e na consulta da parceria.
 */

const kg = (x: number) => `${formatarNumero(x, 2)} kg`;
const arr = (x: number) => `${formatarNumero(x, 2)} @`;
const pc = (x: number) => `${formatarNumero(x, 2)}%`;
const v = (x: number) => formatarMoeda(x);
const pelo = (l: 'fazenda' | 'parceiro') => (l === 'fazenda' ? 'pela Fazenda' : 'pelo Parceiro');

/** V221: custoEstoque = custo da dieta pelo preço médio; receitaInsumos = diferença na parte do parceiro */
type Props = { e: EntradaAcerto; r: ResultadoAcerto; parceiro?: string | null; custoEstoque?: number | null; receitaInsumos?: number | null };

export default function FolhaAcerto({ e, r, parceiro, custoEstoque, receitaInsumos }: Props) {
  const nomePar = parceiro ? `Parceiro (${parceiro})` : 'Parceiro';
  const conferePeso = Math.abs(r.ganhoFazendaKg + r.capitalFinalParceiroKg - e.pesoCarcaca) < 0.05;
  const confereValor = Math.abs(r.resultadoFazenda + r.resultadoParceiro - r.valorLiquido) < 0.01;
  const quemPaga = r.saldoFazenda > 0 ? 'O PARCEIRO PAGA À FAZENDA' : r.saldoFazenda < 0 ? 'A FAZENDA PAGA AO PARCEIRO' : 'NINGUÉM PAGA NADA A NINGUÉM';

  return (
    <View style={{ gap: 12 }}>
      {/* ① PESO */}
      <Bloco n="1" titulo="Peso e ganho de carcaça">
        <L rotulo="Peso bruto inicial" valor={kg(e.pesoBrutoInicial)} />
        <L rotulo="(−) Desconto de barriga" conta={`${formatarNumero(e.cabecas)} cab. × ${kg(e.barrigaKgCab)}`} valor={kg(r.barrigaTotal)} />
        <L rotulo="= Peso líquido inicial" valor={kg(r.pesoLiquidoInicial)} forte />
        <L rotulo="Carcaça inicial estimada" conta={`${kg(r.pesoLiquidoInicial)} × ${pc(e.percConversao)}`} valor={kg(r.carcacaInicial)} extra={arr(r.carcacaInicial / KG_ARROBA_CARCACA)} />
        <Sep />
        <L rotulo="Peso bruto final" valor={kg(e.pesoBrutoFinal)} />
        <L rotulo="Carcaça final (frigorífico)" valor={kg(e.pesoCarcaca)} extra={arr(e.pesoCarcaca / KG_ARROBA_CARCACA)} />
        {r.rendimentoCarcacaPerc != null && (
          <L rotulo="Rendimento de carcaça" conta={`${kg(e.pesoCarcaca)} ÷ ${kg(e.pesoBrutoFinal)}`} valor={pc(r.rendimentoCarcacaPerc)} />
        )}
        <Sep />
        <L rotulo="GANHO DE CARCAÇA" conta={`${kg(e.pesoCarcaca)} − ${kg(r.carcacaInicial)}`} valor={kg(r.ganhoKg)} extra={arr(r.ganhoArrobas)} destaque />
        {r.ganhoPerc != null && <L rotulo="Ganho sobre a carcaça inicial" valor={pc(r.ganhoPerc)} />}
        {r.ganhoKgCab != null && <L rotulo="Ganho por cabeça" valor={kg(r.ganhoKgCab)} extra={r.ganhoArrobasCab != null ? arr(r.ganhoArrobasCab) : undefined} />}
        {r.arrobasCabMes != null && e.dias ? (
          <L rotulo={`Em ${formatarNumero(e.dias)} dias`} valor={`${formatarNumero(r.arrobasCabMes, 2)} @/cab./mês`} extra={r.gmdCarcaca != null ? `${formatarNumero(r.gmdCarcaca, 3)} kg carc./cab./dia` : undefined} />
        ) : null}
      </Bloco>

      {/* ② DIVISÃO EM KG */}
      <Bloco n="2" titulo="Divisão da carcaça (kg)">
        <Cab nomePar={nomePar} />
        <D rotulo="Capital inicial (carcaça inicial)" faz="—" par={kg(r.carcacaInicial)} />
        <D rotulo={`Ganho (${pc(e.percLucroFazenda)} | ${pc(r.percLucroParceiro)})`} faz={kg(r.ganhoFazendaKg)} par={kg(r.ganhoParceiroKg)} />
        <D rotulo="= Carcaça de cada um" faz={kg(r.ganhoFazendaKg)} par={kg(r.capitalFinalParceiroKg)} forte />
        <Confere ok={conferePeso} texto={`${kg(r.ganhoFazendaKg)} + ${kg(r.capitalFinalParceiroKg)} = ${kg(e.pesoCarcaca)} de carcaça`} />
      </Bloco>

      {/* ③ VALOR */}
      <Bloco n="3" titulo="Valor apurado">
        <L rotulo="Valor da arroba" valor={v(e.valorArroba)} />
        <L rotulo="Valor do kg de carcaça" conta={`${v(e.valorArroba)} ÷ ${KG_ARROBA_CARCACA}`} valor={v(r.valorKg)} />
        <L rotulo="TOTAL APURADO" conta={`${kg(e.pesoCarcaca)} × ${v(r.valorKg)}`} valor={v(r.totalApurado)} destaque />
        <L
          rotulo="(−) Dieta e medicamentos"
          conta={custoEstoque != null && Math.abs(custoEstoque - e.custoDieta) > 0.005 ? `pelo preço da dieta · custo do estoque ${v(custoEstoque)}` : undefined}
          valor={v(e.custoDieta)}
        />
        <L
          rotulo="(−) Impostos"
          conta={e.temImposto ? (e.impostoPerc > 0 ? `${pc(e.impostoPerc)} de ${v(r.totalApurado)}` : r.impostoPercEfetivo != null ? `${formatarNumero(r.impostoPercEfetivo, 2)}% do total` : undefined) : 'sem impostos'}
          valor={v(r.impostoTotal)}
        />
        <L rotulo="= Valor líquido da operação" valor={v(r.valorLiquido)} forte />
      </Bloco>

      {/* ④ RESULTADO DE CADA UM */}
      <Bloco n="4" titulo="Resultado de cada um">
        <Cab nomePar={nomePar} />
        <D rotulo="Resultado bruto (carcaça × kg)" faz={v(r.brutoFazenda)} par={v(r.brutoParceiro)} />
        <D rotulo={`(−) Dieta e medic. (${pc(e.percCustoFazenda)} | ${pc(r.percCustoParceiro)})`} faz={v(r.dietaFazenda)} par={v(r.dietaParceiro)} />
        <D
          rotulo={`(−) Impostos (${e.impostoDivisao === 'resultado' ? 'sobre o bruto de cada um' : 'pela divisão do custo'})`}
          faz={v(r.impostoFazenda)}
          par={v(r.impostoParceiro)}
        />
        <D rotulo="= RESULTADO LÍQUIDO" faz={v(r.resultadoFazenda)} par={v(r.resultadoParceiro)} forte />
        <Confere ok={confereValor} texto={`${v(r.resultadoFazenda)} + ${v(r.resultadoParceiro)} = ${v(r.valorLiquido)} (valor líquido da operação)`} />
        {!!receitaInsumos && receitaInsumos > 0 && (
          <Text style={estilos.nota}>
            Da parte do parceiro na dieta, {v(receitaInsumos)} é a diferença entre o preço cobrado e o custo do estoque: vai para a Receita de Venda de Materiais e Insumos
            (está dentro do que o parceiro paga à fazenda).
          </Text>
        )}
        <Text style={estilos.nota}>
          O parceiro entrou com {kg(r.carcacaInicial)} de carcaça, que valem hoje {v(r.capitalInicialParceiroValor)}; o ganho dele na parceria foi{' '}
          {v(r.resultadoParceiro - r.capitalInicialParceiroValor)}.
        </Text>
      </Bloco>

      {/* ⑤ ACERTO DO DINHEIRO */}
      <Bloco n="5" titulo="Acerto do dinheiro: quem paga a quem">
        <Text style={estilos.nota}>
          A venda do gado foi recebida {pelo(e.quemRecebeVenda)}; a dieta e os medicamentos foram pagos {pelo(e.dietaPagaPor)}
          {r.impostoTotal > 0 ? `; os impostos foram pagos ${pelo(e.impostoPagoPor ?? e.quemRecebeVenda)}` : ''}. Quem pagou é reembolsado da parte do outro.
        </Text>
        <Cab nomePar={nomePar} />
        <D rotulo="Resultado líquido (tem que ficar com)" faz={v(r.resultadoFazenda)} par={v(r.resultadoParceiro)} />
        <D rotulo="(−) Já recebeu da venda" faz={v(r.recebeuFazenda)} par={v(r.recebeuParceiro)} />
        <D rotulo="(+) Já pagou (dieta, medic., impostos)" faz={v(r.pagouFazenda)} par={v(r.pagouParceiro)} />
        <D rotulo="= Tem a receber (+) / a pagar (−)" faz={v(r.saldoFazenda)} par={v(-r.saldoFazenda)} forte />
        <View style={[estilos.final, r.saldoFazenda < 0 && { backgroundColor: cores.cafe }]}>
          <Text style={estilos.finalRot}>{quemPaga}</Text>
          {r.saldoFazenda !== 0 && <Text style={estilos.finalVal}>{v(Math.abs(r.saldoFazenda))}</Text>}
        </View>
      </Bloco>
    </View>
  );
}

function Bloco({ n, titulo, children }: { n: string; titulo: string; children: React.ReactNode }) {
  return (
    <View style={estilos.bloco}>
      <View style={estilos.blocoTopo}>
        <View style={estilos.bola}>
          <Text style={estilos.bolaTxt}>{n}</Text>
        </View>
        <Text style={estilos.blocoTitulo}>{titulo}</Text>
      </View>
      <View style={{ gap: 4 }}>{children}</View>
    </View>
  );
}

/** Linha simples: rótulo (com a conta embaixo, em letra miúda) e valor à direita. */
function L({ rotulo, valor, conta, extra, forte, destaque }: { rotulo: string; valor: string; conta?: string; extra?: string; forte?: boolean; destaque?: boolean }) {
  return (
    <View style={[estilos.l, destaque && estilos.lDestaque]}>
      <View style={{ flex: 1 }}>
        <Text style={[estilos.lRot, (forte || destaque) && estilos.lRotForte]}>{rotulo}</Text>
        {conta ? <Text style={estilos.conta}>{conta}</Text> : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[estilos.lVal, (forte || destaque) && estilos.lValForte]}>{valor}</Text>
        {extra ? <Text style={estilos.conta}>{extra}</Text> : null}
      </View>
    </View>
  );
}

/** Cabeçalho das duas colunas */
function Cab({ nomePar }: { nomePar: string }) {
  return (
    <View style={[estilos.d, { borderBottomWidth: 1, borderBottomColor: cores.borda, paddingBottom: 4 }]}>
      <Text style={[estilos.dRot, { fontWeight: '700' }]} />
      <Text style={[estilos.dCol, estilos.cabTxt]}>Fazenda</Text>
      <Text style={[estilos.dCol, estilos.cabTxt]} numberOfLines={2}>
        {nomePar}
      </Text>
    </View>
  );
}

/** Linha de duas colunas: Fazenda | Parceiro */
function D({ rotulo, faz, par, forte }: { rotulo: string; faz: string; par: string; forte?: boolean }) {
  return (
    <View style={[estilos.d, forte && estilos.dForte]}>
      <Text style={[estilos.dRot, forte && estilos.lRotForte]}>{rotulo}</Text>
      <Text style={[estilos.dCol, forte && estilos.lValForte]}>{faz}</Text>
      <Text style={[estilos.dCol, forte && estilos.lValForte]}>{par}</Text>
    </View>
  );
}

function Confere({ ok, texto }: { ok: boolean; texto: string }) {
  return <Text style={[estilos.confere, !ok && { color: cores.erro }]}>{ok ? '✔ Confere: ' : '✖ Não confere: '}{texto}</Text>;
}

function Sep() {
  return <View style={estilos.sep} />;
}

const estilos = StyleSheet.create({
  bloco: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  blocoTopo: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bola: { width: 26, height: 26, borderRadius: 13, backgroundColor: cores.primaria, alignItems: 'center', justifyContent: 'center' },
  bolaTxt: { color: '#FFFFFF', fontWeight: '800', fontSize: tam.pequeno },
  blocoTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  l: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 2 },
  lDestaque: { backgroundColor: cores.sucessoFundo, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 4 },
  lRot: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  lRotForte: { fontWeight: '700', color: cores.texto },
  lVal: { fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600', textAlign: 'right' },
  lValForte: { fontWeight: '800', color: cores.primariaEscura },
  conta: { fontSize: tam.pequeno - 2, color: cores.textoSuave, fontStyle: 'italic' },
  sep: { height: 1, backgroundColor: cores.borda, marginVertical: 2 },
  d: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 3 },
  dForte: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 6 },
  dRot: { flex: 1.4, fontSize: tam.pequeno, color: cores.textoSuave },
  dCol: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600', textAlign: 'right' },
  cabTxt: { fontSize: tam.pequeno, fontWeight: '800', color: cores.info },
  confere: { fontSize: tam.pequeno - 1, color: cores.sucesso, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  final: { backgroundColor: cores.primaria, borderRadius: tam.raio, padding: 12, alignItems: 'center', gap: 2, marginTop: 4 },
  finalRot: { color: '#FFFFFF', fontSize: tam.pequeno + 1, fontWeight: '800', textAlign: 'center' },
  finalVal: { color: '#FFFFFF', fontSize: tam.subtitulo + 3, fontWeight: '900' },
});
