import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from './Campo';
import CampoMoeda from './CampoMoeda';
import CampoData from './CampoData';
import Escolha from './Escolha';
import Secao from './Secao';
import { mesesApascentamento, somarMesesIso } from './ParceriaMov';
import { dataValida, doBanco, paraBanco } from '../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { cores, tam } from '../tema';

/**
 * V213 · Parceria (Pecuário › Parcerias › Entrada).
 * TopoParceria: Data do acerto final e Tipo (Engorda | Apascentamento), logo depois da data de entrada.
 * V217: quem vai pagando os custos (o outro reembolsa no acerto) e imposto (%) sobre o total apurado na liquidação.
 * CondicoesParceria: R$ cab./mês, ganho de peso (% fazenda / % parceiro) e custo da dieta e medicamentos (% / %).
 * No banco, a Engorda continua com o nome "rendimento".
 */

export type CondParceria = {
  tipo: '' | 'rendimento' | 'apascentamento';
  dataFinal: string;
  /** V288: prazo, que calcula a data do acerto final (e a data calcula o prazo) */
  prazo: string;
  prazoUn: 'dias' | 'meses';
  preco: string;
  percFaz: string;
  percPar: string;
  dietaFaz: string;
  dietaPar: string;
  /** V217: quem vai pagando a dieta e os medicamentos (o outro reembolsa a parte dele no acerto) */
  custosPor: '' | 'fazenda' | 'parceiro';
  /** V217: imposto (%) sobre o valor total apurado na liquidação (engorda) */
  temImposto: '' | 'nao' | 'sim';
  impostoPerc: string;
};
export const COND_VAZIA: CondParceria = {
  tipo: '', dataFinal: '', prazo: '', prazoUn: 'dias', preco: '', percFaz: '', percPar: '', dietaFaz: '', dietaPar: '', custosPor: '', temImposto: '', impostoPerc: '',
};

export const TIPOS_PARCERIA = [
  { valor: 'rendimento', rotulo: 'Engorda' },
  { valor: 'apascentamento', rotulo: 'Apascentamento' },
];

const n = (t: string) => lerNumero(t);
/** Digitando um percentual, o outro completa 100%. */
function par(t: string): [string, string] {
  const v = t.replace(/[^\d,]/g, '').slice(0, 6);
  const x = n(v);
  return [v, x != null && x >= 0 && x <= 100 ? numeroParaCampo(Math.round((100 - x) * 100) / 100) : ''];
}

type Props = { cond: CondParceria; aoMudar: (c: CondParceria) => void; data: string; erro?: string | null };

/** Entrada + prazo = data do acerto final ('' se faltar um dos dois). */
export function dataDoPrazo(data: string, prazo: string, un: CondParceria['prazoUn']): string {
  const iso = paraBanco(data);
  const p = Number(prazo);
  if (!iso || !p) return '';
  if (un === 'meses') return doBanco(somarMesesIso(iso, p));
  return doBanco(new Date(Date.parse(`${iso}T00:00:00Z`) + p * 86400000).toISOString().slice(0, 10));
}

export function CampoPrazo({ cond, aoMudar, data }: Props) {
  const mudar = (prazo: string, prazoUn: CondParceria['prazoUn']) => aoMudar({ ...cond, prazo, prazoUn, dataFinal: prazo ? dataDoPrazo(data, prazo, prazoUn) : cond.dataFinal });
  return (
    <View style={estilos.linha}>
      <View style={{ width: 110 }}>
        <Campo rotulo="Prazo" value={cond.prazo} onChangeText={(t) => mudar(t.replace(/\D/g, '').slice(0, 4), cond.prazoUn)} keyboardType="number-pad" placeholder="Ex.: 90" />
      </View>
      <View style={{ paddingTop: 30, flex: 1 }}>
        <Escolha
          opcoes={[
            { valor: 'dias', rotulo: 'dias' },
            { valor: 'meses', rotulo: 'meses' },
          ]}
          valor={[cond.prazoUn]}
          aoMudar={(v) => mudar(cond.prazo, v[0] as CondParceria['prazoUn'])}
        />
      </View>
    </View>
  );
}

