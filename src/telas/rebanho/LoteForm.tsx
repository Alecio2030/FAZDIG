import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { voltarDaConsulta } from '../../lib/voltarConsulta';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoNascimento, { NASCIMENTO_FAIXA, lerNascimento, nascimentoDoBanco, type ValorNascimento } from '../../componentes/CampoNascimento';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import CampoManga from '../../componentes/CampoManga';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { CampoFerro, CampoRaca } from '../../componentes/CamposApoio';
import SiglaFazenda from '../../componentes/SiglaFazenda';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import ConsultaLotes from './ConsultaLotes';
import { EscolherPesagem, PesagensLote, PesosIndividuais, buscarPesagem, confirmarMesmaData, pesagemNaData } from './PesosLote';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../../lib/datas';
import { formatarNumero, lerNumero, numeroParaCampo } from '../../lib/formatos';
import { SEXOS, codigoLote, compararBrinco } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import {
  FINALIDADES,
  LINHA_VAZIA,
  MAX_INDIVIDUAL,
  MOTIVOS_EXTINCAO,
  ORIGENS_LOTE,
  SEM_LOTE,
  codigoDoLote,
  gmd,
  letrasDoNome,
  textoFinalidade,
  type LinhaIndividual,
} from '../../lib/lotes';
import GradeIndividual, { type Dica, type GrupoGrade } from './GradeIndividual';
import AnimaisConfinamento, { type ResumoLista } from './AnimaisConfinamento';
import AcoesConfinamento from './AcoesConfinamento';
import DataEntradaLote from './DataEntradaLote';
import PesagemConfinamento from './PesagemConfinamento';
import { DIAS_ADAPTACAO, FASES_CONF, MISTO, linhasParaBanco, textoFase, type FaseConf, type LinhaConf } from '../../lib/confinamento';
import { perguntar } from '../../lib/perguntar';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const SIM_NAO = [
  { valor: 'nao', rotulo: 'Não' },
  { valor: 'sim', rotulo: 'Sim' },
];
const FERRO_MODO = [
  { valor: 'lote', rotulo: 'De todo o lote' },
  { valor: 'animal', rotulo: 'Por animal' },
];
const VEM_DE = [
  { valor: 'lotes', rotulo: 'De outros lotes / rebanho' },
  { valor: 'novos', rotulo: 'Ainda não lançados no sistema' },
];
/** V265: no confinamento, os animais também entram pela lista (foto, pesagem, Excel ou digitados). */
const VEM_DE_CONF = [
  { valor: 'novos', rotulo: 'Por foto, pesagem, Excel ou digitados' },
  { valor: 'lotes', rotulo: 'De outros lotes, por quantidade' },
];
const ESCORES = ['1', '2', '3', '4', '5'].map((v) => ({ valor: v, rotulo: v }));
const SEM_NENHUM = { M: 0, F: 0 };
/** Valores antigos que hoje são "Interno". */
const INTERNOS = ['interno', 'outros_lotes', 'cria', 'outra'];

type Fonte = { chave: string; loteId: string | null; qtd: string };
type ItemFonte = ItemLista & { saldo: number };
type AnimalLote = { id: string; numero_interno: number; sexo: string | null; brinco: string | null; ferro_id: string | null; peso_atual_kg: number | null };
let seqFonte = 1;
const novaFonte = (): Fonte => ({ chave: `f${seqFonte++}`, loteId: null, qtd: '' });
const intervalo = (n: number) => Array.from({ length: Math.max(0, Math.min(n, MAX_INDIVIDUAL)) }, (_, i) => i);
const paraCampo = (n: number) => numeroParaCampo(Math.round(n * 100) / 100);

type Composicao = { racaId: string | null; ferroId: string | null; nascIso: string | null; nascAprox: boolean; ecc: number | null };

/**
 * V212 · Lote refeito. O lote só junta os animais: as operações e negociações ficam nas abas delas
 * (Compra em Movimentações, Parceria em Parcerias, Venda em Vendas...) e só se atrelam ao lote.
 * Número: 2 letras da fazenda (na parceria, 2 letras do parceiro) + nº sequencial da fazenda.
 */
