import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../lib/alerta';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import Escolha from './Escolha';
import Interruptor from './Interruptor';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { somenteDigitos } from '../lib/formatos';
import { cores, tam } from '../tema';

type Produto = { id: string; descricao: string; grupo: string; ncm: string; unidade: string; ativo: boolean };

const GRUPOS = [
  { valor: 'bovinos', rotulo: 'Bovinos' },
  { valor: 'bubalinos', rotulo: 'Bubalinos' },
  { valor: 'cafe', rotulo: 'Café' },
  { valor: 'outros', rotulo: 'Outros' },
];
const rotuloGrupo = (v: string) => GRUPOS.find((g) => g.valor === v)?.rotulo ?? v;
const VAZIO = { descricao: '', grupo: 'bovinos', ncm: '', unidade: 'CAB', ativo: true };

/**
 * V225: Produtos da produção (gado, café...) com o NCM e a unidade que vão na NF-e.
 * Os insumos têm o NCM no próprio cadastro de insumos.
 */
export default function ProdutosProducao() {
  const [lista, setLista] = useState<Produto[] | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setLista(await consulta<Produto[]>(supabase.from('produtos_producao').select('*').order('grupo').order('descricao')));
    } catch (e: any) {
      setErro(/produtos_producao/i.test(String(e?.message ?? '')) ? 'Falta atualizar o banco: rode o arquivo "V225-banco.sql" no Supabase.' : traduzirErro(e));
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  function abrir(p: Produto | null) {
    setErro(null);
    setAviso(null);
    const k = p?.id ?? 'novo';
    if (aberta === k) return setAberta(null);
    setAberta(k);
    setF(p ? { descricao: p.descricao, grupo: p.grupo, ncm: p.ncm, unidade: p.unidade, ativo: p.ativo } : VAZIO);
  }

  async function gravar(id: string | null) {
    setErro(null);
    if (!f.descricao.trim()) return setErro('Informe a descrição.');
    if (!/^\d{8}$/.test(f.ncm)) return setErro('NCM: 8 números.');
    const dados = { descricao: f.descricao.trim(), grupo: f.grupo, ncm: f.ncm, unidade: f.unidade.trim().toUpperCase() || 'UN', ativo: f.ativo, updated_at: new Date().toISOString() };
    setGravando(true);
    const { data, error } = id ? await supabase.from('produtos_producao').update(dados).eq('id', id).select('id') : await supabase.from('produtos_producao').insert(dados).select('id');
    setGravando(false);
    if (error) return setErro(/duplicate/i.test(error.message) ? 'Já existe um produto com esta descrição.' : traduzirErro(error));
    if (!data?.length) return setErro('Não gravou: só o Produtor ou o Administrador alteram este cadastro.');
    setAberta(null);
    setAviso(`${dados.descricao} gravado.`);
    carregar();
  }

  function excluir(p: Produto) {
    Alert.alert('Excluir produto', `Excluir "${p.descricao}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('produtos_producao').delete().eq('id', p.id);
          if (error) return setErro(traduzirErro(error));
          setAberta(null);
          carregar();
        },
      },
    ]);
  }

  const formulario = (id: string | null, p: Produto | null) => (
    <View style={{ gap: 8, marginTop: 8 }}>
      <Campo rotulo="Descrição" value={f.descricao} onChangeText={(t) => setF({ ...f, descricao: t })} autoCapitalize="sentences" />
      <Escolha rotulo="Grupo" opcoes={GRUPOS} valor={[f.grupo]} aoMudar={(v) => setF({ ...f, grupo: v[0] ?? f.grupo, unidade: v[0] === 'cafe' ? 'SC' : v[0] === 'outros' ? f.unidade : 'CAB' })} />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="NCM" value={f.ncm} onChangeText={(t) => setF({ ...f, ncm: somenteDigitos(t).slice(0, 8) })} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Unidade" value={f.unidade} onChangeText={(t) => setF({ ...f, unidade: t.slice(0, 6) })} autoCapitalize="characters" />
        </View>
      </View>
      <Interruptor rotulo="Ativo" valor={f.ativo} aoMudar={(v) => setF({ ...f, ativo: v })} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo="Gravar" onPress={() => gravar(id)} carregando={gravando} />
      {p && <Botao titulo="Excluir este produto" tipo="secundario" onPress={() => excluir(p)} />}
    </View>
  );

  if (!lista) return erro ? <Aviso tipo="erro" texto={erro} /> : null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={estilos.nota}>O NCM da nota de gado e de café vem daqui. O dos insumos fica no cadastro de cada insumo.</Text>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {lista.map((p) => (
        <View key={p.id} style={estilos.caixa}>
          <Pressable onPress={() => abrir(p)} accessibilityRole="button">
            <Text style={[estilos.titulo, !p.ativo && { color: cores.textoSuave }]}>
              {p.descricao}
              {p.ativo ? '' : ' (inativo)'}
            </Text>
            <Text style={estilos.nota}>
              {rotuloGrupo(p.grupo)} · NCM {p.ncm} · {p.unidade}
            </Text>
          </Pressable>
          {aberta === p.id && formulario(p.id, p)}
        </View>
      ))}
      <View style={estilos.caixa}>
        <Pressable onPress={() => abrir(null)} accessibilityRole="button">
          <Text style={[estilos.titulo, { color: cores.primaria }]}>+ Novo produto da produção</Text>
        </Pressable>
        {aberta === 'novo' && formulario(null, null)}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  caixa: { borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao, padding: 12 },
  titulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  linha: { flexDirection: 'row', gap: 10 },
});
