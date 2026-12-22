import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco, hojeBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../../lib/formatos';
import { somarDias } from '../../lib/reproducao';
import { nomeLote } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import { perguntar } from '../../lib/perguntar';
import { compartilharTexto } from '../../lib/web';
import { Alert } from '../../lib/alerta';
import { abrirEnvio } from '../../lib/contratosDados';
import CustoTrato from '../../componentes/CustoTrato';
import { NOTAS_COCHO, montarMapa, textoCocho, textoMapa } from '../../lib/mapaTrato';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

type ItemTrato = {
  id: string;
  ordem: number;
  nome: string;
  kg_previsto: number;
  kg_servido: number;
  falta_kg: number;
  sem_estoque: string | null;
  insumo_id: string | null;
  mistura: string | null;
};
type Trato = {
  id: string;
  data: string;
  cabecas: number;
  situacao: string;
  observacoes: string | null;
  dieta_id: string | null;
  lote_id: string;
  peso_medio: number | null;
  fator_cocho: number;
  /** V222: dia e fase da adaptação (null = dieta completa) */
  adaptacao_dia: number | null;
  adaptacao_texto: string | null;
  valor_custo: number;
  valor_cobrado: number;
  lote: { numero: number; descricao: string | null; manga_id: string | null; manga: { nome: string } | null } | null;
  dieta: { numero: number; tratos_dia: number | null } | null;
  itens: ItemTrato[];
};
type Leitura = { id: string; numero: number; nota: number; curral_id: string | null; lote_id: string | null; observacoes: string | null };

const SITUACAO: Record<string, string> = { automatico: 'Pela dieta', corrigido: 'Corrigido', sem_trato: 'Não houve trato' };
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const VISOES = [
  { valor: 'trato', rotulo: 'Trato por lote' },
  { valor: 'mapa', rotulo: 'Mapa do trato' },
  { valor: 'cocho', rotulo: 'Leitura de cocho' },
  { valor: 'custo', rotulo: 'Custo e parceiros' },
];
const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const pct = (f: number) => {
  const p = Math.round((f - 1) * 1000) / 10;
  return `${p > 0 ? '+' : ''}${formatarNumero(p, 1)}%`;
};

/**
 * V175: Pecuário › Trato do dia. O trato de cada lote com dieta "fornecer sozinho" já vem lançado
 * (o sistema gera todo dia e baixa o estoque). Aqui só se corrige a exceção.
 * V221: o trato acompanha o peso médio do lote; mistura feita na fazenda sai pelos componentes;
 * mapa do trato por curral e por trato; leitura de cocho até 3 vezes ao dia (a 1ª ajusta o trato do dia).
 */
