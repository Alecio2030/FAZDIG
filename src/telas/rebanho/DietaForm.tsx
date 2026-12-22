import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { voltarDaConsulta } from '../../lib/voltarConsulta';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import PainelDieta from '../../componentes/PainelDieta';
import PlanoAdaptacao from '../../componentes/PlanoAdaptacao';
import { PLANO_VAZIO, conferirPlano, lerPlano, textoModoUso, type ModoUso, type PlanoAdaptacao as Plano } from '../../lib/adaptacao';
import ConsultaDietas from './ConsultaDietas';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, moedaParaCampo, numeroParaCampo } from '../../lib/formatos';
import CampoMoeda from '../../componentes/CampoMoeda';
import { GRUPOS_GENETICOS, SEXOS, exigencias, metasMinerais, type GrupoGenetico, type MetasNutri, type Sexo } from '../../lib/exigencias';
import { CHAVES_EXTRAS, MACROS, MICROS, NUTRI, VITAMINAS, type ChaveNutriente, type Composicao } from '../../lib/nutrientes';
import { nomeLote } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import {
  APTIDOES,
  TIPOS_GENETICA,
  cmsEstimado,
  cmsPercPadrao,
  metasPadrao,
  textoComposicao,
  type Aptidao,
  type Item,
} from '../../lib/dietas';
import { formular } from '../../lib/formulacao';
import { carregarParametros, valorParam } from '../../lib/parametros';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

// V175: o operador escolhe os insumos; o sistema faz o formulado (% de cada um na matéria seca)
// e a dieta sai dele (consumo de MS por cabeça x % de cada insumo).
type ItemForm = Item & { pctTexto: string };
const ESCORES = ['1', '2', '3', '4', '5'].map((v) => ({ valor: v, rotulo: v }));
const n = (t: string) => lerNumero(t);
let contador = 0;
const novaChave = () => `i${Date.now()}_${contador++}`;