export function TopoParceria({ cond, aoMudar, data, semTipo }: Props & { /** V289: parceria já lançada: o tipo não muda */ semTipo?: boolean }) {
  // mudou a data de entrada: a do acerto acompanha o prazo
  useEffect(() => {
    if (!cond.prazo) return;
    const d = dataDoPrazo(data, cond.prazo, cond.prazoUn);
    if (d && d !== cond.dataFinal) aoMudar({ ...cond, dataFinal: d });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  function mudarData(v: string) {
    const [a, b] = [paraBanco(data), dataValida(v) ? paraBanco(v) : null];
    const dias = a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) : 0;
    aoMudar({ ...cond, dataFinal: v, ...(dias > 0 ? { prazo: String(dias), prazoUn: 'dias' } : { prazo: '' }) });
  }
  return (
    <>
      <CampoPrazo cond={cond} aoMudar={aoMudar} data={data} />
      <CampoData rotulo={cond.tipo === 'apascentamento' ? 'Data do acerto final *' : 'Data do acerto final'} valor={cond.dataFinal} aoMudar={mudarData} />
      {!semTipo && <Escolha rotulo="Tipo da parceria *" opcoes={TIPOS_PARCERIA} valor={cond.tipo ? [cond.tipo] : []} aoMudar={(v) => v[0] && aoMudar({ ...cond, tipo: v[0] as CondParceria['tipo'] })} />}
    </>
  );
}

export function CondicoesParceria({ cond, aoMudar, data, cabecas, pesoBruto }: Props & { cabecas: number; pesoBruto: number }) {
  const entradaIso = paraBanco(data);
  const finalIso = paraBanco(cond.dataFinal);
  const pr = n(cond.preco) ?? 0;
  const meses =
    cond.tipo === 'apascentamento' && entradaIso && finalIso && finalIso > entradaIso && pr > 0 && cabecas > 0 ? mesesApascentamento(entradaIso, finalIso, cabecas, pr) : [];
  const totalMeses = meses.reduce((s, x) => s + x.valor, 0);

  return (
    <>
      <Secao titulo="Condições da parceria" />
      {!cond.tipo && <Text style={estilos.nota}>Escolha lá em cima o tipo da parceria (Engorda ou Apascentamento).</Text>}

      {cond.tipo === 'apascentamento' && (
        <>
          <CampoMoeda rotulo="R$ Cab./Mês *" valor={cond.preco} aoMudar={(v) => aoMudar({ ...cond, preco: v })} />
          {meses.length > 0 ? (
            <View style={estilos.quadro}>
              <Text style={estilos.quadroTitulo}>Contas a receber automático</Text>
              <Text style={estilos.nota}>
                {formatarNumero(cabecas)} cab. × {formatarMoeda(pr)} = {formatarMoeda(cabecas * pr)} por mês · {meses.length} {meses.length === 1 ? 'mês' : 'meses'} até{' '}
                {doBanco(finalIso)}
              </Text>
              <Text style={estilos.total}>Total previsto: {formatarMoeda(totalMeses)}</Text>
            </View>
          ) : (
            <Text style={estilos.nota}>Com a data do acerto final e o R$ por cabeça, o sistema lança um título por mês no contas a receber.</Text>
          )}
        </>
      )}

      {cond.tipo === 'rendimento' && (
        <>
          <Text style={estilos.subtitulo}>Ganho de peso</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="% Fazenda *"
                value={cond.percFaz}
                onChangeText={(t) => {
                  const [a, b] = par(t);
                  aoMudar({ ...cond, percFaz: a, percPar: b });
                }}
                keyboardType="decimal-pad"
                placeholder="Ex.: 50"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="% Parceiro *"
                value={cond.percPar}
                onChangeText={(t) => {
                  const [a, b] = par(t);
                  aoMudar({ ...cond, percPar: a, percFaz: b });
                }}
                keyboardType="decimal-pad"
                placeholder="Ex.: 50"
              />
            </View>
          </View>
          {pesoBruto <= 0 && <Text style={estilos.alerta}>Na engorda, informe o peso de entrada nos itens: é a base do acerto final.</Text>}
        </>
      )}

      {!!cond.tipo && (
        <>
          <Text style={estilos.subtitulo}>Custo total da dieta e medicamentos</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="% Fazenda"
                value={cond.dietaFaz}
                onChangeText={(t) => {
                  const [a, b] = par(t);
                  aoMudar({ ...cond, dietaFaz: a, dietaPar: b });
                }}
                keyboardType="decimal-pad"
                placeholder="Ex.: 50"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="% Parceiro"
                value={cond.dietaPar}
                onChangeText={(t) => {
                  const [a, b] = par(t);
                  aoMudar({ ...cond, dietaPar: a, dietaFaz: b });
                }}
                keyboardType="decimal-pad"
                placeholder="Ex.: 50"
              />
            </View>
          </View>
          <Text style={estilos.nota}>O custo é somado no acerto final, pelas saídas do estoque para o lote (trato e sanidade).</Text>
          <Escolha
            rotulo="Quem vai pagando os custos (dieta e medicamentos) *"
            opcoes={[
              { valor: 'fazenda', rotulo: 'Fazenda' },
              { valor: 'parceiro', rotulo: 'Parceiro' },
            ]}
            valor={cond.custosPor ? [cond.custosPor] : []}
            aoMudar={(v) => aoMudar({ ...cond, custosPor: (v[0] === cond.custosPor ? '' : v[0] ?? '') as CondParceria['custosPor'] })}
          />
          {!!cond.custosPor && (
            <Text style={estilos.nota}>
              {cond.custosPor === 'fazenda' ? 'A Fazenda' : 'O Parceiro'} paga a dieta e os medicamentos no dia a dia; no acerto, {cond.custosPor === 'fazenda' ? 'o Parceiro' : 'a Fazenda'} reembolsa a parte
              dele{cond.custosPor === 'fazenda' ? '' : 'a'} pelos % acima.
            </Text>
          )}
        </>
      )}

      {cond.tipo === 'rendimento' && (
        <>
          <Escolha
            rotulo="Tem imposto na liquidação? *"
            opcoes={[
              { valor: 'nao', rotulo: 'Não tem' },
              { valor: 'sim', rotulo: 'Sim' },
            ]}
            valor={cond.temImposto ? [cond.temImposto] : []}
            aoMudar={(v) => v[0] && aoMudar({ ...cond, temImposto: v[0] as CondParceria['temImposto'], impostoPerc: v[0] === 'nao' ? '' : cond.impostoPerc })}
          />
          {cond.temImposto === 'sim' && (
            <Campo
              rotulo="Imposto (%) sobre o valor total apurado *"
              value={cond.impostoPerc}
              onChangeText={(t) => aoMudar({ ...cond, impostoPerc: t.replace(/[^\d,]/g, '').slice(0, 6) })}
              keyboardType="decimal-pad"
              placeholder="Ex.: 1,5"
              ajuda="Vem preenchido no acerto final (pode mudar lá)."
            />
          )}
        </>
      )}
    </>
  );
}

/** Confere e devolve o que vai para o banco (mesmo formato de antes, mais os % da dieta). */
export type ExtrasParceria = { custos_pagos_por: string; tem_imposto: boolean | null; imposto_perc: number | null };
export function obterCondicoes(
  cond: CondParceria,
  data: string,
  pesoBruto: number,
  /** V289: completando depois: custos e imposto podem ficar em branco */
  parcial = false,
): { erro?: string; dados?: Record<string, unknown>; dieta?: { faz: number | null; par: number | null }; extras?: ExtrasParceria } {
  const entradaIso = paraBanco(data);
  const finalIso = paraBanco(cond.dataFinal);
  if (!cond.tipo) return { erro: 'Escolha o tipo da parceria: Engorda ou Apascentamento.' };
  if (cond.dataFinal.trim() && !dataValida(cond.dataFinal)) return { erro: 'Data do acerto final inválida.' };
  if (finalIso && entradaIso && finalIso <= entradaIso) return { erro: 'A data do acerto final precisa ser depois da entrada.' };
  const df = n(cond.dietaFaz);
  const dp = n(cond.dietaPar);
  if ((df != null || dp != null) && (df == null || dp == null || df < 0 || dp < 0 || Math.abs(df + dp - 100) > 0.001)) return { erro: 'Dieta e medicamentos: os % da fazenda e do parceiro precisam somar 100%.' };
  const dieta = { faz: df, par: dp };
  // V217: quem paga os custos e imposto da liquidação
  if (!cond.custosPor && !parcial) return { erro: 'Informe quem vai pagando os custos (dieta e medicamentos): Fazenda ou Parceiro.' };
  let impPerc: number | null = null;
  if (cond.tipo === 'rendimento') {
    if (!cond.temImposto && !parcial) return { erro: 'Informe se tem imposto na liquidação (Não tem ou Sim).' };
    if (cond.temImposto === 'sim') {
      impPerc = n(cond.impostoPerc);
      if (impPerc == null || impPerc <= 0 || impPerc >= 100) return { erro: 'Informe o % do imposto sobre o valor total apurado (ex.: 1,5).' };
    }
  }
  const extras = { custos_pagos_por: cond.custosPor, tem_imposto: cond.tipo === 'rendimento' && cond.temImposto ? cond.temImposto === 'sim' : null, imposto_perc: impPerc };
  if (cond.tipo === 'apascentamento') {
    if (!finalIso) return { erro: 'Informe a data do acerto final (o contas a receber vai até ela).' };
    const pr = n(cond.preco) ?? 0;
    if (pr <= 0) return { erro: 'Informe o R$ por cabeça por mês.' };
    return { dados: { modalidade: 'apascentamento', data_prevista: finalIso, preco_cab_mes: pr }, dieta, extras };
  }
  const pf = n(cond.percFaz);
  const pp = n(cond.percPar);
  if (pf == null || pp == null || pf < 0 || pp < 0 || Math.abs(pf + pp - 100) > 0.001) return { erro: 'Ganho de peso: os % da fazenda e do parceiro precisam somar 100%.' };
  if (pesoBruto <= 0 && !parcial) return { erro: 'Na engorda, informe o peso de entrada (kg) nos itens: é a base do acerto final.' };
  return { dados: { modalidade: 'rendimento', data_prevista: finalIso ?? '', perc_fazenda: pf, perc_parceiro: pp, kg_arroba: 30 }, dieta, extras };
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  subtitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  alerta: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
  quadro: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 6 },
  quadroTitulo: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.info },
  total: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
});