export default function TratoDia() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'TratoDia'>>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const [data, setData] = useState(params?.data ?? hojeBanco());
  const [visao, setVisao] = useState<string[]>(['trato']);
  const [tratos, setTratos] = useState<Trato[] | null>(null);
  const [edicao, setEdicao] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gravando, setGravando] = useState<string | null>(null);
  // mapa
  const [numTrato, setNumTrato] = useState<string[]>(['1']);
  // cocho
  const [leituras, setLeituras] = useState<Leitura[]>([]);
  const [numLeitura, setNumLeitura] = useState<string[]>(['1']);
  const [porLote, setPorLote] = useState<string[]>([]);
  const [currais, setCurrais] = useState<{ id: string; nome: string }[]>([]);
  const hoje = hojeBanco();

  const carregar = useCallback(async () => {
    if (!fid) return;
    setErro(null);
    setTratos(null);
    try {
      await supabase.rpc('gerar_fornecimentos', { p_fazenda: fid }); // o que faltar até hoje (normalmente já rodou de madrugada)
      let dia = data;
      if (params?.id) {
        const { data: f } = await supabase.from('fornecimentos').select('data').eq('id', params.id).maybeSingle();
        if (f?.data && f.data !== data) {
          dia = f.data;
          setData(f.data);
        }
      }
      const l = await consulta<any[]>(
        supabase
          .from('fornecimentos')
          .select(
            'id, data, cabecas, situacao, observacoes, dieta_id, lote_id, peso_medio, fator_cocho, adaptacao_dia, adaptacao_texto, valor_custo, valor_cobrado, lote:lotes ( numero, descricao, manga_id, manga:areas!lotes_manga_id_fkey ( nome ) ), dieta:dietas ( numero, tratos_dia ), itens:fornecimento_itens ( id, ordem, nome, kg_previsto, kg_servido, falta_kg, sem_estoque, insumo_id, mistura )',
          )
          .eq('fazenda_id', fid)
          .eq('data', dia),
      );
      const ts: Trato[] = l
        .map((t) => {
          const lote = um(t.lote);
          return {
            ...t,
            peso_medio: t.peso_medio != null ? Number(t.peso_medio) : null,
            fator_cocho: Number(t.fator_cocho ?? 1),
            adaptacao_dia: t.adaptacao_dia ?? null,
            adaptacao_texto: t.adaptacao_texto ?? null,
            valor_custo: Number(t.valor_custo ?? 0),
            valor_cobrado: Number(t.valor_cobrado ?? 0),
            lote: lote ? { ...lote, manga: um(lote.manga) } : null,
            dieta: um(t.dieta),
            itens: ((t.itens as any[]) ?? [])
              .map((i) => ({ ...i, kg_previsto: Number(i.kg_previsto), kg_servido: Number(i.kg_servido), falta_kg: Number(i.falta_kg) }))
              .sort((a, b) => a.ordem - b.ordem),
          };
        })
        .sort((a, b) => (a.lote?.numero ?? 0) - (b.lote?.numero ?? 0));
      setTratos(ts);
      setEdicao(Object.fromEntries(ts.flatMap((t) => t.itens.map((i) => [i.id, numeroParaCampo(i.kg_servido)]))));
      // leituras de cocho do dia e os currais com lote em trato
      const lt = await consulta<any[]>(supabase.from('cocho_leituras').select('id, numero, nota, curral_id, lote_id, observacoes').eq('fazenda_id', fid).eq('data', dia));
      setLeituras(lt as Leitura[]);
      const ids = [...new Set(ts.map((t) => t.lote?.manga_id).filter(Boolean))] as string[];
      setCurrais(
        ids
          .map((id) => ({ id, nome: ts.find((t) => t.lote?.manga_id === id)?.lote?.manga?.nome ?? 'Curral' }))
          .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })),
      );
    } catch (e) {
      setErro(traduzirErro(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fid, data]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  async function gravar(t: Trato, semTrato = false) {
    setErro(null);
    setAviso(null);
    if (semTrato && !(await perguntar('Não houve trato', `Marcar que o lote ${nomeLote(t.lote, sigla)} não teve trato em ${doBanco(t.data)}? O que tinha saído do estoque volta.`, 'Marcar', 'Voltar'))) return;
    const itens = t.itens.map((i) => ({ id: i.id, kg_servido: lerNumero(edicao[i.id] ?? '') ?? 0 }));
    if (!semTrato && itens.some((i) => i.kg_servido < 0)) return setErro('Quantidade inválida.');
    setGravando(t.id);
    const { error } = await supabase.rpc('corrigir_fornecimento', { p: { id: t.id, sem_trato: semTrato, itens } });
    setGravando(null);
    if (error) return setErro(traduzirErro(error));
    setAviso(semTrato ? 'Marcado: não houve trato. O estoque voltou.' : 'Trato gravado com o que foi servido. O estoque e o custo do lote foram acertados.');
    carregar();
  }

  // ---- mapa do trato ----
  const maxTratos = Math.max(1, ...(tratos ?? []).map((t) => t.dieta?.tratos_dia ?? 1));
  const mapa = useMemo(
    () =>
      montarMapa(
        (tratos ?? [])
          .filter((t) => t.situacao !== 'sem_trato')
          .map((t) => ({
            lote: nomeLote(t.lote, sigla),
            curral: t.lote?.manga?.nome ?? null,
            cabecas: t.cabecas,
            tratosDia: t.dieta?.tratos_dia ?? 1,
            cocho: t.fator_cocho,
            itens: t.itens.map((i) => ({ nome: i.nome, mistura: i.mistura, kg_servido: i.kg_servido })),
          })),
        Math.min(Number(numTrato[0] ?? 1), maxTratos),
      ),
    [tratos, numTrato, maxTratos, sigla],
  );
  /** V291: abre o WhatsApp com o texto pronto; a pessoa só escolhe o contato ou o grupo. */
  function mandarWhatsApp(curral?: string) {
    abrirEnvio(`https://wa.me/?text=${encodeURIComponent(textoMapa(mapa, doBanco(data), curral))}`);
  }
  async function compartilharMapa() {
    const r = await compartilharTexto(textoMapa(mapa, doBanco(data)));
    if (r === 'copiado') Alert.alert('Mapa copiado', 'O texto do mapa foi copiado. Cole no WhatsApp ou onde quiser.');
  }

  // ---- leitura de cocho ----
  async function registrarLeitura(alvo: { curral?: string | null; lote?: string | null }, nota: string) {
    setErro(null);
    setAviso(null);
    const chave = `${alvo.curral ?? ''}|${alvo.lote ?? ''}`;
    setGravando(chave);
    const { data: r, error } = await supabase.rpc('registrar_leitura_cocho', {
      p: { fazenda: fid, data, numero: Number(numLeitura[0]), curral: alvo.curral ?? null, lote: alvo.lote ?? null, nota: Number(nota) },
    });
    setGravando(null);
    if (error) return setErro(traduzirErro(error));
    const res = r as { ajuste: number; lotes: number };
    setAviso(
      numLeitura[0] === '1'
        ? res.lotes
          ? `Leitura gravada. O trato de hoje ${res.ajuste === 0 ? 'ficou como estava' : `foi ajustado em ${res.ajuste > 0 ? '+' : ''}${formatarNumero(res.ajuste * 100, 0)}%`} (${res.lotes === 1 ? '1 lote' : `${res.lotes} lotes`}).`
          : 'Leitura gravada. O trato que já foi corrigido à mão não muda hoje; o ajuste vale a partir de amanhã.'
        : 'Leitura gravada (a 2ª e a 3ª ficam para acompanhar o consumo; o ajuste é pela 1ª do dia).',
    );
    carregar();
  }
  const notaDe = (curral: string | null, lote: string | null) =>
    leituras.find((l) => l.numero === Number(numLeitura[0]) && (lote ? l.lote_id === lote : l.curral_id === curral && !l.lote_id))?.nota;

  const [a, m, d] = data.split('-').map(Number);
  const diaSemana = DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  const v = visao[0];

  return (
    <Tela>
      <View style={estilos.dias}>
        <Pressable onPress={() => setData(somarDias(data, -1))} hitSlop={10} accessibilityLabel="Dia anterior" style={estilos.seta}>
          <Ionicons name="chevron-back" size={26} color={cores.primaria} />
        </Pressable>
        <View style={{ alignItems: 'center', minWidth: 140 }}>
          <Text style={estilos.dia}>{doBanco(data)}</Text>
          <Text style={estilos.nota}>{data === hoje ? 'hoje' : diaSemana}</Text>
        </View>
        <Pressable onPress={() => data < hoje && setData(somarDias(data, 1))} hitSlop={10} accessibilityLabel="Próximo dia" style={[estilos.seta, data >= hoje && { opacity: 0.3 }]}>
          <Ionicons name="chevron-forward" size={26} color={cores.primaria} />
        </Pressable>
      </View>
      <Escolha opcoes={VISOES} valor={visao} aoMudar={(x) => x[0] && setVisao(x)} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}

      {!tratos ? (
        !erro && <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : !tratos.length ? (
        <View style={estilos.cartao}>
          <Text style={estilos.nota}>
            Nenhum trato neste dia. O trato sai sozinho para os lotes que têm dieta com "Fornecer sozinho todo dia" (Pecuário › Dietas), a partir da data marcada nela.
          </Text>
          <Botao titulo="Abrir as Dietas" tipo="secundario" onPress={() => navegacao.push('DietaForm', {})} />
        </View>
      ) : v === 'mapa' ? (
        /* ---------------- MAPA DO TRATO ---------------- */
        <>
          {maxTratos > 1 && (
            <Escolha
              rotulo="Trato"
              opcoes={Array.from({ length: maxTratos }, (_, i) => ({ valor: String(i + 1), rotulo: `${i + 1}º trato` }))}
              valor={numTrato}
              aoMudar={(x) => x[0] && setNumTrato(x)}
            />
          )}
          {mapa.currais.map((c) => (
            <View key={c.curral} style={estilos.cartao}>
              <View style={estilos.topo}>
                <Text style={estilos.lote}>{c.curral}</Text>
                <Text style={estilos.totalCurral}>{formatarNumero(c.total, 1)} kg</Text>
              </View>
              <Text style={estilos.nota}>{c.lotes.map((l) => `${l.lote} · ${formatarNumero(l.cabecas)} cab.${textoCocho(l.cocho) ? ` · ${textoCocho(l.cocho)}` : ''}`).join('   ')}</Text>
              {c.linhas.map((l) => (
                <View key={l.nome} style={{ gap: 2 }}>
                  <View style={estilos.linhaMapa}>
                    <Text style={[estilos.itemNome, { flex: 1 }]}>
                      {l.nome}
                      {l.componentes ? ' (mistura)' : ''}
                    </Text>
                    <Text style={estilos.kg}>{formatarNumero(l.kg, 1)} kg</Text>
                  </View>
                  {(l.componentes ?? []).map((x) => (
                    <View key={x.nome} style={[estilos.linhaMapa, { paddingLeft: 16 }]}>
                      <Text style={[estilos.nota, { flex: 1 }]}>– {x.nome}</Text>
                      <Text style={estilos.nota}>{formatarNumero(x.kg, 1)} kg</Text>
                    </View>
                  ))}
                </View>
              ))}
              <Text style={estilos.link} accessibilityRole="button" onPress={() => mandarWhatsApp(c.curral)}>
                Mandar só este curral pelo WhatsApp
              </Text>
            </View>
          ))}
          <View style={[estilos.cartao, { backgroundColor: cores.sucessoFundo }]}>
            <View style={estilos.topo}>
              <Text style={estilos.lote}>
                Total do {mapa.trato}º trato{maxTratos > 1 ? ` de ${maxTratos}` : ''}
              </Text>
              <Text style={estilos.totalCurral}>{formatarNumero(mapa.total, 1)} kg</Text>
            </View>
            {mapa.totais.map((l) => (
              <View key={l.nome} style={{ gap: 2 }}>
                <View style={estilos.linhaMapa}>
                  <Text style={[estilos.itemNome, { flex: 1 }]}>{l.nome}</Text>
                  <Text style={estilos.kg}>{formatarNumero(l.kg, 1)} kg</Text>
                </View>
                {(l.componentes ?? []).map((x) => (
                  <View key={x.nome} style={[estilos.linhaMapa, { paddingLeft: 16 }]}>
                    <Text style={[estilos.nota, { flex: 1 }]}>– {x.nome}</Text>
                    <Text style={estilos.nota}>{formatarNumero(x.kg, 1)} kg</Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
          <Botao titulo="Mandar todos os currais pelo WhatsApp" onPress={() => mandarWhatsApp()} />
          <Botao titulo="Enviar por outro aplicativo" tipo="secundario" onPress={compartilharMapa} />
          <Text style={estilos.nota}>Cada trato leva a parte do dia pelo número de tratos da dieta de cada lote. Em matéria natural (como vai no cocho).</Text>
        </>
      ) : v === 'cocho' ? (
        /* ---------------- LEITURA DE COCHO ---------------- */
        <>
          <Escolha
            rotulo="Leitura"
            opcoes={[
              { valor: '1', rotulo: '1ª (antes do 1º trato)' },
              { valor: '2', rotulo: '2ª' },
              { valor: '3', rotulo: '3ª' },
            ]}
            valor={numLeitura}
            aoMudar={(x) => x[0] && setNumLeitura(x)}
          />
          <Escolha opcoes={[{ valor: 'sim', rotulo: 'Ler por lote (no lugar do curral)' }]} valor={porLote} aoMudar={setPorLote} multiplo />
          <View style={estilos.cartao}>
            {NOTAS_COCHO.map((n) => (
              <Text key={n.valor} style={estilos.nota}>
                <Text style={{ fontWeight: '700' }}>Nota {n.valor}</Text> · {n.texto} → trato {n.ajuste}
              </Text>
            ))}
            <Text style={estilos.nota}>A 1ª leitura do dia ajusta o trato de hoje (e o ajuste continua nos dias seguintes). A 2ª e a 3ª ficam registradas para acompanhar o consumo.</Text>
          </View>
          {(porLote.length
            ? tratos.map((t) => ({ chave: t.lote_id, titulo: nomeLote(t.lote, sigla), sub: t.lote?.manga?.nome ?? 'Sem curral', curral: null as string | null, lote: t.lote_id }))
            : [
                ...currais.map((c) => ({ chave: c.id, titulo: c.nome, sub: tratos.filter((t) => t.lote?.manga_id === c.id).map((t) => nomeLote(t.lote, sigla)).join(', '), curral: c.id as string | null, lote: null as string | null })),
                ...tratos.filter((t) => !t.lote?.manga_id).map((t) => ({ chave: t.lote_id, titulo: nomeLote(t.lote, sigla), sub: 'Lote sem curral', curral: null as string | null, lote: t.lote_id })),
              ]
          ).map((x) => {
            const atual = notaDe(x.curral, x.lote);
            return (
              <View key={x.chave} style={estilos.cartao}>
                <View style={estilos.topo}>
                  <Text style={estilos.lote}>{x.titulo}</Text>
                  {gravando === `${x.curral ?? ''}|${x.lote ?? ''}` ? <ActivityIndicator color={cores.primaria} /> : null}
                </View>
                <Text style={estilos.nota}>{x.sub}</Text>
                <Escolha
                  opcoes={NOTAS_COCHO.map((n) => ({ valor: n.valor, rotulo: n.rotulo }))}
                  valor={atual != null ? [String(atual)] : []}
                  aoMudar={(sel) => sel[0] != null && registrarLeitura({ curral: x.curral, lote: x.lote }, sel[0])}
                />
              </View>
            );
          })}
        </>
      ) : (
        /* ---------------- TRATO POR LOTE ---------------- */
        v === 'custo' && fid ? (
        <CustoTrato
          fazendaId={fid}
          data={data}
          lotes={tratos
            .filter((t) => t.situacao !== 'sem_trato')
            .map((t) => ({ lote: nomeLote(t.lote, sigla), curral: t.lote?.manga?.nome ?? null, cabecas: t.cabecas, kg: t.itens.reduce((s, i) => s + i.kg_servido, 0), valor: t.valor_cobrado, custo: t.valor_custo }))}
        />
        ) : tratos.map((t) => {
          const total = t.itens.reduce((s, i) => s + (lerNumero(edicao[i.id] ?? '') ?? 0), 0);
          const kgGravado = t.itens.reduce((s, i) => s + i.kg_servido, 0);
          let ultimaMistura: string | null = null;
          return (
            <View key={t.id} style={estilos.cartao}>
              <View style={estilos.topo}>
                <Text style={estilos.lote}>{nomeLote(t.lote, sigla)}</Text>
                <Text style={[estilos.situacao, t.situacao !== 'automatico' && { color: cores.cafe }]}>{SITUACAO[t.situacao] ?? t.situacao}</Text>
              </View>
              <Text style={estilos.nota}>
                {t.lote?.manga?.nome ? `${t.lote.manga.nome} · ` : ''}
                {formatarNumero(t.cabecas)} cabeças · servido no dia {formatarNumero(total, 1)} kg (matéria natural)
              </Text>
              {(t.peso_medio != null || t.fator_cocho !== 1) && (
                <Text style={estilos.nota}>
                  {t.peso_medio != null ? `Peso médio do dia: ${formatarNumero(t.peso_medio, 1)} kg` : ''}
                  {t.fator_cocho !== 1 ? `${t.peso_medio != null ? ' · ' : ''}ajuste do cocho ${pct(t.fator_cocho)}` : ''}
                </Text>
              )}
              {t.adaptacao_dia != null && (
                <Text style={[estilos.nota, { color: cores.primariaEscura, fontWeight: '700' }]}>Adaptação: {t.adaptacao_texto ?? `dia ${t.adaptacao_dia}`}</Text>
              )}
              {t.itens.map((i) => {
                const cab = i.mistura && i.mistura !== ultimaMistura;
                ultimaMistura = i.mistura;
                return (
                  <View key={i.id}>
                    {cab && <Text style={estilos.mistura}>{i.mistura} (mistura da fazenda)</Text>}
                    <View style={[estilos.item, i.mistura ? { paddingLeft: 12 } : null]}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={estilos.itemNome}>{i.nome}</Text>
                        <Text style={estilos.nota}>Pela dieta: {formatarNumero(i.kg_previsto, 1)} kg</Text>
                        {i.falta_kg > 0 && (
                          <Text style={estilos.falta}>
                            {i.sem_estoque === 'sem_ligacao'
                              ? 'Alimento sem ligação com o estoque: não baixa nem vai ao custo (ligue em Pecuário › Alimentos).'
                              : i.sem_estoque === 'sem_conversao'
                                ? 'O produto do estoque não está em kg: informe o conteúdo da embalagem em kg no cadastro do produto.'
                                : `Faltaram ${formatarNumero(i.falta_kg, 1)} kg no estoque (desta e das outras fazendas). Ao lançar a compra, o sistema completa sozinho.`}
                          </Text>
                        )}
                      </View>
                      <View style={{ width: 110 }}>
                        <Campo rotulo="Servido (kg)" value={edicao[i.id] ?? ''} onChangeText={(x) => setEdicao((e) => ({ ...e, [i.id]: x }))} keyboardType="decimal-pad" />
                      </View>
                    </View>
                  </View>
                );
              })}
              {(t.valor_custo > 0 || t.valor_cobrado > 0) && (
                <Text style={estilos.nota}>
                  Valor da dieta: {formatarMoeda(t.valor_cobrado)}
                  {kgGravado > 0 ? ` · ${formatarMoeda(t.valor_cobrado / kgGravado)} por kg` : ''}
                  {t.cabecas > 0 ? ` · ${formatarMoeda(t.valor_cobrado / t.cabecas)} por boi` : ''}
                  {'\n'}Custo baixado do estoque (preço médio): {formatarMoeda(t.valor_custo)}
                </Text>
              )}
              {t.observacoes ? <Text style={estilos.nota}>Obs.: {t.observacoes}</Text> : null}
              <View style={estilos.botoes}>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Gravar o servido" tipo="secundario" carregando={gravando === t.id} onPress={() => gravar(t)} />
                </View>
                {t.situacao !== 'sem_trato' && (
                  <View style={{ flex: 1 }}>
                    <Botao titulo="Não houve trato" tipo="perigo" onPress={() => gravar(t, true)} />
                  </View>
                )}
              </View>
              {t.dieta_id && (
                <Text style={estilos.link} onPress={() => navegacao.push('DietaForm', { id: t.dieta_id! })}>
                  Ver a dieta{t.dieta?.numero ? ` nº ${t.dieta.numero}` : ''} deste lote
                </Text>
              )}
            </View>
          );
        })
      )}
      {v === 'trato' && (
        <Text style={estilos.nota}>
          O trato é lançado sozinho toda madrugada pela dieta de cada lote (cabeças do dia × kg por cabeça, crescendo com o peso médio do lote e ajustado pela leitura de cocho) e baixa o
          estoque pelo custo médio (o que faltar aqui sai do estoque de outra fazenda); o custo vai para o centro de custo do lote. Só corrija quando o servido foi diferente.
        </Text>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  dias: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  seta: { padding: 6 },
  dia: { fontSize: tam.subtitulo + 2, fontWeight: '800', color: cores.primariaEscura },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  lote: { flex: 1, fontSize: tam.texto + 1, fontWeight: '800', color: cores.primariaEscura },
  totalCurral: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.primariaEscura },
  situacao: { fontSize: tam.pequeno, fontWeight: '700', color: cores.primaria },
  item: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cores.borda, paddingTop: 8 },
  itemNome: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
  mistura: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.info, marginTop: 6 },
  linhaMapa: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kg: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  falta: { fontSize: tam.pequeno, color: cores.erro, lineHeight: 18 },
  botoes: { flexDirection: 'row', gap: 10 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
