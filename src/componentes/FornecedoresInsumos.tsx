import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Aviso from './Aviso';
import Busca from './Busca';
import Escolha from './Escolha';
import Lista from './Lista';
import Resumo from './Resumo';
import { useSessao } from '../contexto/SessaoContext';
import { semAcento } from '../lib/codigos';
import { doBanco } from '../lib/datas';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { nomeUnidade } from '../lib/unidades';
import { textoPreco, textoQuantidade } from '../lib/ultimasCompras';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';
import { numeroCompra } from '../lib/numeroCompra';

const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const PAGINA = 1000;
const MAXIMO = 30;

type Nome = { id: string; nome: string; busca: string };
type Compra = { id: string; insumo: Nome; fornecedor: Nome; compraId: string; numero: number | null; data: string; fazendaId: string | null; texto: string };
type Grupo = Nome & { filhos: (Nome & { compras: Compra[] })[] };

/** Produtos comprados (só os do cadastro de insumos), de todas as unidades que a pessoa pode ver. */
async function carregar(categorias?: string[]): Promise<Compra[]> {
  const linhas: any[] = [];
  for (let de = 0; ; de += PAGINA) {
    let q = supabase
      .from('compra_itens')
      .select(
        'id, quantidade, unidade, conteudo_embalagem, valor_unitario, custo_unitario, insumo:insumos!inner ( id, codigo, nome, categoria, conteudo_medida ),' +
          ' compra:compras!inner ( id, numero, data, fazenda_id, situacao, pessoa:pessoas!pessoa_id ( id, nome, nome_fantasia ) )',
      )
      .neq('compra.situacao', 'cancelada');
    if (categorias) q = q.in('insumo.categoria', categorias);
    const l = await consulta<any[]>(q.order('id').range(de, de + PAGINA - 1));
    linhas.push(...l);
    if (l.length < PAGINA) break;
  }
  return linhas
    .map((x) => {
      const i = um(x.insumo);
      const c = um(x.compra);
      const p = um(c?.pessoa);
      return {
        id: x.id,
        insumo: { id: i.id, nome: i.nome, busca: semAcento(`${i.nome} ${i.codigo ?? ''}`) },
        fornecedor: { id: p?.id ?? 'sem', nome: p?.nome ?? 'Fornecedor não informado', busca: semAcento(`${p?.nome ?? 'fornecedor não informado'} ${p?.nome_fantasia ?? ''}`) },
        compraId: c.id,
        numero: c.numero,
        data: c.data,
        fazendaId: c.fazenda_id,
        texto: `${textoQuantidade(x.quantidade, x.unidade, x.conteudo_embalagem, i.conteudo_medida)} · ${textoPreco(x.valor_unitario, x.custo_unitario, x.unidade)}`,
      };
    })
    .sort((a, b) => b.data.localeCompare(a.data));
}

function agrupar(compras: Compra[], por: 'fornecedor' | 'insumo'): Grupo[] {
  const outro = por === 'fornecedor' ? 'insumo' : 'fornecedor';
  const m = new Map<string, Grupo>();
  for (const c of compras) {
    const g = m.get(c[por].id) ?? { ...c[por], filhos: [] };
    let f = g.filhos.find((x) => x.id === c[outro].id);
    if (!f) g.filhos.push((f = { ...c[outro], compras: [] }));
    f.compras.push(c);
    m.set(g.id, g);
  }
  const ordem = (a: Nome, b: Nome) => a.nome.localeCompare(b.nome, 'pt-BR');
  return [...m.values()].map((g) => ({ ...g, filhos: g.filhos.sort(ordem) })).sort(ordem);
}

/**
 * V284: quem vendeu o quê (Compras › Consultar e Cadastro de insumos › Consultar). Só mostra.
 * Por fornecedor: os insumos que ele vendeu. Por insumo: os fornecedores, só o nome.
 * Tocando no nome de dentro, aparecem as compras (data, quantidade e preço).
 */
