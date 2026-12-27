import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { cores, tam } from '../tema';

/** V302: o manual de uma operação: passos numerados e o cuidado principal. */
export default function PassoAPasso({ passos, cuidado }: { passos: string[]; cuidado?: string }) {
  return (
    <View style={{ gap: 8 }}>
      {passos.map((p, i) => (
        <View key={i} style={estilos.passo}>
          <Text style={estilos.numero}>{i + 1}</Text>
          <Text style={estilos.texto}>{p}</Text>
        </View>
      ))}
      {!!cuidado && <Text style={estilos.cuidado}>Atenção: {cuidado}</Text>}
    </View>
  );
}

const estilos = StyleSheet.create({
  passo: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  numero: { width: 24, height: 24, borderRadius: 12, overflow: 'hidden', backgroundColor: cores.primaria, color: '#FFFFFF', textAlign: 'center', lineHeight: 24, fontWeight: '800', fontSize: tam.pequeno },
  texto: { flex: 1, fontSize: tam.pequeno + 2, color: cores.texto, lineHeight: 23 },
  cuidado: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700', lineHeight: 21 },
});
