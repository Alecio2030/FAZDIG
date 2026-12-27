import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from '../../componentes/Campo';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import PassoAPasso from '../../componentes/PassoAPasso';
import { OPERACOES_DO_CAMPO, acharNoCampo } from '../../lib/assistente';
import { cores, tam } from '../../tema';

/** V302: "O que você quer lançar?" dentro do App de Campo. Funciona sem sinal: a busca é por palavras, no próprio aparelho. */
export default function AssistenteCampo({ pode, abrir, fazenda }: { pode: (chave: string) => boolean; abrir: (pagina: string) => void; fazenda: string }) {
  const [texto, setTexto] = useState('');
  const r = useMemo(() => (texto.trim().length >= 3 ? acharNoCampo(texto, pode) : null), [texto]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={estilos.cartao}>
      <Campo rotulo="O que você quer lançar?" value={texto} onChangeText={setTexto} placeholder="Ex.: morreu uma vaca" ajuda={r ? undefined : 'Escreva, ou toque no microfone do teclado e fale.'} />
      {r?.ops.map((o) => (
        <View key={o.id} style={estilos.op}>
          <Text style={estilos.titulo}>{o.titulo}</Text>
          <PassoAPasso passos={o.passos} cuidado={o.cuidado} />
          <Botao titulo={`Abrir · ${fazenda}`} onPress={() => abrir(o.pagina)} />
        </View>
      ))}
      {r?.semAcesso && <Aviso tipo="erro" texto={`${r.semAcesso.titulo}: não está liberado para você. Fale com o gerente.`} />}
      {r?.noSistema && <Aviso tipo="info" texto={`${r.noSistema.titulo}: não é lançado no App de Campo. Avise o gerente ou o escritório.`} />}
      {r && !r.ops.length && !r.semAcesso && !r.noSistema && <Text style={estilos.nota}>Não entendi. Escreva de outro jeito ou use os botões abaixo.</Text>}
    </View>
  );
}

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
  op: { gap: 10, borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 10 },
  titulo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  link: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, paddingVertical: 4 },
});
