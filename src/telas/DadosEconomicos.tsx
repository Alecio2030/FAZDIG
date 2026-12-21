import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Tela from '../componentes/Tela';
import Aviso from '../componentes/Aviso';
import Secao from '../componentes/Secao';
import TabelaResumo from '../componentes/TabelaResumo';
import MercadoSecao from '../componentes/MercadoSecao';
import { ROTULO_CATEGORIA, lerEstoques, lerResultadoAberto, linhasRebanho, type LinhaResultado, type ResumoEstoques } from '../lib/resumos';
import { traduzirErro } from '../lib/supabase';
import { doBanco } from '../lib/datas';
import { formatarMoeda, formatarNumero, formatarQtd } from '../lib/formatos';
import { cores, tam } from '../tema';

/**
 * Dados Econômicos (página de rosto, só para os Produtores). V261: resultado do período em aberto.
 * V262: estoque da produção (café por espécie, valorizado pela cotação, e outras culturas), rebanho próprio por faixa e insumos.
 * V263: mercado (preços Conab/Cooabriel/informados, índices do Banco Central, dólar PTAX e relações de troca) em MercadoSecao.
 */
export default function DadosEconomicos() {
  const [linhas, setLinhas] = useState<LinhaResultado[] | null>(null);
  const [est, setEst] = useState<ResumoEstoques | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    const [r, e] = await Promise.allSettled([lerResultadoAberto(), lerEstoques()]);
    if (r.status === 'fulfilled') setLinhas(r.value);
    else {
      setLinhas([]);
      setErro(traduzirErro(r.reason));
    }
    if (e.status === 'fulfilled') setEst(e.value);
    else setErro(traduzirErro(e.reason));
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const ini = linhas?.[0]?.inicio;
  const col = (a: string) => linhas?.find((l) => l.atividade === a);
  // V285: receitas e custos por atividade, um embaixo do outro, e o resultado (azul = positivo, vermelho = negativo)
  const partes = [
    { rotulo: 'Receita Pecuária', valor: col('Pecuária')?.receitas ?? 0 },
    { rotulo: 'Receita Agrícola', valor: col('Agrícola')?.receitas ?? 0 },
    { rotulo: 'Demais receitas', valor: col('Outras')?.receitas ?? 0 },
    { rotulo: 'Custo Pecuária', valor: col('Pecuária')?.custos ?? 0, separa: true },
    { rotulo: 'Custo Agrícola', valor: col('Agrícola')?.custos ?? 0 },
    { rotulo: 'Outros custos e despesas', valor: col('Outras')?.custos ?? 0 },
  ];
  const resultado = col('Total')?.resultado ?? 0;

  const categorias = useMemo(() => {
    const m = new Map<string, ResumoEstoques['insumos']>();
    for (const i of est?.insumos ?? []) m.set(i.categoria, [...(m.get(i.categoria) ?? []), i]);
    return [...m.entries()].map(([chave, itens]) => ({ chave, rotulo: ROTULO_CATEGORIA[chave] ?? chave, itens })).sort((a, b) => a.rotulo.localeCompare(b.rotulo));
  }, [est]);

  const reb = est ? linhasRebanho(est.rebanho) : null;
  const semProducao = est && !est.cafe.length && !est.producao.length;
  const totalCafe = (est?.cafe ?? []).reduce((s, c) => s + (c.preco != null ? c.sacas * c.preco : 0), 0);

  return (
    <Tela
      atualizando={atualizando}
      aoAtualizar={async () => {
        setAtualizando(true);
        await carregar();
        setAtualizando(false);
      }}
    >
      {erro && <Aviso tipo="erro" texto={erro} />}

      {/* ===== Resultado do período em aberto ===== */}
      <Secao titulo="Resultado" />
      {linhas === null ? (
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 30 }} />
      ) : linhas.length > 0 ? (
        <>
          <View style={estilos.cartao}>
            {partes.map((x) => (
              <View key={x.rotulo} style={[estilos.linha, x.separa && estilos.separa]}>
                <Text style={estilos.parte}>{x.rotulo}</Text>
                <Text style={estilos.qtd}>{formatarMoeda(x.valor)}</Text>
              </View>
            ))}
            <View style={[estilos.linha, estilos.separa]}>
              <Text style={estilos.resultado}>Resultado</Text>
              <Text style={[estilos.resultado, { color: resultado < 0 ? VERMELHO : AZUL }]}>{formatarMoeda(resultado)}</Text>
            </View>
          </View>
          <Text style={estilos.nota}>
            Período em aberto: {ini ? `de ${doBanco(ini)} até hoje` : 'desde o início do sistema'}. Outros custos e despesas: operacionais, financeiras e outras das fazendas e o Administrativo. Os detalhes estão em Financeiro › Resultado da atividade.
          </Text>
        </>
      ) : null}

      {est && (
        <>
          {/* ===== Estoque da produção ===== */}
          <Secao titulo="Estoque da produção" />
          {semProducao ? (
            <Text style={estilos.nota}>Sem café nem grãos em estoque.</Text>
          ) : (
            <View style={estilos.cartao}>
              {est.cafe.map((c) => (
                <View key={c.especie} style={estilos.linha}>
                  <Text style={estilos.rotulo}>Café {c.especie.toLowerCase() === 'café' ? '' : c.especie}</Text>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={estilos.qtd}>{formatarQtd(c.sacas, 2)} sc</Text>
                    {c.preco != null && <Text style={estilos.valor}>{formatarMoeda(c.sacas * c.preco)}</Text>}
                  </View>
                </View>
              ))}
              {est.producao.map((p) => (
                <View key={p.cultura} style={estilos.linha}>
                  <Text style={estilos.rotulo}>{p.cultura}</Text>
                  <Text style={estilos.qtd}>{formatarQtd(p.sacas, 2)} sc</Text>
                </View>
              ))}
              {totalCafe > 0 && est.cotacao && (
                <Text style={estilos.nota}>
                  Conilon pela cotação {est.cotacao.fonte} (tipo {est.cotacao.tipo}) de {doBanco(est.cotacao.data)}: {formatarMoeda(est.cotacao.preco)} a saca.
                </Text>
              )}
            </View>
          )}
          {est.cotacao && semProducao && (
            <Text style={estilos.nota}>
              Conilon hoje: {formatarMoeda(est.cotacao.preco)} a saca ({est.cotacao.fonte}, tipo {est.cotacao.tipo}, {doBanco(est.cotacao.data)}).
            </Text>
          )}

          {/* ===== Rebanho ===== */}
          {reb && (
            <>
              <Secao titulo={`Rebanho: ${formatarNumero(reb.machos + reb.femeas)} cabeças`} />
              <TabelaResumo
                colunas={['Machos', 'Fêmeas', 'Total']}
                formato={(v) => formatarNumero(v)}
                linhas={[
                  ...reb.faixas.map((f) => ({ chave: f.rotulo, rotulo: f.rotulo, valores: [f.m, f.f, f.m + f.f] })),
                  { chave: 'total', rotulo: 'Total', total: true, valores: [reb.machos, reb.femeas, reb.machos + reb.femeas] },
                ]}
              />
              <Text style={estilos.nota}>
                Gado próprio de todas as fazendas{est.em_terceiros > 0 ? `, com ${formatarNumero(est.em_terceiros)} cabeças em poder de terceiros` : ''}. Não entra o gado de parceiros que está nas fazendas.
              </Text>
            </>
          )}

          {/* ===== Insumos ===== */}
          <Secao titulo="Estoque de insumos" />
          {categorias.length === 0 ? (
            <Text style={estilos.nota}>Sem insumos em estoque.</Text>
          ) : (
            categorias.map((c) => (
              <View key={c.chave} style={estilos.cartao}>
                <Pressable onPress={() => setAberta(aberta === c.chave ? null : c.chave)} style={estilos.linha} accessibilityRole="button" accessibilityLabel={`${c.rotulo}, ${c.itens.length} itens`}>
                  <Text style={estilos.categoria}>{c.rotulo}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={estilos.nota}>{c.itens.length} {c.itens.length === 1 ? 'item' : 'itens'}</Text>
                    <Ionicons name={aberta === c.chave ? 'chevron-up' : 'chevron-down'} size={18} color={cores.textoSuave} />
                  </View>
                </Pressable>
                {aberta === c.chave &&
                  c.itens.map((i) => (
                    <View key={i.nome} style={estilos.linhaItem}>
                      <Text style={estilos.item} numberOfLines={2}>{i.nome}</Text>
                      <Text style={estilos.qtd}>
                        {formatarQtd(i.quantidade)} {i.unidade}
                      </Text>
                    </View>
                  ))}
              </View>
            ))
          )}
        </>
      )}

      <MercadoSecao />
    </Tela>
  );
}

const AZUL = '#1D4ED8';
const VERMELHO = '#C62828';

const estilos = StyleSheet.create({
  parte: { fontSize: tam.texto, color: cores.texto, flex: 1 },
  separa: { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 6 },
  resultado: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 30 },
  linhaItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 6 },
  rotulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  categoria: { fontSize: tam.texto, fontWeight: '700', color: cores.primariaEscura },
  item: { fontSize: tam.pequeno + 1, color: cores.texto, flex: 1 },
  qtd: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  valor: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
});
