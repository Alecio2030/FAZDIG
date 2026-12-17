import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import CampoSenha from './CampoSenha';
import { registrarPedirSenhaMaster } from '../lib/senhaMaster';
import { supabase, traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

/** V270: caixa que pede a Senha Master. Fica uma vez só no App.tsx e vale para todas as telas. */
export default function PedirSenhaMaster() {
  const [aberta, setAberta] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const responder = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    registrarPedirSenhaMaster(
      (m) =>
        new Promise<boolean>((resolve) => {
          responder.current = resolve;
          setMotivo(m);
          setSenha('');
          setErro(null);
          setAberta(true);
        }),
    );
    return () => registrarPedirSenhaMaster(null);
  }, []);

  function fechar(ok: boolean) {
    setAberta(false);
    setSenha('');
    responder.current?.(ok);
    responder.current = null;
  }

  async function conferir() {
    if (conferindo) return;
    if (!senha) return setErro('Digite a Senha Master.');
    setErro(null);
    setConferindo(true);
    const { data, error } = await supabase.rpc('senha_master_liberar', { p_senha: senha, p_motivo: motivo });
    setConferindo(false);
    if (error) return setErro(traduzirErro(error));
    const r = data as { ok: boolean; motivo?: string };
    if (!r.ok) {
      setSenha('');
      return setErro(r.motivo ?? 'Senha Master incorreta.');
    }
    fechar(true);
  }

  if (!aberta) return null;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => !conferindo && fechar(false)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={estilos.fundo}>
        <View style={estilos.caixa}>
          <Text style={estilos.titulo}>🔑  Senha Master</Text>
          <Text style={estilos.texto}>Isto foi feito há mais de 2 horas. Para alterar ou excluir, digite a Senha Master.</Text>
          {erro && <Aviso tipo="erro" texto={erro} />}
          <CampoSenha rotulo="Senha Master" value={senha} onChangeText={setSenha} autoFocus autoComplete="off" textContentType="none" returnKeyType="go" onSubmitEditing={conferir} />
          <Botao titulo="Confirmar" onPress={conferir} carregando={conferindo} />
          <Botao titulo="Cancelar" tipo="texto" onPress={() => fechar(false)} desabilitado={conferindo} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const estilos = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  caixa: { width: '100%', maxWidth: 420, backgroundColor: cores.cartao, borderRadius: 14, padding: 20, gap: 12 },
  titulo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.texto },
  texto: { fontSize: tam.texto, color: cores.texto, lineHeight: 22 },
});
