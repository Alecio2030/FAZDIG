import React, { forwardRef, useImperativeHandle, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from './Campo';
import CampoMoeda from './CampoMoeda';
import CampoData from './CampoData';
import Botao from './Botao';
import Escolha from './Escolha';
import Secao from './Secao';
import FolhaAcerto from './FolhaAcerto';
import type { AcertoParceriaRef, Parceria } from './ParceriaMov';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { calcularAcerto, CONVERSAO_PADRAO, type EntradaAcerto, type Lado } from '../lib/acertoEngorda';
import { cores, tam } from '../tema';

const n = (t: string) => lerNumero(t) ?? 0;
const r2 = (x: number) => Math.round(x * 100) / 100;

type Props = { parceria: Parceria; cabecas: number; pesoBruto: number; data: string; /** V265: animais escolhidos pelo brinco (o custo é só o deles) */ animais?: string[] };

/** Dias corridos entre duas datas ISO (aaaa-mm-dd). */
function diasEntre(de: string, ate: string | null): number {
  if (!de || !ate) return 0;
  const d = (Date.parse(ate + 'T12:00:00') - Date.parse(de + 'T12:00:00')) / 86400000;
  return d > 0 ? Math.round(d) : 0;
}

/**
 * V221: dieta e medicamentos dos lotes da parceria no período: o cobrado (preço da dieta: médio do estoque
 * ou o informado na dieta) e o custo do estoque (sempre pelo preço médio).
 */
async function custoDietaMedicamentos(parceriaId: string, de: string, ate: string, animais: string[]): Promise<{ cobrado: number; custo: number; dietaCobrada: number; dietaCusto: number; cabecas: number }> {
  const { data, error } = await supabase.rpc('custo_parceria_animais', { p_parceria: parceriaId, p_de: de, p_ate: ate, p_animais: animais });
  if (error) throw error;
  const x = (data ?? {}) as any;
  return { cobrado: Number(x.cobrado ?? 0), custo: Number(x.custo ?? 0), dietaCobrada: Number(x.dieta_cobrada ?? 0), dietaCusto: Number(x.dieta_custo ?? 0), cabecas: Number(x.cabecas ?? 0) };
}

/**
 * V216 · Acerto final da parceria de ENGORDA, pela planilha de cálculos do acerto:
 * em cima só o que se informa; embaixo a folha do acerto em 5 passos, com a conta de cada linha,
 * a conferência dos totais e, no fim, quem paga a quem.
 */
export const AcertoEngorda = forwardRef<AcertoParceriaRef, Props>(function AcertoEngorda({ parceria: r, cabecas, pesoBruto, data, animais }, ref) {
  const pesoEntProp = r.peso_entrada_kg && r.cabecas_entrada ? r2((Number(r.peso_entrada_kg) / r.cabecas_entrada) * cabecas) : 0;
  const [pesoIni, setPesoIni] = useState('');
  const [barriga, setBarriga] = useState('');
  const [conversao, setConversao] = useState(numeroParaCampo(CONVERSAO_PADRAO));
  const [carcaca, setCarcaca] = useState('');
  const [arroba, setArroba] = useState('');
  const [lucroFaz, setLucroFaz] = useState(r.perc_fazenda != null ? numeroParaCampo(r.perc_fazenda) : '');
  const [lucroPar, setLucroPar] = useState(r.perc_parceiro != null ? numeroParaCampo(r.perc_parceiro) : '');
  const [custoFaz, setCustoFaz] = useState(r.perc_dieta_fazenda != null ? numeroParaCampo(r.perc_dieta_fazenda) : '');
  const [custoPar, setCustoPar] = useState(r.perc_dieta_parceiro != null ? numeroParaCampo(r.perc_dieta_parceiro) : '');
  const [dieta, setDieta] = useState('');
  // V217: quem vai pagando os custos e o imposto vêm das condições da entrada (pode mudar aqui)
  const [pagaPor, setPagaPor] = useState<string[]>([r.custos_pagos_por === 'parceiro' ? 'parceiro' : 'fazenda']);
  const [temImp, setTemImp] = useState<string[]>([r.tem_imposto || Number(r.imposto_perc ?? 0) > 0 ? 'sim' : 'nao']);
  const [impPerc, setImpPerc] = useState(Number(r.imposto_perc ?? 0) > 0 ? numeroParaCampo(r.imposto_perc) : '');
  const [impValor, setImpValor] = useState('');
  const [impDiv, setImpDiv] = useState<string[]>(['custo']);
  const [quem, setQuem] = useState<string[]>(['parceiro']);
  const [impPor, setImpPor] = useState<string[]>([]); // V220: quem pagou os impostos (vazio = quem recebe a venda)
  const [invest, setInvest] = useState('');
  const [venc, setVenc] = useState('');
  const [buscando, setBuscando] = useState(false);
  // V221: custo do estoque (preço médio) do que foi buscado; a diferença para o cobrado é venda de insumos
  const [custoEstoque, setCustoEstoque] = useState<{ cobrado: number; custo: number } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const ateIso = paraBanco(data);
  const e: EntradaAcerto = {
    cabecas,
    pesoBrutoInicial: pesoIni.trim() ? n(pesoIni) : pesoEntProp,
    barrigaKgCab: n(barriga),
    percConversao: n(conversao) || CONVERSAO_PADRAO,
    pesoBrutoFinal: pesoBruto,
    pesoCarcaca: n(carcaca),
    percLucroFazenda: n(lucroFaz),
    percCustoFazenda: custoFaz.trim() ? n(custoFaz) : 0,
    valorArroba: n(arroba),
    custoDieta: n(dieta),
    dietaPagaPor: pagaPor[0] as Lado,
    temImposto: temImp[0] === 'sim',
    impostoPerc: n(impPerc),
    impostoValor: n(impValor),
    impostoDivisao: impDiv[0] as 'custo' | 'resultado',
    quemRecebeVenda: quem[0] as Lado,
    impostoPagoPor: (impPor[0] ?? quem[0]) as Lado,
    dias: diasEntre(r.data_entrada, ateIso),
  };
  const res = calcularAcerto(e);
  // V221: diferença entre o preço cobrado e o custo do estoque, na parte do parceiro (só se o valor buscado não foi mudado)
  const custoEst = custoEstoque && Math.abs(custoEstoque.cobrado - e.custoDieta) < 0.005 ? custoEstoque.custo : null;
  const receitaInsumos =
    custoEst != null && e.dietaPagaPor === 'fazenda' && e.custoDieta > custoEst ? r2(((e.custoDieta - custoEst) * res.percCustoParceiro) / 100) : 0;
  const pronto = e.pesoBrutoInicial > 0 && e.pesoCarcaca > 0 && e.valorArroba > 0 && cabecas > 0;

  /** Digitando um %, o outro completa 100%. */
  function percs(t: string, set1: (v: string) => void, set2: (v: string) => void) {
    const v = t.replace(/[^\d,]/g, '').slice(0, 6);
    set1(v);
    const x = lerNumero(v);
    set2(x != null && x >= 0 && x <= 100 ? numeroParaCampo(r2(100 - x)) : '');
  }

  async function buscarDieta() {
    setAviso(null);
    if (!ateIso) return setAviso('Informe a data do acerto.');
    setBuscando(true);
    try {
      const v = await custoDietaMedicamentos(r.id, r.data_entrada, ateIso, animais ?? []);
      // V265: saída de parte por quantidade (sem dizer quais): a parte proporcional
      const parte = !animais?.length && v.cabecas > cabecas && cabecas > 0 ? cabecas / v.cabecas : 1;
      if (parte < 1) {
        v.cobrado = r2(v.cobrado * parte);
        v.custo = r2(v.custo * parte);
      }
      setDieta(numeroParaCampo(v.cobrado));
      setCustoEstoque({ cobrado: v.cobrado, custo: v.custo });
      setAviso(
        v.cobrado > 0
          ? `Trato e sanidade ${animais?.length ? `dos ${animais.length} animais escolhidos` : parte < 1 ? `proporcional a ${cabecas} de ${v.cabecas} cabeças (escolhendo pelo brinco, sai o custo exato)` : 'dos animais da parceria'}, em todos os lotes por onde passaram, de ${doBanco(r.data_entrada)} a ${doBanco(ateIso)}${
              Math.abs(v.cobrado - v.custo) > 0.005 ? `: pelo preço da dieta ${formatarMoeda(v.cobrado)} (custo do estoque ${formatarMoeda(v.custo)})` : ''
            }. Remédio já cobrado do parceiro na Sanidade não entra de novo. Pode corrigir.`
          : 'Nada encontrado no trato nem na sanidade dos animais da parceria. Digite o custo.',
      );
    } catch (err) {
      setAviso(traduzirErro(err));
    } finally {
      setBuscando(false);
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      obter() {
        if (cabecas < 1) return { erro: 'Acerto final: informe as cabeças que saem.' };
        if (e.pesoBrutoFinal <= 0) return { erro: 'Acerto final: informe o "Peso total de saída (kg)" (peso bruto total final).' };
        if (e.pesoBrutoInicial <= 0) return { erro: 'Acerto final: informe o peso bruto total inicial.' };
        if (e.pesoCarcaca <= 0) return { erro: 'Acerto final: informe o peso total de carcaça.' };
        if (e.percConversao <= 0 || e.percConversao > 100) return { erro: 'Acerto final: o % de conversão bruto × carcaça precisa ficar entre 1 e 100.' };
        if (Math.abs(n(lucroFaz) + n(lucroPar) - 100) > 0.001) return { erro: 'Acerto final: a divisão do lucro (fazenda e parceiro) precisa somar 100%.' };
        if (e.valorArroba <= 0) return { erro: 'Acerto final: informe o valor da arroba.' };
        if (e.custoDieta > 0 && Math.abs(n(custoFaz) + n(custoPar) - 100) > 0.001) return { erro: 'Acerto final: a divisão do custo (fazenda e parceiro) precisa somar 100%.' };
        if (e.temImposto && e.impostoPerc <= 0 && e.impostoValor <= 0) return { erro: 'Acerto final: informe o % ou o valor dos impostos (ou marque "Não tem").' };
        if (venc.trim() && !dataValida(venc)) return { erro: 'Acerto final: vencimento inválido.' };
        return {
          acerto: {
            tipo_acerto: 'final',
            versao_calculo: 2,
            peso_bruto_inicial: e.pesoBrutoInicial,
            barriga_kg_cab: e.barrigaKgCab,
            barriga_total: res.barrigaTotal,
            perc_conversao: e.percConversao,
            peso_liquido_inicial: res.pesoLiquidoInicial,
            carcaca_inicial: res.carcacaInicial,
            peso_bruto_final: e.pesoBrutoFinal,
            peso_carcaca: e.pesoCarcaca,
            rendimento_carcaca: res.ganhoKg, // no banco, o ganho de carcaça (kg) continua com este nome
            perc_fazenda: e.percLucroFazenda,
            perc_parceiro: res.percLucroParceiro,
            rendimento_fazenda: res.ganhoFazendaKg,
            rendimento_parceiro: res.ganhoParceiroKg,
            capital_final_parceiro: res.capitalFinalParceiroKg,
            valor_arroba: e.valorArroba,
            valor_kg_carcaca: r2(res.valorKg),
            total_apurado: res.totalApurado,
            custo_dieta: e.custoDieta,
            perc_dieta_fazenda: e.percCustoFazenda,
            perc_dieta_parceiro: res.percCustoParceiro,
            dieta_fazenda: res.dietaFazenda,
            dieta_parceiro: res.dietaParceiro,
            dieta_paga_por: e.dietaPagaPor,
            tem_imposto: e.temImposto,
            imposto_perc: e.temImposto && e.impostoPerc > 0 ? e.impostoPerc : '',
            imposto_total: res.impostoTotal,
            imposto_divisao: e.impostoDivisao,
            imposto_fazenda: res.impostoFazenda,
            imposto_parceiro: res.impostoParceiro,
            valor_liquido: res.valorLiquido,
            resultado_fazenda: res.resultadoFazenda,
            resultado_parceiro: res.resultadoParceiro,
            investimento_parceiro: invest.trim() ? n(invest) : '',
            receber_fazenda: res.receberFazenda,
            receber_parceiro: res.receberParceiro,
            quem_recebe_venda: e.quemRecebeVenda,
            receita_insumos: receitaInsumos,
            dieta_custo_estoque: custoEst ?? '',
            imposto_pago_por: e.temImposto ? e.impostoPagoPor : '',
            dias: e.dias || '',
            vencimento: paraBanco(venc) ?? '',
          },
        };
      },
    }),
    [cabecas, JSON.stringify(e), lucroPar, custoPar, invest, venc, res.saldoFazenda, receitaInsumos, custoEst],
  );

  const ladoOpcoes = [
    { valor: 'fazenda', rotulo: 'Fazenda' },
    { valor: 'parceiro', rotulo: 'Parceiro' },
  ];

  return (
    <>
      <Secao titulo={`Acerto final · parceria nº ${r.numero} (Engorda)`} />
      <Text style={estilos.nota}>
        {r.pessoa?.nome ? `Parceiro: ${r.pessoa.nome} · ` : ''}Entrada em {doBanco(r.data_entrada)}
        {r.data_prevista ? ` · acerto previsto ${doBanco(r.data_prevista)}` : ''} · {formatarNumero(r.cab_abertas ?? r.cabecas_entrada)} cab. em aberto
        {e.dias ? ` · ${formatarNumero(e.dias)} dias na parceria` : ''}
      </Text>

      {/* ---------- O QUE SE INFORMA ---------- */}
      <View style={estilos.caixa}>
        <Text style={estilos.caixaTitulo}>Informe os dados do acerto</Text>

        <Text style={estilos.subtitulo}>Pesos ({formatarNumero(cabecas)} cab. · peso bruto final {formatarNumero(pesoBruto, 2)} kg, informado na saída)</Text>
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo
              rotulo="Peso bruto total inicial (kg)"
              value={pesoIni}
              onChangeText={setPesoIni}
              keyboardType="decimal-pad"
              placeholder={pesoEntProp ? numeroParaCampo(pesoEntProp) : 'kg'}
              ajuda={pesoEntProp ? 'Em branco = o da entrada' : undefined}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Barriga (kg por animal)" value={barriga} onChangeText={setBarriga} keyboardType="decimal-pad" placeholder="0" />
          </View>
        </View>
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="% conversão líquido → carcaça" value={conversao} onChangeText={(t) => setConversao(t.replace(/[^\d,]/g, '').slice(0, 6))} keyboardType="decimal-pad" ajuda="Usual: 50%" />
          </View>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Peso total de carcaça (kg) *" value={carcaca} onChangeText={setCarcaca} keyboardType="decimal-pad" ajuda="Do romaneio do frigorífico" />
          </View>
        </View>

        <Text style={estilos.subtitulo}>Divisão do lucro (ganho de carcaça)</Text>
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="% Fazenda" value={lucroFaz} onChangeText={(t) => percs(t, setLucroFaz, setLucroPar)} keyboardType="decimal-pad" />
          </View>
          <View style={{ flex: 1 }}>
            <Campo rotulo="% Parceiro" value={lucroPar} onChangeText={(t) => percs(t, setLucroPar, setLucroFaz)} keyboardType="decimal-pad" />
          </View>
        </View>

        <Text style={estilos.subtitulo}>Custo de produção (dieta e medicamentos)</Text>
        <View style={[estilos.linha, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 1 }}>
            <CampoMoeda rotulo="Custo total" valor={dieta} aoMudar={setDieta} />
          </View>
          <View style={{ width: 140 }}>
            <Botao titulo="Buscar" tipo="secundario" onPress={buscarDieta} carregando={buscando} />
          </View>
        </View>
        {aviso && <Text style={estilos.nota}>{aviso}</Text>}
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="% Fazenda" value={custoFaz} onChangeText={(t) => percs(t, setCustoFaz, setCustoPar)} keyboardType="decimal-pad" />
          </View>
          <View style={{ flex: 1 }}>
            <Campo rotulo="% Parceiro" value={custoPar} onChangeText={(t) => percs(t, setCustoPar, setCustoFaz)} keyboardType="decimal-pad" />
          </View>
        </View>
        <Escolha rotulo="Quem foi pagando a dieta e os medicamentos" opcoes={ladoOpcoes} valor={pagaPor} aoMudar={(v) => v[0] && setPagaPor(v)} />
        <Text style={estilos.nota}>{pagaPor[0] === 'fazenda' ? 'O Parceiro' : 'A Fazenda'} reembolsa a parte d{pagaPor[0] === 'fazenda' ? 'ele' : 'ela'} no acerto.</Text>

        <Text style={estilos.subtitulo}>Venda do gado</Text>
        <CampoMoeda rotulo="Valor da arroba *" valor={arroba} aoMudar={setArroba} />
        <Escolha rotulo="Quem recebe o dinheiro da venda" opcoes={ladoOpcoes} valor={quem} aoMudar={(v) => v[0] && setQuem(v)} />

        <Escolha
          rotulo="Vai haver impostos?"
          opcoes={[
            { valor: 'nao', rotulo: 'Não tem' },
            { valor: 'sim', rotulo: 'Sim' },
          ]}
          valor={temImp}
          aoMudar={(v) => v[0] && setTemImp(v)}
        />
        {temImp[0] === 'sim' && (
          <>
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Campo
                  rotulo="Imposto (%) sobre o valor total apurado"
                  value={impPerc}
                  onChangeText={(t) => {
                    setImpPerc(t.replace(/[^\d,]/g, '').slice(0, 6));
                    setImpValor('');
                  }}
                  keyboardType="decimal-pad"
                  placeholder="Ex.: 1,5"
                />
              </View>
              <View style={{ flex: 1 }}>
                <CampoMoeda
                  rotulo="ou o valor"
                  valor={impValor}
                  aoMudar={(v) => {
                    setImpValor(v);
                    setImpPerc('');
                  }}
                  placeholder={e.impostoPerc > 0 && res.totalApurado > 0 ? numeroParaCampo(res.impostoTotal) : '0,00'}
                />
              </View>
            </View>
            <Escolha
              rotulo="Como dividir os impostos"
              opcoes={[
                { valor: 'custo', rotulo: 'Pela divisão do custo' },
                { valor: 'resultado', rotulo: 'Sobre o bruto de cada um' },
              ]}
              valor={impDiv}
              aoMudar={(v) => v[0] && setImpDiv(v)}
            />
            <Escolha rotulo="Quem pagou os impostos" opcoes={ladoOpcoes} valor={[impPor[0] ?? quem[0]]} aoMudar={(v) => v[0] && setImpPor(v)} />
            <Text style={estilos.nota}>
              {(impPor[0] ?? quem[0]) === 'fazenda' ? 'O Parceiro reembolsa à Fazenda' : 'A Fazenda reembolsa ao Parceiro'} a parte d
              {(impPor[0] ?? quem[0]) === 'fazenda' ? 'ele' : 'ela'} nos impostos, no acerto.
            </Text>
          </>
        )}
        <CampoMoeda rotulo="Investimento inicial declarado do parceiro (opcional)" valor={invest} aoMudar={setInvest} />
      </View>

      {/* ---------- FOLHA DO ACERTO ---------- */}
      {pronto ? (
        <FolhaAcerto e={e} r={res} parceiro={r.pessoa?.nome} custoEstoque={custoEst} receitaInsumos={receitaInsumos} />
      ) : (
        <Text style={estilos.alerta}>Preencha o peso inicial, o peso de carcaça e o valor da arroba para ver a folha do acerto.</Text>
      )}

      {pronto && res.saldoFazenda !== 0 && (
        <Text style={estilos.nota}>
          {res.saldoFazenda > 0
            ? `Ao gravar, ${formatarMoeda(res.receberFazenda)} vão para o contas a receber (do parceiro).`
            : `Ao gravar, ${formatarMoeda(res.receberParceiro)} vão para o contas a pagar (ao parceiro).`}
          {quem[0] === 'fazenda' ? ' A venda do gado é lançada em Mais › Vendas.' : ''}
        </Text>
      )}
      <CampoData rotulo="Vencimento do acerto" valor={venc} aoMudar={setVenc} />
    </>
  );
});

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  caixa: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 10 },
  caixaTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.info },
  subtitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.texto, marginTop: 4 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  alerta: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
});