export default function DietaForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'DietaForm'>>();
  const id = params?.id;
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);

  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const [numero, setNumero] = useState<number | null>(null);
  const [proximo, setProximo] = useState<number | null>(null);
  const [data, setData] = useState(hojeBR());
  const [aptidao, setAptidao] = useState<string[]>(['corte']);
  const [loteId, setLoteId] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [cabecas, setCabecas] = useState('');
  const [pv, setPv] = useState('');
  const [ecc, setEcc] = useState<string[]>([]);
  const [gmd, setGmd] = useState('');
  const [leite, setLeite] = useState('');
  const [gordura, setGordura] = useState('3,5');
  const [del, setDel] = useState('');
  const [genTipo, setGenTipo] = useState<string[]>([]);
  const [cmsPerc, setCmsPerc] = useState('');
  const [metaPb, setMetaPb] = useState('');
  const [metaNdt, setMetaNdt] = useState('');
  const [metaFdn, setMetaFdn] = useState('');
  const [metasEditadas, setMetasEditadas] = useState(false);
  const [itens, setItens] = useState<ItemForm[]>([]);
  const [obs, setObs] = useState('');
  // V175: tratos por dia e fornecimento automático (o trato de cada dia baixa o estoque para o lote)
  const [tratos, setTratos] = useState('');
  const [auto, setAuto] = useState<string[]>([]);
  const [desde, setDesde] = useState('');
  const [avisoForm, setAvisoForm] = useState<{ tipo: 'info' | 'erro'; texto: string } | null>(null);
  const [semEstoque, setSemEstoque] = useState<Record<string, boolean>>({});
  // V221: formular pelo animal (exigências) ou pelos % desejados
  const [modoForm, setModoForm] = useState<string[]>(['animal']);
  const [sexo, setSexo] = useState<string[]>(['inteiro']);
  const [grupo, setGrupo] = useState<string[]>(['zebu']);
  const [idade, setIdade] = useState('');
  const [metasN, setMetasN] = useState<MetasNutri>({});
  const [metasNEditadas, setMetasNEditadas] = useState(false);
  const [verMinerais, setVerMinerais] = useState(false);
  // V221: o trato acompanha o peso do lote; preço da dieta para cobrar do parceiro
  const [acompanhar, setAcompanhar] = useState<string[]>(['sim']);
  const [precoTipo, setPrecoTipo] = useState<string[]>(['medio']);
  const [precoInf, setPrecoInf] = useState('');
  const [paramsOk, setParamsOk] = useState(false);
  // V222: adaptação (entrada na dieta) e modo de uso de cada insumo
  const [plano, setPlano] = useState<Plano>({ ...PLANO_VAZIO });
  const [usos, setUsos] = useState<Record<string, { nome: string; uso: ModoUso; receita: string[] }>>({});
  const [msVolAd, setMsVolAd] = useState<number | null>(null);
  /** o técnico mudou algum %: o sistema não reformula sozinho */
  const [ajustado, setAjustado] = useState(false);

  const [alterarAberto, setAlterarAberto] = useState(false);
  const [alterarNum, setAlterarNum] = useState('');
  const [alterarErro, setAlterarErro] = useState<string | null>(null);

  const [carregando, setCarregando] = useState(!!id);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const apt = (aptidao[0] ?? 'corte') as Aptidao;
  // V175: valores usuais dos Parâmetros (consumo de MS, GMD, tratos por dia, mineral)
  useEffect(() => {
    carregarParametros().then(() => setParamsOk(true));
  }, []);
  const cmsPad = (a: Aptidao) => (paramsOk ? valorParam(a === 'corte' ? 'cms_pv_corte' : 'cms_pv_outros') : null) ?? cmsPercPadrao(a);
  const tratosPad = (paramsOk ? valorParam('tratos_dia') : null) ?? 3;
  const tratosN = Math.max(1, Math.round(n(tratos) ?? tratosPad));

  useLayoutEffect(() => {
    navegacao.setOptions({ title: id ? (numero ? `Dieta nº ${numero}` : 'Dieta') : 'Dietas' });
  }, [navegacao, id, numero]);

  // Número que a nova dieta vai receber (o banco confirma ao gravar).
  useEffect(() => {
    if (id || !fid) return;
    supabase
      .from('dietas')
      .select('numero')
      .eq('fazenda_id', fid)
      .order('numero', { ascending: false })
      .limit(1)
      .then(({ data: d }) => setProximo(((d?.[0]?.numero as number) ?? 0) + 1));
  }, [id, fid]);

  // Alteração: carrega a dieta e os itens.
  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const d = await consulta<any>(supabase.from('dietas').select('*, itens:dieta_itens ( * )').eq('id', id).single());
        setNumero(d.numero);
        setData(doBanco(d.data));
        setAptidao([d.aptidao]);
        setLoteId(d.lote_id);
        setDescricao(d.descricao ?? '');
        setCabecas(d.cabecas ? String(d.cabecas) : '');
        setPv(numeroParaCampo(d.pv));
        setEcc(d.ecc != null ? [String(d.ecc)] : []);
        setGmd(numeroParaCampo(d.gmd));
        setLeite(numeroParaCampo(d.leite_l));
        setGordura(numeroParaCampo(d.gordura) || '3,5');
        setDel(d.del != null ? String(d.del) : '');
        setGenTipo(d.genetica_tipo ? [d.genetica_tipo] : []);
        setCmsPerc(numeroParaCampo(d.cms_perc_pv));
        setMetaPb(numeroParaCampo(d.meta_pb));
        setMetaNdt(numeroParaCampo(d.meta_ndt));
        setMetaFdn(numeroParaCampo(d.meta_fdn_min));
        setMetasEditadas(true);
        setObs(d.observacoes ?? '');
        setTratos(d.tratos_dia != null ? String(d.tratos_dia) : '');
        setAuto(d.fornecimento_auto ? ['sim'] : []);
        setDesde(d.fornecer_desde ? doBanco(d.fornecer_desde) : '');
        // V221
        setModoForm([d.modo_formulacao ?? 'percentuais']);
        if (d.sexo) setSexo([d.sexo]);
        if (d.grupo_genetico) setGrupo([d.grupo_genetico]);
        setIdade(d.idade_meses != null ? String(d.idade_meses) : '');
        if (d.metas_nutri && Object.keys(d.metas_nutri).length) {
          setMetasN(d.metas_nutri);
          setMetasNEditadas(true);
        }
        setAcompanhar(d.acompanhar_peso === false ? [] : ['sim']);
        setPrecoTipo([d.preco_tipo ?? 'medio']);
        setPrecoInf(moedaParaCampo(d.preco_kg_informado));
        setPlano(lerPlano(d.adaptacao));
        const its = ((d.itens as any[]) ?? []).sort((a, b) => a.ordem - b.ordem);
        setItens(
          its.map((i) => ({
            chave: novaChave(),
            alimento_id: i.alimento_id,
            nome: i.nome,
            tipo: i.tipo,
            kg_mn: Number(i.kg_mn),
            pctTexto: '',
            ms: Number(i.ms),
            pb: Number(i.pb),
            ndt: Number(i.ndt),
            fdn: Number(i.fdn),
            preco_kg_mn: i.preco_kg_mn != null ? Number(i.preco_kg_mn) : null,
            nutri: (i.nutri as Composicao) ?? null,
          })),
        );
        // % de cada insumo na MS, a partir dos kg gravados
        const msTot = its.reduce((t, i) => t + (Number(i.kg_mn) * Number(i.ms)) / 100, 0);
        setItens((v) => v.map((x) => ({ ...x, pctTexto: msTot > 0 ? numeroParaCampo(Math.round(((x.kg_mn * x.ms) / 100 / msTot) * 10000) / 100) : '' })));
        setAjustado(true);
        const ids = its.map((i) => i.alimento_id).filter(Boolean);
        if (ids.length) {
          const { data: al } = await supabase.from('alimentos').select('id, insumo_id').in('id', ids);
          setSemEstoque(Object.fromEntries(((al as any[]) ?? []).map((x) => [x.id, !x.insumo_id])));
          await carregarUsos(ids as string[]);
        }
      } catch (e) {
        setErro(traduzirErro(e));
      }
      setCarregando(false);
    })();
  }, [id]);

  // V221: exigências pelo animal (corte): consumo, NDT, PB e minerais
  const pelaExig = apt === 'corte' && modoForm[0] === 'animal';
  const exig = pelaExig
    ? exigencias({ pv: n(pv) ?? 0, gmd: n(gmd) ?? 0, sexo: (sexo[0] ?? 'inteiro') as Sexo, grupo: (grupo[0] ?? 'zebu') as GrupoGenetico, ecc: ecc[0] ? Number(ecc[0]) : null, idadeMeses: n(idade) })
    : null;
  // Metas de referência acompanham a aptidão e o desempenho, até a pessoa mexer nelas.
  const metasRef = exig ? { pb: exig.pb, ndt: exig.ndt, fdnMin: exig.metas.fdn?.min ?? 20 } : metasPadrao({ aptidao: apt, gmd: n(gmd), leite: n(leite), genetica: genTipo[0] });
  const metasNRef: MetasNutri = exig ? exig.metas : metasMinerais();
  const metasNutri: MetasNutri = metasNEditadas ? { ...metasNRef, ...metasN } : metasNRef;
  const mudarMetaN = (k: ChaveNutriente, lado: 'min' | 'max', t: string) => {
    setMetasNEditadas(true);
    setMetasN((m) => ({ ...metasNRef, ...m, [k]: { ...(m[k] ?? metasNRef[k] ?? {}), [lado]: t.trim() ? lerNumero(t) : null } }));
  };
  useEffect(() => {
    if (metasEditadas) return;
    setMetaPb(numeroParaCampo(metasRef.pb));
    setMetaNdt(numeroParaCampo(metasRef.ndt));
    setMetaFdn(numeroParaCampo(metasRef.fdnMin));
  }, [metasEditadas, metasRef.pb, metasRef.ndt, metasRef.fdnMin]);

  const usaPerc = !(apt === 'leite' && (n(leite) ?? 0) > 0);
  const cms = exig && !cmsPerc.trim() ? exig.cms : cmsEstimado({ aptidao: apt, pv: n(pv), leite: n(leite), gordura: n(gordura), del: n(del), percPv: n(cmsPerc) ?? cmsPad(apt) });
  const metas = { pb: n(metaPb) ?? metasRef.pb, ndt: n(metaNdt) ?? metasRef.ndt, fdnMin: n(metaFdn) ?? metasRef.fdnMin };
  // kg por cabeça de cada insumo = consumo de MS × % na MS ÷ MS do insumo
  const itensCalc: Item[] = useMemo(
    () => itens.map((i) => ({ ...i, kg_mn: cms && i.ms > 0 ? Math.round((((n(i.pctTexto) ?? 0) / 100) * cms * 100) / i.ms * 1000) / 1000 : 0 })),
    [itens, cms],
  );
  const somaPct = itens.reduce((t, i) => t + (n(i.pctTexto) ?? 0), 0);
  const mnTotal = itensCalc.reduce((t, i) => t + i.kg_mn, 0);

  // ---- listas ----
  const carregarLotes = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('lotes').select('id, numero, descricao, categoria').eq('fazenda_id', fid!).eq('situacao', 'ativo').order('numero'));
    return d.map((l) => ({ id: l.id, titulo: nomeLote(l, sigla), detalhe: l.categoria }));
  }, [fid, sigla]);

  const carregarAlimentos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('alimentos').select('*').eq('ativo', true).order('tipo').order('nome'));
    return d.map((a) => ({
      id: a.id,
      titulo: a.nome,
      detalhe: `${textoComposicao(a)}${a.ee != null ? ` · EE ${formatarNumero(Number(a.ee), 1)}%` : ''}${a.preco_kg_mn != null ? ` · ${formatarMoeda(Number(a.preco_kg_mn))}/kg` : ' · sem preço'}`,
    }));
  }, []);

  /** V222: modo de uso dos insumos (e dos componentes das misturas) */
  async function carregarUsos(ids: string[]) {
    if (!ids.length) return;
    const { data: al } = await supabase.from('alimentos').select('id, nome, uso').in('id', ids);
    const { data: rc } = await supabase.from('alimento_receita').select('alimento_id, comp:alimentos!alimento_receita_componente_id_fkey ( id, nome, uso )').in('alimento_id', ids);
    const novo: Record<string, { nome: string; uso: ModoUso; receita: string[] }> = {};
    for (const a of (al as any[]) ?? []) novo[a.id] = { nome: a.nome, uso: (a.uso as ModoUso) ?? {}, receita: [] };
    for (const r of (rc as any[]) ?? []) {
      const c = Array.isArray(r.comp) ? r.comp[0] : r.comp;
      if (!c) continue;
      novo[r.alimento_id]?.receita.push(c.id);
      if (c.uso && !novo[c.id]) novo[c.id] = { nome: c.nome, uso: c.uso as ModoUso, receita: [] };
    }
    setUsos((u) => ({ ...u, ...novo }));
  }

  async function escolherLote(lid: string | null) {
    setLoteId(lid);
    if (!lid) return;
    const [{ data: l }, { count }] = await Promise.all([
      supabase.from('lotes').select('descricao, ecc, peso_inicial_medio, peso_parcial_medio').eq('id', lid).single(),
      supabase.from('animais').select('id', { count: 'exact', head: true }).eq('lote_id', lid).eq('situacao', 'ativo'),
    ]);
    setCabecas(count ? String(count) : '');
    if (l) {
      const peso = l.peso_parcial_medio ?? l.peso_inicial_medio;
      if (peso != null) setPv(numeroParaCampo(peso));
      if (l.ecc != null) setEcc([String(l.ecc)]);
      if (!descricao && l.descricao) setDescricao(l.descricao);
    }
  }

  // V291: preço por kg de cada alimento pela última compra (é o que se cobra do parceiro)
  const [ultimas, setUltimas] = useState<Record<string, number>>({});
  const idsAlimentos = itens.map((i) => i.alimento_id).filter(Boolean).join(',');
  useEffect(() => {
    if (!fid || !idsAlimentos) return;
    let vivo = true;
    Promise.all(idsAlimentos.split(',').map(async (id) => [id, (await supabase.rpc('preco_kg_ultima', { p_alimento: id, p_fazenda: fid })).data] as const))
      .then((l) => vivo && setUltimas(Object.fromEntries(l.filter((x) => Number(x[1]) > 0).map((x) => [x[0], Number(x[1])]))))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [idsAlimentos, fid]);

  async function adicionarAlimento(aid: string | null) {
    if (!aid) return;
    const { data: a, error } = await supabase.from('alimentos').select('*').eq('id', aid).single();
    if (error || !a) return setErro(traduzirErro(error));
    // V175: alimento ligado a um produto do estoque usa o custo médio de lá
    let preco = a.preco_kg_mn != null ? Number(a.preco_kg_mn) : null;
    if (a.insumo_id && fid) {
      const { data: pe } = await supabase.rpc('preco_kg_alimento', { p_alimento: a.id, p_fazenda: fid });
      if (pe != null && Number(pe) > 0) preco = Number(pe);
    }
    setSemEstoque((x) => ({ ...x, [a.id]: !a.insumo_id }));
    carregarUsos([a.id]);
    setItens((v) => [
      ...v,
      {
        chave: novaChave(),
        alimento_id: a.id,
        nome: a.nome,
        tipo: a.tipo,
        kg_mn: 0,
        pctTexto: '',
        ms: Number(a.ms),
        pb: Number(a.pb),
        ndt: Number(a.ndt),
        fdn: Number(a.fdn),
        preco_kg_mn: preco,
        // V221: EE e minerais do cadastro
        nutri: Object.fromEntries(CHAVES_EXTRAS.map((k) => [k, a[k] != null ? Number(a[k]) : null])) as Composicao,
      },
    ]);
  }

  // ---- V175: formulado pelo menor custo ----
  const chavesItens = itens.map((i) => i.chave).join(',');
  function formularDieta(avisar = true) {
    if (!itens.length) return avisar && setAvisoForm({ tipo: 'erro', texto: 'Escolha os insumos que quer usar.' });
    if (!cms) return avisar && setAvisoForm({ tipo: 'erro', texto: 'Informe o peso vivo médio para calcular o consumo de matéria seca.' });
    const r = formular(itensCalc.map((i) => ({ ...i, kg_mn: 0 })), cms, metas, (valorParam('mineral_g_cab') ?? 100) / 1000, metasNutri);
    if (r.erro) return setAvisoForm({ tipo: 'erro', texto: r.erro });
    setItens((v) => v.map((i, k) => ({ ...i, pctTexto: numeroParaCampo(Math.round(((r.kgMn[k] * i.ms) / 100 / cms) * 10000) / 100) })));
    setAjustado(false);
    const partes = ['Formulado pelo menor custo para atingir as metas do ganho desejado.'];
    if (r.semFonte.length) partes.push(`Nenhum insumo com dado de ${r.semFonte.join(', ')}: acrescente um sal mineral com o rótulo cadastrado.`);
    if (r.faltou.length) partes.push(`Com estes insumos não deu para chegar em: ${r.faltou.join('; ')}. Acrescente um insumo mais forte nesse ponto.`);
    if (r.semPreco.length) partes.push(`Sem preço (entraram como caros): ${r.semPreco.join(', ')}.`);
    if (r.suspeitos.length) partes.push(`Confira o cadastro (Pecuário › Alimentos), os valores não parecem certos: ${r.suspeitos.join(' | ')}.`);
    const cmsP = usaPerc ? n(cmsPerc) ?? cmsPad(apt) : null;
    if (apt === 'corte' && cmsP != null && (cmsP < 1.8 || cmsP > 3)) partes.push(`Consumo de ${formatarNumero(cmsP, 2)}% do peso vivo está fora do usual para corte (2,2 a 2,6%).`);
    setAvisoForm({ tipo: r.faltou.length || r.suspeitos.length ? 'erro' : 'info', texto: partes.join(' ') });
  }
  // reformula sozinho quando muda a lista de insumos, o consumo ou as metas (até o técnico mexer num %)
  useEffect(() => {
    if (ajustado || carregando || !itens.length || !cms) return;
    formularDieta(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chavesItens, cms, metas.pb, metas.ndt, metas.fdnMin, JSON.stringify(metasNutri), ajustado, carregando]);
  // GMD em branco no corte: o usual dos Parâmetros
  useEffect(() => {
    if (id || !paramsOk || apt !== 'corte' || gmd.trim()) return;
    setGmd(numeroParaCampo(valorParam('gmd_confinamento') ?? 1.4));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsOk, apt, id]);

  // V222: MS do volumoso da adaptação (para a prévia em kg)
  useEffect(() => {
    if (!plano.volumosoId) return setMsVolAd(null);
    supabase.from('alimentos').select('ms').eq('id', plano.volumosoId).single().then(({ data: a }) => setMsVolAd(a?.ms != null ? Number(a.ms) : null));
  }, [plano.volumosoId]);

  const mudarPct = (chave: string, t: string) => {
    setAjustado(true);
    setItens((v) => v.map((i) => (i.chave === chave ? { ...i, pctTexto: t } : i)));
  };
  const tirarItem = (chave: string) => setItens((v) => v.filter((i) => i.chave !== chave));

  async function abrirParaAlterar() {
    setAlterarErro(null);
    const m = /^0*(\d+)$/.exec(alterarNum.trim());
    if (!m || !fid) return setAlterarErro('Digite o número da dieta.');
    const { data: d } = await supabase.from('dietas').select('id').eq('fazenda_id', fid).eq('numero', Number(m[1])).maybeSingle();
    if (!d) return setAlterarErro(`Não há dieta nº ${m[1]} nesta fazenda.`);
    setAlterarAberto(false);
    setAlterarNum('');
    navegacao.navigate('DietaForm', { id: d.id });
  }

  // ---- salvar ----
  async function salvar() {
    setErro(null);
    const e: Record<string, string> = {};
    if (!data || !dataValida(data)) e.data = 'Informe a data.';
    if (!n(pv) || (n(pv) ?? 0) <= 0) e.pv = 'Informe o peso vivo médio.';
    const cab = cabecas.trim() ? Number(cabecas) : 0;
    if (!Number.isInteger(cab) || cab < 0) e.cabecas = 'Número inválido.';
    if (apt === 'corte' && gmd.trim() && n(gmd) == null) e.gmd = 'Valor inválido.';
    if (apt === 'leite') {
      if (!n(leite)) e.leite = 'Informe a produção diária.';
      if (gordura.trim() && n(gordura) == null) e.gordura = 'Valor inválido.';
    }
    if (apt === 'genetica' && !genTipo[0]) e.genTipo = 'Escolha: Receptoras, Doadoras ou Touros.';
    if (usaPerc && cmsPerc.trim() && (n(cmsPerc) == null || (n(cmsPerc) ?? 0) <= 0)) e.cmsPerc = 'Valor inválido.';
    if (auto.length && !loteId) e.auto = 'Para o trato sair sozinho todo dia, escolha o lote.';
    if (precoTipo[0] === 'informado' && !(n(precoInf) && (n(precoInf) ?? 0) > 0)) e.precoInf = 'Informe o preço por kg da dieta.';
    if (pelaExig && idade.trim() && (n(idade) == null || (n(idade) ?? 0) <= 0)) e.idade = 'Idade inválida.';
    if (auto.length && desde.trim() && !dataValida(desde)) e.desde = 'Data inválida.';
    const ePlano = conferirPlano(plano);
    if (ePlano) e.plano = ePlano;
    if (itens.length === 0) e.itens = 'Adicione pelo menos um alimento.';
    else if (!cms) e.pv = 'Informe o peso vivo médio para calcular a dieta.';
    else if (itens.some((i) => n(i.pctTexto) == null || (n(i.pctTexto) ?? 0) < 0)) e.itens = 'Confira o % de cada insumo no formulado.';
    else if (Math.abs(somaPct - 100) > 0.5) e.itens = `O formulado soma ${formatarNumero(somaPct, 2)}%: precisa fechar 100%.`;
    setErros(e);
    const lista = Object.values(e);
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);
    if (!fid) return;

    const p = {
      id: id ?? null,
      fazenda_id: fid,
      data: paraBanco(data),
      aptidao: apt,
      lote_id: loteId,
      descricao: descricao.trim(),
      cabecas: cab,
      pv: n(pv),
      ecc: ecc[0] ? Number(ecc[0]) : null,
      gmd: apt === 'corte' ? n(gmd) : null,
      leite_l: apt === 'leite' ? n(leite) : null,
      gordura: apt === 'leite' ? n(gordura) : null,
      del: apt === 'leite' && del.trim() ? Number(del) : null,
      genetica_tipo: apt === 'genetica' ? genTipo[0] : null,
      cms_perc_pv: usaPerc ? n(cmsPerc) ?? cmsPad(apt) : null,
      cms_kg: cms != null ? Math.round(cms * 1000) / 1000 : null,
      meta_pb: metas.pb,
      meta_ndt: metas.ndt,
      meta_fdn_min: metas.fdnMin,
      observacoes: obs.trim(),
      tratos_dia: tratosN,
      fornecimento_auto: auto.length > 0 && !!loteId,
      fornecer_desde: auto.length > 0 && loteId ? paraBanco(desde && dataValida(desde) ? desde : data) : null,
      // V221
      modo_formulacao: apt === 'corte' ? modoForm[0] : 'percentuais',
      sexo: apt === 'corte' ? sexo[0] ?? null : null,
      grupo_genetico: apt === 'corte' ? grupo[0] ?? null : null,
      idade_meses: idade.trim() ? Math.round(n(idade) ?? 0) : null,
      metas_nutri: metasNutri,
      acompanhar_peso: acompanhar.length > 0,
      preco_tipo: precoTipo[0],
      preco_kg_informado: precoTipo[0] === 'informado' ? n(precoInf) : null,
      adaptacao: plano.ativo ? plano : { ativo: false },
      itens: itensCalc
        .filter((i) => i.kg_mn > 0)
        .map((i) => ({ alimento_id: i.alimento_id, nome: i.nome, tipo: i.tipo, kg_mn: i.kg_mn, ms: i.ms, pb: i.pb, ndt: i.ndt, fdn: i.fdn, preco_kg_mn: i.preco_kg_mn, nutri: i.nutri ?? {} })),
    };

    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_dieta', { p });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const res = r as { id: string; numero: number };
    if (!id) {
      navegacao.replace('DietaForm', { aviso: `Dieta nº ${res.numero} gravada. Veja em Consultar.` });
    } else {
      navegacao.goBack();
    }
  }

  function excluir() {
    Alert.alert('Excluir dieta', `Excluir a dieta nº ${numero}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('dietas').delete().eq('id', id!);
          if (error) setErro(traduzirErro(error));
          else voltarDaConsulta(navegacao, id, true); // V149: se veio da ficha, volta direto à Consulta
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

  const abas = !id && <AbasCadastro aba={aba} aoMudar={setAba} />;
  if (!id && aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaDietas />
      </Tela>
    );
  }

  const cabN = cabecas.trim() ? Number(cabecas) || 0 : 0;

  // ---- V222: adaptação e orientação dos fabricantes ----
  const pvN = n(pv);
  const ativos = itensCalc.filter((i) => i.kg_mn > 0);
  const temVol = ativos.some((i) => i.tipo === 'volumoso');
  const msDe = (f: (i: Item) => boolean) => {
    const g = ativos.filter(f);
    const mn = g.reduce((t, i) => t + i.kg_mn, 0);
    return mn > 0 ? (g.reduce((t, i) => t + (i.kg_mn * i.ms) / 100, 0) / mn) * 100 : null;
  };
  const kgConc = ativos.filter((i) => i.tipo !== 'volumoso').reduce((t, i) => t + i.kg_mn, 0);
  const idsDieta = new Set(ativos.map((i) => i.alimento_id).filter(Boolean) as string[]);
  const naDieta = (aid: string) => idsDieta.has(aid) || [...idsDieta].some((x) => usos[x]?.receita.includes(aid));
  const doFabricante = Object.entries(usos)
    .filter(([aid, u]) => u.uso?.adaptacao?.ativo && naDieta(aid))
    .map(([, u]) => ({ rotulo: `Do fabricante: ${u.nome}`, plano: lerPlano(u.uso.adaptacao) }));
  const orientacoes = Object.entries(usos)
    .filter(([aid, u]) => naDieta(aid) && (textoModoUso(u.uso).length > 0 || !!u.uso?.texto))
    .map(([aid, u]) => {
      const x = u.uso;
      const avisos: string[] = [];
      const item = ativos.find((i) => i.alimento_id === aid);
      if (pvN && (x.consumoPvMin || x.consumoPvMax) && kgConc > 0) {
        const pc = (kgConc / pvN) * 100;
        if ((x.consumoPvMin && pc < x.consumoPvMin * 0.97) || (x.consumoPvMax && pc > x.consumoPvMax * 1.03))
          avisos.push(`O concentrado desta dieta dá ${formatarNumero(pc, 2)}% do peso vivo; o fabricante indica ${formatarNumero(x.consumoPvMin ?? 0, 2)}% a ${formatarNumero(x.consumoPvMax ?? 0, 2)}% depois da adaptação.`);
      }
      if (item && (x.doseMinG || x.doseMaxG)) {
        const g = item.kg_mn * 1000;
        if ((x.doseMinG && g < x.doseMinG) || (x.doseMaxG && g > x.doseMaxG)) avisos.push(`Vão ${formatarNumero(g, 0)} g/cab/dia; o fabricante indica ${formatarNumero(x.doseMinG ?? 0, 0)} a ${formatarNumero(x.doseMaxG ?? 0, 0)} g.`);
      }
      if (item && pvN && (x.dosePvMin || x.dosePvMax)) {
        const pc = (item.kg_mn / pvN) * 100;
        if ((x.dosePvMin && pc < x.dosePvMin * 0.97) || (x.dosePvMax && pc > x.dosePvMax * 1.03))
          avisos.push(`Vão ${formatarNumero(pc, 3)}% do peso vivo; o fabricante indica ${formatarNumero(x.dosePvMin ?? 0, 3)}% a ${formatarNumero(x.dosePvMax ?? 0, 3)}%.`);
      }
      if (item && x.misturaPerc && x.misturaComId) {
        const com = ativos.find((i) => i.alimento_id === x.misturaComId);
        if (com) {
          const pr = (item.kg_mn / (item.kg_mn + com.kg_mn)) * 100;
          if (Math.abs(pr - x.misturaPerc) > 2) avisos.push(`Na dieta, ${u.nome} está em ${formatarNumero(pr, 1)}% da mistura com ${com.nome}; o fabricante indica ${formatarNumero(x.misturaPerc, 1)}%.`);
        } else avisos.push(`O fabricante indica misturar com ${x.misturaComNome ?? 'outro alimento'} (${formatarNumero(100 - x.misturaPerc, 1)}%). Se a mistura já está cadastrada, use ela no lugar.`);
      }
      return { aid, nome: u.nome, linhas: textoModoUso(x), texto: x.texto ?? null, avisos };
    });
  const carregarVolumosos = async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('alimentos').select('id, nome, ms, pb, ndt, fdn').eq('ativo', true).eq('tipo', 'volumoso').order('nome'));
    return d.map((a) => ({ id: a.id, titulo: a.nome, detalhe: textoComposicao(a) }));
  };

  return (
    <Tela>
      {abas}
      {!id && params?.aviso && <Aviso tipo="sucesso" texto={params.aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      {/* ----- número e data ----- */}
      <View style={estilos.linha}>
        <View style={estilos.numero}>
          <Text style={estilos.numeroRotulo}>Dieta nº</Text>
          <Text style={estilos.numeroValor}>{id ? numero ?? '…' : proximo ?? '…'}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} erro={erros.data} />
        </View>
      </View>
      {!id &&
        (alterarAberto ? (
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Alterar a dieta nº" value={alterarNum} onChangeText={(t) => setAlterarNum(t.replace(/\D/g, ''))} keyboardType="number-pad" erro={alterarErro} />
            </View>
            <View style={{ width: 110, paddingTop: 26 }}>
              <Botao titulo="Abrir" tipo="secundario" onPress={abrirParaAlterar} />
            </View>
          </View>
        ) : (
          <Text style={estilos.link} onPress={() => setAlterarAberto(true)}>
            Alterar uma dieta já cadastrada
          </Text>
        ))}

      {/* ----- 1. o rebanho ----- */}
      <Secao titulo="Rebanho" />
      <Escolha rotulo="Aptidão" opcoes={APTIDOES} valor={aptidao} aoMudar={(v) => setAptidao(v)} />
      <SeletorLista rotulo="Lote" valorId={loteId} aoMudar={escolherLote} carregar={carregarLotes} permitirLimpar vazio="Nenhum lote ativo." />
      <Campo rotulo="Descrição" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder="Ex.: Terminação confinamento" />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Cabeças" value={cabecas} onChangeText={(t) => setCabecas(t.replace(/\D/g, '').slice(0, 5))} keyboardType="number-pad" erro={erros.cabecas} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Peso vivo médio (kg) *" value={pv} onChangeText={setPv} keyboardType="decimal-pad" erro={erros.pv} />
        </View>
      </View>
      <Escolha rotulo="Escore de Condição Corporal" opcoes={ESCORES} valor={ecc} aoMudar={(v) => setEcc(ecc[0] === v[0] ? [] : v)} />

      {apt === 'corte' && (
        <>
          <Escolha
            rotulo="Como formular"
            opcoes={[
              { valor: 'animal', rotulo: 'Pelo animal (exigências)' },
              { valor: 'percentuais', rotulo: 'Pelos % que eu quero' },
            ]}
            valor={modoForm}
            aoMudar={(v) => {
              if (!v[0]) return;
              setModoForm(v);
              setMetasEditadas(false);
            }}
          />
          {pelaExig && (
            <>
              <Escolha rotulo="Sexo" opcoes={SEXOS} valor={sexo} aoMudar={(v) => v[0] && setSexo(v)} />
              <Escolha rotulo="Grupo genético" opcoes={GRUPOS_GENETICOS} valor={grupo} aoMudar={(v) => v[0] && setGrupo(v)} />
              <Campo rotulo="Idade média (meses)" value={idade} onChangeText={(t) => setIdade(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" placeholder="Ex.: 24" erro={erros.idade} />
            </>
          )}
        </>
      )}
      {apt === 'corte' && <Campo rotulo="Ganho de peso desejado (GMD, kg/dia)" value={gmd} onChangeText={setGmd} keyboardType="decimal-pad" placeholder={`Ex.: ${numeroParaCampo((paramsOk ? valorParam('gmd_confinamento') : null) ?? 1.4)}`} erro={erros.gmd} />}
      {apt === 'leite' && (
        <>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Leite (L/dia) *" value={leite} onChangeText={setLeite} keyboardType="decimal-pad" erro={erros.leite} />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="% de gordura" value={gordura} onChangeText={setGordura} keyboardType="decimal-pad" erro={erros.gordura} />
            </View>
          </View>
          <Campo rotulo="Dias em lactação (DEL)" value={del} onChangeText={(t) => setDel(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" placeholder="Ex.: 90" />
        </>
      )}
      {apt === 'genetica' && <Escolha rotulo="Grupo *" opcoes={TIPOS_GENETICA} valor={genTipo} aoMudar={setGenTipo} erro={erros.genTipo} />}

      {/* ----- consumo e metas ----- */}
      <Secao titulo="Consumo e metas" />
      {exig && (
        <View style={estilos.item}>
          <Text style={estilos.itemNome}>Exigências do animal</Text>
          <Text style={estilos.itemCalc}>
            Consumo: {formatarNumero(exig.cms, 2)} kg de MS ({formatarNumero(exig.cmsPercPv, 2)}% do peso vivo) · NDT {formatarNumero(exig.ndt, 1)}% · PB {formatarNumero(exig.pb, 1)}%
          </Text>
          <Text style={estilos.itemComp}>
            Por dia: {formatarNumero(exig.detalhe.ndtKg, 2)} kg de NDT · {formatarNumero(exig.detalhe.pbKg, 3)} kg de PB · cálcio {formatarNumero(exig.detalhe.caG, 0)} g · fósforo {formatarNumero(exig.detalhe.pG, 0)} g · energia
            líquida {formatarNumero(exig.detalhe.elm, 1)} Mcal (mantença) + {formatarNumero(exig.detalhe.elg, 1)} Mcal (ganho)
          </Text>
          {exig.avisos.map((a, i) => (
            <Text key={i} style={[estilos.itemComp, { color: cores.erro }]}>
              {a}
            </Text>
          ))}
          <Text style={estilos.nota}>Consumo pelo BR-CORTE; energia, proteína e minerais pelo NRC Gado de Corte com o peso adulto do sexo e do grupo genético. Referência: não substitui o nutricionista.</Text>
        </View>
      )}
      {usaPerc ? (
        <Campo
          rotulo="Consumo de MS (% do peso vivo)"
          value={cmsPerc}
          onChangeText={setCmsPerc}
          keyboardType="decimal-pad"
          placeholder={numeroParaCampo(exig ? exig.cmsPercPv : cmsPad(apt))}
          ajuda={cms != null ? `Consumo estimado: ${formatarNumero(cms, 2)} kg de MS/cab/dia${exig && !cmsPerc.trim() ? ' (das exigências; para outro, digite o %)' : ''}` : 'Informe o peso vivo para estimar.'}
          erro={erros.cmsPerc}
        />
      ) : (
        <Text style={estilos.nota}>
          Consumo estimado (equação NRC 2001 para vacas em lactação): {cms != null ? `${formatarNumero(cms, 2)} kg de MS/cab/dia` : 'informe o peso vivo'}
        </Text>
      )}
      <Text style={estilos.nota}>Metas em % da matéria seca. Vêm de uma referência média e podem ser alteradas pelo técnico.</Text>
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="PB %" value={metaPb} onChangeText={(t) => { setMetaPb(t); setMetasEditadas(true); }} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="NDT %" value={metaNdt} onChangeText={(t) => { setMetaNdt(t); setMetasEditadas(true); }} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="FDN mín. %" value={metaFdn} onChangeText={(t) => { setMetaFdn(t); setMetasEditadas(true); }} keyboardType="decimal-pad" />
        </View>
      </View>
      {/* V221: metas de gordura e minerais */}
      <Pressable onPress={() => setVerMinerais(!verMinerais)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityRole="button">
        <Ionicons name={verMinerais ? 'chevron-up' : 'chevron-down'} size={18} color={cores.primaria} />
        <Text style={estilos.link}>Metas de gordura, ureia, minerais, vitaminas e aditivos (mín. e máx. na MS)</Text>
      </Pressable>
      {verMinerais && (
        <View style={estilos.item}>
          {(['ee', 'nnp', ...MACROS, ...MICROS, ...VITAMINAS, 'monensina', 'lasalocida', 'virginiamicina'] as ChaveNutriente[]).map((k) => (
            <View key={k} style={estilos.tabLinha}>
              <Text style={estilos.tabNome}>
                {NUTRI[k].nome} ({NUTRI[k].rotulo}) {NUTRI[k].unidade}
              </Text>
              <View style={estilos.tabCol}>
                <Campo rotulo="" placeholder="mín." value={metasNutri[k]?.min != null ? numeroParaCampo(metasNutri[k]!.min!) : ''} onChangeText={(t) => mudarMetaN(k, 'min', t)} keyboardType="decimal-pad" />
              </View>
              <View style={estilos.tabCol}>
                <Campo rotulo="" placeholder="máx." value={metasNutri[k]?.max != null ? numeroParaCampo(metasNutri[k]!.max!) : ''} onChangeText={(t) => mudarMetaN(k, 'max', t)} keyboardType="decimal-pad" />
              </View>
            </View>
          ))}
          {metasNEditadas && (
            <Text
              style={estilos.link}
              onPress={() => {
                setMetasNEditadas(false);
                setMetasN({});
              }}
            >
              Voltar às metas de referência
            </Text>
          )}
        </View>
      )}
      {metasEditadas && (
        <Text style={estilos.link} onPress={() => setMetasEditadas(false)}>
          Voltar às metas de referência ({numeroParaCampo(metasRef.pb)} / {numeroParaCampo(metasRef.ndt)} / {numeroParaCampo(metasRef.fdnMin)})
        </Text>
      )}

      {/* ----- 2. os insumos ----- */}
      <Secao titulo="Insumos que quer usar" />
      {itens.map((i) => (
        <View key={i.chave} style={[estilos.item, { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }]}>
          <View style={{ flex: 1 }}>
            <Text style={estilos.itemNome}>{i.nome}</Text>
            <Text style={estilos.itemComp}>{textoComposicao(i)}</Text>
            <Text style={estilos.itemComp}>{i.preco_kg_mn != null ? `${formatarMoeda(i.preco_kg_mn)}/kg` : 'sem preço'}</Text>
          </View>
          <Pressable onPress={() => tirarItem(i.chave)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Tirar ${i.nome}`}>
            <Ionicons name="close-circle" size={26} color={cores.textoSuave} />
          </Pressable>
        </View>
      ))}
      <SeletorLista
        rotulo={itens.length ? 'Adicionar outro insumo' : 'Adicionar insumo'}
        valorId={null}
        aoMudar={adicionarAlimento}
        carregar={carregarAlimentos}
        erro={erros.itens}
        dicaBusca="Nome do alimento"
        vazio="Nenhum alimento cadastrado. Cadastre em Pecuário › Alimentos."
      />
      <Text style={estilos.link} onPress={() => navegacao.push('AlimentoForm', {})}>
        Insumo não está na lista? Cadastrar alimento
      </Text>

      {/* ----- 3. o formulado: % de cada insumo ----- */}
      {itens.length > 0 && (
        <>
          <Secao titulo="Formulado (% de cada insumo)" />
          {!cms && <Aviso tipo="info" texto="Informe o peso vivo médio: o formulado e a dieta saem do consumo de matéria seca." />}
          {avisoForm && <Aviso tipo={avisoForm.tipo} texto={avisoForm.texto} />}
          <View style={estilos.item}>
            <View style={estilos.tabLinha}>
              <Text style={[estilos.tabNome, estilos.tabCab]}>Insumo</Text>
              <Text style={[estilos.tabCol, estilos.tabCab]}>% na MS</Text>
              <Text style={[estilos.tabCol, estilos.tabCab]}>% como vai no cocho</Text>
            </View>
            {itens.map((i, k) => (
              <View key={i.chave} style={estilos.tabLinha}>
                <Text style={estilos.tabNome}>{i.nome}</Text>
                <View style={estilos.tabCol}>
                  <Campo rotulo="" value={i.pctTexto} onChangeText={(t) => mudarPct(i.chave, t)} keyboardType="decimal-pad" placeholder="%" />
                </View>
                <Text style={estilos.tabCol}>{mnTotal > 0 ? `${formatarNumero((itensCalc[k].kg_mn / mnTotal) * 100, 1)}%` : '–'}</Text>
              </View>
            ))}
            <View style={estilos.tabLinha}>
              <Text style={[estilos.tabNome, estilos.tabCab]}>Total</Text>
              <Text style={[estilos.tabCol, estilos.tabCab, Math.abs(somaPct - 100) > 0.5 && { color: cores.erro }]}>{formatarNumero(somaPct, 1)}%</Text>
              <Text style={[estilos.tabCol, estilos.tabCab]}>{mnTotal > 0 ? '100%' : '–'}</Text>
            </View>
          </View>
          {ajustado ? (
            <Botao titulo="⚙️  Voltar ao formulado pelo menor custo" tipo="secundario" onPress={() => formularDieta()} />
          ) : (
            <Text style={estilos.nota}>Formulado pelo sistema. Para seguir a fórmula do técnico, mude o % de qualquer insumo (o total precisa fechar 100%).</Text>
          )}

          {/* ----- 4. a dieta: o que vai no cocho ----- */}
          <Secao titulo="Dieta (por cabeça por dia)" />
          {cms ? (
            <View style={estilos.item}>
              <Text style={estilos.itemCalc}>
                Consumo de matéria seca: {formatarNumero(cms, 2)} kg{usaPerc ? ` (${formatarNumero(n(cmsPerc) ?? cmsPad(apt), 2)}% do peso vivo)` : ''}
              </Text>
              {itensCalc.map((i) => (
                <View key={i.chave} style={estilos.tabLinha}>
                  <Text style={estilos.tabNome}>{i.nome}</Text>
                  <Text style={estilos.tabCol}>{formatarNumero(i.kg_mn, 2)} kg</Text>
                  <Text style={estilos.tabCol}>{i.preco_kg_mn != null ? formatarMoeda(i.kg_mn * i.preco_kg_mn) : '–'}</Text>
                </View>
              ))}
              <View style={estilos.tabLinha}>
                <Text style={[estilos.tabNome, estilos.tabCab]}>Total no cocho</Text>
                <Text style={[estilos.tabCol, estilos.tabCab]}>{formatarNumero(mnTotal, 2)} kg</Text>
                <Text style={[estilos.tabCol, estilos.tabCab]}>{formatarMoeda(itensCalc.reduce((t, i) => t + i.kg_mn * (i.preco_kg_mn ?? 0), 0))}</Text>
              </View>
            </View>
          ) : null}

          {/* ----- V222: orientação dos fabricantes ----- */}
          {orientacoes.length > 0 && (
            <>
              <Secao titulo="Orientação dos fabricantes" />
              {orientacoes.map((o) => (
                <View key={o.aid} style={estilos.item}>
                  <Text style={estilos.itemNome}>{o.nome}</Text>
                  {o.linhas.map((l, k) => (
                    <Text key={k} style={estilos.itemCalc}>
                      • {l}
                    </Text>
                  ))}
                  {o.texto ? <Text style={estilos.itemComp}>{o.texto}</Text> : null}
                  {o.avisos.map((a, k) => (
                    <Text key={`a${k}`} style={[estilos.itemCalc, { color: cores.erro, fontWeight: '600' }]}>
                      ⚠️ {a}
                    </Text>
                  ))}
                </View>
              ))}
            </>
          )}
        </>
      )}

      {/* ----- V175: tratos e fornecimento ----- */}
      <Secao titulo="Tratos e fornecimento" />
      <Campo rotulo="Tratos por dia" value={tratos} onChangeText={(t) => setTratos(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder={String(tratosPad)} />
      {itensCalc.some((i) => i.kg_mn > 0) && (
        <View style={estilos.item}>
          <Text style={estilos.itemNome}>
            Cada trato ({tratosN} por dia){cabN ? ` – lote de ${formatarNumero(cabN)} cabeças` : ' – por cabeça'}
          </Text>
          {itensCalc
            .filter((i) => i.kg_mn > 0)
            .map((i) => (
              <Text key={i.chave} style={estilos.itemCalc}>
                {i.nome}: {formatarNumero((i.kg_mn * (cabN || 1)) / tratosN, cabN ? 1 : 2)} kg
              </Text>
            ))}
          <Text style={estilos.nota}>
            No dia: {formatarNumero(itensCalc.reduce((t, i) => t + i.kg_mn, 0) * (cabN || 1), cabN ? 1 : 2)} kg de matéria natural{cabN ? ' para o lote' : ' por cabeça'}.
          </Text>
        </View>
      )}
      <Escolha
        opcoes={[{ valor: 'sim', rotulo: 'O trato acompanha o peso do lote (última pesagem + GMD)' }]}
        valor={acompanhar}
        aoMudar={setAcompanhar}
        multiplo
      />
      {acompanhar.length > 0 && (
        <Text style={estilos.nota}>
          Os kg por cabeça crescem com o peso médio do lote: o da última pesagem mais o GMD desejado por dia até a próxima. A leitura de cocho também ajusta o trato.
        </Text>
      )}
      <Escolha
        opcoes={[{ valor: 'sim', rotulo: 'Fornecer sozinho todo dia (baixa o estoque para o lote)' }]}
        valor={auto}
        aoMudar={setAuto}
        multiplo
        erro={erros.auto}
      />
      {auto.length > 0 && (
        <>
          <CampoData rotulo="A partir de" valor={desde} aoMudar={setDesde} erro={erros.desde} />
          <Text style={estilos.nota}>
            Todo dia o sistema lança o trato do lote por esta dieta (cabeças do dia × kg por cabeça) e baixa o estoque pelo custo médio; o custo vai para o centro de custo do lote. Quando o servido for diferente, corrija em Pecuário › Trato do dia. Em branco, começa na data da dieta.
          </Text>
          {itens.some((i) => i.alimento_id && semEstoque[i.alimento_id]) && (
            <Aviso
              tipo="info"
              texto={`Sem ligação com o estoque: ${itens
                .filter((i) => i.alimento_id && semEstoque[i.alimento_id])
                .map((i) => i.nome)
                .join(', ')}. Esses entram no trato, mas não baixam o estoque nem vão ao custo. Ligue o alimento ao produto em Pecuário › Alimentos.`}
            />
          )}
        </>
      )}

      {/* ----- V222: adaptação (entrada na dieta) ----- */}
      {apt !== 'leite' && (
        <>
          <Secao titulo="Adaptação (entrada do lote na dieta)" />
          <PlanoAdaptacao
            plano={plano}
            aoMudar={setPlano}
            temVolumoso={ativos.length ? temVol : null}
            doFabricante={doFabricante}
            carregarVolumosos={carregarVolumosos}
            previa={{ peso: pvN, msConc: msDe((i) => i.tipo !== 'volumoso'), msVol: temVol ? msDe((i) => i.tipo === 'volumoso') : msVolAd, kgFinal: mnTotal || null }}
            erro={erros.plano}
          />
          {plano.ativo && !auto.length && <Text style={estilos.nota}>A adaptação sai sozinha no trato quando a dieta fornece sozinha todo dia (marque acima). Sem isso, siga a tabela à mão.</Text>}
        </>
      )}

      {/* ----- V221: preço para cobrar do parceiro ----- */}
      <Secao titulo="Preço da dieta (para cobrar do parceiro)" />
      <Escolha
        opcoes={[
          { valor: 'medio', rotulo: 'Última compra' },
          { valor: 'informado', rotulo: 'Preço informado' },
        ]}
        valor={precoTipo}
        aoMudar={(v) => v[0] && setPrecoTipo(v)}
      />
      {(() => {
        const kg = itensCalc.reduce((t, i) => t + i.kg_mn, 0);
        const val = itensCalc.reduce((t, i) => t + i.kg_mn * ((i.alimento_id ? ultimas[i.alimento_id] : null) ?? i.preco_kg_mn ?? 0), 0);
        return kg > 0 ? <Text style={estilos.nota}>Pela última compra de cada alimento: {formatarMoeda(val / kg)} por kg da dieta (como vai no cocho). Atualiza sozinho a cada compra.</Text> : null;
      })()}
      {precoTipo[0] === 'informado' && <CampoMoeda rotulo="Preço por kg da dieta (como vai no cocho)" valor={precoInf} aoMudar={setPrecoInf} erro={erros.precoInf} />}
      <Text style={estilos.nota}>
        O estoque sempre baixa pelo preço médio. O parceiro paga a parte dele pelo preço escolhido aqui, no Contas a receber do mês; o que passar do custo vai para a Receita de Venda de Materiais e Insumos.
      </Text>

      {/* ----- 3. balanço, alertas e ficha ----- */}
      <PainelDieta
        itens={itensCalc}
        metas={metas}
        cms={cms}
        pv={n(pv)}
        aptidao={apt}
        gmd={n(gmd)}
        leite={n(leite)}
        cabecas={cabN}
        tratos={tratosN}
        metasNutri={metasNutri}
        adaptacao={apt === 'leite' ? null : plano.ativo}
        tituloFicha={`Dieta nº ${id ? numero : proximo ?? ''}${descricao ? ` – ${descricao}` : ''}`}
        data={data}
      />

      <Secao titulo="Outros" />
      <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline style={{ minHeight: 88, paddingTop: 12, textAlignVertical: 'top' }} />

      <Botao titulo={id ? 'Salvar alterações' : 'Gravar dieta'} onPress={salvar} carregando={salvando} />
      {id && <Botao titulo="Excluir dieta" tipo="perigo" onPress={excluir} />}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  numero: { minWidth: 110, gap: 6 },
  numeroRotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  numeroValor: { fontSize: 30, fontWeight: '800', color: cores.primariaEscura, minHeight: tam.alturaToque, textAlignVertical: 'center' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 20 },
  item: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 6 },
  itemNome: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  itemComp: { fontSize: tam.pequeno, color: cores.textoSuave },
  itemCalc: { fontSize: tam.pequeno + 1, color: cores.texto },
  tabLinha: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  tabNome: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto },
  tabCol: { width: 96, fontSize: tam.pequeno + 1, color: cores.texto, textAlign: 'right' },
  tabCab: { fontWeight: '800' },
});