export default function LoteForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'LoteForm'>>();
  const id = params?.id;
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla, carregada: carregadaSigla } = useSigla(fid);

  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const [numero, setNumero] = useState<number | null>(null);
  const [proximoNumero, setProximoNumero] = useState<number | null>(null);
  const [prefixo, setPrefixo] = useState('');
  const [prefixoManual, setPrefixoManual] = useState(false);
  const [abertura, setAbertura] = useState(hojeBR());
  const [origem, setOrigem] = useState<string[]>([]);
  const [origemOriginal, setOrigemOriginal] = useState<string | null>(null);
  const [parceiroId, setParceiroId] = useState<string | null>(null);
  const [nomeParceiro, setNomeParceiro] = useState<string | null>(null);
  const [vemDe, setVemDe] = useState<string[]>(['lotes']);
  const [mangaId, setMangaId] = useState<string | null>(null);
  const [finalidade, setFinalidade] = useState<string[]>([]);
  const [finalidadeOutra, setFinalidadeOutra] = useState('');
  const [numPesagem, setNumPesagem] = useState('');
  const [pesagemIni, setPesagemIni] = useState<{ id: string; numero: number; texto: string } | null>(null);
  const [puxando, setPuxando] = useState(false);
  // V246: pesagem puxada para os pesos individuais de um lote já aberto
  const [pesagemParcial, setPesagemParcial] = useState<{ id: string; numero: number } | null>(null);
  const [pendente, setPendente] = useState<any | null>(null);
  const [avisoPes, setAvisoPes] = useState<string | null>(null);
  const [individual, setIndividual] = useState<string[]>(['nao']);
  const [quantidade, setQuantidade] = useState('');
  const [sexo, setSexo] = useState<string[]>([]);
  const [nasc, setNasc] = useState<ValorNascimento>(NASCIMENTO_FAIXA);
  const [racaId, setRacaId] = useState<string | null>(null);
  const [ferroModo, setFerroModo] = useState<string[]>(['lote']);
  const [ferroId, setFerroId] = useState<string | null>(null);
  const [ecc, setEcc] = useState<string[]>([]);
  const [pesoIniData, setPesoIniData] = useState(hojeBR());
  const [pesoIniTotal, setPesoIniTotal] = useState('');
  const [pesoIniMedio, setPesoIniMedio] = useState('');
  const [pesoIniId, setPesoIniId] = useState<string | null>(null);
  /** V266: como o peso inicial está gravado (só regrava o que mudou) */
  const [pesoIniGravado, setPesoIniGravado] = useState<{ data: string; total: string; medio: string } | null>(null);
  const [descricao, setDescricao] = useState('');
  const [obs, setObs] = useState('');
  const [situacao, setSituacao] = useState('ativo');
  const [dataExt, setDataExt] = useState(hojeBR());
  const [motivoExt, setMotivoExt] = useState<string[]>([]);
  const [motivoOutro, setMotivoOutro] = useState('');
  const [extAuto, setExtAuto] = useState(false);
  const [extGravada, setExtGravada] = useState<{ data: string | null; motivo: string | null }>({ data: null, motivo: null });
  const [fontes, setFontes] = useState<Fonte[]>(() => [novaFonte()]);
  const [itensFonte, setItensFonte] = useState<ItemFonte[]>([]);
  const [dados, setDados] = useState<Record<string, LinhaIndividual>>({});
  const [dicas, setDicas] = useState<Record<string, Dica>>({});
  const [pesoMexido, setPesoMexido] = useState(false);
  const [ferros, setFerros] = useState<ItemLista[]>([]);
  const [animaisLote, setAnimaisLote] = useState<AnimalLote[] | null>(null);
  const [dataPeso, setDataPeso] = useState(hojeBR());
  /** V218: pesos já gravados de cada animal do lote (para o GMD ao lado do peso digitado) */
  const [pesosAnt, setPesosAnt] = useState<Record<string, { data: string; peso: number }[]>>({});
  const [verGrade, setVerGrade] = useState(!!params?.identificar); // V213: veio da parceria com identificação individual
  const [original, setOriginal] = useState<Composicao | null>(null);
  const [cabecas, setCabecas] = useState(0);
  const [versao, setVersao] = useState(0);
  const [alterarAberto, setAlterarAberto] = useState(false);
  const [alterarNum, setAlterarNum] = useState('');
  const [alterarErro, setAlterarErro] = useState<string | null>(null);
  // V265: confinamento (Adaptação ou Fechado) e a lista de animais por foto, pesagem, Excel ou digitada
  const [fase, setFase] = useState<string[]>([]);
  const [faseGravada, setFaseGravada] = useState<FaseConf | null>(null);
  const [adaptacaoEm, setAdaptacaoEm] = useState('');
  const [diasAdapt, setDiasAdapt] = useState(String(DIAS_ADAPTACAO));
  const [fechadoEm, setFechadoEm] = useState('');
  const [sexoGravado, setSexoGravado] = useState<'M' | 'F' | null>(null);
  const [linhasConf, setLinhasConf] = useState<LinhaConf[]>([]);
  const [resumoLista, setResumoLista] = useState<ResumoLista | null>(null);
  const [semBrinco, setSemBrinco] = useState({ M: 0, F: 0 });
  const [dataLista, setDataLista] = useState(hojeBR());
  const [dataPesoLista, setDataPesoLista] = useState(hojeBR()); // V266: a data do peso pode ser outra
  const [painelConf, setPainelConf] = useState<'pesar' | 'entrada' | null>(null);
  const [aberturaGravada, setAberturaGravada] = useState<string | null>(null);
  const [pesagemLista, setPesagemLista] = useState<string | null>(null);
  const [gravandoLista, setGravandoLista] = useState(false);
  const [verLista, setVerLista] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [carregando, setCarregando] = useState(!!id);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const baseIso = paraBanco(abertura) ?? hojeBanco();
  const ehParceria = origem[0] === 'parceria';
  const ehInterno = origem[0] === 'interno';
  const outrosLotes = !id && ehInterno && vemDe[0] === 'lotes';
  const ind = individual[0] === 'sim';
  const porAnimal = ind && ferroModo[0] === 'animal';
  const ehConf = finalidade[0] === 'confinamento';
  const misto = sexo[0] === MISTO;
  /** lote novo de confinamento com os animais pela lista */
  const usaLista = ehConf && !id && !outrosLotes;
  const sexoLote = sexo[0] === 'M' || sexo[0] === 'F' ? (sexo[0] as 'M' | 'F') : null;

  // Letras do número: as do parceiro na parceria, as da fazenda nos demais (pode digitar outras).
  const prefixoAuto = ehParceria ? letrasDoNome(nomeParceiro) || '' : sigla ?? '';
  const prefixoVisto = prefixoManual ? prefixo : prefixoAuto || prefixo;
  const numeroVisto = id ? numero : proximoNumero;

  useLayoutEffect(() => {
    navegacao.setOptions({ title: id ? (numero ? codigoLote(numero, prefixoVisto || sigla) : 'Lote') : 'Lotes' });
  }, [navegacao, id, numero, prefixoVisto, sigla]);

  useEffect(() => {
    if (id || !fid) return;
    supabase
      .from('lotes')
      .select('numero')
      .eq('fazenda_id', fid)
      .order('numero', { ascending: false })
      .limit(1)
      .then(({ data: d }) => setProximoNumero(((d?.[0]?.numero as number) ?? 0) + 1));
  }, [id, fid]);

  // Nome do parceiro (para as letras do número).
  useEffect(() => {
    if (!parceiroId) return setNomeParceiro(null);
    supabase
      .from('pessoas')
      .select('nome')
      .eq('id', parceiroId)
      .maybeSingle()
      .then(({ data }) => setNomeParceiro(data?.nome ?? null));
  }, [parceiroId]);

  // ---- edição: lê o lote ----
  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const d = await consulta<any>(supabase.from('lotes').select('*').eq('id', id).single());
        const base = d.data_abertura ?? hojeBanco();
        setNumero(d.numero);
        setPrefixo(d.prefixo ?? '');
        setPrefixoManual(!!d.prefixo_manual);
        setAbertura(doBanco(d.data_abertura));
        setAberturaGravada(d.data_abertura);
        setOrigemOriginal(d.origem);
        setOrigem(d.origem ? [INTERNOS.includes(d.origem) ? 'interno' : d.origem] : []);
        setParceiroId(d.proprietario === 'terceiro' ? d.pessoa_terceiro_id : null);
        setMangaId(d.manga_id);
        setFinalidade(d.finalidade ? [d.finalidade] : []);
        setFinalidadeOutra(d.finalidade_outra ?? '');
        setIndividual([d.controle_individual ? 'sim' : 'nao']);
        setSexo([d.sexo?.trim() || MISTO]);
        setSexoGravado(d.sexo?.trim() || null);
        setFase(d.conf_fase ? [d.conf_fase] : []);
        setFaseGravada(d.conf_fase ?? null);
        setAdaptacaoEm(doBanco(d.conf_adaptacao_em));
        setDiasAdapt(d.conf_adaptacao_dias ? String(d.conf_adaptacao_dias) : String(DIAS_ADAPTACAO));
        setFechadoEm(doBanco(d.conf_fechado_em));
        setNasc(nascimentoDoBanco(d.nascimento_ref, d.nascimento_aproximado, base));
        setRacaId(d.raca_id);
        setFerroId(d.ferro_id);
        setFerroModo([d.ferro_por_animal ? 'animal' : 'lote']);
        setEcc(d.ecc != null ? [String(d.ecc)] : []);
        setDescricao(d.descricao ?? '');
        setObs(d.observacoes ?? '');
        setSituacao(d.situacao);
        setExtAuto(!!d.extincao_automatica);
        setExtGravada({ data: d.data_extincao, motivo: d.motivo_extincao });
        setOriginal({ racaId: d.raca_id, ferroId: d.ferro_id, nascIso: d.nascimento_ref, nascAprox: d.nascimento_aproximado, ecc: d.ecc != null ? Number(d.ecc) : null });
        // Peso Bruto Inicial (V212: na tabela de pesagens do lote; antes, no próprio lote)
        const ini = (await supabase.from('lote_pesos').select('id, data, peso_total, peso_medio').eq('lote_id', id).eq('inicial', true).maybeSingle()).data;
        setPesoIniId(ini?.id ?? null);
        setPesoIniData(doBanco(ini?.data ?? d.data_abertura));
        setPesoIniTotal(numeroParaCampo(ini ? ini.peso_total : d.peso_inicial_total));
        setPesoIniMedio(numeroParaCampo(ini ? ini.peso_medio : d.peso_inicial_medio));
        setPesoIniGravado(ini ? { data: doBanco(ini.data), total: numeroParaCampo(ini.peso_total), medio: numeroParaCampo(ini.peso_medio) } : null);
        if (d.pesagem_inicial_id) {
          const p = (await supabase.from('pesagens').select('id, numero').eq('id', d.pesagem_inicial_id).maybeSingle()).data;
          if (p) {
            setNumPesagem(String(p.numero));
            setPesagemIni({ id: p.id, numero: p.numero, texto: '' });
          }
        }
      } catch (e) {
        setErro(traduzirErro(e));
      }
      setCarregando(false);
    })();
  }, [id, recarga]);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      supabase
        .from('animais')
        .select('id', { count: 'exact', head: true })
        .eq('lote_id', id)
        .eq('situacao', 'ativo')
        .then(({ count }) => setCabecas(count ?? 0));
    }, [id, versao]),
  );

  // V265: animais do lote ainda sem brinco (recebem os brincos novos da lista)
  useEffect(() => {
    if (!id || !ehConf) return;
    supabase
      .from('animais')
      .select('sexo')
      .eq('lote_id', id)
      .eq('situacao', 'ativo')
      .is('brinco', null)
      .limit(5000)
      .then(({ data: d }) => setSemBrinco({ M: (d ?? []).filter((a) => a.sexo?.trim() === 'M').length, F: (d ?? []).filter((a) => a.sexo?.trim() === 'F').length }));
  }, [id, ehConf, versao]);

  // V265: pesos da lista → Peso Bruto Inicial do lote novo
  useEffect(() => {
    if (!usaLista || !linhasConf.length) return;
    const pesos = linhasConf.map((l) => lerNumero(l.peso)).filter((x): x is number => x != null && x > 0);
    if (!pesos.length) return;
    const medio = pesos.reduce((t, x) => t + x, 0) / pesos.length;
    setPesoIniMedio(paraCampo(medio));
    setPesoIniTotal(paraCampo(medio * linhasConf.length));
  }, [usaLista, linhasConf]);

  // Ferros (para a grade individual com ferro por animal).
  useEffect(() => {
    if (!porAnimal || ferros.length) return;
    supabase
      .from('ferros')
      .select('id, descricao, proprio, pessoas ( nome )')
      .order('proprio', { ascending: false })
      .order('descricao')
      .then(({ data: d }) =>
        setFerros(
          (d ?? []).map((x: any) => {
            const dono = Array.isArray(x.pessoas) ? x.pessoas[0] : x.pessoas;
            return { id: x.id, titulo: x.descricao, detalhe: x.proprio ? 'Ferro próprio' : `De ${dono?.nome ?? 'terceiro'}` };
          }),
        ),
      );
  }, [porAnimal, ferros.length]);

  // Interno: de onde vêm (lotes ativos do mesmo sexo, com saldo, e o rebanho individual sem lote).
  useEffect(() => {
    if (!outrosLotes || !fid || (!sexoLote && !misto)) return setItensFonte([]);
    const nomeSx = sexoLote === 'M' ? 'machos' : sexoLote === 'F' ? 'fêmeas' : 'cabeças';
    let vivo = true;
    (async () => {
      const lotes = await consulta<any[]>(supabase.from('lotes').select('id, numero, prefixo, descricao').eq('fazenda_id', fid).eq('situacao', 'ativo').order('numero'));
      let q = supabase.from('animais').select('lote_id').eq('fazenda_id', fid).eq('situacao', 'ativo');
      if (sexoLote) q = q.eq('sexo', sexoLote);
      const anim = await consulta<any[]>(q.limit(20000));
      const cont: Record<string, number> = {};
      for (const a of anim) cont[a.lote_id ?? SEM_LOTE] = (cont[a.lote_id ?? SEM_LOTE] ?? 0) + 1;
      const itens: ItemFonte[] = lotes
        .filter((l) => (cont[l.id] ?? 0) > 0)
        .map((l) => ({ id: l.id, titulo: codigoDoLote(l, sigla) + (l.descricao ? ` – ${l.descricao}` : ''), detalhe: `${formatarNumero(cont[l.id])} ${nomeSx}`, saldo: cont[l.id] }));
      if (cont[SEM_LOTE]) itens.push({ id: SEM_LOTE, titulo: 'Rebanho individual (sem lote)', detalhe: `${formatarNumero(cont[SEM_LOTE])} ${nomeSx} · pelo brinco`, saldo: cont[SEM_LOTE] });
      if (vivo) setItensFonte(itens);
    })().catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [outrosLotes, fid, sexoLote, misto, sigla]);
  const carregarFontes = useCallback(async (): Promise<ItemLista[]> => itensFonte, [itensFonte]);

  // Do rebanho individual só vêm animais identificados: liga o controle individual sozinho.
  useEffect(() => {
    if (outrosLotes && fontes.some((f) => f.loteId === SEM_LOTE) && !ind) setIndividual(['sim']);
  }, [outrosLotes, fontes, ind]);

  // Edição com controle individual: os animais do lote (para identificar e pesar).
  useEffect(() => {
    if (!id || !ind || !verGrade) return;
    supabase
      .from('animais')
      .select('id, numero_interno, sexo, brinco, ferro_id, peso_atual_kg')
      .eq('lote_id', id)
      .eq('situacao', 'ativo')
      .order('numero_interno')
      .limit(MAX_INDIVIDUAL)
      .then(({ data: d, error: e }) => {
        if (e) return setErro(traduzirErro(e));
        const lista = ((d ?? []) as AnimalLote[]).sort(compararBrinco); // V266
        setAnimaisLote(lista);
        // V218: pesos anteriores de cada animal (GMD ao lado do peso digitado)
        if (lista.length)
          supabase
            .from('animal_pesos')
            .select('animal_id, data, peso_kg')
            .in('animal_id', lista.map((a) => a.id))
            .order('data')
            .then(({ data: ps }) => {
              const por: Record<string, { data: string; peso: number }[]> = {};
              for (const p of (ps ?? []) as any[]) (por[p.animal_id] ??= []).push({ data: p.data, peso: Number(p.peso_kg) });
              setPesosAnt(por);
            });
        setDados((ant) => {
          const novo = { ...ant };
          for (const a of lista) if (!novo[a.id]) novo[a.id] = { brinco: a.brinco ?? '', ferroId: a.ferro_id, peso: '' };
          return novo;
        });
      });
  }, [id, ind, verGrade, cabecas]);

  const qtdFontes = fontes.reduce((s, f) => s + (Number(f.qtd) || 0), 0);
  const qtdNova = outrosLotes ? qtdFontes : usaLista ? linhasConf.length : Number(quantidade || 0);

  const grupos: GrupoGrade[] = useMemo(() => {
    const linha = (chave: string, rotulo: string) => ({ chave, rotulo, valor: dados[chave] ?? LINHA_VAZIA, dica: dicas[chave] ?? null });
    if (id) {
      // V218: GMD (kg/dia) desde a última pesagem do animal antes da data desta pesagem
      const dIso = paraBanco(dataPeso);
      const gmdLinha = (aid: string) => {
        const p = lerNumero(dados[aid]?.peso ?? '');
        const ant = (pesosAnt[aid] ?? []).filter((x) => dIso && x.data < dIso).pop();
        if (!ant) return '';
        if (p == null || p <= 0 || !dIso) return '';
        const g = gmd(ant.peso, ant.data, p, dIso);
        return g == null ? '' : formatarNumero(g, 3);
      };
      return [{ chave: 'e', linhas: (animaisLote ?? []).map((a) => ({ ...linha(a.id, `nº ${a.numero_interno}`), gmd: gmdLinha(a.id) })) }];
    }
    if (!outrosLotes) return [{ chave: 'n', linhas: intervalo(qtdNova).map((i) => linha(`n|${i}`, String(i + 1))) }];
    let ord = 0;
    return fontes
      .filter((f) => f.loteId && Number(f.qtd) > 0)
      .map((f) => ({
        chave: f.chave,
        titulo: `${itensFonte.find((x) => x.id === f.loteId)?.titulo ?? 'Origem'} · ${formatarNumero(Number(f.qtd))} cab.`,
        linhas: intervalo(Number(f.qtd)).map((i) => linha(`${f.chave}|${i}`, String(++ord))),
      }));
  }, [id, animaisLote, outrosLotes, qtdNova, fontes, itensFonte, dados, dicas, dataPeso, pesosAnt]);
  const linhasGrade = useMemo(() => grupos.flatMap((g) => g.linhas), [grupos]);

  const mudarLinha = useCallback((chave: string, v: LinhaIndividual) => {
    setDados((ant) => {
      if ((ant[chave]?.peso ?? '') !== v.peso) setPesoMexido(true);
      return { ...ant, [chave]: v };
    });
    if ((v.brinco ?? '') === '') setDicas((ant) => (ant[chave] ? { ...ant, [chave]: undefined as any } : ant));
  }, []);

  // Pesos individuais → no cadastro, o Peso Bruto Inicial (médio dos pesados; total = médio × cabeças).
  const resumoPesos = useMemo(() => {
    const pesos = linhasGrade.map((l) => lerNumero(l.valor.peso)).filter((n): n is number => n != null && n > 0);
    if (!pesos.length) return null;
    return { pesados: pesos.length, medio: pesos.reduce((s, n) => s + n, 0) / pesos.length };
  }, [linhasGrade]);
  useEffect(() => {
    if (id || usaLista || !ind || !pesoMexido || !resumoPesos) return;
    setPesoIniMedio(paraCampo(resumoPesos.medio));
    setPesoIniTotal(paraCampo(resumoPesos.medio * (qtdNova || resumoPesos.pesados)));
  }, [id, usaLista, ind, pesoMexido, resumoPesos, qtdNova]);

  // Ao sair do brinco: diz onde está o animal (ou se é brinco novo).
  const verificarBrinco = useCallback(
    async (chave: string, brinco: string) => {
      const b = brinco.trim();
      if (!b || !fid) return;
      const { data: achados } = await supabase
        .from('animais')
        .select('id, lote_id, sexo, lote:lotes!animais_lote_id_fkey ( numero, prefixo )')
        .eq('fazenda_id', fid)
        .eq('situacao', 'ativo')
        .ilike('brinco', b.replace(/[%_]/g, ''))
        .limit(1);
      const a: any = achados?.[0];
      const ondeEsta = a ? (a.lote_id ? `no lote ${codigoDoLote(Array.isArray(a.lote) ? a.lote[0] : a.lote, sigla)}` : 'sem lote') : '';
      let dica: Dica | null = null;
      if (id) {
        if (a && a.id !== chave) dica = { tipo: 'erro', texto: `Brinco já é de outro animal (${ondeEsta}).` };
      } else if (!outrosLotes) {
        if (a) dica = { tipo: 'erro', texto: `Brinco já é de outro animal (${ondeEsta}).` };
      } else {
        const fonte = fontes.find((f) => chave.startsWith(`${f.chave}|`));
        const loteFonte = fonte?.loteId === SEM_LOTE ? null : fonte?.loteId ?? null;
        if (a && sexoLote && a.sexo !== sexoLote) dica = { tipo: 'erro', texto: `Este brinco é de ${a.sexo === 'M' ? 'macho' : 'fêmea'} (${ondeEsta}).` };
        else if (a && (a.lote_id ?? null) === loteFonte) dica = { tipo: 'ok', texto: `✓ ${ondeEsta === 'sem lote' ? 'Animal sem lote' : 'Está ' + ondeEsta}` };
        else if (a) dica = { tipo: 'erro', texto: `Está ${ondeEsta}. Mude a origem ou o brinco.` };
        else if (fonte?.loteId === SEM_LOTE) dica = { tipo: 'erro', texto: 'Brinco não encontrado no rebanho.' };
        else dica = { tipo: 'aviso', texto: 'Brinco novo: vai para um animal sem brinco deste lote.' };
      }
      setDicas((ant) => ({ ...ant, [chave]: dica as any }));
    },
    [fid, id, outrosLotes, fontes, sexoLote, sigla],
  );

  /** V266: no lote novo, a data do peso inicial acompanha a data do lote até ser alterada */
  function mudarAbertura(v: string) {
    if (!id && pesoIniData === abertura) setPesoIniData(v);
    setAbertura(v);
  }
  function mudarFinalidade(v: string[]) {
    const nova = finalidade[0] === v[0] ? [] : v;
    setFinalidade(nova);
    if (id) return;
    if (nova[0] === 'confinamento') {
      if (!fontes.some((f) => f.loteId)) setVemDe(['novos']);
    } else {
      if (misto) setSexo([]);
      setLinhasConf([]);
    }
  }
  function mudarSexo(v: string[]) {
    setSexo(v);
  }

  // ---- pesagem: busca pelo nº e preenche o lote ----
  async function puxarPesagem(num?: number) {
    setErros((e) => ({ ...e, pesagem: '' }));
    const n = Number(num ?? numPesagem);
    if (num) setNumPesagem(String(num));
    if (!n || !fid) return setErros((e) => ({ ...e, pesagem: 'Informe o nº da pesagem.' }));
    setPuxando(true);
    try {
      const p = await buscarPesagem(fid, n);
      if (!p) return setErros((e) => ({ ...e, pesagem: `Pesagem nº ${n} não encontrada nesta fazenda.` }));
      setPesagemIni({ id: p.id, numero: p.numero, texto: `${formatarNumero(p.cabecas)} cab., ${formatarNumero(p.total, 1)} kg, em ${doBanco(p.data)}.` });
      setPesoIniData(doBanco(p.data));
      setPesoIniTotal(paraCampo(p.total));
      if (p.medio != null) setPesoIniMedio(paraCampo(p.medio));
      if (!id) {
        if (!outrosLotes && p.cabecas) setQuantidade(String(p.cabecas));
        if (p.sexo?.trim()) setSexo([p.sexo.trim()]);
        if (p.raca_id) setRacaId(p.raca_id);
        if (p.ferro_id) setFerroId(p.ferro_id);
        if (p.nascimento_ref) setNasc(nascimentoDoBanco(p.nascimento_ref, p.nascimento_aproximado, p.data));
        if (ehParceria && p.origem_pessoa_id && !parceiroId) setParceiroId(p.origem_pessoa_id);
        // pesada animal por animal com brinco: liga o controle individual e preenche a grade
        if (!outrosLotes && p.porBrinco.length && p.porBrinco.length === p.cabecas) {
          setIndividual(['sim']);
          if (p.porBrinco.some((x: any) => x.ferroId)) setFerroModo(['animal']);
          const novo: Record<string, LinhaIndividual> = {};
          p.porBrinco.forEach((x: any, i: number) => (novo[`n|${i}`] = { brinco: x.brinco, ferroId: x.ferroId ?? null, peso: numeroParaCampo(x.peso) }));
          setDados(novo);
          setDicas({});
        }
      }
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setPuxando(false);
    }
  }

  // ---- V246: lote já aberto: puxa a pesagem e lança o peso de cada animal pelo brinco ----
  async function puxarParcial(num: number) {
    if (!fid) return;
    setErro(null);
    setAvisoPes(null);
    setPuxando(true);
    try {
      const p = await buscarPesagem(fid, num);
      if (!p) return setErro(`Pesagem nº ${num} não encontrada nesta fazenda.`);
      if (!p.porBrinco.length)
        return setErro(`A pesagem nº ${num} não tem brinco (foi pesada em grupo). Lance o peso total no Peso Bruto do lote, acima.`);
      setDataPeso(doBanco(p.data));
      setPendente(p);
      setVerGrade(true);
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setPuxando(false);
    }
  }
  useEffect(() => {
    if (!pendente || !animaisLote) return;
    const porBrinco = new Map<string, AnimalLote>(animaisLote.filter((a) => a.brinco).map((a) => [String(a.brinco).trim().toUpperCase(), a] as [string, AnimalLote]));
    const fora: string[] = [];
    let n = 0;
    setDados((ant) => {
      const novo = { ...ant };
      for (const x of pendente.porBrinco as { brinco: string; peso: number }[]) {
        const a = porBrinco.get(x.brinco.trim().toUpperCase());
        if (!a) {
          fora.push(x.brinco);
          continue;
        }
        novo[a.id] = { ...(novo[a.id] ?? { brinco: a.brinco ?? '', ferroId: a.ferro_id, peso: '' }), peso: numeroParaCampo(x.peso) };
        n++;
      }
      return novo;
    });
    setPesoMexido(true);
    setPesagemParcial({ id: pendente.id, numero: pendente.numero });
    setAvisoPes(
      `Pesagem nº ${pendente.numero} (${doBanco(pendente.data)}): ${formatarNumero(n)} peso(s) lançado(s) pelo brinco. Confira e grave em "Salvar".` +
        (fora.length ? ` Brincos que não estão neste lote (não serão gravados): ${fora.join(', ')}.` : ''),
    );
    setPendente(null);
  }, [pendente, animaisLote]);

  // ---- salvar ----
  async function salvar(confirmadoData?: boolean) {
    setErro(null);
    setAviso(null);
    if (id && linhasConf.length) return setErro('Há animais na lista que ainda não foram gravados: toque em "Gravar os animais" ou em "Fechar sem gravar" antes de salvar o lote.');
    const e: Record<string, string> = {};
    const n = !usaLista && quantidade.trim() ? Number(quantidade) : 0;
    const lido = lerNascimento(nasc, baseIso);
    if (!abertura || !dataValida(abertura)) e.abertura = 'Informe a data.';
    if (origem.length === 0) e.origem = 'Escolha a origem: Compra, Parceria ou Interno.';
    if (ehParceria && !parceiroId) e.parceiro = 'Informe o parceiro (dono dos animais).';
    if (sexo.length === 0) e.sexo = 'Escolha o sexo do lote.';
    if (misto && !ehConf) e.sexo = 'Só o lote de Confinamento pode ter machos e fêmeas. Escolha um sexo.';
    if (ehConf) {
      if (!fase[0]) e.fase = 'Informe se o lote é de Adaptação ou Fechado.';
      if (fase[0] === 'adaptacao' && !(Number(diasAdapt) >= 1 && Number(diasAdapt) <= 90)) e.diasAdapt = 'De 1 a 90 dias.';
      if (id && adaptacaoEm && !dataValida(adaptacaoEm)) e.adaptacaoEm = 'Data inválida.';
      if (id && fase[0] === 'fechado' && fechadoEm && !dataValida(fechadoEm)) e.fechadoEm = 'Data inválida.';
      if (id && fase[0] === 'fechado' && dataValida(adaptacaoEm) && dataValida(fechadoEm) && paraBanco(fechadoEm)! < paraBanco(adaptacaoEm)!) e.fechadoEm = 'Antes do início da adaptação.';
    }
    if (usaLista && linhasConf.length) {
      if (resumoLista?.conferindo) e.lista = 'Ainda procurando os brincos no rebanho. Toque em Abrir lote de novo em instantes.';
      else if (resumoLista?.erros) e.lista = 'Corrija as linhas em vermelho na lista de animais.';
    }
    if (finalidade[0] === 'outra' && !finalidadeOutra.trim()) e.finalidadeOutra = 'Informe qual é a finalidade.';
    if (prefixoManual && !/^[A-Z]{1,3}$/.test(prefixo)) e.prefixo = 'Use 2 letras.';
    if (!id && !outrosLotes && (!Number.isInteger(n) || n < 0 || n > 5000)) e.quantidade = 'Informe um número de 0 a 5.000.';
    if (lido.erro) e.nasc = lido.erro;
    // V266: o lote já tinha idade: não deixa salvar em branco (os animais ficariam sem idade)
    else if (id && !lido.iso && original?.nascIso) e.nasc = nasc.modo === 'faixa' ? 'Escolha a faixa de idade.' : 'Informe a idade.';
    else if (!id && !outrosLotes && n > 0 && !lido.iso) e.nasc = 'Informe a idade: cada cabeça vira um animal, e animal não entra sem idade.';
    if (!id && outrosLotes) {
      const usados = new Set<string>();
      fontes.forEach((f, i) => {
        const item = itensFonte.find((x) => x.id === f.loteId);
        const q = Number(f.qtd) || 0;
        if (!f.loteId) e[`fonte${i}`] = 'Escolha de onde vêm os animais.';
        else if (usados.has(f.loteId)) e[`fonte${i}`] = 'Esta origem já está em outra linha.';
        else if (q < 1) e[`fonte${i}`] = 'Informe a quantidade.';
        else if (item && q > item.saldo) e[`fonte${i}`] = `Só há ${formatarNumero(item.saldo)} nesta origem.`;
        if (f.loteId) usados.add(f.loteId);
      });
      if (qtdFontes > 5000) e.fonte0 = 'No máximo 5.000 cabeças.';
      fontes.forEach((f) => {
        if (f.loteId !== SEM_LOTE) return;
        intervalo(Number(f.qtd) || 0).forEach((i) => {
          if (!(dados[`${f.chave}|${i}`]?.brinco ?? '').trim()) e.grade = 'Do rebanho individual (sem lote), informe o brinco de cada animal.';
        });
      });
    }
    if (ind && !usaLista && (!id || verGrade)) {
      const vistos = new Set<string>();
      for (const l of linhasGrade) {
        const b = l.valor.brinco.trim().toUpperCase();
        if (b && vistos.has(b)) e.grade = `O brinco ${b} está repetido na lista.`;
        if (b) vistos.add(b);
        if (l.valor.peso.trim() && (lerNumero(l.valor.peso) == null || (lerNumero(l.valor.peso) ?? 0) <= 0)) e.grade = `Peso inválido na linha ${l.rotulo}.`;
        if (l.dica?.tipo === 'erro') e.grade = `Confira o brinco da linha ${l.rotulo}: ${l.dica.texto}`;
      }
      if (!id && qtdNova > MAX_INDIVIDUAL) e.grade = `Com controle individual, até ${formatarNumero(MAX_INDIVIDUAL)} cabeças por vez. Abra o lote e identifique os demais depois.`;
      if (id && pesoMexido && !dataValida(dataPeso)) e.dataPeso = 'Informe a data do peso.';
    }
    const piT = lerNumero(pesoIniTotal);
    const piM = lerNumero(pesoIniMedio);
    if ((pesoIniTotal.trim() && (piT == null || piT < 0)) || (pesoIniMedio.trim() && (piM == null || piM < 0))) e.pesoIni = 'Peso inválido.';
    if ((piT != null || piM != null) && !dataValida(pesoIniData)) e.pesoIniData = 'Informe a data do peso inicial.';
    setErros(e);
    if (Object.keys(e).length) return setErro('Confira os campos marcados em vermelho.');
    if (!fid) return;
    // V218: pesagem individual numa data que o lote já tem pesagem: pergunta antes (Não = volta para alterar a data)
    if (confirmadoData !== true && id && ind && verGrade && pesoMexido) {
      try {
        const mesma = await pesagemNaData(id, paraBanco(dataPeso), pesagemIni?.id);
        if (mesma) {
          return confirmarMesmaData(
            mesma,
            () => salvar(true),
            () => {
              setErros((x) => ({ ...x, dataPeso: 'Já tem pesagem nesta data: altere a data.' }));
              setErro('Altere a data da pesagem e salve de novo.');
            },
          );
        }
      } catch (ex) {
        return setErro(traduzirErro(ex));
      }
    }

    // Origem gravada: Interno vindo de outros lotes fica "outros_lotes" (mostra de onde vieram); os antigos ficam como estavam.
    const origemGravar = ehInterno ? (outrosLotes ? 'outros_lotes' : id && origemOriginal && INTERNOS.includes(origemOriginal) ? origemOriginal : 'interno') : origem[0];
    const comuns = {
      origem: origemGravar,
      proprietario: ehParceria ? 'terceiro' : 'proprio',
      pessoa_terceiro_id: ehParceria ? parceiroId : null,
      prefixo: prefixoManual ? prefixo : null,
      prefixo_manual: prefixoManual,
      finalidade: finalidade[0] ?? null,
      finalidade_outra: finalidade[0] === 'outra' ? finalidadeOutra.trim() || null : null,
      controle_individual: usaLista ? linhasConf.some((l) => l.brinco) : ind,
      ferro_por_animal: porAnimal,
      ecc: ecc[0] ? Number(ecc[0]) : null,
      pesagem_inicial_id: pesagemIni?.id ?? null,
      peso_inicial_total: piT,
      peso_inicial_medio: piM,
      manga_id: mangaId,
      descricao: descricao.trim() || null,
      observacoes: obs.trim() || null,
    };
    const linhaParaEnvio = (v: LinhaIndividual) => ({ brinco: v.brinco.trim() || null, ferro: porAnimal ? v.ferroId : null, peso: lerNumero(v.peso) });

    setSalvando(true);
    try {
      if (!id) {
        let montar: any = null;
        if (outrosLotes) {
          const comFonte = fontes.filter((f) => f.loteId && Number(f.qtd) > 0);
          montar = {
            fontes: comFonte.map((f) => ({ lote: f.loteId === SEM_LOTE ? null : f.loteId, quantidade: Number(f.qtd) })),
            animais: ind
              ? comFonte.flatMap((f, fi) =>
                  intervalo(Number(f.qtd))
                    .map((i) => dados[`${f.chave}|${i}`])
                    .filter((v) => v && (v.brinco.trim() || v.ferroId || v.peso.trim()))
                    .map((v) => ({ fonte: fi, ...linhaParaEnvio(v!) })),
                )
              : [],
          };
        } else if (ind && n > 0) {
          const linhas = intervalo(n).map((i) => dados[`n|${i}`] ?? LINHA_VAZIA);
          while (linhas.length && !linhas[linhas.length - 1].brinco.trim() && !linhas[linhas.length - 1].ferroId && !linhas[linhas.length - 1].peso.trim()) linhas.pop();
          if (linhas.length) montar = { animais: linhas.map(linhaParaEnvio) };
        }
        const criar = {
              abrir: {
                fazenda: fid,
                sexo: sexo[0],
                quantidade: outrosLotes ? 0 : n,
                descricao: comuns.descricao,
                categoria: null,
                raca: racaId,
                ferro: ferroId,
                nascimento: lido.iso,
                nasc_aprox: lido.aprox,
                manga: mangaId,
                proprietario: comuns.proprietario,
                dono: comuns.pessoa_terceiro_id,
                abertura: baseIso,
                obs: comuns.observacoes,
              },
              extras: {
                origem: comuns.origem,
                finalidade: comuns.finalidade,
                finalidade_outra: comuns.finalidade_outra,
                controle_individual: comuns.controle_individual,
                ecc: comuns.ecc,
                peso_inicial_total: piT,
                peso_inicial_medio: piM,
              },
              montar,
        };
        const temPeso = linhasConf.some((l) => l.peso.trim());
        const r = await consulta<any>(
          ehConf
            ? supabase.rpc('criar_lote_confinamento', {
                p: {
                  criar,
                  conf: { fase: fase[0], data: baseIso, dias: Number(diasAdapt) || null },
                  data: baseIso, // V266: os animais entram na data do lote; o peso tem a data dele
                  data_peso: temPeso ? paraBanco(pesoIniData) : null,
                  pesagem: pesagemIni?.id ?? null,
                  novos: usaLista && linhasConf.length ? resumoLista?.novos ?? null : null,
                  animais: usaLista ? linhasParaBanco(linhasConf, baseIso) : [],
                },
              })
            : supabase.rpc('criar_lote', { p: criar }),
        );
        // V212: campos novos do lote e o Peso Bruto Inicial na tabela de pesagens do lote
        await consulta(
          supabase
            .from('lotes')
            .update({ prefixo: comuns.prefixo, prefixo_manual: prefixoManual, ferro_por_animal: porAnimal, pesagem_inicial_id: comuns.pesagem_inicial_id })
            .eq('id', r.id),
        );
        if (piT != null || piM != null) {
          const cab = Number(r.cabecas) || null;
          await consulta(
            supabase.from('lote_pesos').insert({
              fazenda_id: fid,
              lote_id: r.id,
              data: paraBanco(pesoIniData),
              cabecas: cab,
              peso_total: piT ?? (piM != null && cab ? piM * cab : null),
              peso_medio: piM ?? (piT != null && cab ? piT / cab : null),
              pesagem_id: comuns.pesagem_inicial_id,
              inicial: true,
            }),
          );
        }
        const codigo = codigoLote(r.numero, prefixoVisto || sigla);
        setSalvando(false);
        navegacao.replace('LoteForm', {
          aviso:
            `Lote ${codigo} aberto com ${formatarNumero(r.cabecas)} ${r.cabecas === 1 ? 'cabeça' : 'cabeças'}.` +
            (usaLista && r.transferidos ? ` ${formatarNumero(r.transferidos)} ${r.transferidos === 1 ? 'veio' : 'vieram'} de outro lote pelo brinco.` : '') +
            (outrosLotes
              ? ' Os animais saíram dos lotes de origem (lote que ficou vazio foi extinto sozinho).'
              : origem[0] === 'compra' && !r.cabecas
                ? ' Os animais entram pela Compra (Pecuário › Movimentações) informando este lote.'
                : ehParceria && !r.cabecas
                  ? ' Os animais entram pela Parceria (Pecuário › Parcerias) informando este lote.'
                  : ''),
        });
        return;
      }

      // ---- edição ----
      if (cabecas > 0 && !misto) {
        const { count } = await supabase.from('animais').select('id', { count: 'exact', head: true }).eq('lote_id', id).eq('situacao', 'ativo').neq('sexo', sexo[0]);
        if (count) {
          setSalvando(false);
          return setErro(`Há ${count} ${count === 1 ? 'animal' : 'animais'} de outro sexo neste lote. ${ehConf ? 'Para juntar os dois, escolha "Machos e fêmeas".' : 'Só o lote de Confinamento pode ter os dois.'}`);
        }
      }
      const registro = {
        ...comuns,
        sexo: misto ? null : sexo[0],
        conf_fase: ehConf ? fase[0] : null,
        conf_adaptacao_em: ehConf ? paraBanco(adaptacaoEm) ?? (fase[0] === 'adaptacao' ? baseIso : null) : null,
        conf_adaptacao_dias: ehConf && (fase[0] === 'adaptacao' || paraBanco(adaptacaoEm)) ? Number(diasAdapt) || null : null,
        conf_fechado_em: ehConf && fase[0] === 'fechado' ? paraBanco(fechadoEm) ?? baseIso : null,
        raca_id: racaId,
        ferro_id: ferroId,
        nascimento_ref: lido.iso,
        nascimento_aproximado: lido.aprox,
        data_abertura: baseIso,
      };
      await consulta(supabase.from('lotes').update(registro).eq('id', id));
      setSexoGravado(misto ? null : (sexo[0] as 'M' | 'F'));
      setFaseGravada(ehConf ? (fase[0] as FaseConf) : null);
      if (ehConf && fase[0] === 'adaptacao' && !adaptacaoEm) setAdaptacaoEm(doBanco(baseIso));
      if (ehConf && fase[0] === 'fechado' && !fechadoEm) setFechadoEm(doBanco(baseIso));

      // Peso Bruto Inicial
      if (piT != null || piM != null) {
        const ini = {
          fazenda_id: fid,
          lote_id: id,
          data: paraBanco(pesoIniData),
          cabecas: cabecas || null,
          peso_total: piT ?? (piM != null && cabecas ? piM * cabecas : null),
          peso_medio: piM ?? (piT != null && cabecas ? piT / cabecas : null),
          pesagem_id: comuns.pesagem_inicial_id,
          inicial: true,
        };
        if (pesoIniId) {
          // V266: mudou a data: os pesos dos animais daquele dia vão junto; cabeças só mudam com o peso
          if (pesoIniGravado && pesoIniGravado.data !== pesoIniData) await consulta(supabase.rpc('lote_alterar_data_pesagem', { p: { id: pesoIniId, data: ini.data } }));
          if (!pesoIniGravado || pesoIniGravado.total !== pesoIniTotal || pesoIniGravado.medio !== pesoIniMedio) await consulta(supabase.from('lote_pesos').update(ini).eq('id', pesoIniId));
          else if (comuns.pesagem_inicial_id) await consulta(supabase.from('lote_pesos').update({ pesagem_id: comuns.pesagem_inicial_id }).eq('id', pesoIniId));
        } else setPesoIniId((await consulta<any>(supabase.from('lote_pesos').insert(ini).select('id').single())).id);
      } else if (pesoIniId) {
        await consulta(supabase.from('lote_pesos').delete().eq('id', pesoIniId));
        setPesoIniId(null);
      }

      setPesoIniGravado(piT != null || piM != null ? { data: pesoIniData, total: pesoIniTotal, medio: pesoIniMedio } : null);
      setAberturaGravada(baseIso);

      // Identificação e pesagem individual (só o que mudou); o peso médio vira uma pesagem do lote
      if (ind && verGrade && animaisLote?.length) {
        const mudados = animaisLote
          .map((a) => ({ a, v: dados[a.id] ?? LINHA_VAZIA }))
          .filter(({ a, v }) => (a.brinco ?? '') !== v.brinco.trim() || (porAnimal && (a.ferro_id ?? null) !== (v.ferroId ?? null)) || lerNumero(v.peso) != null);
        if (mudados.length) {
          const { error: eInd } = await supabase.rpc('identificar_animais_lote', {
            p: {
              lote: id,
              data: paraBanco(dataPeso) ?? hojeBanco(),
              animais: mudados.map(({ a, v }) => ({ id: a.id, brinco: v.brinco.trim() || null, ferro: porAnimal ? v.ferroId : a.ferro_id, peso: lerNumero(v.peso) })),
            },
          });
          if (eInd) throw new Error(`O lote foi salvo, mas a identificação dos animais não: ${traduzirErro(eInd)}`);
          if (pesoMexido && resumoPesos) {
            await consulta(
              supabase.from('lote_pesos').insert({
                fazenda_id: fid,
                lote_id: id,
                data: paraBanco(dataPeso),
                cabecas,
                peso_total: resumoPesos.medio * (cabecas || resumoPesos.pesados),
                peso_medio: resumoPesos.medio,
                pesagem_id: pesagemParcial?.id ?? null,
              }),
            );
          }
        }
        setDados({});
        setPesoMexido(false);
        setVerGrade(false);
        setPesagemParcial(null);
        setAvisoPes(null);
      }
    } catch (ex) {
      setSalvando(false);
      return setErro(traduzirErro(ex));
    }

    setSalvando(false);
    setVersao((v) => v + 1);
    // V266: aplica só o que mudou, e nunca em branco (antes, uma idade vazia apagava a idade de todos)
    const eccNovo = ecc[0] ? Number(ecc[0]) : null;
    const aplicar: Record<string, any> = {};
    const nomes: string[] = [];
    if (original && original.racaId !== racaId && racaId) {
      aplicar.raca_id = racaId;
      nomes.push('raça');
    }
    if (original && !porAnimal && original.ferroId !== ferroId && ferroId) {
      aplicar.ferro_id = ferroId;
      nomes.push('ferro');
    }
    if (original && lido.iso && (original.nascIso !== lido.iso || original.nascAprox !== lido.aprox)) {
      aplicar.data_nascimento = lido.iso;
      aplicar.nascimento_aproximado = lido.aprox;
      nomes.push('idade');
    }
    if (original && original.ecc !== eccNovo && eccNovo) {
      aplicar.escore = eccNovo;
      aplicar.escore_data = hojeBanco();
      nomes.push('escore');
    }
    setOriginal({ racaId, ferroId, nascIso: lido.iso, nascAprox: lido.aprox, ecc: eccNovo });
    if (nomes.length && cabecas > 0) {
      Alert.alert('Aplicar aos animais?', `No lote mudou: ${nomes.join(', ')}. Aplicar também ${cabecas === 1 ? 'ao animal' : `aos ${formatarNumero(cabecas)} animais`} do lote?`, [
        { text: 'Só no lote', style: 'cancel', onPress: () => setAviso('Lote salvo.') },
        {
          text: 'Aplicar a todos',
          onPress: async () => {
            const { error: e2 } = await supabase.from('animais').update(aplicar).eq('lote_id', id).eq('situacao', 'ativo');
            if (e2) return setErro(traduzirErro(e2));
            setVersao((v) => v + 1);
            setAviso('Lote salvo e aplicado aos animais.');
          },
        },
      ]);
    } else setAviso('Lote salvo.');
  }

  // ---- V265: lista de animais num lote de confinamento já aberto ----
  async function gravarLista(confirmado?: boolean) {
    setErro(null);
    setAviso(null);
    if (!id || !fid || !resumoLista || !linhasConf.length) return;
    if (!dataValida(dataLista) || !dataValida(dataPesoLista)) return setErro('Informe a data da lista de animais.');
    if (resumoLista.conferindo) return setErro('Ainda procurando os brincos no rebanho. Tente de novo em instantes.');
    if (resumoLista.erros) return setErro('Corrija as linhas em vermelho na lista de animais.');
    const vem = resumoLista.conferidas.filter((c) => c.destino === 'vem').length;
    const entram = resumoLista.novos + vem;
    if (confirmado !== true) {
      if (entram) {
        const ok = await perguntar(
          faseGravada === 'fechado' ? 'O lote está Fechado' : 'Incluir animais no lote',
          [
            resumoLista.novos ? `${formatarNumero(resumoLista.novos)} ${resumoLista.novos === 1 ? 'animal novo entra' : 'animais novos entram'} no rebanho.` : null,
            vem ? `${formatarNumero(vem)} ${vem === 1 ? 'vem' : 'vêm'} de outro lote.` : null,
            `O lote passa de ${formatarNumero(cabecas)} para ${formatarNumero(cabecas + entram)} cabeças. Confirma?`,
          ]
            .filter(Boolean)
            .join(' '),
          'Incluir',
          'Conferir de novo',
        );
        if (!ok) return;
      } else if (linhasConf.some((l) => l.peso.trim())) {
        try {
          const mesma = await pesagemNaData(id, paraBanco(dataPesoLista), pesagemIni?.id);
          if (mesma && mesma.pesagemId !== pesagemLista) return confirmarMesmaData(mesma, () => gravarLista(true), () => setErro('Altere a data da lista e grave de novo.'));
        } catch (ex) {
          return setErro(traduzirErro(ex));
        }
      }
    }
    setGravandoLista(true);
    try {
      const r = await consulta<any>(
        supabase.rpc('confinamento_incluir_animais', {
          p: { lote: id, data: paraBanco(dataLista), data_peso: paraBanco(dataPesoLista), pesagem: pesagemLista, novos: resumoLista.novos, peso_lote: true, animais: linhasParaBanco(linhasConf, paraBanco(dataLista)!) },
        }),
      );
      setLinhasConf([]);
      setPesagemLista(null);
      setVerLista(false);
      setRecarga((v) => v + 1);
      setVersao((v) => v + 1);
      setAviso(
        `Gravado: ${[
          r.novos ? `${formatarNumero(r.novos)} ${r.novos === 1 ? 'novo' : 'novos'}` : null,
          r.transferidos ? `${formatarNumero(r.transferidos)} de outros lotes` : null,
          r.identificados ? `${formatarNumero(r.identificados)} que ${r.identificados === 1 ? 'estava' : 'estavam'} sem brinco` : null,
          r.pesados ? `${formatarNumero(r.pesados)} ${r.pesados === 1 ? 'peso' : 'pesos'}` : null,
        ]
          .filter(Boolean)
          .join(', ') || 'nada mudou'}. O lote tem ${formatarNumero(r.cabecas)} cabeças.`,
      );
    } catch (ex) {
      setErro(traduzirErro(ex));
    } finally {
      setGravandoLista(false);
    }
  }

  // ---- extinção ----
  async function extinguir() {
    setErro(null);
    const motivo = motivoExt[0] === 'Outro' ? motivoOutro.trim() : motivoExt[0];
    if (!dataValida(dataExt)) return setErros((e) => ({ ...e, dataExt: 'Informe a data.' }));
    if (!motivo) return setErros((e) => ({ ...e, motivoExt: 'Informe o motivo.' }));
    const { error } = await supabase.rpc('encerrar_lote', { p_lote: id, p_data: paraBanco(dataExt), p_motivo: motivo });
    if (error) return setErro(traduzirErro(error));
    setSituacao('encerrado');
    setExtAuto(false);
    setExtGravada({ data: paraBanco(dataExt), motivo });
    setAviso('Lote extinto.');
  }
  async function reabrir() {
    const { error } = await supabase.rpc('reabrir_lote', { p_lote: id });
    if (error) return setErro(traduzirErro(error));
    setSituacao('ativo');
    setExtGravada({ data: null, motivo: null });
    setAviso('Lote reaberto.');
  }

  async function abrirParaAlterar() {
    setAlterarErro(null);
    const m = /^[a-z]{0,3}\s*0*(\d+)$/i.exec(alterarNum.trim());
    if (!m || !fid) return setAlterarErro('Digite o número do lote (ex.: 3 ou FC 003).');
    const { data } = await supabase.from('lotes').select('id').eq('fazenda_id', fid).eq('numero', Number(m[1])).maybeSingle();
    if (!data) return setAlterarErro(`Não há lote nº ${Number(m[1])} nesta fazenda.`);
    setAlterarAberto(false);
    setAlterarNum('');
    navegacao.navigate('LoteForm', { id: data.id });
  }

  function excluir() {
    Alert.alert('Excluir lote', `Excluir ${codigoLote(numero, prefixoVisto || sigla)}? Só é possível se ele nunca teve animais nem lançamentos. Caso contrário, extinga o lote.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('lotes').delete().eq('id', id!);
          if (error) setErro(traduzirErro(error));
          else voltarDaConsulta(navegacao, id, true);
        },
      },
    ]);
  }

  if (carregando) {
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );
  }

  const sexoAtual = sexo[0] as 'M' | 'F' | undefined;
  const sexoTravado = !!id && cabecas > 0 && !!sexoAtual && !ehConf && !misto;
  // V265: no confinamento o lote pode ter machos e fêmeas
  const opcoesSexo = [...SEXOS.map((x) => ({ valor: x.valor, rotulo: x.valor === 'M' ? 'Machos' : 'Fêmeas' })), ...(ehConf || misto ? [{ valor: MISTO, rotulo: 'Machos e fêmeas' }] : [])];
  const qtdCabecas = id ? cabecas : qtdNova;
  const abas = !id && <AbasCadastro aba={aba} aoMudar={setAba} />;

  if (!id && aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaLotes />
      </Tela>
    );
  }

  return (
    <Tela>
      {abas}
      {params?.aviso && (!id || params?.identificar) && <Aviso tipo="sucesso" texto={params.aviso} />}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {!id && carregadaSigla && !sigla && <SiglaFazenda />}

      {/* ----- Data e Número ----- */}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data *" valor={abertura} aoMudar={mudarAbertura} erro={erros.abertura} />
        </View>
        <View style={estilos.numero}>
          <Text style={estilos.rotulo}>Número</Text>
          <View style={estilos.linhaNumero}>
            <TextInput
              style={[estilos.prefixo, erros.prefixo && { borderColor: cores.erro }]}
              value={prefixoVisto}
              onChangeText={(t) => {
                setPrefixo(t.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3));
                setPrefixoManual(true);
              }}
              autoCapitalize="characters"
              placeholder="??"
              maxLength={3}
              accessibilityLabel="Letras do número do lote"
            />
            <Text style={estilos.numeroValor}>{numeroVisto ? String(numeroVisto).padStart(3, '0') : '…'}</Text>
          </View>
          {prefixoManual && (
            <Text
              style={estilos.link}
              onPress={() => {
                setPrefixoManual(false);
                setPrefixo('');
              }}
            >
              Usar as letras automáticas
            </Text>
          )}
        </View>
      </View>
      <Text style={estilos.nota}>Letras: 2 da fazenda em que o lote está entrando; na parceria, 2 do parceiro.</Text>
      {!id &&
        (alterarAberto ? (
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Alterar o lote nº" value={alterarNum} onChangeText={setAlterarNum} autoCapitalize="characters" placeholder={`Ex.: ${sigla ?? 'FC'} 003 ou 3`} erro={alterarErro} />
            </View>
            <View style={{ width: 110, paddingTop: 26 }}>
              <Botao titulo="Abrir" tipo="secundario" onPress={abrirParaAlterar} />
            </View>
          </View>
        ) : (
          <Text style={estilos.link} onPress={() => setAlterarAberto(true)}>
            Alterar um lote já cadastrado
          </Text>
        ))}
      {id && (
        <View style={estilos.linhaCab}>
          <Text style={estilos.cab}>
            {formatarNumero(cabecas)} {cabecas === 1 ? 'cabeça' : 'cabeças'}
            {situacao === 'encerrado' ? ' · extinto' : ''}
          </Text>
          {cabecas > 0 && (
            <View style={{ flex: 1 }}>
              <Botao titulo="Ver os animais" tipo="secundario" onPress={() => navegacao.navigate('Animais', { loteId: id })} />
            </View>
          )}
        </View>
      )}

      {/* ----- Manga/Curral ----- */}
      <CampoManga rotulo="Manga/Curral" fazendaId={fid} valorId={mangaId} aoMudar={setMangaId} />
      {id && <Text style={estilos.nota}>A troca de manga lançada em Movimentações atualiza este campo sozinha.</Text>}

      {/* ----- Origem e Parceiro/Fazenda ----- */}
      <Escolha
        rotulo="Origem *"
        opcoes={ORIGENS_LOTE}
        valor={origem}
        aoMudar={(v) => {
          if (id && cabecas > 0 && origem[0] && v[0] !== origem[0] && (origem[0] === 'parceria' || v[0] === 'parceria')) {
            return setErro('Com animais no lote, a origem não pode mudar de/para Parceria (os animais são de outro dono).');
          }
          setOrigem(v);
        }}
        erro={erros.origem}
      />
      {ehParceria ? (
        <CampoPessoaBusca rotulo="Parceiro *" valorId={parceiroId} aoMudar={setParceiroId} tipoNovo="parceiro" erro={erros.parceiro} />
      ) : (
        <View style={estilos.dado}>
          <Text style={estilos.dadoRotulo}>Fazenda</Text>
          <Text style={estilos.dadoValor}>{fazendaAtiva?.nome ?? '–'}</Text>
        </View>
      )}
      {!id && origem[0] === 'compra' && (
        <Text style={estilos.nota}>A compra é lançada em Pecuário › Movimentações › Compra, informando este lote: os animais entram por lá. Abra o lote com 0 cabeças, ou informe a quantidade só se a compra não for lançada no sistema.</Text>
      )}
      {!id && ehParceria && (
        <Text style={estilos.nota}>A parceria (condições, NF, GTA) é registrada em Pecuário › Parcerias, informando este lote: os animais entram por lá. Abra o lote com 0 cabeças, ou informe a quantidade só se a parceria não for registrada no sistema.</Text>
      )}
      {!id && ehInterno && !ehConf && <Escolha rotulo="Os animais" opcoes={VEM_DE} valor={vemDe} aoMudar={(v) => v[0] && setVemDe(v)} />}

      {/* ----- Finalidade ----- */}
      <Escolha rotulo="Finalidade" opcoes={FINALIDADES} valor={finalidade} aoMudar={mudarFinalidade} />
      {ehConf && (
        <View style={estilos.caixa}>
          {id && faseGravada ? (
            <Text style={estilos.cab}>{textoFase({ finalidade: 'confinamento', conf_fase: fase[0], conf_adaptacao_em: paraBanco(adaptacaoEm), conf_adaptacao_dias: Number(diasAdapt) || null, conf_fechado_em: paraBanco(fechadoEm) })}</Text>
          ) : (
            <Escolha rotulo="O lote é de *" opcoes={FASES_CONF} valor={fase} aoMudar={setFase} erro={erros.fase} />
          )}
          {id && situacao === 'ativo' && faseGravada && fid ? (
            <AcoesConfinamento
              fazendaId={fid}
              lote={{ id, sexo: sexoGravado, mangaId, fase: faseGravada, adaptacaoEm: paraBanco(adaptacaoEm), dias: Number(diasAdapt) || null, fechadoEm: paraBanco(fechadoEm), codigo: codigoLote(numero, prefixoVisto || sigla) }}
              cabecas={cabecas}
              sigla={sigla}
              aoConcluir={(t) => {
                setRecarga((v) => v + 1);
                setVersao((v) => v + 1);
                setAviso(t);
              }}
            />
          ) : null}
          {fase[0] === 'hospital' && <Text style={estilos.nota}>Lote do hospital: fica sempre aberto. A dieta e os remédios daqui vão para a conta de cada animal. Para dar alta, use Pecuário › Confinamento.</Text>}
          {(fase[0] === 'adaptacao' || (id && fase[0] === 'fechado')) && (
            <View style={estilos.linha}>
              {id && (
                <View style={{ flex: 1 }}>
                  <CampoData rotulo="Adaptação desde" valor={adaptacaoEm} aoMudar={setAdaptacaoEm} erro={erros.adaptacaoEm} />
                </View>
              )}
              {fase[0] === 'adaptacao' ? (
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Dias de adaptação" value={diasAdapt} onChangeText={(t) => setDiasAdapt(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" erro={erros.diasAdapt} />
                </View>
              ) : (
                <View style={{ flex: 1 }}>
                  <CampoData rotulo="Fechado em" valor={fechadoEm} aoMudar={setFechadoEm} erro={erros.fechadoEm} />
                </View>
              )}
            </View>
          )}
          {fase[0] === 'adaptacao' && <Text style={estilos.nota}>No fim do prazo, a agenda da fazenda avisa para passar o lote para Fechado.</Text>}
        </View>
      )}
      {finalidade[0] && !FINALIDADES.some((f) => f.valor === finalidade[0]) && <Text style={estilos.nota}>Gravada antes: {textoFinalidade(finalidade[0])}. Escolha uma das opções acima para trocar.</Text>}
      {finalidade[0] === 'outra' && <Campo rotulo="Qual finalidade? *" value={finalidadeOutra} onChangeText={setFinalidadeOutra} autoCapitalize="sentences" erro={erros.finalidadeOutra} />}

      {/* ----- Pesagem ----- */}
      {/* V247: ao puxar a pesagem, mostra as 3 últimas em aberto (lote novo, ou lote aberto sem pesagem inicial) */}
      {usaLista || (ehConf && id && !pesagemIni) ? null : fid && (!id || !pesagemIni) ? (
        <EscolherPesagem fazendaId={fid} aoEscolher={(nn) => puxarPesagem(nn)} carregando={puxando} />
      ) : pesagemIni && !pesagemIni.texto ? (
        <Text style={estilos.nota}>Pesagem inicial: nº {pesagemIni.numero}.</Text>
      ) : pesagemIni ? null : (
      <View style={[estilos.linha, { alignItems: 'flex-end' }]}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Pesagem nº (caso tenha)"
            value={numPesagem}
            onChangeText={(t) => {
              setNumPesagem(t.replace(/\D/g, '').slice(0, 6));
              setPesagemIni(null);
            }}
            keyboardType="number-pad"
            placeholder="Opcional"
            erro={erros.pesagem || undefined}
          />
        </View>
        <View style={{ width: 120 }}>
          <Botao titulo="Buscar" tipo="secundario" onPress={() => puxarPesagem()} carregando={puxando} />
        </View>
      </View>
      )}
      {pesagemIni?.texto ? <Aviso tipo="info" texto={`Pesagem nº ${pesagemIni.numero}: ${pesagemIni.texto} Os dados foram preenchidos abaixo; confira.`} /> : null}

      {/* ----- Animais ----- */}
      <Secao titulo="Animais do lote" />
      {!id && ehInterno && ehConf && <Escolha rotulo="Entram" opcoes={VEM_DE_CONF} valor={vemDe} aoMudar={(v) => v[0] && setVemDe(v)} />}
      {!usaLista && <Escolha rotulo="Controle individual" opcoes={SIM_NAO} valor={individual} aoMudar={(v) => v.length && setIndividual(v)} />}

      {outrosLotes && (
        <View style={estilos.caixa}>
          <Text style={estilos.caixaTitulo}>De onde vêm os animais</Text>
          <Escolha
            rotulo="Sexo *"
            opcoes={opcoesSexo}
            valor={sexo}
            aoMudar={(v) => {
              setSexo(v);
              setFontes([novaFonte()]);
              setDicas({});
            }}
            erro={erros.sexo}
          />
          {(sexoLote || misto) &&
            fontes.map((f, i) => (
              <View key={f.chave} style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <SeletorLista
                    rotulo={i === 0 ? 'Lote de origem *' : `Origem ${i + 1} *`}
                    valorId={f.loteId}
                    aoMudar={(v) => setFontes((ant) => ant.map((x) => (x.chave === f.chave ? { ...x, loteId: v } : x)))}
                    carregar={carregarFontes}
                    erro={erros[`fonte${i}`]}
                    vazio={`Nenhum lote com ${sexoLote === 'M' ? 'machos' : sexoLote === 'F' ? 'fêmeas' : 'animais'} nesta fazenda.`}
                  />
                </View>
                <View style={{ width: 90 }}>
                  <Campo
                    rotulo="Cabeças"
                    value={f.qtd}
                    onChangeText={(t) => setFontes((ant) => ant.map((x) => (x.chave === f.chave ? { ...x, qtd: t.replace(/\D/g, '').slice(0, 4) } : x)))}
                    keyboardType="number-pad"
                    placeholder="Qtde."
                  />
                </View>
                {fontes.length > 1 && (
                  <Text style={[estilos.link, { paddingTop: 34 }]} onPress={() => setFontes((ant) => ant.filter((x) => x.chave !== f.chave))}>
                    ✕
                  </Text>
                )}
              </View>
            ))}
          {(sexoLote || misto) && (
            <Text style={estilos.link} onPress={() => setFontes((ant) => [...ant, novaFonte()])}>
              + Mais uma origem (outro lote ou o rebanho individual)
            </Text>
          )}
          {qtdFontes > 0 && <Text style={estilos.cab}>Quantidade: {formatarNumero(qtdFontes)} {qtdFontes === 1 ? 'cabeça' : 'cabeças'}</Text>}
        </View>
      )}

      {!id && !outrosLotes && !usaLista && (
        <Campo
          rotulo="Quantidade *"
          value={quantidade}
          onChangeText={(t) => setQuantidade(t.replace(/\D/g, '').slice(0, 4))}
          keyboardType="number-pad"
          placeholder="Ex.: 50"
          ajuda="Cada cabeça recebe um número interno. 0 = lote vazio (os animais entram pela compra ou pela parceria)."
          erro={erros.quantidade}
        />
      )}
      {!outrosLotes &&
        (sexoTravado ? (
          <Text style={estilos.travado}>Sexo: {sexoAtual === 'M' ? 'machos' : 'fêmeas'} (não muda com animais no lote).</Text>
        ) : (
          <Escolha rotulo="Sexo *" opcoes={opcoesSexo} valor={sexo} aoMudar={mudarSexo} erro={erros.sexo} />
        ))}
      <CampoNascimento
        rotulo={usaLista ? 'Idade (para quem vier sem idade na lista)' : !id && !outrosLotes && Number(quantidade || 0) > 0 ? 'Idade *' : 'Idade'}
        valor={nasc}
        aoMudar={setNasc}
        baseIso={baseIso}
        erro={erros.nasc}
        sexo={sexoLote}
        misto={misto}
      />
      <CampoRaca valorId={racaId} aoMudar={setRacaId} />
      {ind && <Escolha rotulo="Ferro" opcoes={FERRO_MODO} valor={ferroModo} aoMudar={(v) => v[0] && setFerroModo(v)} />}
      {!porAnimal && <CampoFerro valorId={ferroId} aoMudar={setFerroId} />}
      <Escolha rotulo="Escore" opcoes={ESCORES} valor={ecc} aoMudar={(v) => setEcc(ecc[0] === v[0] ? [] : v)} />

      {/* ----- Controle individual: brinco, (ferro) e peso inicial de cada animal ----- */}
      {usaLista && fid && (
        <View style={{ gap: 8 }}>
          <AnimaisConfinamento
            fazendaId={fid}
            loteId={null}
            linhas={linhasConf}
            aoMudar={setLinhasConf}
            padrao={{ sexo: sexoLote, nascIso: lerNascimento(nasc, baseIso).iso }}
            semBrinco={SEM_NENHUM}
            baseIso={baseIso}
            aoAcharData={(iso) => setPesoIniData(doBanco(iso))}
            aoPuxarPesagem={(p) => {
              setPesagemIni({ id: p.id, numero: p.numero, texto: '' });
              if (p.raca_id && !racaId) setRacaId(p.raca_id);
              if (p.ferro_id && !ferroId) setFerroId(p.ferro_id);
              if (ehParceria && p.origem_pessoa_id && !parceiroId) setParceiroId(p.origem_pessoa_id);
              if (!sexo.length && p.sexo?.trim()) setSexo([p.sexo.trim()]);
            }}
            aoConferir={setResumoLista}
          />
          {linhasConf.length === 0 && <Text style={estilos.nota}>Sem lista, o lote abre vazio e os animais entram depois (aqui mesmo, pela compra ou pela parceria).</Text>}
          {erros.lista && (resumoLista?.erros || resumoLista?.conferindo) ? <Aviso tipo="erro" texto={erros.lista} /> : null}
        </View>
      )}
      {ehConf && id && fid && situacao === 'ativo' && (
        verLista ? (
          <View style={estilos.caixa}>
            <Text style={estilos.caixaTitulo}>Incluir ou identificar animais</Text>
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <CampoData
                  rotulo="Data de entrada *"
                  valor={dataLista}
                  aoMudar={(v) => {
                    if (dataPesoLista === dataLista) setDataPesoLista(v);
                    setDataLista(v);
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <CampoData rotulo="Data do peso *" valor={dataPesoLista} aoMudar={setDataPesoLista} />
              </View>
            </View>
            {dataLista !== abertura && (
              <Text
                style={estilos.link}
                onPress={() => {
                  setDataLista(abertura);
                  setDataPesoLista(abertura);
                }}
              >
                Usar a data do lote ({abertura})
              </Text>
            )}
            <AnimaisConfinamento
              fazendaId={fid}
              loteId={id}
              linhas={linhasConf}
              aoMudar={setLinhasConf}
              padrao={{ sexo: sexoGravado, nascIso: original?.nascIso ?? null, misturaSexo: faseGravada != null }}
              semBrinco={semBrinco}
              baseIso={paraBanco(dataLista) ?? hojeBanco()}
              aoAcharData={(iso) => setDataPesoLista(doBanco(iso))}
              aoPuxarPesagem={(p) => setPesagemLista(p.id)}
              aoConferir={setResumoLista}
              versao={versao}
            />
            {sexoGravado && <Text style={estilos.nota}>O lote hoje é só de {sexoGravado === 'M' ? 'machos' : 'fêmeas'}. Entrando o outro sexo, passa a ser de machos e fêmeas.</Text>}
            {linhasConf.length > 0 && <Botao titulo="Gravar os animais" onPress={() => gravarLista()} carregando={gravandoLista} />}
            <Botao
              titulo="Fechar sem gravar"
              tipo="secundario"
              onPress={() => {
                setVerLista(false);
                setLinhasConf([]);
                setPesagemLista(null);
              }}
            />
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            <Botao titulo="+ Incluir animais no lote" tipo="secundario" onPress={() => { setDataLista(hojeBR()); setDataPesoLista(hojeBR()); setPainelConf(null); setVerLista(true); }} />
            {cabecas > 0 && faseGravada && painelConf !== 'entrada' && <Botao titulo="Alterar a data de entrada" tipo="secundario" onPress={() => setPainelConf('entrada')} />}
            {painelConf === 'entrada' && (
              <DataEntradaLote
                fazendaId={fid}
                loteId={id}
                dataLote={aberturaGravada ?? baseIso}
                aoFechar={() => setPainelConf(null)}
                aoConcluir={(t) => {
                  setPainelConf(null);
                  setRecarga((v) => v + 1);
                  setVersao((v) => v + 1);
                  setAviso(t);
                }}
              />
            )}
          </View>
        )
      )}
      {ind && !id && !usaLista && (
        <View style={{ gap: 8 }}>
          {linhasGrade.length === 0 ? (
            <Text style={estilos.nota}>{outrosLotes ? 'Escolha as origens e as cabeças: abre uma linha para cada animal.' : 'Informe a quantidade: abre uma linha para cada animal.'}</Text>
          ) : (
            <>
              <Text style={estilos.nota}>
                {outrosLotes
                  ? 'Brinco que já existe: o animal certo sai do lote de origem. Brinco novo: vai para um animal sem brinco daquele lote. Linha em branco: o sistema escolhe.'
                  : 'Brinco e peso inicial de cada animal (o peso entra no histórico do animal).'}
              </Text>
              <GradeIndividual
                grupos={grupos}
                ferros={ferros}
                ferroPadrao={outrosLotes ? 'O mesmo' : 'Do lote'}
                aoMudar={mudarLinha}
                aoSairBrinco={verificarBrinco}
                semFerro={!porAnimal}
                rotuloPeso="Peso inicial"
              />
              {resumoPesos && (
                <Text style={estilos.travado}>
                  {formatarNumero(resumoPesos.pesados)} de {formatarNumero(qtdNova)} pesados · médio {formatarNumero(resumoPesos.medio, 2)} kg → Peso Bruto Inicial
                </Text>
              )}
            </>
          )}
          {erros.grade && <Aviso tipo="erro" texto={erros.grade} />}
        </View>
      )}

      {/* ----- Peso Bruto ----- */}
      <Secao titulo="Peso Bruto" />
      <Text style={estilos.rotulo}>Inicial</Text>
      <CampoData rotulo="Data" valor={pesoIniData} aoMudar={setPesoIniData} erro={erros.pesoIniData} />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Total kg"
            value={pesoIniTotal}
            onChangeText={(t) => {
              setPesoIniTotal(t);
              const v = lerNumero(t);
              if (qtdCabecas > 0) setPesoIniMedio(v != null ? paraCampo(v / qtdCabecas) : '');
            }}
            keyboardType="decimal-pad"
            erro={erros.pesoIni}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Médio kg"
            value={pesoIniMedio}
            onChangeText={(t) => {
              setPesoIniMedio(t);
              const v = lerNumero(t);
              if (qtdCabecas > 0) setPesoIniTotal(v != null ? paraCampo(v * qtdCabecas) : '');
            }}
            keyboardType="decimal-pad"
          />
        </View>
      </View>
      {id && fid ? (
        <>
          <PesagensLote loteId={id} fazendaId={fid} cabecas={cabecas} pesagemInicialId={pesagemIni?.id} versao={versao} editavel soTotal={ehConf && !!faseGravada} aoMudarData={(t) => { setRecarga((v) => v + 1); setVersao((v) => v + 1); setAviso(t); }} />
          {ehConf && faseGravada && cabecas > 0 && situacao === 'ativo' &&
            (painelConf === 'pesar' ? (
              <PesagemConfinamento
                fazendaId={fid}
                loteId={id}
                inicialEm={pesoIniId && pesoIniGravado ? paraBanco(pesoIniGravado.data) : null}
                dataLote={aberturaGravada ?? baseIso}
                aoFechar={() => setPainelConf(null)}
                aoGravar={(t) => {
                  setPainelConf(null);
                  setRecarga((v) => v + 1);
                  setVersao((v) => v + 1);
                  setAviso(t);
                }}
              />
            ) : (
              <Botao titulo="+ Pesar os animais" onPress={() => setPainelConf('pesar')} />
            ))}
          {ind && (
            <>
              <Secao titulo="Pesagens individuais" />
              <PesosIndividuais loteId={id} desde={paraBanco(abertura)} versao={versao} />
              {cabecas > 0 && !ehConf && <EscolherPesagem fazendaId={fid} aoEscolher={puxarParcial} carregando={puxando} versao={versao} />}
              {avisoPes && <Aviso tipo="info" texto={avisoPes} />}
              {verGrade ? (
                <View style={{ gap: 8 }}>
                  <CampoData rotulo="Data da pesagem" valor={dataPeso} aoMudar={setDataPeso} erro={erros.dataPeso} />
                  <Text style={estilos.nota}>Brinco{porAnimal ? ', ferro' : ''} e peso de cada animal. O peso vai para o histórico do animal e o médio vira uma pesagem do lote. Grave pelo botão "Salvar" lá embaixo.</Text>
                  <GradeIndividual
                    grupos={grupos}
                    ferros={ferros}
                    ferroPadrao="Sem ferro"
                    aoMudar={mudarLinha}
                    aoSairBrinco={verificarBrinco}
                    semFerro={!porAnimal}
                    comGmd
                  />
                  <Text style={estilos.nota}>GMD (kg/dia) ao lado do peso: desde a última pesagem de cada animal até a data desta pesagem.</Text>
                  {resumoPesos && (
                    <Text style={estilos.travado}>
                      {formatarNumero(resumoPesos.pesados)} de {formatarNumero(cabecas)} pesados · médio {formatarNumero(resumoPesos.medio, 2)} kg
                    </Text>
                  )}
                  {erros.grade && <Aviso tipo="erro" texto={erros.grade} />}
                  <Botao
                    titulo="Fechar sem gravar"
                    tipo="secundario"
                    onPress={() => {
                      setVerGrade(false);
                      setDados({});
                      setPesoMexido(false);
                      setPesagemParcial(null);
                      setAvisoPes(null);
                    }}
                  />
                </View>
              ) : (
                cabecas > 0 && <Botao titulo={ehConf ? '+ Identificar (brinco e ferro)' : '+ Identificar / pesar animal por animal'} tipo="secundario" onPress={() => setVerGrade(true)} />
              )}
            </>
          )}
        </>
      ) : (
        <Text style={estilos.nota}>As pesagens parciais (1ª, 2ª...), com o GMD, são lançadas depois de abrir o lote.</Text>
      )}

      {/* ----- Outros ----- */}
      <Secao titulo="Outros" />
      <Campo rotulo="Descrição" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder="Ex.: Garrotes de recria" />
      <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline style={{ minHeight: 80, paddingTop: 12, textAlignVertical: 'top' }} />

      <Botao titulo={id ? 'Salvar' : 'Abrir lote'} onPress={() => salvar()} carregando={salvando} />

      {/* ----- Extinção ----- */}
      {id && (
        <>
          <Secao titulo="Extinção" />
          {situacao === 'encerrado' ? (
            <>
              <View style={estilos.dado}>
                <Text style={estilos.dadoRotulo}>Data</Text>
                <Text style={estilos.dadoValor}>{extGravada.data ? doBanco(extGravada.data) : '–'}</Text>
              </View>
              <View style={estilos.dado}>
                <Text style={estilos.dadoRotulo}>Motivo</Text>
                <Text style={estilos.dadoValor}>
                  {extGravada.motivo ?? '–'}
                  {extAuto ? ' (baixa automática)' : ''}
                </Text>
              </View>
              <Botao titulo="Reabrir o lote" tipo="secundario" onPress={reabrir} />
            </>
          ) : cabecas > 0 ? (
            <Text style={estilos.nota}>A baixa é automática: quando o último animal sai do lote (venda, morte, saída da parceria, troca de lote, transferência), o lote é extinto com a data e o motivo.</Text>
          ) : (
            <>
              <CampoData rotulo="Data *" valor={dataExt} aoMudar={setDataExt} erro={erros.dataExt} />
              <Escolha rotulo="Motivo *" opcoes={MOTIVOS_EXTINCAO.map((m) => ({ valor: m, rotulo: m }))} valor={motivoExt} aoMudar={setMotivoExt} erro={erros.motivoExt} />
              {motivoExt[0] === 'Outro' && <Campo rotulo="Qual motivo? *" value={motivoOutro} onChangeText={setMotivoOutro} autoCapitalize="sentences" />}
              <Botao titulo="Extinguir o lote" tipo="secundario" onPress={extinguir} />
            </>
          )}
          <Botao titulo="Excluir lote" tipo="perigo" onPress={excluir} />
        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  linhaCab: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  linhaNumero: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  numero: { minWidth: 150, gap: 6 },
  rotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  prefixo: {
    width: 58,
    minHeight: tam.alturaToque,
    borderWidth: 1,
    borderColor: cores.borda,
    borderRadius: tam.raio,
    backgroundColor: cores.cartao,
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '800',
    color: cores.primariaEscura,
  },
  numeroValor: { fontSize: 30, fontWeight: '800', color: cores.primariaEscura, letterSpacing: 1 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  cab: { fontSize: tam.subtitulo, fontWeight: '700', color: cores.cafe },
  travado: { fontSize: tam.pequeno + 1, color: cores.textoSuave, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  caixaTitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura },
  dado: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  dadoRotulo: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  dadoValor: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600', textAlign: 'right' },
});
