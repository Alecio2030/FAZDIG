import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatarMoeda } from '../lib/formatos';
import { cores, tam } from '../tema';

export type TotalTitulos = { rotulo: string; valor: number; detalhe?: string; alerta?: boolean; forte?: boolean };

/** V293 · Totais do Contas a pagar/receber, um por linha: em três colunas os valores ficavam um por cima do outro no celular. */
export default function TotaisTitulos({ linhas, destaque }: { linhas: TotalTitulos[]; destaque?: boolean }) {
  return (
    <View style={[estilos.quadro, destaque && estilos.destaque]}>
      {linhas.map((l) => (
        <View key={l.rotulo} style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Text style={[estilos.rotulo, l.forte && { color: cores.primariaEscura, fontWeight: '800' }]}>{l.rotulo}</Text>
            {l.detalhe ? <Text style={estilos.detalhe}>{l.detalhe}</Text> : null}
          </View>
          <Text style={[estilos.valor, l.forte && { color: cores.primariaEscura }, l.alerta && l.valor > 0 && { color: cores.erro }]}>{formatarMoeda(l.valor)}</Text>
        </View>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  quadro: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 12, paddingVertical: 10, gap: 6 },
  destaque: { backgroundColor: '#F4F8F1', borderColor: cores.primaria },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rotulo: { fontSize: tam.pequeno + 1, color: cores.textoSuave, fontWeight: '600' },
  detalhe: { fontSize: tam.pequeno, color: cores.textoSuave },
  valor: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.texto, textAlign: 'right' },
});
