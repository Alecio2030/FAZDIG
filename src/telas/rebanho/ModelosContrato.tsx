import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import { COND_VAZIA, CampoPrazo, CondicoesParceria, TIPOS_PARCERIA, type CondParceria } from '../../componentes/ParceriaCondicoes';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { perguntar } from '../../lib/perguntar';
import { arquivoEmBase64, deBase64 } from '../../lib/conciliacao';
import { CAMPOS_CONTRATO, preencherModelo, textoDoArquivo } from '../../lib/contratoParceria';
import { lerModelos, type ModeloContrato } from '../../lib/contratosDados';
import { cores, tam } from '../../tema';

/** V288 · Modelos de contrato: o texto com os campos e as condições que a parceria já traz preenchidas. */
export default function ModelosContrato() {
  const [lista, setLista] = useState<ModeloContrato[] | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState('');
  const [cond, setCond] = useState<CondParceria>(COND_VAZIA);
  const [texto, setTexto] = useState('');
  const cursor = useRef({ start: 0, end: 0 });
  const [verCampos, setVerCampos] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setLista(await lerModelos());
    } catch (e) {
      setErro(traduzirErro(e));
      setLista((l) => l ?? []);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  function abrir(m: ModeloContrato | null, copia = false) {
    setErro(null);
    setAviso(null);
    setId(m && !copia ? m.id : null);
    setNome(m ? (copia ? `${m.nome} (cópia)` : m.nome) : '');
    setCond({ ...COND_VAZIA, ...(m?.condicoes ?? {}), tipo: m?.modalidade ?? 'rendimento', dataFinal: '' });
    setTexto(m?.texto ?? '');
    cursor.current = { start: (m?.texto ?? '').length, end: (m?.texto ?? '').length };
    setAberto(true);
  }
  function porCampo(c: string) {
    const { start, end } = cursor.current;
    const novo = `[${c}]`;
    setTexto(texto.slice(0, start) + novo + texto.slice(end));
    cursor.current = { start: start + novo.length, end: start + novo.length };
  }
  async function trazer() {
    setErro(null);
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', '*/*'], copyToCacheDirectory: true });
      if (r.canceled || !r.assets?.[0]) return;
      const t = textoDoArquivo(r.assets[0].name ?? '', deBase64(await arquivoEmBase64(r.assets[0].uri)));
      if ('erro' in t) return setErro(t.erro);
      if (texto.trim() && !(await perguntar('Trazer do Word', 'O texto que está na tela será trocado pelo do arquivo. Continuar?', 'Trocar', 'Voltar'))) return;
      setTexto(t.texto);
      setVerCampos(true);
      setAviso('Texto trazido. Agora troque os dados que mudam (nome, datas, pesos...) pelos campos: apague o dado e toque no campo.');
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }
  async function gravar(ativo = true) {
    setErro(null);
    const { tipo, dataFinal: _d, ...condicoes } = cond;
    if (!nome.trim()) return setErro('Dê um nome ao modelo.');
    if (!texto.trim()) return setErro('Escreva o texto do contrato, ou traga do Word.');
    const { desconhecidos } = preencherModelo(texto, {});
    if (ativo && desconhecidos.length && !(await perguntar('Campos não reconhecidos', `O sistema não conhece: ${desconhecidos.map((x) => `[${x}]`).join(', ')}. Eles vão aparecer assim no contrato. Gravar mesmo assim?`, 'Gravar', 'Corrigir'))) return;
    if (!ativo && !(await perguntar('Excluir o modelo', `"${nome}" sai da lista. Os contratos já feitos com ele continuam guardados.`, 'Excluir', 'Voltar'))) return;
    setSalvando(true);
    try {
      await consulta(supabase.rpc('contrato_modelo_salvar', { p: { id, nome, modalidade: tipo || 'rendimento', texto, condicoes, ativo } }));
      setAberto(false);
      setAviso(ativo ? `Modelo "${nome.trim()}" gravado.` : 'Modelo excluído da lista.');
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Tela key={aberto ? 'modelo' : 'lista'}>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && !aberto && <Aviso tipo="erro" texto={erro} />}
      {!aberto ? (
        <>
          <Text style={estilos.nota}>O modelo guarda o texto do contrato e as condições de costume. Ao registrar a parceria, escolha o modelo e o sistema preenche o resto.</Text>
          {(lista ?? []).map((m) => (
            <View key={m.id} style={estilos.cartao}>
              <Text style={estilos.nome}>{m.nome}</Text>
              <Text style={estilos.nota}>{m.modalidade === 'rendimento' ? 'Engorda' : 'Apascentamento'}</Text>
              <View style={estilos.linha}>
                <Text style={estilos.link} accessibilityRole="button" onPress={() => abrir(m)}>Abrir e alterar</Text>
                <Text style={estilos.link} accessibilityRole="button" onPress={() => abrir(m, true)}>Fazer uma cópia</Text>
              </View>
            </View>
          ))}
          <Botao titulo="Novo modelo" onPress={() => abrir(null)} />
        </>
      ) : (
        <>
          <Campo rotulo="Nome do modelo *" value={nome} onChangeText={setNome} placeholder="Ex.: Engorda 50/50" />
          <Escolha rotulo="Tipo da parceria *" opcoes={TIPOS_PARCERIA} valor={[cond.tipo || 'rendimento']} aoMudar={(v) => setCond({ ...cond, tipo: v[0] as CondParceria['tipo'] })} />
          <Text style={estilos.nota}>As condições abaixo já vêm preenchidas na parceria quando este modelo é escolhido. Deixe em branco o que muda a cada vez.</Text>
          <CampoPrazo cond={cond} aoMudar={setCond} data="" />
          <CondicoesParceria cond={cond} aoMudar={setCond} data="" cabecas={0} pesoBruto={1} />
          <Secao titulo="Texto do contrato" />
          <Botao titulo="Trazer do Word (.docx)" tipo="secundario" onPress={trazer} />
          <Text style={estilos.link} accessibilityRole="button" onPress={() => setVerCampos(!verCampos)}>
            Campos que o sistema preenche {verCampos ? '▴' : '▾'}
          </Text>
          {verCampos && (
            <>
              <Text style={estilos.nota}>Toque no texto onde o dado deve entrar e depois no campo.</Text>
              <Escolha opcoes={CAMPOS_CONTRATO.map((c) => ({ valor: c, rotulo: c }))} valor={[]} aoMudar={(v) => v[0] && porCampo(v[0])} />
            </>
          )}
          <TextInput style={estilos.texto} value={texto} onChangeText={setTexto} onSelectionChange={(e) => (cursor.current = e.nativeEvent.selection)} multiline textAlignVertical="top" accessibilityLabel="Texto do modelo" />
          {erro && <Aviso tipo="erro" texto={erro} />}
          <Botao titulo="Gravar o modelo" onPress={() => gravar()} carregando={salvando} />
          <Botao titulo="Voltar sem gravar" tipo="secundario" onPress={() => { setAberto(false); setErro(null); }} />
          {id && <Botao titulo="Excluir este modelo" tipo="perigo" onPress={() => gravar(false)} />}
        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 4 },
  nome: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  linha: { flexDirection: 'row', gap: 20 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 8 },
  texto: { minHeight: 460, borderWidth: 1.5, borderColor: cores.borda, borderRadius: tam.raio, backgroundColor: cores.cartao, padding: 12, fontSize: tam.pequeno + 1, lineHeight: 21, color: cores.texto },
});
