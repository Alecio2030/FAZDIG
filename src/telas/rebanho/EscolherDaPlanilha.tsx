import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Botao from '../../componentes/Botao';
import { formatarNumero } from '../../lib/formatos';
import type { OpcaoPlanilha } from '../../lib/planilhaGado';
import { cores, tam } from '../../tema';

/** V267 · A planilha tem mais de uma aba ou coluna de peso: a pessoa diz qual usar. */
export default function EscolherDaPlanilha({ opcoes, aoEscolher, aoCancelar }: { opcoes: OpcaoPlanilha[]; aoEscolher: (o: OpcaoPlanilha) => void; aoCancelar: () => void }) {
  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>A planilha tem mais de uma lista. Qual usar?</Text>
      {opcoes.map((o, i) => (
        <Text key={i} style={estilos.escolha} onPress={() => aoEscolher(o)} accessibilityRole="button">
          {o.rotulo}
          <Text style={estilos.nota}>{`  ·  ${o.comPeso ? `${formatarNumero(o.comPeso)} com peso` : `${formatarNumero(o.animais.length)} animais, sem peso`}`}</Text>
        </Text>
      ))}
      <Botao titulo="Cancelar" tipo="secundario" onPress={aoCancelar} />
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 8, padding: 12, borderRadius: tam.raio, borderWidth: 2, borderColor: cores.primaria, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  escolha: { fontSize: tam.texto, color: cores.primaria, fontWeight: '700', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: cores.borda },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '400' },
});
