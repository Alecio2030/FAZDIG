import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Secao from './Secao';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import Escolha from './Escolha';
import CepeaWidget from './CepeaWidget';
import {
  ROTULO_UNIDADE, UFS, buscarMercadoAgora, lerMercado, precosParaUF, relacoesTroca, salvarPrecoInformado, textoIndice,
  type DadosMercado, type PrecoMercado,
} from '../lib/mercado';
import { traduzirErro } from '../lib/supabase';
import { doBanco } from '../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, mascaraMoeda, moedaParaCampo } from '../lib/formatos';
import { cores, tam } from '../tema';

/**
 * V263: Mercado dos Dados Econômicos. Preços pela UF do Produtor (informado > Conab da UF > Conab do vizinho; conilon pela Cooabriel),
 * índices do Banco Central (o dólar é o fechamento PTAX) e relações de troca. Tocando num preço, o Produtor informa o da praça dele.
 */
export default function MercadoSecao() {
  const [dados, setDados] = useState<DadosMercado | null>(null);
  const [uf, setUf] = useState<string | null>(null);
  const [trocarUf, setTrocarUf] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [valor, setValor] = useState('');
  const [peso, setPeso] = useState('');
  const [gravando, setGravando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const d = await lerMercado();
      setDados(d);
      setUf((u) => u ?? d.ufPadrao);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const precos = useMemo(() => (dados && uf ? precosParaUF(dados, uf) : []), [dados, uf]);
  const relacoes = useMemo(() => relacoesTroca(precos), [precos]);

  async function buscar() {
    setErro(null);
    setAviso(null);
    setBuscando(true);
    const r = await buscarMercadoAgora();
    setBuscando(false);
    if (r.erro) return setErro(r.erro);
    if (!r.conab) setAviso('A Conab não respondeu agora (o portal dela às vezes fica fora do ar): ficam os últimos preços bons.');
    if (!r.bcb) setErro('O Banco Central não respondeu agora: ficam os últimos índices.');
    await carregar();
  }

  function abrir(p: PrecoMercado) {
    if (editando === p.produto.chave) return setEditando(null);
    setEditando(p.produto.chave);
    setValor(p.informado ? moedaParaCampo(p.informado.preco) : '');
    setPeso(p.informado?.peso_kg ? formatarNumero(p.informado.peso_kg) : '');
  }

  async function gravar(chave: string, tirar = false) {
    setErro(null);
    const v = tirar ? null : lerNumero(valor);
    if (!tirar && !(v && v > 0)) return setErro('Informe o preço.');
    setGravando(true);
    try {
      await salvarPrecoInformado(chave, v, tirar ? null : lerNumero(peso));
      setEditando(null);
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setGravando(false);
  }

  if (!dados) {
    return (
      <>
        <Secao titulo="Mercado" />
        {erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} />}
      </>
    );
  }

  return (
    <>
      <Secao titulo="Mercado" />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="info" texto={aviso} />}

      {/* ===== Preços ===== */}
      <View style={estilos.linha}>
        <Text style={estilos.subtitulo}>Preços ao produtor · {uf}</Text>
        <Pressable onPress={() => setTrocarUf(!trocarUf)} accessibilityRole="button">
          <Text style={estilos.link}>{trocarUf ? 'Fechar' : 'Trocar o estado'}</Text>
        </Pressable>
      </View>
      {trocarUf && (
        <Escolha
          rotulo="Estado"
          opcoes={UFS.map((u) => ({ valor: u, rotulo: u }))}
          valor={uf ? [uf] : []}
          aoMudar={(v) => {
            setUf(v[0]);
            setTrocarUf(false);
          }}
        />
      )}
      <View style={estilos.cartao}>
        {precos.map((p, i) => (
          <View key={p.produto.chave} style={[i > 0 && estilos.divisa]}>
            <Pressable onPress={() => abrir(p)} style={estilos.preco} accessibilityRole="button" accessibilityLabel={`${p.produto.nome}: ${p.preco ? formatarMoeda(p.preco) : 'sem preço'}`}>
              <View style={{ flex: 1 }}>
                <Text style={estilos.nome}>{p.produto.nome}</Text>
                <Text style={estilos.fonte} numberOfLines={2}>
                  {p.fonte}
                  {p.data ? ` ${doBanco(p.data)}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {p.preco != null ? (
                  <>
                    <Text style={estilos.valor}>{formatarMoeda(p.preco)}</Text>
                    <Text style={estilos.fonte}>
                      {ROTULO_UNIDADE[p.produto.unidade]}
                      {p.variacao != null && Math.abs(p.variacao) >= 0.05 ? ` · ${p.variacao > 0 ? '▲' : '▼'} ${Math.abs(p.variacao).toFixed(1).replace('.', ',')}%` : ''}
                    </Text>
                    {p.porArroba != null && <Text style={estilos.fonte}>{formatarMoeda(p.porArroba)} por @ · {formatarMoeda(p.porKg)} por kg</Text>}
                  </>
                ) : (
                  <Ionicons name="create-outline" size={20} color={cores.textoSuave} />
                )}
              </View>
            </Pressable>
            {editando === p.produto.chave && (
              <View style={estilos.editor}>
                <Campo rotulo={`Preço da sua praça (${ROTULO_UNIDADE[p.produto.unidade]})`} value={valor} onChangeText={(t) => setValor(mascaraMoeda(t))} keyboardType="number-pad" />
                {p.produto.cabeca && (
                  <Campo rotulo="Peso médio (kg), para mostrar o preço por @ e por kg" value={peso} onChangeText={setPeso} keyboardType="decimal-pad" />
                )}
                <Botao titulo="Gravar o preço" onPress={() => gravar(p.produto.chave)} carregando={gravando} />
                {p.informado && <Botao titulo="Tirar o preço informado (volta o da Conab)" tipo="texto" onPress={() => gravar(p.produto.chave, true)} />}
              </View>
            )}
          </View>
        ))}
      </View>
      <Text style={estilos.nota}>
        Conab: preço recebido pelo produtor, por semana (convertido do kg para a unidade). Sem preço no estado, vale o do estado vizinho. O preço que você informar vale mais que o da Conab. Conilon: Cooabriel (ou o informado em Agrícola › Cotação do conilon).
      </Text>

      {/* ===== V264: quadro oficial do CEPEA ===== */}
      <CepeaWidget />

      {/* ===== Índices ===== */}
      <Text style={estilos.subtitulo}>Indicadores (Banco Central)</Text>
      <View style={estilos.cartao}>
        {dados.indices.map((x, i) => {
          const t = textoIndice(x);
          const subiu = x.valor_anterior != null && x.valor > x.valor_anterior;
          const caiu = x.valor_anterior != null && x.valor < x.valor_anterior;
          return (
            <View key={x.serie} style={[estilos.preco, i > 0 && estilos.divisa]}>
              <View style={{ flex: 1 }}>
                <Text style={estilos.nome}>{x.nome}</Text>
                <Text style={estilos.fonte}>{t.quando}</Text>
              </View>
              <Text style={estilos.valor}>
                {t.valor}
                {subiu ? ' ▲' : caiu ? ' ▼' : ''}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={estilos.nota}>O dólar é o fechamento oficial (PTAX) do Banco Central; durante o dia vale o do dia anterior.</Text>

      {/* ===== Relações de troca ===== */}
      <Text style={estilos.subtitulo}>Relações de troca · {uf}</Text>
      <View style={estilos.cartao}>
        {relacoes.map((r, i) => (
          <View key={r.nome} style={[estilos.preco, i > 0 && estilos.divisa]}>
            <View style={{ flex: 1 }}>
              <Text style={estilos.nome}>{r.nome}</Text>
              <Text style={estilos.fonte}>{r.falta ?? r.texto}</Text>
            </View>
            <Text style={estilos.valor}>{r.valor != null ? formatarNumero(r.valor, 2) : '–'}</Text>
          </View>
        ))}
      </View>

      <Botao titulo="Buscar preços e índices agora" tipo="secundario" onPress={buscar} carregando={buscando} />
      {dados.atualizado && <Text style={estilos.nota}>Última busca: {doBanco(dados.atualizado.slice(0, 10))} às {new Date(dados.atualizado).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O sistema busca sozinho todo dia útil às 18h37.</Text>}
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  subtitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura, marginTop: 4 },
  link: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 12 },
  divisa: { borderTopWidth: 1, borderTopColor: cores.borda },
  preco: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  nome: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  fonte: { fontSize: tam.pequeno, color: cores.textoSuave },
  valor: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.texto },
  editor: { gap: 8, paddingBottom: 12 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
