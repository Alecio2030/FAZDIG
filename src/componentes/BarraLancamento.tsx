import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PassoAPasso from './PassoAPasso';
import { useSessao } from '../contexto/SessaoContext';
import { guiasDaTela } from '../lib/assistente';
import { cores, tam } from '../tema';

/** A tela é de lançar e tem passo a passo? (na aberta só para consulta, não aparece) */
export const temBarra = (r?: { name: string; params?: any }) => !!r && !r.params?.soConsulta && guiasDaTela(r.name, r.params).length > 0;

/**
 * V302: faixa fixa no alto das telas de lançar. Mostra em letra grande a fazenda em uso (fica à vista até a hora de gravar)
 * e abre o "Como fazer", com o passo a passo da operação.
 */
export default function BarraLancamento({ rota, params }: { rota: string; params?: any }) {
  const { fazendaAtiva, modoAdm } = useSessao();
  const { height } = useWindowDimensions();
  const [aberto, setAberto] = useState(false);
  const [qual, setQual] = useState<string | null>(null);
  const guias = guiasDaTela(rota, params);
  const escolhida = guias.length === 1 ? guias[0] : guias.find((g) => g.id === qual) ?? null;
  const geral = guias.length > 0 && guias.every((g) => g.semFazenda); // cadastro ou relatório do Grupo: a fazenda em uso não importa
  const onde = geral ? (guias.every((g) => g.escolheNaTela) ? 'Escolha a fazenda abaixo' : 'Todas as fazendas') : modoAdm ? 'Administrativo' : fazendaAtiva?.nome ?? '';
  return (
    <View style={estilos.faixa}>
      <View style={estilos.linha}>
        <Ionicons name={geral ? 'albums' : 'location'} size={20} color={cores.cafe} />
        <Text style={estilos.onde} numberOfLines={2} accessibilityLabel={geral ? 'Vale para todas as fazendas' : `Lançando em ${onde}`}>{onde}</Text>
        <Pressable onPress={() => setAberto(!aberto)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Como fazer" style={({ pressed }) => [estilos.botao, pressed && { opacity: 0.7 }]}>
          <Ionicons name={aberto ? 'close' : 'help-circle-outline'} size={20} color={cores.primaria} />
          <Text style={estilos.botaoTexto}>{aberto ? 'Fechar' : 'Como fazer'}</Text>
        </Pressable>
      </View>
      {aberto && (
        <ScrollView style={{ maxHeight: height * 0.5 }} contentContainerStyle={estilos.guia} keyboardShouldPersistTaps="handled">
          {escolhida ? (
            <>
              <Text style={estilos.titulo}>{escolhida.titulo}</Text>
              <PassoAPasso passos={escolhida.passos} cuidado={escolhida.cuidado} />
              <Text style={estilos.nota}>{escolhida.resultado}</Text>
              {guias.length > 1 && <Text style={estilos.link} onPress={() => setQual(null)} accessibilityRole="button">Ver outra operação desta tela</Text>}
            </>
          ) : (
            <>
              <Text style={estilos.nota}>O que você está lançando?</Text>
              {guias.map((g) => (
                <Text key={g.id} style={estilos.link} onPress={() => setQual(g.id)} accessibilityRole="button">{g.titulo}</Text>
              ))}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  faixa: { backgroundColor: '#FBF3EA', borderBottomWidth: 1, borderBottomColor: cores.borda },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 44, width: '100%', maxWidth: 860, alignSelf: 'center' },
  onde: { flex: 1, fontSize: tam.texto - 1, lineHeight: 20, paddingVertical: 6, fontWeight: '900', color: cores.cafe },
  botao: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingLeft: 8 },
  botaoTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  guia: { padding: 14, paddingTop: 4, gap: 10, width: '100%', maxWidth: 860, alignSelf: 'center' },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave, lineHeight: 21 },
  link: { fontSize: tam.texto, fontWeight: '700', color: cores.primaria, paddingVertical: 8 },
});
