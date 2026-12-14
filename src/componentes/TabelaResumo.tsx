import React from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { formatarMoeda } from '../lib/formatos';
import { cores, tam } from '../tema';

export type LinhaTabela = { chave: string; rotulo: string; valores: (number | null)[]; total?: boolean; negativa?: boolean };

/**
 * V261: tabela de resumo (Dados Financeiros e Econômicos). A primeira coluna é o nome da linha; as outras, valores.
 * No celular estreito a tabela rola para o lado, com o nome da linha sempre à vista.
 */
export default function TabelaResumo({ colunas, linhas, formato = formatarMoeda }: { colunas: string[]; linhas: LinhaTabela[]; formato?: (v: number) => string }) {
  const { width } = useWindowDimensions();
  const larguraRotulo = width < 520 ? 150 : 230;
  const larguraValor = width < 520 ? 118 : 140;
  return (
    <View style={estilos.caixa}>
      <View style={{ width: larguraRotulo }}>
        <Text style={[estilos.cab, estilos.celRotulo]} />
        {linhas.map((l) => (
          <Text key={l.chave} style={[estilos.cel, estilos.celRotulo, l.total && estilos.total]} numberOfLines={2}>
            {l.negativa ? '(–) ' : l.total ? '(=) ' : ''}
            {l.rotulo}
          </Text>
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1 }}>
        <View>
          <View style={estilos.linha}>
            {colunas.map((c) => (
              <Text key={c} style={[estilos.cab, { width: larguraValor }]}>
                {c}
              </Text>
            ))}
          </View>
          {linhas.map((l) => (
            <View key={l.chave} style={estilos.linha}>
              {l.valores.map((v, i) => (
                <Text key={i} style={[estilos.cel, estilos.valor, { width: larguraValor }, l.total && estilos.total, v != null && v < 0 && estilos.negativo]}>
                  {v == null ? '' : formato(v)}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const ALTURA = 44;
const estilos = StyleSheet.create({
  caixa: { flexDirection: 'row', backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, overflow: 'hidden' },
  linha: { flexDirection: 'row' },
  cab: { height: 34, paddingHorizontal: 8, paddingTop: 9, fontSize: tam.pequeno, fontWeight: '800', color: '#FFFFFF', backgroundColor: cores.primaria, textAlign: 'right' },
  cel: { height: ALTURA, paddingHorizontal: 8, paddingTop: 12, fontSize: tam.pequeno + 1, color: cores.texto, borderTopWidth: 1, borderTopColor: cores.borda },
  celRotulo: { textAlign: 'left', paddingTop: 6, textAlignVertical: 'center' },
  valor: { textAlign: 'right' },
  total: { fontWeight: '800', backgroundColor: '#EEF5EE' },
  negativo: { color: cores.erro },
});
