import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Aviso from './Aviso';
import Botao from './Botao';
import { traduzirErro } from '../lib/supabase';
import { doBanco, hojeBanco } from '../lib/datas';
import { formatarMoeda } from '../lib/formatos';
import { imprimirNotas } from '../lib/imprimir';
import { montarNotas, type Nota, type TituloNota } from '../lib/notasTitulos';
import { lerTitulosDasNotas } from '../lib/titulosDados';
import type { FiltroAbertos, TipoTitulo, Titulo } from '../lib/titulos';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';

type Props = {
  titulos: Titulo[];
  tipo: TipoTitulo;
  /** período de vencimento (aaaa-mm-dd) */
  de?: string | null;
  ate?: string | null;
  /** o nome do fornecedor já está no cabeçalho da tela */
  semNome?: boolean;
  subtitulo?: string;
  /** V315: com os títulos em aberto, sem eles ou só eles */
  sit?: FiltroAbertos;
};

/**
 * V307: contas pelo fornecedor (ou cliente): o nome uma vez só e, abaixo, cada nota com nº da compra, nº, data e valor
 * da NF e as parcelas, com a data do pagamento das pagas. Tocar na nota abre a compra; na parcela, o título.
 */
export default function NotasFornecedor({ titulos, tipo, de, ate, semNome, subtitulo, sit = 'com' }: Props) {
  const navegacao = useNavigation<NavPilha>();
  const [todos, setTodos] = useState<TituloNota[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const chave = titulos.map((t) => `${t.id}${t.situacao}${t.valor}${t.valor_pago}${t.data_vencimento}`).join();

  useEffect(() => {
    let vivo = true;
    setErro(null);
    setTodos(null);
    lerTitulosDasNotas(tipo, titulos)
      .then((l) => vivo && setTodos(l))
      .catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, tipo]);

  const grupos = useMemo(
    () => (todos ? montarNotas(todos, new Set(titulos.map((t) => t.id)), tipo, hojeBanco(), de, ate, sit) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todos, tipo, de, ate, sit],
  );

  if (erro) return <Aviso tipo="erro" texto={erro} />;
  if (!grupos) return <ActivityIndicator color={cores.primaria} style={{ marginVertical: 12 }} />;

  function abrir(n: Nota) {
    if (!n.origemId) return navegacao.navigate('TituloDetalhe', { id: n.parcelas[0].id });
    if (n.origem === 'compra') navegacao.navigate('CompraDetalhe', { id: n.origemId });
    else if (n.origem === 'venda') navegacao.navigate('VendaDetalhe', { id: n.origemId });
    else navegacao.navigate('FinanciamentoForm', { abrirId: n.origemId });
  }

  const nf = (n: Nota) => n.origem === 'compra' || n.origem === 'venda';
  return (
    <View style={{ gap: 10 }}>
      {grupos.map((g) => (
        <View key={g.chave} style={{ gap: 8 }}>
          {!semNome && (
            <View style={estilos.pessoa}>
              <Text style={estilos.pessoaNome}>{g.nome}</Text>
              {grupos.length > 1 && <Text style={estilos.pessoaTotal}>Em aberto {formatarMoeda(g.aberto)}</Text>}
            </View>
          )}
          {g.notas.map((n) => (
            <View key={n.chave} style={estilos.nota}>
              <Pressable onPress={() => abrir(n)} accessibilityRole="button" style={({ pressed }) => [estilos.topo, pressed && { opacity: 0.7 }]}>
                <Text style={estilos.nome}>{n.nome}</Text>
                <View style={estilos.campos}>
                  <Campo rotulo={nf(n) ? 'Nº da NF' : n.origem === 'financiamento' ? 'Contrato' : 'Documento'} valor={n.documento ?? '–'} />
                  <Campo rotulo={nf(n) ? 'Data da NF' : 'Data'} valor={doBanco(n.data) || '–'} />
                  <Campo rotulo={nf(n) ? 'Valor da NF' : 'Valor total'} valor={formatarMoeda(n.valor)} forte />
                </View>
                {n.compradoDe ? <Text style={estilos.pequeno}>Comprado de {n.compradoDe}</Text> : null}
              </Pressable>
              {n.parcelas.map((p) => (
                <Pressable key={p.id} onPress={() => navegacao.navigate('TituloDetalhe', { id: p.id })} accessibilityRole="button" style={({ pressed }) => [estilos.parcela, pressed && { backgroundColor: '#F3F6F2' }]}>
                  <Text style={estilos.ordem}>{p.rotulo}</Text>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={estilos.venc}>Vence {doBanco(p.vencimento)}</Text>
                    <Text style={[estilos.situacao, p.pago && { color: cores.primaria }, p.vencida && { color: cores.erro }]}>{p.situacao}</Text>
                  </View>
                  <Text style={estilos.valor}>{formatarMoeda(p.valor)}</Text>
                </Pressable>
              ))}
              {n.outras && <Text style={[estilos.pequeno, { padding: 10 }]}>Mais {n.outras}.</Text>}
              {n.fora > 0 && <Text style={[estilos.pequeno, { padding: 10 }]}>Mais {n.fora} {n.fora === 1 ? 'parcela' : 'parcelas'} fora do período.</Text>}
            </View>
          ))}
        </View>
      ))}
      {grupos.length > 0 && <Botao titulo={grupos.length === 1 ? `Imprimir: ${grupos[0].nome}` : 'Imprimir esta relação'} tipo="secundario" onPress={() => imprimirNotas(grupos, tipo, subtitulo)} />}
    </View>
  );
}

function Campo({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <View style={{ minWidth: 92 }}>
      <Text style={estilos.rotulo}>{rotulo}</Text>
      <Text style={[estilos.campoValor, forte && { fontWeight: '800', color: cores.primariaEscura }]}>{valor}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  pessoa: { borderBottomWidth: 2, borderBottomColor: cores.primaria, paddingBottom: 6, paddingTop: 4, gap: 2 },
  pessoaNome: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  pessoaTotal: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.textoSuave },
  nota: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, overflow: 'hidden' },
  topo: { padding: 12, gap: 6, backgroundColor: '#F4F8F1' },
  nome: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  campos: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 22, rowGap: 6 },
  rotulo: { fontSize: tam.pequeno, color: cores.textoSuave },
  campoValor: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  pequeno: { fontSize: tam.pequeno, color: cores.textoSuave },
  parcela: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cores.borda },
  ordem: { width: 58, fontSize: tam.pequeno + 1, color: cores.textoSuave, fontWeight: '600' },
  venc: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  situacao: { fontSize: tam.pequeno, color: cores.textoSuave },
  valor: { fontSize: tam.texto, fontWeight: '700', color: cores.texto, textAlign: 'right' },
});
