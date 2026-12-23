import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Campo from './Campo';
import CaixaEscolha from './CaixaEscolha';
import SeletorLista, { type ItemLista } from './SeletorLista';
import { CampoRaca } from './CamposApoio';
import { FAIXAS_IDADE, type Sexo } from '../lib/faixas';
import { itemGadoTransfVazio, itensDoLote, itensPelosBrincos, type ItemGadoTransf } from '../lib/transferencias';
import { traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

type Props = {
  itens: ItemGadoTransf[];
  setItens: React.Dispatch<React.SetStateAction<ItemGadoTransf[]>>;
  origemId: string;
  temDestino: boolean;
  dataIso: string;
  carregarLotesOrigem: () => Promise<ItemLista[]>;
  carregarLotesDestino: () => Promise<ItemLista[]>;
};

/** V297: gado da transferência (lote inteiro, individual com ou sem brinco) por itens: quantidade, sexo, idade e raça obrigatórios; brinco ou registro se tiver; lote opcional. */
export default function ItensTransferenciaGado({ itens, setItens, origemId, temDestino, dataIso, carregarLotesOrigem, carregarLotesDestino }: Props) {
  const [buscando, setBuscando] = useState<string | null>(null);
  const [erro, setErro] = useState<{ chave: string; texto: string } | null>(null);
  const mudar = (chave: string, m: Partial<ItemGadoTransf>) => setItens((l) => l.map((x) => (x.chave === chave ? { ...x, ...m } : x)));

  async function buscar(it: ItemGadoTransf, lote = false) {
    if (!lote && !it.brincos.trim() && !it.animais.length && !it.novos.length) return;
    setErro(null);
    setBuscando(it.chave);
    try {
      const r = await (lote ? itensDoLote : itensPelosBrincos)(it, origemId, dataIso);
      if ('erro' in r) setErro({ chave: it.chave, texto: r.erro });
      else setItens((l) => l.flatMap((x) => (x.chave === it.chave ? r : [x])));
    } catch (e) {
      setErro({ chave: it.chave, texto: traduzirErro(e) });
    }
    setBuscando(null);
  }

  return (
    <View style={{ gap: 12 }}>
      {itens.map((it, i) => (
        <View key={it.chave} style={estilos.item}>
          <View style={estilos.topo}>
            <Text style={estilos.num}>Item {i + 1}</Text>
            {itens.length > 1 && (
              <Pressable onPress={() => setItens((l) => l.filter((x) => x.chave !== it.chave))} hitSlop={10} accessibilityLabel={`Tirar o item ${i + 1}`}>
                <Ionicons name="close-circle" size={26} color={cores.textoSuave} />
              </Pressable>
            )}
          </View>
          <Campo
            rotulo="Brincos ou registros (se tiver)"
            value={it.brincos}
            onChangeText={(t) => mudar(it.chave, { brincos: t, animais: [], novos: [], info: '' })}
            onBlur={() => buscar(it)}
            placeholder="Ex.: 001 a 020, 035, SCS1"
            autoCapitalize="characters"
            ajuda="Sexo, idade e raça vêm do cadastro. Animal sem brinco: use o número do sistema (nº 123) ou só a quantidade."
          />
          {buscando === it.chave && <ActivityIndicator color={cores.primaria} />}
          {it.info ? <Text style={estilos.nota}>{it.info}</Text> : null}
          {erro?.chave === it.chave && <Text style={estilos.erro}>{erro.texto}</Text>}
          <View style={estilos.grade}>
            <View style={{ width: 90 }}>
              <Campo rotulo="Qtde. *" value={it.quantidade} onChangeText={(t) => mudar(it.chave, { quantidade: t.replace(/\D/g, '').slice(0, 4) })} keyboardType="number-pad" />
            </View>
            <CaixaEscolha
              rotulo="Sexo *"
              largura={115}
              valor={it.sexo}
              fixo={it.animais.length ? (it.sexo === 'M' ? 'Machos' : 'Fêmeas') : null}
              opcoes={[{ valor: 'M', rotulo: 'Machos' }, { valor: 'F', rotulo: 'Fêmeas' }]}
              aoMudar={(v) => mudar(it.chave, { sexo: v as Sexo, faixa: '' })}
            />
            <CaixaEscolha
              rotulo="Idade *"
              largura={155}
              valor={it.faixa}
              fixo={!it.sexo ? 'escolha o sexo' : null}
              opcoes={it.sexo ? FAIXAS_IDADE[it.sexo].map((f) => ({ valor: String(f.de), rotulo: f.rotulo })) : []}
              aoMudar={(v) => mudar(it.chave, { faixa: v })}
            />
            <View style={{ width: 220 }}>
              <CampoRaca rotulo="Raça *" valorId={it.racaId} aoMudar={(v) => mudar(it.chave, { racaId: v })} />
            </View>
          </View>
          <SeletorLista rotulo="Lote de origem (opcional)" valorId={it.loteOrigem} aoMudar={(v) => mudar(it.chave, { loteOrigem: v })} carregar={carregarLotesOrigem} permitirLimpar vazio="Nenhum lote aberto aqui." />
          {it.loteOrigem ? (
            <Pressable onPress={() => buscar(it, true)} accessibilityRole="button">
              <Text style={estilos.link}>Levar o lote inteiro</Text>
            </Pressable>
          ) : null}
          {temDestino && (
            <SeletorLista rotulo="Lote de destino (opcional)" valorId={it.loteDestino} aoMudar={(v) => mudar(it.chave, { loteDestino: v })} carregar={carregarLotesDestino} permitirLimpar vazio="Nenhum lote aberto na outra fazenda." />
          )}
        </View>
      ))}
      <Pressable onPress={() => setItens((l) => [...l, itemGadoTransfVazio()])} accessibilityRole="button">
        <Text style={estilos.link}>+ Item (outro sexo, idade ou raça)</Text>
      </Pressable>
    </View>
  );
}

const estilos = StyleSheet.create({
  item: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 10 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  num: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  erro: { fontSize: tam.pequeno, color: cores.erro },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 6 },
});
