import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PassoAPasso from '../../componentes/PassoAPasso';
import { OPERACOES_DO_CAMPO } from '../../lib/assistente';
import { cores, tam } from '../../tema';

/** "Como fazer" no alto de cada lançamento do campo. */
export function ComoFazerCampo({ pagina }: { pagina: string }) {
  const [aberto, setAberto] = useState(false);
  const o = OPERACOES_DO_CAMPO.find((x) => x.pagina === pagina);
  if (!o) return null;
  return (
    <View style={aberto ? estilos.cartao : null}>
      <Text style={estilos.link} onPress={() => setAberto(!aberto)} accessibilityRole="button">{aberto ? 'Fechar' : '? Como fazer'}</Text>
      {aberto && <PassoAPasso passos={o.passos} cuidado={o.cuidado} />}
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.cafe, padding: 12, gap: 10 },
  link: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, paddingVertical: 4 },
});
