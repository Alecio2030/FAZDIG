import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { cores, tam } from '../tema';

/** V302: abre o "O que você quer lançar?". Grande na página de rosto; compacto no alto das abas. */
export default function BotaoAssistente({ aoTocar, compacto, detalhe = 'Escreva ou fale, e o sistema abre a tela certa' }: { aoTocar: () => void; compacto?: boolean; detalhe?: string }) {
  return (
    <Pressable onPress={aoTocar} accessibilityRole="button" accessibilityLabel="O que você quer lançar?" style={({ pressed }) => [estilos.botao, compacto && estilos.compacto, pressed && { opacity: 0.8 }]}>
      <Ionicons name="search" size={compacto ? 22 : 28} color="#FFFFFF" />
      <View style={{ flex: 1 }}>
        <Text style={[estilos.titulo, compacto && { fontSize: tam.texto }]}>O que você quer lançar?</Text>
        {!compacto && <Text style={estilos.detalhe}>{detalhe}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color="#FFFFFF" />
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  botao: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: cores.cafe, borderRadius: tam.raio, paddingVertical: 14, paddingHorizontal: 14, minHeight: 72 },
  compacto: { minHeight: tam.alturaToque, paddingVertical: 8 },
  titulo: { fontSize: tam.subtitulo, fontWeight: '900', color: '#FFFFFF' },
  detalhe: { fontSize: tam.pequeno, color: '#F3E8E0' },
});
