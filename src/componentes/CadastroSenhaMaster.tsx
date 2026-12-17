import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import CampoSenha from './CampoSenha';
import Secao from './Secao';
import { supabase, traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

type Situacao = { cadastrada: boolean; valida: boolean; valida_ate: string | null; posso_cadastrar: boolean };

const quando = (iso: string) => {
  const d = new Date(iso);
  const z = (x: number) => String(x).padStart(2, '0');
  return `${z(d.getDate())}/${z(d.getMonth() + 1)}/${d.getFullYear()} às ${z(d.getHours())}:${z(d.getMinutes())}`;
};

/** V270: cadastro da Senha Master em Usuários e acessos. Os campos só abrem para o Produtor Master (o banco confere de novo). */
export default function CadastroSenhaMaster() {
  const [s, setS] = useState<Situacao | null>(null);
  const [aberto, setAberto] = useState(false);
  const [senha, setSenha] = useState('');
  const [repete, setRepete] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const ler = useCallback(async () => {
    const { data, error } = await supabase.rpc('senha_master_situacao');
    if (error) setErro(traduzirErro(error));
    else setS(data as Situacao);
  }, []);
  useEffect(() => {
    ler();
  }, [ler]);

  async function gravar() {
    setErro(null);
    setOk(null);
    if (senha.length < 6) return setErro('A Senha Master precisa ter pelo menos 6 caracteres.');
    if (senha !== repete) return setErro('As duas senhas estão diferentes. Digite de novo.');
    setGravando(true);
    const { data, error } = await supabase.rpc('senha_master_cadastrar', { p_senha: senha });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    setOk(`Senha Master gravada. Vale até ${quando((data as { valida_ate: string }).valida_ate)}.`);
    setSenha('');
    setRepete('');
    setAberto(false);
    ler();
  }

  return (
    <View style={estilos.quadro}>
      <Secao titulo="🔑  Senha Master" />
      <Text style={estilos.nota}>Pedida para alterar ou excluir o que foi feito há mais de 2 horas. Vale por 7 dias.</Text>
      {ok && <Aviso tipo="sucesso" texto={ok} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {s && !ok && (
        <Aviso
          tipo={s.cadastrada && !s.valida ? 'erro' : 'info'}
          texto={
            !s.cadastrada
              ? 'Ainda não há Senha Master: por enquanto o sistema não pede senha.'
              : s.valida
                ? `Senha Master em vigor até ${quando(s.valida_ate!)}.`
                : `A Senha Master venceu em ${quando(s.valida_ate!)}. Até cadastrar outra, ninguém altera nem exclui o que tem mais de 2 horas.`
          }
        />
      )}
      {s && !s.posso_cadastrar && <Text style={estilos.nota}>Só o Produtor Master cadastra ou troca esta senha.</Text>}
      {s?.posso_cadastrar &&
        (aberto ? (
          <>
            <CampoSenha rotulo="Senha Master nova" value={senha} onChangeText={setSenha} autoComplete="off" textContentType="none" ajuda="Pelo menos 6 caracteres, diferente da atual." />
            <CampoSenha rotulo="Repita a senha" value={repete} onChangeText={setRepete} autoComplete="off" textContentType="none" returnKeyType="go" onSubmitEditing={gravar} />
            <Botao titulo="Gravar Senha Master" onPress={gravar} carregando={gravando} />
            <Botao titulo="Cancelar" tipo="texto" onPress={() => (setAberto(false), setErro(null), setSenha(''), setRepete(''))} />
          </>
        ) : (
          <Botao titulo={s.cadastrada ? 'Cadastrar nova Senha Master' : 'Cadastrar a Senha Master'} tipo="secundario" onPress={() => (setOk(null), setErro(null), setAberto(true))} />
        ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  quadro: { gap: 10 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
});
