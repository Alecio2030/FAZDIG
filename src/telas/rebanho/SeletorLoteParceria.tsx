import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from '../../componentes/Campo';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { consulta, supabase } from '../../lib/supabase';
import { nomeDoLote } from '../../lib/lotes';
import { cores, tam } from '../../tema';

type Props = {
  fid: string;
  sigla?: string | null;
  /** nº do lote (texto); vazio quando os itens estão em lotes diferentes */
  valor: string;
  aoMudar: (numero: string) => void;
  /** V215: lote encontrado (ativo): os dados dele para preencher a parceria */
  aoAchar?: (l: LoteDaParceria) => void;
};

/** V215: o que a parceria puxa do lote. */
export type LoteDaParceria = {
  numero: number;
  sexo: 'M' | 'F' | null;
  nascimento: string | null;
  racaId: string | null;
  ferroId: string | null;
  individual: boolean;
  parceiroId: string | null;
  /** animais ativos no lote que ainda não são de nenhuma parceria */
  livres: number;
  pesoTotal: number | null;
  pesoMedio: number | null;
  pesagemNumero: number | null;
};

/**
 * V212 · Parceria: o lote da parceria (vale para todos os itens; cada item ainda pode ter o seu).
 * Digita o nº ou escolhe um lote ativo. Lote que não existe é cadastrado ao registrar, com as letras do parceiro.
 */
export default function SeletorLoteParceria({ fid, sigla, valor, aoMudar, aoAchar }: Props) {
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const n = Number(valor);
    if (!n) return setInfo(null);
    let vivo = true;
    supabase
      .from('lotes')
      .select('*')
      .eq('fazenda_id', fid)
      .eq('numero', n)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!vivo) return;
        if (!data) return setInfo('Lote novo: será cadastrado ao registrar, com as letras do parceiro (complete-o depois em Pecuário › Lotes).');
        if (data.situacao !== 'ativo') return setInfo(`O lote ${nomeDoLote(data, sigla)} está extinto. Use outro número.`);
        // V215: puxa os dados do lote (animais que já estão nele, sexo, idade, raça, ferro, peso e pesagem)
        try {
          const an = await consulta<any[]>(supabase.from('animais').select('id').eq('lote_id', data.id).eq('situacao', 'ativo').limit(5000));
          let emParceria = 0;
          if (an.length) {
            const mi = await consulta<any[]>(
              supabase.from('movimentacao_itens').select('animal_id, mov:movimentacoes!inner ( tipo )').in('animal_id', an.map((a) => a.id)).eq('mov.tipo', 'entrada_parceria'),
            );
            emParceria = new Set(mi.map((x) => x.animal_id)).size;
          }
          const ini = (await supabase.from('lote_pesos').select('peso_total, peso_medio').eq('lote_id', data.id).eq('inicial', true).maybeSingle()).data;
          const pes = data.pesagem_inicial_id ? (await supabase.from('pesagens').select('numero').eq('id', data.pesagem_inicial_id).maybeSingle()).data : null;
          if (!vivo) return;
          const livres = an.length - emParceria;
          const pt = ini?.peso_total ?? data.peso_inicial_total;
          const pm = ini?.peso_medio ?? data.peso_inicial_medio;
          aoAchar?.({
            numero: data.numero,
            sexo: data.sexo ? (String(data.sexo).trim() as 'M' | 'F') : null,
            nascimento: data.nascimento_ref,
            racaId: data.raca_id,
            ferroId: data.ferro_id,
            individual: !!data.controle_individual,
            parceiroId: data.pessoa_terceiro_id,
            livres,
            pesoTotal: pt != null ? Number(pt) : null,
            pesoMedio: pm != null ? Number(pm) : null,
            pesagemNumero: pes?.numero ?? null,
          });
          setInfo(`✓ ${nomeDoLote(data, sigla)} · dados do lote preenchidos abaixo${livres > 0 ? ` · ${livres} ${livres === 1 ? 'animal já está' : 'animais já estão'} no lote` : ''}. Confira.`);
        } catch (e) {
          setInfo(`✓ ${nomeDoLote(data, sigla)}`);
        }
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor, fid, sigla]);

  const carregar = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('lotes').select('id, numero, prefixo, descricao').eq('fazenda_id', fid).eq('situacao', 'ativo').order('numero', { ascending: false }).limit(200));
    return d.map((l) => ({ id: String(l.numero), titulo: nomeDoLote(l, sigla) }));
  }, [fid, sigla]);

  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Lote da parceria</Text>
      <View style={estilos.linha}>
        <View style={{ width: 130 }}>
          <Campo rotulo="Lote nº" value={valor} onChangeText={(t) => aoMudar(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="Opcional" />
        </View>
        <View style={{ flex: 1 }}>
          <SeletorLista rotulo="ou escolha um lote" valorId={valor || null} aoMudar={(v) => aoMudar(v ?? '')} carregar={carregar} permitirLimpar vazio="Nenhum lote ativo nesta fazenda." />
        </View>
      </View>
      {info ? <Text style={estilos.info}>{info}</Text> : <Text style={estilos.info}>Vale para todos os itens abaixo (cada item pode ter outro). Sem lote, informe depois na consulta da parceria.</Text>}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 8, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura },
  linha: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  info: { fontSize: tam.pequeno, color: cores.textoSuave },
});