export default function FornecedoresInsumos({ inicio = 'fornecedor', categorias, abreCompra = false }: { inicio?: 'fornecedor' | 'insumo'; categorias?: string[]; abreCompra?: boolean }) {
  const navegacao = useNavigation<NavPilha>();
  const { fazendas } = useSessao();
  const [por, setPor] = useState<'fornecedor' | 'insumo'>(inicio);
  const [busca, setBusca] = useState('');
  const [compras, setCompras] = useState<Compra[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [filho, setFilho] = useState<string | null>(null);
  const chaveCat = categorias?.join(',') ?? '';

  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      carregar(chaveCat ? chaveCat.split(',') : undefined)
        .then((l) => {
          if (!vivo) return;
          setErro(null);
          setCompras(l);
        })
        .catch((e) => vivo && setErro(traduzirErro(e)));
      return () => {
        vivo = false;
      };
    }, [chaveCat]),
  );

  const grupos = useMemo(() => agrupar(compras ?? [], por), [compras, por]);
  const termos = semAcento(busca).split(/\s+/).filter(Boolean);
  const achados = termos.length ? grupos.filter((g) => termos.every((t) => g.busca.includes(t))) : grupos;
  const mudar = (v: 'fornecedor' | 'insumo') => {
    setPor(v);
    setBusca('');
    setAberto(null);
    setFilho(null);
  };
  const tocar = (id: string, estaAberto: boolean) => {
    setAberto(estaAberto ? '' : id);
    setFilho(null);
  };

  return (
    <>
      <Escolha
        rotulo="Consultar por"
        opcoes={[{ valor: 'fornecedor', rotulo: 'Fornecedor' }, { valor: 'insumo', rotulo: 'Insumo' }]}
        valor={[por]}
        aoMudar={(v) => mudar(v[0] as 'fornecedor' | 'insumo')}
      />
      <Busca
        valor={busca}
        aoMudar={(t) => {
          setBusca(t);
          setAberto(null);
          setFilho(null);
        }}
        dica={por === 'fornecedor' ? 'Nome do fornecedor' : 'Nome ou código do insumo'}
      />
      {erro ? (
        <Aviso tipo="erro" texto={erro} />
      ) : !compras ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : achados.length === 0 ? (
        <Text style={estilos.dica}>{termos.length ? `Nenhuma compra de insumo com "${busca.trim()}".` : 'Nenhuma compra de insumo registrada.'}</Text>
      ) : (
        <>
          <Resumo
            esquerda={por === 'fornecedor' ? `${achados.length} ${achados.length === 1 ? 'fornecedor' : 'fornecedores'} de insumos` : `${achados.length} ${achados.length === 1 ? 'insumo comprado' : 'insumos comprados'}`}
            direita={por === 'fornecedor' ? 'Toque para ver os insumos' : 'Toque para ver os fornecedores'}
          />
          <Lista>
            {achados.slice(0, MAXIMO).map((g) => {
              // com um só na busca, já abre
              const estaAberto = aberto === g.id || (aberto === null && termos.length > 0 && achados.length === 1);
              return (
                <View key={g.id} style={estilos.grupo}>
                  <Pressable onPress={() => tocar(g.id, estaAberto)} accessibilityRole="button" accessibilityState={{ expanded: estaAberto }} style={({ pressed }) => [estilos.linha, pressed && estilos.tocado]}>
                    <Text style={estilos.titulo}>{g.nome}</Text>
                    <Ionicons name={estaAberto ? 'chevron-up' : 'chevron-down'} size={20} color={cores.textoSuave} />
                  </Pressable>
                  {estaAberto &&
                    g.filhos.map((f) => (
                      <View key={f.id}>
                        <Pressable onPress={() => setFilho(filho === f.id ? null : f.id)} accessibilityRole="button" accessibilityState={{ expanded: filho === f.id }} style={({ pressed }) => [estilos.linha, estilos.filho, pressed && estilos.tocado]}>
                          <Text style={estilos.filhoNome}>{f.nome}</Text>
                          <Ionicons name={filho === f.id ? 'remove' : 'add'} size={18} color={cores.primaria} />
                        </Pressable>
                        {filho === f.id &&
                          f.compras.map((c) => (
                            <Pressable
                              key={c.id}
                              disabled={!abreCompra}
                              onPress={() => navegacao.navigate('CompraDetalhe', { id: c.compraId })}
                              style={({ pressed }) => [estilos.compra, pressed && estilos.tocado]}
                            >
                              <Text style={estilos.compraTitulo}>
                                {doBanco(c.data)} · <Text style={abreCompra && estilos.link}>Compra nº {numeroCompra(c.numero, c.fazendaId)}</Text>
                                {(fazendas ?? []).length > 1 ? ` · ${nomeUnidade(c.fazendaId, fazendas ?? [])}` : ''}
                              </Text>
                              <Text style={estilos.nota}>{c.texto}</Text>
                            </Pressable>
                          ))}
                      </View>
                    ))}
                </View>
              );
            })}
          </Lista>
          {achados.length > MAXIMO && <Text style={estilos.dica}>Mostrando os {MAXIMO} primeiros. Para achar outro, digite o nome na busca.</Text>}
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  grupo: { backgroundColor: cores.cartao },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: tam.alturaToque, paddingHorizontal: tam.espaco, paddingVertical: 8 },
  tocado: { backgroundColor: '#F3F6F2' },
  titulo: { flex: 1, fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  filho: { paddingLeft: tam.espaco + 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cores.borda },
  filhoNome: { flex: 1, fontSize: tam.texto, color: cores.texto },
  compra: { paddingLeft: tam.espaco + 28, paddingRight: tam.espaco, paddingVertical: 7, gap: 2 },
  compraTitulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  link: { color: cores.primaria, textDecorationLine: 'underline' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
});
