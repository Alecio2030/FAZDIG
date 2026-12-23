import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Tela from '../componentes/Tela';
import Campo from '../componentes/Campo';
import CampoData from '../componentes/CampoData';
import Botao from '../componentes/Botao';
import Aviso from '../componentes/Aviso';
import Escolha from '../componentes/Escolha';
import Interruptor from '../componentes/Interruptor';
import Secao from '../componentes/Secao';
import ContarFoto from '../componentes/ContarFoto';
import { useSessao } from '../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../lib/datas';
import { agruparDigitacao, formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { CATEGORIAS_INSUMO } from '../lib/insumos';
import { imprimirTabela } from '../lib/imprimir';
import { perguntar } from '../lib/perguntar';
import { useSigla } from '../lib/useSigla';
import { SITUACAO_CONTAGEM, agruparItens, diferenca, linhasFolha, nomeItem, qtdItem, resumir, type Contagem, type ItemContagem } from '../lib/contagem';
import type { NavPilha, PilhaParams } from '../navegacao/rotas';
import { cores, tam } from '../tema';

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** V292 · Contagem de estoque de insumos e de gado, com o saldo à mostra ou às cegas. */
export default function ContagemEstoque() {
  const { params } = useRoute<RouteProp<PilhaParams, 'ContagemEstoque'>>();
  return params?.id ? <Contar id={params.id} soConsulta={!!params.soConsulta} /> : <Inicio />;
}

// ------------------------------------------------------------------ começar e lista
function Inicio() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'ContagemEstoque'>>();
  const { fazendas, fazendaAtiva } = useSessao();
  const lista = (fazendas ?? []).filter((f) => f.tipo !== 'particular');
  const [tipo, setTipo] = useState<string[]>([params?.tipo ?? 'insumos']);
  const [faz, setFaz] = useState<string[]>(fazendaAtiva && fazendaAtiva.tipo !== 'particular' ? [fazendaAtiva.id] : lista[0] ? [lista[0].id] : []);
  const [modo, setModo] = useState<string[]>(['saldo']);
  const [data, setData] = useState(hojeBR());
  const [cats, setCats] = useState<string[]>([]);
  const [todos, setTodos] = useState(false);
  const [anteriores, setAnteriores] = useState<any[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const gado = tipo[0] === 'gado';

  useFocusEffect(
    useCallback(() => {
      if (!faz[0]) return;
      let vivo = true;
      consulta<any[]>(supabase.from('contagens').select('id, numero, tipo, data, cega, situacao').eq('fazenda_id', faz[0]).order('numero', { ascending: false }).limit(30))
        .then((d) => vivo && setAnteriores(d))
        .catch((e) => vivo && setErro(traduzirErro(e)));
      return () => {
        vivo = false;
      };
    }, [faz]),
  );

  async function comecar() {
    setErro(null);
    if (!faz[0]) return setErro('Escolha a fazenda.');
    if (!gado && !dataValida(data)) return setErro('Informe a data da contagem.');
    setGravando(true);
    const { data: id, error } = await supabase.rpc('contagem_abrir', { p: { fazenda: faz[0], tipo: tipo[0], data: gado ? null : paraBanco(data), cega: modo[0] === 'cega', categorias: gado ? [] : cats, todos } });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    navegacao.push('ContagemEstoque', { id: id as string });
  }

  return (
    <Tela>
      {!params?.soConsulta && (
        <>
          <Escolha rotulo="O que vai contar?" opcoes={[{ valor: 'insumos', rotulo: 'Insumos' }, { valor: 'gado', rotulo: 'Gado' }]} valor={tipo} aoMudar={setTipo} />
        </>
      )}
      <Escolha rotulo="Fazenda *" opcoes={lista.map((f) => ({ valor: f.id, rotulo: f.nome }))} valor={faz} aoMudar={setFaz} />
      {!params?.soConsulta && (
        <>
          <Escolha rotulo="Lista" opcoes={[{ valor: 'saldo', rotulo: 'Com o estoque do sistema' }, { valor: 'cega', rotulo: 'Às cegas (sem o estoque)' }]} valor={modo} aoMudar={setModo} />
          <Text style={estilos.nota}>{modo[0] === 'cega' ? 'Quem conta não vê o saldo. Ele só aparece depois de "Terminar e comparar".' : 'O saldo do sistema aparece ao lado de cada item.'}</Text>
          {gado ? (
            <Text style={estilos.nota}>Conta por lote, machos e fêmeas; digitando ou por foto (ícone da câmera). A comparação é com o rebanho de hoje.</Text>
          ) : (
            <>
              <CampoData rotulo="Data da contagem *" valor={data} aoMudar={setData} />
              <Escolha rotulo="Tipos de produto (nenhum marcado = todos)" opcoes={CATEGORIAS_INSUMO.map((c) => ({ valor: c.valor, rotulo: c.rotulo }))} valor={cats} aoMudar={setCats} multiplo />
              <Interruptor rotulo="Todos os produtos do cadastro" descricao="Desligado: só os que já tiveram movimento nesta fazenda." valor={todos} aoMudar={setTodos} />
            </>
          )}
          {erro && <Aviso tipo="erro" texto={erro} />}
          <Botao titulo="Começar a contagem" onPress={comecar} carregando={gravando} />
        </>
      )}
      <Secao titulo="Contagens desta fazenda" />
      {anteriores === null ? (
        !erro && <ActivityIndicator color={cores.primaria} />
      ) : !anteriores.length ? (
        <Text style={estilos.nota}>Nenhuma contagem ainda.</Text>
      ) : (
        anteriores.map((c) => (
          <Pressable key={c.id} style={estilos.cartao} accessibilityRole="button" onPress={() => navegacao.push('ContagemEstoque', { id: c.id, soConsulta: params?.soConsulta })}>
            <Text style={estilos.titulo}>
              Nº {c.numero} · {c.tipo === 'gado' ? 'Gado' : 'Insumos'} · {doBanco(c.data)}
            </Text>
            <Text style={estilos.nota}>
              {SITUACAO_CONTAGEM[c.situacao as Contagem['situacao']]}
              {c.cega ? ' · às cegas' : ''}
            </Text>
          </Pressable>
        ))
      )}
    </Tela>
  );
}

// ------------------------------------------------------------------ contar, comparar e encerrar
function Contar({ id, soConsulta }: { id: string; soConsulta: boolean }) {
  const navegacao = useNavigation<NavPilha>();
  const { fazendas } = useSessao();
  const [c, setC] = useState<Contagem | null>(null);
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [busca, setBusca] = useState('');
  const [soDif, setSoDif] = useState(true);
  const [fora, setFora] = useState<Set<string>>(new Set()); // diferenças que não serão acertadas
  const [zerar, setZerar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fazendo, setFazendo] = useState<string | null>(null);
  const [porFoto, setPorFoto] = useState<string | null>(null); // V296: item do gado que está sendo contado por foto
  const { sigla } = useSigla(c?.fazenda_id);
  const pendentes = useRef<Record<string, string>>({});
  const faz = (fazendas ?? []).find((f) => f.id === c?.fazenda_id);
  const podeAcertar = faz?.nivel !== 'lancamento';

  const carregar = useCallback(async () => {
    try {
      const d = await consulta<Contagem>(supabase.rpc('contagem_ler', { p_id: id }));
      const n = (v: any) => (v == null ? null : Number(v));
      const x = { ...d, itens: d.itens.map((i) => ({ ...i, contado: n(i.contado), saldo: n(i.saldo), custo: n(i.custo) })) };
      setC(x);
      setTxt(Object.fromEntries(x.itens.map((i) => [i.id, i.contado == null ? '' : numeroParaCampo(i.contado)])));
      pendentes.current = {};
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [id]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  useLayoutEffect(() => {
    if (c) navegacao.setOptions({ title: `Contagem nº ${c.numero}` });
  }, [navegacao, c]);

  /** Guarda o que foi digitado (ao sair de cada campo e antes de qualquer passo). */
  async function guardar(): Promise<boolean> {
    const p = pendentes.current;
    const ids = Object.keys(p);
    if (!ids.length || !c) return true;
    const itens = ids.map((i) => ({ id: i, contado: p[i].trim() ? lerNumero(p[i]) : null, ruim: !!p[i].trim() && lerNumero(p[i]) == null }));
    if (itens.some((i) => i.ruim)) {
      setErro('Há uma quantidade que não é número.');
      return false;
    }
    pendentes.current = {};
    const { error } = await supabase.rpc('contagem_salvar', { p: { id: c.id, itens: itens.map(({ id: i, contado }) => ({ id: i, contado })) } });
    if (error) {
      pendentes.current = { ...p, ...pendentes.current };
      setErro(traduzirErro(error));
      return false;
    }
    setErro(null);
    const v = Object.fromEntries(itens.map((i) => [i.id, i.contado]));
    setC((a) => (a ? { ...a, itens: a.itens.map((i) => (i.id in v ? { ...i, contado: v[i.id] } : i)) } : a));
    return true;
  }
  async function passo(nome: string, f: () => PromiseLike<{ data?: any; error: any }>, ok?: (d: any) => string | null) {
    setErro(null);
    setAviso(null);
    setFazendo(nome);
    const r = (await guardar()) ? await f() : null;
    setFazendo(null);
    if (!r) return;
    if (r.error) return setErro(traduzirErro(r.error));
    await carregar();
    setAviso(ok?.(r.data) ?? null);
  }

  /** V296: põe o total da foto no item; com machos e fêmeas no mesmo lote, preenche os dois. */
  async function usarFoto(i: ItemContagem, total: number, femeas: number | null) {
    const par = parDoLote(i);
    const v: Record<string, string> = par && femeas != null ? { [i.sexo === 'F' ? i.id : par.id]: String(femeas), [i.sexo === 'F' ? par.id : i.id]: String(total - femeas) } : { [i.id]: String(total) };
    setTxt((m) => ({ ...m, ...v }));
    Object.assign(pendentes.current, v);
    setPorFoto(null);
    await guardar();
  }
  const parDoLote = (i: ItemContagem) => c?.itens.find((x) => x.id !== i.id && !x.insumo && x.lote === i.lote && x.sexo !== i.sexo);

  const vivos = useMemo(() => c?.itens ?? [], [c]);
  const marcados = useMemo(() => new Set(vivos.filter((i) => !fora.has(i.id)).map((i) => i.id)), [vivos, fora]);
  if (!c) return <Tela>{erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} style={{ marginTop: 24 }} />}</Tela>;

  const gado = c.tipo === 'gado';
  const encerrada = c.situacao === 'encerrada';
  const comparando = c.situacao !== 'contando';
  const edita = !encerrada && !soConsulta;
  const r = resumir(c.itens, encerrada ? new Set(c.itens.filter((i) => i.ajustado).map((i) => i.id)) : marcados, zerar && !encerrada);
  const q = semAcento(busca.trim());
  const visiveis = c.itens.filter((i) => (!q || semAcento(nomeItem(i, sigla)).includes(q)) && (!comparando || !soDif || q || diferenca(i) !== 0));

  async function encerrar() {
    const texto = gado
      ? 'O resultado fica guardado. O rebanho não muda: acerte cada diferença em Movimentações.'
      : `O estoque passa a ser o contado em ${doBanco(c!.data)}. Faltas: ${formatarMoeda(r.valorFalta)} vão para o consumo. Sobras: ${formatarMoeda(r.valorSobra)} diminuem o consumo.${zerar ? ` ${r.naoContadosComSaldo} produtos não contados ficam com zero.` : ''}`;
    if (!(await guardar())) return;
    if (!(await perguntar(gado ? 'Encerrar a contagem' : 'Acertar o estoque', texto, gado ? 'Encerrar' : 'Acertar', 'Voltar'))) return;
    await passo('encerrar', () => supabase.rpc('contagem_encerrar', { p: { id: c!.id, itens: gado ? null : [...marcados], zerar: !gado && zerar } }), (d) =>
      gado ? 'Contagem encerrada.' : `Estoque acertado: ${d?.ajustados ?? 0} produtos. Consumo ${formatarMoeda(Number(d?.consumo ?? 0))}, sobra ${formatarMoeda(Number(d?.sobra ?? 0))}.`,
    );
  }
  async function desfazer() {
    if (!(await perguntar('Desfazer a contagem', gado ? 'A contagem volta para a conferência.' : 'O estoque volta ao que era antes do acerto. As quantidades contadas ficam guardadas.', 'Desfazer', 'Voltar'))) return;
    await passo('desfazer', () => supabase.rpc('contagem_desfazer', { p_id: c!.id }), () => 'Contagem desfeita.');
  }
  async function excluir() {
    if (!(await perguntar('Excluir a contagem', `Excluir a contagem nº ${c!.numero} e as quantidades digitadas?`, 'Excluir', 'Voltar'))) return;
    const { error } = await supabase.rpc('excluir_contagem', { p_id: c!.id });
    if (error) return setErro(traduzirErro(error));
    navegacao.goBack();
  }
  function imprimir(comSaldo: boolean) {
    imprimirTabela({
      titulo: `Contagem de ${gado ? 'gado' : 'estoque'} nº ${c!.numero}`,
      subtitulo: `${faz?.nome?.replace(/\s+/g, ' ') ?? ''} · ${doBanco(c!.data)}`,
      colunas: [{ titulo: gado ? 'Curral / manga' : 'Tipo' }, { titulo: gado ? 'Lote' : 'Produto' }, { titulo: 'Un.' }, ...(comSaldo ? [{ titulo: 'Sistema', direita: true }] : []), { titulo: 'Contado', direita: true }, { titulo: 'Observação' }],
      linhas: linhasFolha(c!, comSaldo, sigla),
      rodape: 'Contado por: ____________________________     Data: ____/____/______     Assinatura: ____________________________',
    });
  }

  return (
    <Tela>
      <View style={estilos.cartao}>
        <Text style={estilos.titulo}>
          {gado ? 'Gado' : 'Insumos'} · {doBanco(c.data)}
        </Text>
        <Text style={estilos.nota}>
          {faz?.nome?.replace(/\s+/g, ' ')} · {SITUACAO_CONTAGEM[c.situacao]}
          {c.cega ? ' · às cegas' : ''}
        </Text>
        <Text style={estilos.nota}>
          {formatarNumero(r.contados)} contados · {formatarNumero(r.naoContados)} sem contar
        </Text>
      </View>

      <View style={estilos.botoes}>
        {c.ve_saldo && (
          <View style={{ flex: 1, minWidth: 150 }}>
            <Botao titulo="Imprimir com saldo" tipo="secundario" onPress={() => imprimir(true)} />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 150 }}>
          <Botao titulo="Imprimir às cegas" tipo="secundario" onPress={() => imprimir(false)} />
        </View>
      </View>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}

      {comparando && (
        <View style={[estilos.cartao, { backgroundColor: cores.sucessoFundo }]}>
          <Text style={estilos.titulo}>Resultado</Text>
          <Text style={estilos.texto}>
            Certos: {formatarNumero(r.iguais)} · com falta: {formatarNumero(r.faltou)} · com sobra: {formatarNumero(r.sobrou)}
          </Text>
          {!gado && (
            <Text style={estilos.texto}>
              Faltas {formatarMoeda(r.valorFalta)} (consumo) · sobras {formatarMoeda(r.valorSobra)}
            </Text>
          )}
          {r.semPreco > 0 && <Text style={[estilos.nota, { color: cores.erro }]}>{r.semPreco === 1 ? '1 produto está' : `${r.semPreco} produtos estão`} sem preço: a quantidade acerta, mas o consumo fica com valor zero.</Text>}
        </View>
      )}
      {comparando && <Escolha opcoes={[{ valor: 'dif', rotulo: 'Só as diferenças' }, { valor: 'todos', rotulo: 'Todos' }]} valor={[soDif ? 'dif' : 'todos']} aoMudar={(v) => setSoDif(v[0] === 'dif')} />}
      <Campo rotulo="Procurar" value={busca} onChangeText={setBusca} placeholder={gado ? 'Lote' : 'Nome do produto'} />

      {agruparItens(visiveis).map((g) => (
        <View key={g.grupo} style={{ gap: 6 }}>
          <Secao titulo={g.grupo} />
          {g.itens.map((i) => (
            <React.Fragment key={i.id}>
            <Linha
              i={i}
              nome={nomeItem(i, sigla)}
              texto={txt[i.id] ?? ''}
              edita={edita}
              mostraSaldo={c.ve_saldo}
              comparando={comparando}
              marcado={encerrada ? i.ajustado : !fora.has(i.id)}
              aoMarcar={edita && comparando && !gado && podeAcertar ? () => setFora((s) => { const n = new Set(s); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; }) : undefined}
              aoMudar={(t) => {
                setTxt((m) => ({ ...m, [i.id]: t }));
                pendentes.current[i.id] = t;
              }}
              aoSair={guardar}
              aoFoto={edita && gado ? () => setPorFoto((x) => (x === i.id ? null : i.id)) : undefined}
            />
            {edita && gado && porFoto === i.id && <ContarFoto aberto separarSexo={!!parDoLote(i)} aoUsar={(r) => usarFoto(i, r.total, r.femeas)} aoFechar={() => setPorFoto(null)} />}
            </React.Fragment>
          ))}
        </View>
      ))}
      {!visiveis.length && <Text style={estilos.nota}>{comparando && soDif && !q ? 'Nenhuma diferença no que foi contado.' : 'Nada encontrado.'}</Text>}

      {erro && <Aviso tipo="erro" texto={erro} />}
      {edita && c.situacao === 'contando' && (
        <>
          <Text style={estilos.nota}>O que você digita fica guardado. Pode sair e continuar depois. Em branco = não contado; se não tem nada, digite 0.</Text>
          <Botao titulo="Terminar e comparar" onPress={() => passo('comparar', () => supabase.rpc('contagem_comparar', { p_id: c.id }))} carregando={fazendo === 'comparar'} />
        </>
      )}
      {edita && comparando && (
        <>
          {gado ? (
            <>
              <Text style={estilos.nota}>O rebanho não muda sozinho: cada cabeça precisa do motivo (morte, venda, transferência, nascimento ou compra).</Text>
              <Botao titulo="Acertar em Movimentações" tipo="secundario" onPress={() => navegacao.push('MovimentacaoForm', {})} />
            </>
          ) : (
            r.naoContadosComSaldo > 0 && podeAcertar && (
              <Interruptor rotulo="Zerar os que não foram contados" descricao={`${r.naoContadosComSaldo} com saldo no sistema e sem contagem. Desligado: ficam como estão.`} valor={zerar} aoMudar={setZerar} />
            )
          )}
          {podeAcertar ? (
            <Botao titulo={gado ? 'Encerrar a contagem' : 'Acertar o estoque pela contagem'} onPress={encerrar} carregando={fazendo === 'encerrar'} />
          ) : (
            <Text style={estilos.nota}>Quem tem acesso completo acerta o estoque.</Text>
          )}
        </>
      )}
      {encerrada && !soConsulta && podeAcertar && <Botao titulo="Desfazer esta contagem" tipo="perigo" onPress={desfazer} carregando={fazendo === 'desfazer'} />}
      {edita && podeAcertar && <Botao titulo="Excluir a contagem" tipo="perigo" onPress={excluir} />}
    </Tela>
  );
}

function Linha({ i, nome, texto, edita, mostraSaldo, comparando, marcado, aoMarcar, aoMudar, aoSair, aoFoto }: {
  i: ItemContagem; nome: string; texto: string; edita: boolean; mostraSaldo: boolean; comparando: boolean; marcado: boolean; aoMarcar?: () => void; aoMudar: (t: string) => void; aoSair: () => void; aoFoto?: () => void;
}) {
  const d = diferenca(i);
  return (
    <View style={estilos.linha}>
      {aoMarcar && d ? (
        <Pressable onPress={aoMarcar} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: marcado }} accessibilityLabel={`Acertar ${nome}`}>
          <Ionicons name={marcado ? 'checkbox' : 'square-outline'} size={26} color={cores.primaria} />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={estilos.nome}>{nome}</Text>
        {mostraSaldo && <Text style={estilos.nota}>Sistema: {qtdItem(i.saldo, i) || '0'}</Text>}
        {comparando && d ? (
          <Text style={[estilos.nota, { fontWeight: '700', color: d < 0 ? cores.erro : cores.primaria }]}>
            {d < 0 ? 'Falta' : 'Sobra'} {qtdItem(Math.abs(d), i)}
            {i.custo ? ` · ${formatarMoeda(Math.abs(d) * i.custo)}` : ''}
            {comparando && !edita && i.insumo && !marcado ? ' · não acertado' : ''}
          </Text>
        ) : null}
      </View>
      {aoFoto && (
        <Pressable onPress={aoFoto} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Contar por foto: ${nome}`}>
          <Ionicons name="camera" size={28} color={cores.primaria} />
        </Pressable>
      )}
      {edita ? (
        <TextInput
          style={estilos.entrada}
          value={texto}
          onChangeText={(t) => aoMudar(i.insumo ? agruparDigitacao(t) : t.replace(/\D/g, ''))}
          onBlur={aoSair}
          keyboardType={i.insumo ? 'decimal-pad' : 'number-pad'}
          selectTextOnFocus
          autoComplete="off"
          placeholder={i.insumo ? i.unidade ?? '' : 'cab.'}
          placeholderTextColor={cores.textoSuave}
          accessibilityLabel={`Contado de ${nome}`}
        />
      ) : (
        <Text style={estilos.nome}>{i.contado == null ? 'não contado' : qtdItem(i.contado, i)}</Text>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 4 },
  titulo: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.primariaEscura },
  texto: { fontSize: tam.texto, color: cores.texto, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  botoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10 },
  nome: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
  entrada: { width: 110, borderWidth: 1, borderColor: cores.borda, borderRadius: tam.raio, paddingHorizontal: 10, paddingVertical: 10, fontSize: tam.texto, color: cores.texto, textAlign: 'right', backgroundColor: '#fff' },
});
