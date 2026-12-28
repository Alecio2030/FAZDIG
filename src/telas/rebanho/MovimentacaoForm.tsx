import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoNascimento, { NASCIMENTO_FAIXA, NASCIMENTO_VAZIO, lerNascimento, nascimentoDoBanco, type ValorNascimento } from '../../componentes/CampoNascimento';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import Botao from '../../componentes/Botao';
import RodapeAcoes from '../../componentes/RodapeAcoes';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import FotoAnexo from '../../componentes/FotoAnexo';
import { CampoFerro, CampoRaca } from '../../componentes/CamposApoio';
import SeletorAnimais from '../../componentes/SeletorAnimais';
import ValorCompraAnimais, { type ValorCompraRef } from '../../componentes/ValorCompraAnimais';
import { AcertoParceria, type AcertoParceriaRef, type Parceria } from '../../componentes/ParceriaMov';
import { AcertoEngorda } from '../../componentes/AcertoEngorda';
import { COND_VAZIA, CondicoesParceria, TopoParceria, dataDoPrazo, obterCondicoes, type CondParceria } from '../../componentes/ParceriaCondicoes';
import { preencherModelo } from '../../lib/contratoParceria';
import { lerDadosContrato, lerModelos, proximoNumero, salvarContrato, type ModeloContrato } from '../../lib/contratosDados';
import Interruptor from '../../componentes/Interruptor';
import ItensParceria, { cabecasParceria, itemParceriaVazio, itensParceriaParaBanco, pesoParceria, validarItensParceria, type ItemParceria } from '../../componentes/ItensParceria';
import { brincoRegistro, lerCriador, type Criador } from '../../lib/criadores';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import { useSessao } from '../../contexto/SessaoContext';
import { useAvisoTemporario } from '../../lib/useAvisoTemporario';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { aplicarCartaoCompra } from '../../lib/cartaoFornecedor';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../../lib/datas';
import { ultimasPesagens } from './PesosLote';
import type { PesoLote } from '../../lib/lotes';
import { formatarNumero, lerNumero, numeroParaCampo, formatarMoeda } from '../../lib/formatos';
import { CATEGORIAS, SEXOS, codigoLote, identAnimal, mesesEntre, nomeLote } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import { ENTRADAS, GRUPOS_MOV, PESSOA_MOV, ROTULO_MOV, SAIDAS, type TipoMov } from '../../lib/movimentacoes';
import ConsultaMovimentacoes from './ConsultaMovimentacoes';
import ConsultaParcerias from './ConsultaParcerias';
import SeletorLoteParceria, { type LoteDaParceria } from './SeletorLoteParceria';
import { chaveFaixa, faixaDaIdade } from '../../lib/faixas';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { numeroCompra } from '../../lib/numeroCompra';

type InfoLote = { id: string; numero: number; descricao: string | null; sexo: string | null; manga_id: string | null; cabecas: number };

/**
 * V212: o registro da parceria (Entrada e Saída) saiu de Movimentações e fica em Pecuário › Parcerias,
 * que usa esta mesma tela com modo="parceria" (só os dois tipos da parceria, e a consulta das parcerias).
 */
export default function MovimentacaoForm({ modoTela }: { modoTela?: 'parceria' }) {
  const ehPar = modoTela === 'parceria';
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'Parcerias'>>(); // V212: os mesmos dados da MovimentacaoForm, mais "saida"
  /** volta para esta mesma tela, limpa (com o aviso do que foi lançado) */
  const recomecar = (p?: { aviso?: string }) => (ehPar ? navegacao.replace('Parcerias', p) : navegacao.replace('MovimentacaoForm', p));
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const avisoAnterior = useAvisoTemporario(params?.aviso);

  const [tipo, setTipo] = useState<TipoMov | null>(null);
  /** compra: quadro de valor e pagamento (gera a compra e o contas a pagar) */
  const valorCompra = useRef<ValorCompraRef>(null);
  /** V182: parceria – condições na entrada e acerto na saída */
  // V213: condições da parceria (Tipo e Data do acerto final ficam no alto; o resto no fim)
  const [condPar, setCondPar] = useState<CondParceria>(COND_VAZIA);
  // V288: nº do contrato e modelo (o modelo já traz as condições)
  const [numContrato, setNumContrato] = useState('');
  const [modelos, setModelos] = useState<ModeloContrato[]>([]);
  const [modeloId, setModeloId] = useState<string>('');
  useEffect(() => {
    if (!ehPar || !fid) return;
    proximoNumero(fid).then((n) => setNumContrato((x) => x || n)).catch(() => undefined);
    lerModelos().then(setModelos).catch(() => undefined);
  }, [ehPar, fid]);
  function escolherModelo(id: string) {
    setModeloId(id);
    const m = modelos.find((x) => x.id === id);
    if (!m) return;
    // só o que o modelo tem preenchido entra por cima do que já foi digitado
    const cheias = Object.fromEntries(Object.entries(m.condicoes ?? {}).filter(([, v]) => v !== '' && v != null)) as Partial<CondParceria>;
    setCondPar((c) => {
      const novo = { ...c, ...cheias, tipo: m.modalidade };
      return { ...novo, dataFinal: (cheias.prazo && dataDoPrazo(data, novo.prazo, novo.prazoUn)) || c.dataFinal };
    });
  }
  const [identInd, setIdentInd] = useState<string[]>(['nao']);
  const acertoParceria = useRef<AcertoParceriaRef>(null);
  const [parceria, setParceria] = useState<Parceria | null>(null);
  const [buscandoParceria, setBuscandoParceria] = useState(false);
  /** V265: parcerias com animais no lote (no confinamento pode haver mais de uma, e gado próprio junto) */
  const [parcLote, setParcLote] = useState<{ id: string; numero: number; nome: string | null; cabecas: number; animais: string[] }[]>([]);
  const [parcEscolhida, setParcEscolhida] = useState<string | null>(null);
  const animaisParc = tipo === 'saida_parceria' ? parcLote.find((x) => x.id === parceria?.id)?.animais ?? null : null;
  const [data, setData] = useState(hojeBR());
  const [origem, setOrigem] = useState<InfoLote | null>(null);
  const [destino, setDestino] = useState<InfoLote | null>(null);
  const [mangaDestino, setMangaDestino] = useState<string | null>(null);
  const [modo, setModo] = useState<string[]>(['quantidade']);
  const [quantidade, setQuantidade] = useState('');
  const [animais, setAnimais] = useState<string[]>([]);
  const [sexo, setSexo] = useState<string[]>([]);
  const [categoria, setCategoria] = useState<string[]>([]);
  const [racaId, setRacaId] = useState<string | null>(null);
  const [ferroId, setFerroId] = useState<string | null>(null);
  const [nasc, setNasc] = useState<ValorNascimento>(NASCIMENTO_FAIXA);
  const [maeId, setMaeId] = useState<string | null>(null);
  const [peso, setPeso] = useState('');
  /** V219: na saída da parceria, o peso de saída vem da última pesagem do lote (enquanto não for digitado) */
  const [pesoAuto, setPesoAuto] = useState<{ texto: string; valor: string } | null>(null);
  const [ultLote, setUltLote] = useState<PesoLote | null>(null);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  // V181: documentos separados; o fiscal só conta com NF e/ou GTA
  const [nf, setNf] = useState('');
  const [gta, setGta] = useState('');
  const [outro, setOutro] = useState('');
  const [fotoNf, setFotoNf] = useState<string | null>(null);
  const [fotoGta, setFotoGta] = useState<string | null>(null);
  const [fotoOutro, setFotoOutro] = useState<string | null>(null);
  // V181: lote de destino pelo número digitado (se não existir, é cadastrado ao lançar)
  const [numDestino, setNumDestino] = useState('');
  const [verLotes, setVerLotes] = useState(false);
  const [buscandoLote, setBuscandoLote] = useState(false);
  const [obs, setObs] = useState('');
  const [numPesagem, setNumPesagem] = useState('');
  const [pesagem, setPesagem] = useState<{ id: string; numero: number; texto: string; porBrinco: boolean } | null>(null);
  const [puxando, setPuxando] = useState(false);
  const [criadorFazenda, setCriadorFazenda] = useState<Criador | null>(null);
  const [registrar, setRegistrar] = useState(true);

  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  // V205: venda com "o gado fica na fazenda": já abre a Entrada por parceria com os dados da venda (um grupo por vez)
  const pv = params?.parceriaVenda;
  const grupoPv = pv?.grupos[0];
  // V207: a Entrada por parceria tem itens (um por sexo, idade, raça, ferro, lote e peso), como a venda
  const [itensPar, setItensPar] = useState<ItemParceria[]>([itemParceriaVazio()]);
  // V212: a parceria aberta pela venda vai para Pecuário › Parcerias; lá, já abre na Entrada
  useEffect(() => {
    if (!ehPar && pv) navegacao.replace('Parcerias', { aviso: params?.aviso, parceriaVenda: pv });
    else if (ehPar && !pv) escolherTipo(params?.saida ? 'saida_parceria' : 'entrada_parceria');
    else if (!ehPar && params?.inicio) escolherTipo(params.inicio as TipoMov); // V302
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ehPar || !pv || !grupoPv) return;
    escolherTipo('entrada_parceria');
    setData(pv.data);
    setPessoaId(pv.pessoaId);
    setItensPar(
      pv.grupos.map((g) => ({
        ...itemParceriaVazio(),
        quantidade: String(g.cab),
        sexo: g.sexo,
        faixa: g.faixa,
        racaId: g.racaId,
        ferroId: g.ferroId,
        peso: g.peso > 0 ? numeroParaCampo(g.peso) : '',
      })),
    );
    setObs(`Gado da venda nº ${pv.venda} que ficou na fazenda (parceria).`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entrada = !!tipo && ENTRADAS.includes(tipo);
  const saida = !!tipo && SAIDAS.includes(tipo);
  const baseIso = paraBanco(data) ?? hojeBanco();

  // Trocar de tipo limpa o que depende dele.
  function escolherTipo(t: TipoMov) {
    setTipo(t);
    setErro(null);
    setErros({});
    setOrigem(null);
    setDestino(null);
    setMangaDestino(null);
    setAnimais([]);
    setModo(['quantidade']);
    setQuantidade(t === 'nascimento' ? '1' : '');
    setSexo([]);
    setCategoria([]);
    setMaeId(null);
    setPessoaId(null);
    setPesagem(null);
    setNumPesagem('');
    setPeso('');
    setPesoAuto(null);
    setNumDestino('');
    setVerLotes(false);
    setParceria(null);
    setItensPar([itemParceriaVazio()]);
    setCondPar(COND_VAZIA);
    setModeloId('');
    setIdentInd(['nao']);
    // V182: nascimento e morte não têm NF nem GTA
    if (t === 'nascimento' || t === 'morte') {
      setNf('');
      setGta('');
      setFotoNf(null);
      setFotoGta(null);
    }
  }

  // Criador desta fazenda: nascimentos podem já sair registrados (SUI + próximo RGN).
  useEffect(() => {
    if (!fid || tipo !== 'nascimento') return;
    supabase
      .from('fazendas')
      .select('criador_id')
      .eq('id', fid)
      .single()
      .then(async ({ data: fz }) => setCriadorFazenda(fz?.criador_id ? await lerCriador(fz.criador_id) : null));
  }, [fid, tipo]);

  // ---- lotes ----
  const lerLote = useCallback(async (id: string): Promise<InfoLote> => {
    const [l, c] = await Promise.all([
      consulta<any>(supabase.from('lotes').select('id, numero, descricao, sexo, manga_id, categoria, raca_id, ferro_id, nascimento_ref, nascimento_aproximado').eq('id', id).single()),
      supabase.from('animais').select('id', { count: 'exact', head: true }).eq('lote_id', id).eq('situacao', 'ativo'),
    ]);
    return { ...l, sexo: l.sexo?.trim() || null, cabecas: c.count ?? 0 };
  }, []);

  const carregarLotes = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('lotes').select('id, numero, descricao, sexo').eq('fazenda_id', fid!).eq('situacao', 'ativo').order('numero'));
    return d.map((l) => ({
      id: l.id,
      titulo: nomeLote(l, sigla),
      detalhe: l.sexo === 'M' ? 'Lote de machos' : l.sexo === 'F' ? 'Lote de fêmeas' : 'Lote de machos e fêmeas',
      oculto: origem?.id === l.id && tipo === 'transferencia_lote' ? true : undefined,
    }));
  }, [fid, sigla, origem, tipo]);

  async function escolherOrigem(id: string | null) {
    setAnimais([]);
    setParcEscolhida(null);
    setParcLote([]);
    setOrigem(id ? await lerLote(id).catch(() => null) : null);
  }

  async function escolherDestino(id: string | null) {
    if (!id) return setDestino(null);
    try {
      const l: any = await lerLote(id);
      setDestino(l);
      setNumDestino(String(l.numero));
      // Nas entradas, o lote já sugere sexo, categoria, raça, ferro e idade.
      if (entrada) {
        if (l.sexo) setSexo([l.sexo]);
        if (tipo !== 'nascimento') {
          if (l.categoria) setCategoria([l.categoria]);
          if (l.raca_id) setRacaId(l.raca_id);
          if (l.ferro_id) setFerroId(l.ferro_id);
          if (l.nascimento_ref) setNasc(nascimentoDoBanco(l.nascimento_ref, l.nascimento_aproximado, baseIso));
        } else {
          if (l.raca_id && !racaId) setRacaId(l.raca_id);
          if (l.ferro_id && !ferroId) setFerroId(l.ferro_id);
        }
      }
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }

  // V181: digitou o nº do lote de destino: acha o lote ativo com esse número; se não existir, ele é cadastrado ao lançar
  useEffect(() => {
    const n = Number(numDestino);
    setBuscandoLote(false);
    if (!fid || !Number.isInteger(n) || n < 1) return;
    if (destino && destino.numero === n) return;
    let vivo = true;
    setBuscandoLote(true);
    const t = setTimeout(async () => {
      const { data: l } = await supabase.from('lotes').select('id').eq('fazenda_id', fid).eq('numero', n).eq('situacao', 'ativo').limit(1);
      if (!vivo) return;
      setBuscandoLote(false);
      if (l?.[0]) escolherDestino(l[0].id);
      else setDestino(null);
    }, 400);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numDestino, fid]);

  // Trocou ou corrigiu o nº da pesagem: tira da tela tudo o que veio da pesagem anterior.
  function limparPuxados() {
    setPesagem(null);
    setQuantidade(tipo === 'nascimento' ? '1' : '');
    setPeso('');
    setPesoAuto(null);
    setPessoaId(null);
    setOrigem(null);
    setDestino(null);
    setAnimais([]);
    setModo(['quantidade']);
    setSexo([]);
    setCategoria([]);
    setRacaId(null);
    setFerroId(null);
    setNasc(NASCIMENTO_FAIXA);
    setData(hojeBR());
  }

  // ---- puxar os dados de uma pesagem pelo número ----
  async function puxarPesagem() {
    if (pesagem) limparPuxados();
    setErros((e) => ({ ...e, pesagem: '' }));
    const n = Number(numPesagem);
    if (!Number.isInteger(n) || n < 1) return setErros((e) => ({ ...e, pesagem: 'Informe o número da pesagem.' }));
    setPuxando(true);
    try {
      const lista = await consulta<any[]>(
        supabase
          .from('pesagens')
          .select('id, numero, data, lote_id, sexo, raca_id, ferro_id, nascimento_ref, nascimento_aproximado, origem_pessoa_id, destino_pessoa_id, peso_arroba, itens:pesagem_itens ( quantidade, peso_bruto_kg, brinco ), mov:movimentacoes ( id )')
          .eq('fazenda_id', fid!)
          .eq('numero', n)
          .limit(1),
      );
      const x = lista[0];
      if (!x) return setErros((e) => ({ ...e, pesagem: `Pesagem nº ${n} não encontrada nesta fazenda.` }));
      if ((Array.isArray(x.mov) ? x.mov : x.mov ? [x.mov] : []).length) {
        return setErros((e) => ({ ...e, pesagem: `A pesagem nº ${n} já foi usada em outra movimentação.` }));
      }
      const itens = x.itens as { quantidade: number; peso_bruto_kg: number; brinco: string | null }[];
      const cab = itens.reduce((s, i) => s + i.quantidade, 0);
      const kg = itens.reduce((s, i) => s + Number(i.peso_bruto_kg), 0);
      const porBrinco = itens.length > 0 && itens.every((i) => i.brinco && i.quantidade === 1);

      setData(doBanco(x.data));
      setQuantidade(String(cab));
      setPeso(numeroParaCampo(kg));
      setModo(['quantidade']);
      // Entrada: sexo, raça, idade e ferro digitados na pesagem vêm para esta tela (confira antes de lançar).
      // Saída e troca de lote: os animais já têm os seus dados; a pesagem só traz quantidade, peso, data, lote e pessoa.
      if (entrada) {
        if (x.lote_id) await escolherDestino(x.lote_id);
        if (x.sexo?.trim()) setSexo([x.sexo.trim()]);
        if (x.raca_id) setRacaId(x.raca_id);
        if (x.ferro_id) setFerroId(x.ferro_id);
        if (x.nascimento_ref) setNasc(nascimentoDoBanco(x.nascimento_ref, x.nascimento_aproximado, x.data));
        if (x.origem_pessoa_id) setPessoaId(x.origem_pessoa_id);
      } else {
        if (x.lote_id) await escolherOrigem(x.lote_id);
        if (x.destino_pessoa_id && (tipo === 'venda' || tipo === 'saida_parceria')) setPessoaId(x.destino_pessoa_id);
      }
      setPesagem({
        id: x.id,
        numero: x.numero,
        porBrinco,
        texto: `${formatarNumero(cab)} cab., ${formatarNumero(kg, 1)} kg, ${formatarNumero(kg / (Number(x.peso_arroba) || 30), 2)} arrobas, em ${doBanco(x.data)}.`,
      });
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setPuxando(false);
    }
  }

  // ---- morte: escolhe o animal (de qualquer lote); o lote de origem vem dele ----
  const carregarAnimaisVivos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(
      supabase
        .from('animais')
        .select('id, numero_interno, brinco, nome, categoria, lote:lotes!animais_lote_id_fkey ( numero )')
        .eq('fazenda_id', fid!)
        .eq('situacao', 'ativo')
        .not('lote_id', 'is', null)
        .order('numero_interno'),
    );
    return d.map((a) => {
      const l = Array.isArray(a.lote) ? a.lote[0] : a.lote;
      return { id: a.id, titulo: [identAnimal(a), a.nome].filter(Boolean).join('  '), detalhe: [a.categoria, l ? `Lote ${codigoLote(l.numero, sigla)}` : null].filter(Boolean).join(', ') };
    });
  }, [fid, sigla]);

  async function escolherAnimalMorto(id: string | null) {
    setAnimais(id ? [id] : []);
    setOrigem(null);
    if (!id) return;
    const { data: a } = await supabase.from('animais').select('lote_id').eq('id', id).single();
    if (a?.lote_id) setOrigem(await lerLote(a.lote_id).catch(() => null));
  }

  // V182: saída da parceria – acha a parceria aberta do lote de origem e já traz o parceiro
  useEffect(() => {
    if (tipo !== 'saida_parceria' || !origem?.id) {
      setParceria(null);
      return;
    }
    let vivo = true;
    setBuscandoParceria(true);
    // V265: pelos animais que estão no lote (podem ter vindo de outro)
    // V207: a parceria pode ter vários lotes (um por item da entrada)
    supabase
      .rpc('parcerias_do_lote', { p_lote: origem.id })
      .then(async ({ data: pl }) => {
        const l = (pl ?? []) as typeof parcLote;
        if (vivo) setParcLote(l);
        if (l.length) return { data: l.find((x) => x.id === parcEscolhida)?.id ?? l[0].id };
        return supabase.rpc('parceria_aberta_do_lote', { p_lote: origem.id });
      })
      .then(async ({ data: pid }) =>
        pid
          ? supabase
              .from('parcerias')
              .select('*, pessoa:pessoas ( nome )') // V213: com os % da dieta
              .eq('id', pid as string)
              .limit(1)
          : { data: [] as any[] },
      )
      .then(async ({ data: l }) => {
        const x: any = l?.[0] ?? null;
        let cab: number | undefined;
        if (x) {
          const { data: c } = await supabase.rpc('parceria_cab_em', { p_id: x.id, p_data: hojeBanco() });
          cab = typeof c === 'number' ? c : undefined;
        }
        if (!vivo) return;
        setBuscandoParceria(false);
        setParceria(x ? { ...x, pessoa: Array.isArray(x.pessoa) ? x.pessoa[0] ?? null : x.pessoa, cab_abertas: cab } : null);
        if (x?.pessoa_id) setPessoaId(x.pessoa_id);
      });
    return () => {
      vivo = false;
    };
  }, [tipo, origem?.id, parcEscolhida]);

  // V219: saída da parceria: busca a última pesagem do lote de origem
  useEffect(() => {
    if (tipo !== 'saida_parceria' || !origem?.id) {
      setUltLote(null);
      return;
    }
    let vivo = true;
    ultimasPesagens([origem.id])
      .then((u) => vivo && setUltLote(u[origem.id] ?? null))
      .catch(() => vivo && setUltLote(null));
    return () => {
      vivo = false;
    };
  }, [tipo, origem?.id]);
  // ... e preenche o peso total de saída: todo o lote = total da pesagem; parte = médio × cabeças que saem
  const cabSaida = modo[0] === 'escolher' ? animais.length : Number(quantidade || 0);
  useEffect(() => {
    if (tipo !== 'saida_parceria' || !ultLote) return;
    const autoAtual = pesoAuto?.valor ?? '';
    if (peso.trim() && peso !== autoAtual) return; // digitado pela pessoa: não mexe
    let kgSaida: number | null = null;
    let como = '';
    if (cabSaida > 0 && ultLote.cabecas && cabSaida === ultLote.cabecas && ultLote.total != null) {
      kgSaida = ultLote.total;
      como = `total da última pesagem do lote (${doBanco(ultLote.data)}, ${formatarNumero(ultLote.cabecas)} cab.)`;
    } else if (cabSaida > 0 && ultLote.medio != null) {
      kgSaida = ultLote.medio * cabSaida;
      como = `médio da última pesagem do lote (${doBanco(ultLote.data)}: ${formatarNumero(ultLote.medio, 2)} kg) × ${formatarNumero(cabSaida)} cab.`;
    }
    if (kgSaida == null) return;
    const v = numeroParaCampo(Math.round(kgSaida * 100) / 100);
    setPeso(v);
    setPesoAuto({ valor: v, texto: `Veio do ${como}. Pode corrigir.` });
  }, [tipo, ultLote, cabSaida]);

  // ---- outras listas ----
  const carregarMangas = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('areas').select('id, nome, capim_cultura, ativa').eq('fazenda_id', fid!).eq('tipo', 'manga').order('nome'));
    return d.map((a) => ({ id: a.id, titulo: a.nome, detalhe: a.capim_cultura, oculto: !a.ativa || a.id === origem?.manga_id }));
  }, [fid, origem]);
  const carregarRacas = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('racas').select('id, nome').order('nome'));
    return d.map((r) => ({ id: r.id, titulo: r.nome }));
  }, []);
  const carregarFerros = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('ferros').select('id, descricao, proprio').order('proprio', { ascending: false }).order('descricao'));
    return d.map((x) => ({ id: x.id, titulo: x.descricao, detalhe: x.proprio ? 'Ferro próprio' : 'De terceiro' }));
  }, []);
  const carregarMaes = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(
      supabase.from('animais').select('id, numero_interno, brinco, nome, lote:lotes!animais_lote_id_fkey ( numero )').eq('fazenda_id', fid!).eq('sexo', 'F').eq('situacao', 'ativo').order('numero_interno'),
    );
    return d.map((a) => {
      const l = Array.isArray(a.lote) ? a.lote[0] : a.lote;
      return { id: a.id, titulo: [identAnimal(a), a.nome].filter(Boolean).join('  '), detalhe: l ? codigoLote(l.numero, sigla) : 'Sem lote' };
    });
  }, [fid, sigla]);

  // Nascimento com mãe: raça e ferro vêm dela, se ainda estiverem em branco.
  useEffect(() => {
    if (!maeId) return;
    setQuantidade('1');
    supabase.from('animais').select('raca_id, ferro_id').eq('id', maeId).single().then(({ data: m }) => {
      if (m?.raca_id && !racaId) setRacaId(m.raca_id);
      if (m?.ferro_id && !ferroId) setFerroId(m.ferro_id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maeId]);

  // ---- salvar ----
  async function salvar() {
    setErro(null);
    if (!tipo || !fid) return;
    if (tipo === 'entrada_parceria') return salvarParceriaItens();
    const e: Record<string, string> = {};
    const qtd = Number(quantidade || 0);
    const escolhendo = modo[0] === 'escolher' || tipo === 'morte';
    const pesoNum = peso.trim() ? lerNumero(peso) : null;
    const lido = lerNascimento(nasc, baseIso);

    if (tipo === 'compra' && !pessoaId) e.pessoa = 'Informe o vendedor (fornecedor).'; // V297
    if (!dataValida(data)) e.data = 'Data inválida.';
    else if (baseIso > hojeBanco()) e.data = 'A data não pode ser futura.';
    if (peso.trim() && (pesoNum === null || pesoNum <= 0)) e.peso = 'Peso inválido. Ex.: 1.250,5';

    const numLote = Number(numDestino);
    const loteNovo = !destino && Number.isInteger(numLote) && numLote > 0;
    if (entrada) {
      // V237: na compra o lote é opcional (pode ser informado depois, em Pecuário › Lotes)
      if (tipo !== 'compra' && !destino && !loteNovo) e.destino = 'Informe o nº do lote de destino.';
      if (!(destino?.sexo ?? sexo[0])) e.sexo = 'Escolha o sexo.';
      if (!Number.isInteger(qtd) || qtd < 1 || qtd > 5000) e.quantidade = 'Informe de 1 a 5.000 cabeças.';
      if (tipo !== 'nascimento') {
        if (lido.erro) e.nasc = lido.erro;
        else if (!lido.iso) e.nasc = 'Informe a idade: animal não entra sem idade.';
      }
    } else if (tipo === 'transferencia_manga') {
      if (!origem) e.origem = 'Escolha o lote.';
      if (!mangaDestino) e.manga = 'Escolha a manga de destino.';
    } else {
      if (!origem) e.origem = 'Escolha o lote de origem.';
      // Na troca de lote, o banco confere o sexo de cada animal com o lote de destino.
      if (tipo === 'transferencia_lote' && !destino && !loteNovo) e.destino = 'Informe o nº do lote de destino.';
      if (tipo === 'transferencia_lote' && loteNovo && !origem?.sexo) e.destino = 'O lote de origem tem machos e fêmeas: escolha um lote de destino que já exista, ou faça em Pecuário › Lotes, abrindo o lote e tocando em Transferir para outro lote.';
      if (escolhendo && animais.length === 0) e.animais = tipo === 'morte' ? 'Escolha o animal.' : 'Marque pelo menos um animal.';
      if (!escolhendo) {
        if (!Number.isInteger(qtd) || qtd < 1) e.quantidade = 'Informe a quantidade de cabeças.';
        else if (origem && qtd > origem.cabecas) e.quantidade = `O lote só tem ${formatarNumero(origem.cabecas)} cabeças.`;
      }
    }
    setErros(e);
    if (Object.keys(e).length) return setErro('Confira os campos marcados em vermelho.');
    // compra com preço informado: lança junto a compra e o contas a pagar
    const valor = tipo === 'compra' ? valorCompra.current?.obter() : undefined;
    if (valor?.erro) return setErro(valor.erro);
    if (valor?.dados && !pessoaId) return setErro('Informe o vendedor, para lançar o contas a pagar da compra.');
    // V182: condições da parceria (entrada) e acerto (saída)
    const cond = tipo === 'entrada_parceria' ? obterCondicoes(condPar, data, pesoParceria(itensPar)) : undefined;
    if (cond?.erro) return setErro(cond.erro);
    if (cond?.dados && !pessoaId) return setErro('Informe o parceiro (dono dos animais).');
    const acerto = tipo === 'saida_parceria' && parceria ? acertoParceria.current?.obter() : undefined;
    if (acerto?.erro) return setErro(acerto.erro);
    let loteAcerto: string | null = null;
    if (acerto?.loteNumero) {
      if (acerto.loteNumero === origem?.numero) loteAcerto = null;
      else {
        setSalvando(true);
        const { data: la, error: ela } = await supabase.rpc('lote_pelo_numero', {
          p_fazenda: fid,
          p_numero: acerto.loteNumero,
          p_sexo: origem?.sexo ?? null,
          p_categoria: null,
          p_raca: null,
          p_ferro: null,
          p_nascimento: null,
          p_nasc_aprox: false,
          p_data: baseIso,
        });
        setSalvando(false);
        if (ela) return setErro(traduzirErro(ela));
        loteAcerto = (la as { id: string }).id;
      }
    }

    // V181: lote digitado que não existe: cadastra agora, com os dados desta movimentação
    let destinoId = destino?.id ?? null;
    let loteCriado: number | null = null;
    if (!destinoId && loteNovo && (entrada || tipo === 'transferencia_lote')) {
      setSalvando(true);
      const { data: lr, error: el } = await supabase.rpc('lote_pelo_numero', {
        p_fazenda: fid,
        p_numero: numLote,
        p_sexo: entrada ? sexo[0] ?? null : origem?.sexo ?? null,
        p_categoria: entrada ? categoria[0] ?? null : null,
        p_raca: entrada ? racaId : null,
        p_ferro: entrada ? ferroId : null,
        p_nascimento: entrada && tipo !== 'nascimento' ? lido.iso : null,
        p_nasc_aprox: entrada && tipo !== 'nascimento' ? lido.aprox : false,
        p_data: baseIso,
      });
      setSalvando(false);
      if (el) return setErro(traduzirErro(el));
      const r0 = lr as { id: string; numero: number; novo: boolean };
      destinoId = r0.id;
      if (r0.novo) loteCriado = r0.numero;
    }

    const docTexto = [nf.trim() && `NF ${nf.trim()}`, gta.trim() && `GTA ${gta.trim()}`, outro.trim()].filter(Boolean).join(' · ');
    const pedido = {
      tipo,
      fazenda: fid,
      data: baseIso,
      lote_origem: origem?.id ?? null,
      lote_destino: destinoId,
      manga_destino: mangaDestino,
      quantidade: saida || tipo === 'transferencia_lote' ? (escolhendo ? 0 : qtd) : qtd,
      animais: (saida || tipo === 'transferencia_lote') && escolhendo ? animais : [],
      peso_total: pesoNum,
      sexo: entrada ? destino?.sexo ?? sexo[0] : null,
      categoria: entrada ? categoria[0] ?? (tipo === 'nascimento' ? ((destino?.sexo ?? sexo[0]) === 'F' ? 'Bezerra' : 'Bezerro') : null) : null,
      raca: entrada ? racaId : null,
      ferro: entrada ? ferroId : null,
      nascimento: entrada && tipo !== 'nascimento' ? lido.iso : null,
      nasc_aprox: entrada && tipo !== 'nascimento' ? lido.aprox : false,
      mae: tipo === 'nascimento' ? maeId : null,
      pessoa: PESSOA_MOV[tipo] ? pessoaId : null,
      documento: docTexto || null,
      obs: obs.trim() || null,
      pesagem: pesagem?.id ?? null,
      registrar: tipo === 'nascimento' && !!criadorFazenda && registrar,
    };

    setSalvando(true);
    const { data: r, error } = valor?.dados
      ? await supabase.rpc('lancar_compra_animais', { p: { mov: pedido, compra: valor.dados } })
      : cond?.dados
        ? await supabase.rpc('lancar_entrada_parceria', { p: { mov: pedido, parceria: { ...cond.dados, venda_id: pv?.vendaId ?? '' } } })
        : acerto?.acerto?.tipo_acerto === 'final' && parceria
          ? await supabase.rpc('acerto_final_parceria', { p: { mov: pedido, parceria: parceria.id, acerto: acerto.acerto } })
          : acerto && parceria
          ? await supabase.rpc('lancar_saida_parceria', { p: { mov: pedido, parceria: parceria.id, acerto: { ...(acerto.acerto ?? {}), lote_destino: loteAcerto ?? '' } } })
          : await supabase.rpc('lancar_movimentacao', { p: pedido });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error) + (loteCriado ? ` (O lote nº ${loteCriado} já foi cadastrado.)` : ''));

    const res = r as {
      id?: string; cabecas: number; de?: number; ate?: number; compra?: number; valor?: number;
      parceria?: number; titulos?: number; total?: number; restam?: number; forma?: string; cab_fazenda?: number; diferenca?: number;
      receber_fazenda?: number; receber_parceiro?: number; quem?: string; lancado?: boolean;
    };
    // V181: documentos e fotos; com NF ou GTA, o estoque fiscal é lançado junto
    let avisoDoc = '';
    if (res.id && (nf.trim() || gta.trim() || outro.trim() || fotoNf || fotoGta || fotoOutro)) {
      const { data: dr, error: ed } = await supabase.rpc('movimentacao_documentos', {
        p_mov: res.id,
        p: { nf: nf.trim(), gta: gta.trim(), outro: outro.trim(), foto_nf: fotoNf ?? '', foto_gta: fotoGta ?? '', foto_outro: fotoOutro ?? '' },
      });
      if (ed) avisoDoc = ` ATENÇÃO: a movimentação foi lançada, mas os documentos não foram gravados (${traduzirErro(ed)}).`;
      else {
        const x = dr as { fiscal: boolean; gta_ja_lancada: boolean };
        if (x.fiscal) avisoDoc = ' Estoque de gado atualizado (NF/GTA).';
        else if (x.gta_ja_lancada) avisoDoc = ' A GTA já estava em Mais › GTA: o estoque de gado já a contou.';
      }
    }
    const cab = `${formatarNumero(res.cabecas)} ${res.cabecas === 1 ? 'cabeça' : 'cabeças'}`;
    const lo = origem ? codigoLote(origem.numero, sigla) : '';
    const ld = destino ? codigoLote(destino.numero, sigla) : '';
    let aviso: string;
    const ldx = ld || (loteCriado ? codigoLote(loteCriado, sigla) : '');
    if (entrada) aviso = `Lançado: ${ROTULO_MOV[tipo].toLowerCase()} de ${cab} no lote ${ldx}, ${res.de === res.ate ? `número ${res.de}` : `números ${res.de} a ${res.ate}`}.`;
    else if (saida) aviso = `Lançado: ${ROTULO_MOV[tipo].toLowerCase()} de ${cab} do lote ${lo}. ${res.cabecas === 1 ? 'Saiu' : 'Saíram'} do rebanho.`;
    else if (tipo === 'transferencia_lote') aviso = `${cab} passaram do lote ${lo} para o ${ldx}.`;
    else aviso = `Lote ${lo} (${cab}) mudou de manga.`;
    if (res.compra && tipo === 'compra') {
      // V273: compra paga com cartão: a conta a pagar vai para o nome do cartão
      const cartao = (valor?.dados as any)?.cartao_pessoa_id as string | undefined;
      let noCartao = '';
      if (cartao) {
        const { data: cp } = await supabase.from('compras').select('id').eq('numero', res.compra).maybeSingle();
        const e2 = await aplicarCartaoCompra((cp as any)?.id, cartao);
        noCartao = e2 ? ` Atenção: o cartão não foi aplicado (${e2}).` : ' (no nome do cartão, no vencimento da fatura)';
      }
      aviso += ` Compra nº ${numeroCompra(res.compra, fid)}, de ${formatarMoeda(Number(res.valor))}, lançada no contas a pagar${noCartao.startsWith(' (') ? noCartao + '.' : '.' + noCartao}`;
    }
    // V182: parceria
    if (tipo === 'entrada_parceria' && res.parceria) {
      aviso += ` Parceria nº ${res.parceria} gravada.`;
      if (res.titulos) aviso += ` ${res.titulos} ${res.titulos === 1 ? 'título lançado' : 'títulos mensais lançados'} no contas a receber (${formatarMoeda(Number(res.total))}).`;
    }
    if (tipo === 'saida_parceria' && res.parceria && res.quem) {
      // V213: acerto final da engorda
      // V216: receber_fazenda / receber_parceiro = o acerto do dinheiro (quem paga a quem)
      const rf = Number(res.receber_fazenda ?? 0);
      const rp = Number(res.receber_parceiro ?? 0);
      aviso = `Acerto final da parceria nº ${res.parceria}: saíram ${cab}. `;
      aviso += rf > 0 ? `O parceiro paga à fazenda ${formatarMoeda(rf)}.` : rp > 0 ? `A fazenda paga ao parceiro ${formatarMoeda(rp)}.` : 'Ninguém tem nada a pagar.';
      if (res.lancado) aviso += rf > 0 ? ' Lançado no contas a receber.' : ' Lançado no contas a pagar.';
      aviso += res.restam ? ` Restam ${formatarNumero(res.restam)} cab. na parceria.` : ` Parceria nº ${res.parceria} encerrada.`;
    } else if (tipo === 'saida_parceria' && res.parceria) {
      if (res.forma === 'cabecas' && res.cab_fazenda) {
        aviso = `Lançado: saída de ${cab} da parceria nº ${res.parceria}; ${res.cab_fazenda} ${res.cab_fazenda === 1 ? 'cabeça ficou' : 'cabeças ficaram'} para a fazenda pelo rendimento (${formatarMoeda(Number(res.valor))}), no estoque pela compra nº ${numeroCompra(res.compra, fid)}.`;
        if (Math.abs(Number(res.diferenca)) > 0.009) aviso += ` Diferença de ${formatarMoeda(Math.abs(Number(res.diferenca)))} lançada no contas a ${Number(res.diferenca) > 0 ? 'receber' : 'pagar'}.`;
      } else if (Number(res.valor) > 0) aviso += ` Rendimento da parceria nº ${res.parceria}: ${formatarMoeda(Number(res.valor))} lançado no contas a receber.`;
      else if (res.forma && parceria?.modalidade === 'rendimento') aviso += ' Sem ganho de peso: nenhum valor de rendimento.';
      aviso += res.restam ? ` Restam ${formatarNumero(res.restam)} cab. na parceria.` : ` Parceria nº ${res.parceria} encerrada.`;
      if (parceria?.modalidade === 'apascentamento') aviso += ` Contas a receber do apascentamento recalculado (${formatarMoeda(Number(res.total ?? 0))} no total).`;
    }
    if (loteCriado) aviso += ` Lote nº ${loteCriado} cadastrado (manga e outros dados completam-se em Pecuário › Lotes).`;
    aviso += avisoDoc;
    recomecar({ aviso });
  }

  /** V215: lote informado na parceria: preenche os itens com os dados dele (só o que estiver em branco). */
  function puxarDoLote(l: LoteDaParceria) {
    setItensPar((ant) =>
      ant.map((x, i) => {
        const sexoIt = (x.sexo || l.sexo || '') as '' | 'M' | 'F';
        const usaExistentes = ant.length === 1 && i === 0 && !x.quantidade.trim() && l.livres > 0;
        const qtd = usaExistentes ? l.livres : Number(x.quantidade || 0);
        const pesoLote = l.pesoMedio != null && qtd > 0 ? l.pesoMedio * qtd : l.pesoTotal;
        return {
          ...x,
          lote: String(l.numero),
          sexo: sexoIt,
          faixa: x.faixa || (sexoIt && l.nascimento ? chaveFaixa(faixaDaIdade(sexoIt, mesesEntre(l.nascimento, baseIso))) : ''),
          racaId: x.racaId ?? l.racaId,
          ferroId: x.ferroId ?? l.ferroId,
          numPesagem: x.numPesagem || (l.pesagemNumero ? String(l.pesagemNumero) : ''),
          ...(usaExistentes ? { quantidade: String(l.livres), existentes: true } : {}),
          peso: x.peso || (pesoLote != null && pesoLote > 0 ? numeroParaCampo(Math.round(pesoLote * 100) / 100) : ''),
        };
      }),
    );
    if (l.individual) setIdentInd(['sim']);
    if (l.parceiroId && !pessoaId) setPessoaId(l.parceiroId);
  }

  /** V207: Entrada por parceria com itens: uma parceria só, cada item no seu lote. */
  async function salvarParceriaItens() {
    const e: Record<string, string> = {};
    if (!dataValida(data)) e.data = 'Data inválida.';
    else if (baseIso > hojeBanco()) e.data = 'A data não pode ser futura.';
    if (!pessoaId) e.pessoa = 'Informe o parceiro (dono dos animais).';
    const cond = obterCondicoes(condPar, data, pesoParceria(itensPar));
    Object.assign(e, validarItensParceria(itensPar, (cond?.dados as any)?.modalidade === 'rendimento'));
    setErros(e);
    const lista = Object.values(e);
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);
    if (!cond || cond.erro || !cond.dados) return setErro(cond?.erro ?? 'Preencha as condições da parceria.');

    const modeloC = modelos.find((m) => m.id === modeloId);
    if (modeloC && modeloC.modalidade !== condPar.tipo) return setErro('O modelo do contrato é de outro tipo de parceria. Escolha outro modelo ou mude o tipo.');
    if (modeloC && !numContrato.trim()) return setErro('Informe o nº do contrato.');
    setSalvando(true);
    if (numContrato.trim()) {
      const { data: rep } = await supabase.from('parcerias').select('numero').eq('fazenda_id', fid!).ilike('contrato_numero', numContrato.trim().replace(/[\\%_]/g, '\\$&')).limit(1);
      if (rep?.length) {
        setSalvando(false);
        return setErro(`O contrato nº ${numContrato.trim()} já é da parceria nº ${rep[0].numero}.`);
      }
    }
    const docTexto = [nf.trim() && `NF ${nf.trim()}`, gta.trim() && `GTA ${gta.trim()}`, outro.trim()].filter(Boolean).join(' · ');
    const { data: r, error } = await supabase.rpc('lancar_entrada_parceria_itens', {
      p: {
        mov: { fazenda: fid, data: baseIso, pessoa: pessoaId, documento: docTexto || null, obs: obs.trim() || null },
        itens: itensParceriaParaBanco(itensPar, baseIso),
        parceria: { ...cond.dados, venda_id: pv?.vendaId ?? '' },
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const res = r as { ids: string[]; cabecas: number; parceria: number; titulos?: number; total?: number; itens: { cabecas: number; lote: number | null; lote_novo: boolean | null; de: number; ate: number }[] };

    // documentos e fotos: em cada item (com NF ou GTA, o estoque de gado conta os animais de cada um)
    let avisoDoc = '';
    if (nf.trim() || gta.trim() || outro.trim() || fotoNf || fotoGta || fotoOutro) {
      for (const id of res.ids ?? []) {
        const { error: ed } = await supabase.rpc('movimentacao_documentos', {
          p_mov: id,
          p: { nf: nf.trim(), gta: gta.trim(), outro: outro.trim(), foto_nf: fotoNf ?? '', foto_gta: fotoGta ?? '', foto_outro: fotoOutro ?? '' },
        });
        if (ed) avisoDoc = ` ATENÇÃO: a parceria foi lançada, mas os documentos não foram gravados (${traduzirErro(ed)}).`;
      }
    }
    const its = res.itens ?? [];
    const novos = its.filter((x) => x.lote_novo && x.lote).map((x) => x.lote);
    const ondeLote = (x: { lote: number | null }) => (x.lote ? `no lote ${codigoLote(x.lote, sigla)}` : 'sem lote');
    let aviso = `Lançado: entrada por parceria de ${formatarNumero(res.cabecas)} ${res.cabecas === 1 ? 'cabeça' : 'cabeças'}`;
    aviso += its.length > 1 ? ` em ${its.length} itens (${its.map((x) => `${formatarNumero(x.cabecas)} ${ondeLote(x)}`).join('; ')}).` : its[0] ? ` ${ondeLote(its[0])}.` : '.';
    if (its.some((x) => !x.lote)) aviso += ' O lote dos que ficaram sem lote é informado em Pecuário › Parcerias.';
    aviso += ` Parceria nº ${res.parceria} gravada.`;
    if (res.titulos) aviso += ` ${res.titulos} ${res.titulos === 1 ? 'título lançado' : 'títulos mensais lançados'} no contas a receber (${formatarMoeda(Number(res.total))}).`;
    if (novos.length) aviso += ` ${novos.length === 1 ? `Lote nº ${novos[0]} cadastrado` : `Lotes nº ${novos.join(', ')} cadastrados`} (manga e outros dados completam-se em Pecuário › Lotes).`;
    // V213: % da dieta e medicamentos e identificação individual (gravados na parceria)
    const { data: gravada, error: eD } = await supabase
      .from('parcerias')
      .update({
        contrato_numero: numContrato.trim() || null,
        perc_dieta_fazenda: cond.dieta?.faz ?? null,
        perc_dieta_parceiro: cond.dieta?.par ?? null,
        identificacao_individual: identInd[0] === 'sim',
        // V217: quem vai pagando os custos e imposto da liquidação
        custos_pagos_por: cond.extras?.custos_pagos_por ?? null,
        tem_imposto: cond.extras?.tem_imposto ?? null,
        imposto_perc: cond.extras?.imposto_perc ?? null,
      })
      .eq('fazenda_id', fid!)
      .eq('numero', res.parceria)
      .select('id')
      .maybeSingle();
    if (eD) avisoDoc += ` ATENÇÃO: as condições de custos e imposto não foram gravadas (${traduzirErro(eD)}).`;
    // V217: brincos informados nos itens: a identificação já está feita (não precisa abrir o lote)
    const comBrinco = itensPar.some((x) => !x.existentes && (x.brincos ?? []).some((b) => b.trim()));
    // Identificação individual: abre o lote (com controle individual) para o brinco de cada animal
    const numLoteInd = its.find((x) => x.lote)?.lote;
    if (identInd[0] === 'sim' && numLoteInd && !comBrinco) {
      const lt = (await supabase.from('lotes').select('id').eq('fazenda_id', fid!).eq('numero', numLoteInd).maybeSingle()).data;
      if (lt) {
        await supabase.from('lotes').update({ controle_individual: true }).eq('id', lt.id);
        navegacao.replace('LoteForm', { id: lt.id, identificar: true, aviso: aviso + avisoDoc + ' Informe agora o brinco de cada animal.' + (modeloC ? ' O contrato é feito depois, em Parcerias › Consultar, já com os brincos.' : '') });
        return;
      }
    }
    if (identInd[0] === 'sim' && comBrinco) aviso += ' Brincos gravados (os que ficaram em branco usam o nº do sistema).';
    else if (identInd[0] === 'sim') aviso += ' Identificação individual: informe o lote da parceria e faça a identificação em Pecuário › Lotes.';
    // V288: com o modelo escolhido, o contrato já sai preenchido e guardado
    if (modeloC && gravada?.id) {
      try {
        const d = await lerDadosContrato(gravada.id);
        const c = preencherModelo(modeloC.texto, { ...d.campos, 'Nº DO CONTRATO': numContrato.trim() });
        await salvarContrato({ parceria: gravada.id, numero: numContrato.trim(), modelo: modeloC.id, texto: c.texto });
        const falta = c.faltam.length ? ` Faltam no contrato: ${c.faltam.join(', ')}. Toque em "Alterar o contrato" para completar.` : '';
        navegacao.replace('ContratoParceria', { id: gravada.id, aviso: `${aviso}${avisoDoc} Contrato nº ${numContrato.trim()} preenchido e guardado: confira abaixo.${falta}` });
        return;
      } catch (e2) {
        avisoDoc += ` ATENÇÃO: a parceria foi lançada, mas o contrato não foi feito (${traduzirErro(e2)}). Faça em Parcerias › Consultar.`;
      }
    }
    recomecar({ aviso: aviso + avisoDoc });
  }

  // ---- tela ----
  const abas = <AbasCadastro aba={aba} aoMudar={setAba} rotuloCadastrar={ehPar ? 'Registrar' : 'Lançar'} />;

  if (aba === 'consultar') {
    return (
      <Tela>
        {abas}
        {ehPar ? <ConsultaParcerias /> : <ConsultaMovimentacoes />}
      </Tela>
    );
  }

  const pessoa = tipo ? PESSOA_MOV[tipo] : undefined;
  const sexoTravado = entrada && destino?.sexo;
  const sexoAtual = (destino?.sexo ?? sexo[0]) as 'M' | 'F' | undefined;
  const usaAnimais = saida || tipo === 'transferencia_lote';
  // V205: na parceria aberta pela venda, NF e GTA ficam na venda (o estoque de terceiros já foi lançado por ela)
  const comNfGta = tipo !== 'nascimento' && tipo !== 'morte' && !pv;
  const comItens = tipo === 'entrada_parceria';
  // V182: escolhido o tipo, só o grupo dele fica na tela (ex.: no Nascimento e na Compra somem Saídas e Transferências)
  // V212: em Movimentações não há mais os tipos da parceria; em Parcerias, só eles
  const gruposTela = ehPar
    ? [{ titulo: 'Parceria', tipos: [{ valor: 'entrada_parceria' as TipoMov, rotulo: 'Entrada' }, { valor: 'saida_parceria' as TipoMov, rotulo: 'Saída (acerto)' }] }]
    : GRUPOS_MOV.map((g) => ({ ...g, tipos: g.tipos.filter((t) => t.valor !== 'entrada_parceria' && t.valor !== 'saida_parceria') }));
  const grupos = tipo && !ehPar ? gruposTela.filter((g) => g.tipos.some((t) => t.valor === tipo)) : gruposTela;

  return (
    <Tela
      rodape={
        tipo ? (
          <RodapeAcoes
            titulo={`Lançar ${ROTULO_MOV[tipo].toLowerCase()}`}
            aoConfirmar={salvar}
            carregando={salvando}
            aoDescartar={() => recomecar()}
            erro={erro ? `${erro}${Object.values(erros).filter(Boolean).length ? ' ' + Object.values(erros).filter(Boolean)[0] : ''}` : null}
          />
        ) : undefined
      }
    >
      {abas}
      {avisoAnterior && (!tipo || !!pv) && <Aviso tipo="sucesso" texto={avisoAnterior} />}
      {pv && grupoPv && tipo === 'entrada_parceria' && (
        <Aviso
          tipo="info"
          texto={`Venda nº ${pv.venda}: o gado ficou na fazenda. Registre a parceria: os itens vieram da venda; confira, informe o lote de cada item (opcional: pode ser depois, em Pecuário › Parcerias) e as condições (apascentamento ou rendimento). A NF e a GTA ficam na venda, e o estoque de terceiros do comprador já foi lançado por ela.`}
        />
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}

      {grupos.map((g) => (
        <Escolha
          key={g.titulo}
          rotulo={g.titulo}
          opcoes={g.tipos}
          valor={tipo ? [tipo] : []}
          aoMudar={(v) => {
            const t = v[0] as TipoMov | undefined;
            if (!t) return;
            // V252: Venda abre a aba de vendas de gado (Mais › Vendas); Entre fazendas abre Mais › Transferências no gado
            if (t === 'venda') return navegacao.navigate('VendaForm');
            if (t === 'entre_fazendas') return navegacao.navigate('TransferenciaForm', { tipo: 'gado' });
            escolherTipo(t);
          }}
        />
      ))}
      {tipo && !ehPar && (
        <Text style={estilos.trocar} onPress={() => recomecar()}>
          Outro tipo de movimentação
        </Text>
      )}
      {!tipo && !ehPar && (
        <Text style={estilos.nota} onPress={() => navegacao.navigate('Parcerias')}>
          Parceria (entrada e saída): é registrada em Pecuário › Parcerias. <Text style={{ color: cores.primaria, fontWeight: '700' }}>Abrir Parcerias</Text>
        </Text>
      )}
      {!tipo && !ehPar && (
        <Text style={estilos.nota}>
          Venda: abre Vendas (gado), que tira os animais do rebanho e gera o contas a receber. Entre fazendas: abre Transferências, só entre fazendas do mesmo CPF/CNPJ e com Inscrição Estadual diferente (CPF diferente é venda).
        </Text>
      )}

      {!tipo && <Text style={estilos.dica}>Escolha acima o tipo de movimentação.</Text>}

      {tipo && (
        <>
          <Secao titulo={ROTULO_MOV[tipo]} />
          {tipo !== 'nascimento' && tipo !== 'transferencia_manga' && tipo !== 'morte' && !comItens && (
            <>
              <View style={[estilos.linha, { alignItems: 'flex-end' }]}>
                <View style={{ flex: 1 }}>
                  <Campo
                    rotulo="Nº da pesagem"
                    value={numPesagem}
                    onChangeText={(t) => {
                      setNumPesagem(t.replace(/\D/g, '').slice(0, 6));
                      if (pesagem) limparPuxados();
                    }}
                    autoComplete="off"
                    textContentType="none"
                    keyboardType="number-pad"
                    placeholder="Opcional"
                  />
                </View>
                <View style={{ width: 130 }}>
                  <Botao titulo="Puxar dados" tipo="secundario" onPress={puxarPesagem} carregando={puxando} />
                </View>
              </View>
              {erros.pesagem ? <Text style={estilos.erroTexto}>{erros.pesagem}</Text> : null}
              {pesagem && (
                <Aviso
                  tipo="info"
                  texto={
                    `Pesagem nº ${pesagem.numero}: ${pesagem.texto} Os dados foram preenchidos abaixo.` +
                    (pesagem.porBrinco && !entrada ? ' Como todas as pesadas têm brinco de animais do lote, saem exatamente esses.' : '') +
                    (entrada ? ' Sexo, raça, idade e ferro vieram da pesagem: confira abaixo. Os animais entram sem brinco; a identificação é feita no cadastro de cada animal.' : '')
                  }
                />
              )}
            </>
          )}
          <CampoData rotulo={tipo === 'nascimento' ? 'Data do nascimento *' : tipo === 'entrada_parceria' ? 'Data Entrada *' : tipo === 'saida_parceria' ? 'Data do Acerto *' : 'Data *'} valor={data} aoMudar={setData} erro={erros.data} />
          {tipo === 'entrada_parceria' && ehPar && (
            <>
              <Campo rotulo="Nº do contrato" value={numContrato} onChangeText={(t) => setNumContrato(t.slice(0, 30))} autoCapitalize="characters" placeholder="Automático" />
              <Escolha rotulo="Modelo do contrato" opcoes={[{ valor: '', rotulo: 'Fazer depois' }, ...modelos.map((m) => ({ valor: m.id, rotulo: m.nome }))]} valor={[modeloId]} aoMudar={(v) => escolherModelo(v[0] ?? '')} />
              <Text style={estilos.nota}>
                O modelo traz as condições de costume e preenche o contrato ao registrar.{' '}
                <Text style={{ color: cores.primaria, fontWeight: '700' }} onPress={() => navegacao.navigate('ModelosContrato')}>
                  Modelos de contrato
                </Text>
              </Text>
            </>
          )}
          {tipo === 'entrada_parceria' && <TopoParceria cond={condPar} aoMudar={setCondPar} data={data} />}
          {/* V207: Entrada por parceria em itens (como a venda, sem preço) */}
          {comItens && (
            <>
              <SeletorLoteParceria
                fid={fid!}
                sigla={sigla}
                valor={itensPar.every((x) => x.lote === itensPar[0]?.lote) ? itensPar[0]?.lote ?? '' : ''}
                aoMudar={(n) => setItensPar((ant) => ant.map((x) => ({ ...x, lote: n, existentes: false })))}
                aoAchar={puxarDoLote}
              />
              <Escolha
                rotulo="Identificação Individual"
                opcoes={[
                  { valor: 'nao', rotulo: 'Não' },
                  { valor: 'sim', rotulo: 'Sim' },
                ]}
                valor={identInd}
                aoMudar={(v) => v[0] && setIdentInd(v)}
              />
              {identInd[0] === 'sim' && <Text style={estilos.nota}>Informe o brinco de cada animal nos itens abaixo (em branco = nº do sistema). Sem nenhum brinco e com lote, ao registrar abre o lote para a identificação.</Text>}
              <Secao titulo="Itens da entrada" />
              <ItensParceria
                itens={itensPar}
                setItens={setItensPar}
                fid={fid!}
                dataIso={baseIso}
                erros={erros}
                comBrincos={identInd[0] === 'sim'}
                aoUsarBrincos={() => setIdentInd(['sim'])}
                aoPuxarPesagem={(x) => {
                  if (x.data) setData(x.data);
                  if (x.pessoaId && !pessoaId) setPessoaId(x.pessoaId);
                }}
              />
            </>
          )}

          {/* ----- lote de origem ----- */}
          {tipo === 'morte' && (
            <>
              <SeletorLista
                rotulo="Animal *"
                valorId={animais[0] ?? null}
                aoMudar={escolherAnimalMorto}
                carregar={carregarAnimaisVivos}
                dicaBusca="Número, brinco ou nome"
                erro={erros.animais}
                vazio="Nenhum animal no rebanho."
              />
              {origem && <Text style={estilos.nota}>Está no lote {codigoLote(origem.numero, sigla)}.</Text>}
            </>
          )}

          {!entrada && tipo !== 'morte' && (
            <>
              <SeletorLista
                rotulo={tipo === 'transferencia_manga' ? 'Lote *' : 'Lote de origem *'}
                valorId={origem?.id ?? null}
                aoMudar={escolherOrigem}
                carregar={carregarLotes}
                erro={erros.origem}
                vazio="Nenhum lote ativo. Abra em Pecuário › Lotes."
              />
              {origem && <Text style={estilos.nota}>{formatarNumero(origem.cabecas)} {origem.cabecas === 1 ? 'cabeça' : 'cabeças'} no lote agora.</Text>}
            </>
          )}

          {/* ----- lote de destino (V181: digita o nº; se não existir, é cadastrado ao lançar) ----- */}
          {(entrada || tipo === 'transferencia_lote') && !comItens && (
            <>
              <View style={[estilos.linha, { alignItems: 'flex-end' }]}>
                <View style={{ flex: 1 }}>
                  <Campo
                    rotulo={tipo === 'compra' ? 'Nº do lote de destino (opcional)' : 'Nº do lote de destino *'}
                    value={numDestino}
                    onChangeText={(t) => {
                      const v = t.replace(/\D/g, '').slice(0, 6);
                      setNumDestino(v);
                      if (destino && String(destino.numero) !== v) setDestino(null);
                    }}
                    keyboardType="number-pad"
                    autoComplete="off"
                    textContentType="none"
                    erro={erros.destino}
                  />
                </View>
                <View style={{ width: 150 }}>
                  <Botao titulo={verLotes ? 'Fechar lista' : 'Consultar lotes'} tipo="secundario" onPress={() => setVerLotes((v) => !v)} />
                </View>
              </View>
              {verLotes && (
                <SeletorLista
                  rotulo="Lotes ativos"
                  valorId={destino?.id ?? null}
                  aoMudar={(id) => {
                    setVerLotes(false);
                    escolherDestino(id);
                  }}
                  carregar={carregarLotes}
                  vazio="Nenhum lote ativo: digite um número acima e ele é cadastrado ao lançar."
                />
              )}
              {buscandoLote ? (
                <Text style={estilos.nota}>Procurando o lote…</Text>
              ) : destino ? (
                <Text style={estilos.nota}>
                  Lote {codigoLote(destino.numero, sigla)}
                  {destino.descricao ? ` – ${destino.descricao}` : ''} · {formatarNumero(destino.cabecas)} {destino.cabecas === 1 ? 'cabeça' : 'cabeças'} ·{' '}
                  {destino.sexo === 'M' ? 'machos' : destino.sexo === 'F' ? 'fêmeas' : 'machos e fêmeas'}
                </Text>
              ) : Number(numDestino) > 0 ? (
                <Text style={[estilos.nota, { color: cores.primariaEscura, fontWeight: '700' }]}>
                  O lote nº {numDestino} não existe: será cadastrado ao lançar
                  {entrada ? ' (com o sexo, a raça, o ferro e a idade abaixo)' : origem?.sexo ? ` (${origem.sexo === 'M' ? 'machos' : 'fêmeas'}, como o lote de origem)` : ''}.
                </Text>
              ) : null}
            </>
          )}

          {tipo === 'transferencia_manga' && (
            <SeletorLista rotulo="Manga de destino *" valorId={mangaDestino} aoMudar={setMangaDestino} carregar={carregarMangas} erro={erros.manga} vazio="Nenhuma outra manga cadastrada." />
          )}

          {tipo === 'saida_parceria' && origem && parcLote.length > 1 && (
            <Escolha
              rotulo="De qual parceria"
              opcoes={parcLote.map((x) => ({ valor: x.id, rotulo: `nº ${x.numero} · ${x.nome ?? ''} · ${x.cabecas} cab.` }))}
              valor={parceria ? [parceria.id] : []}
              aoMudar={(v) => {
                setAnimais([]);
                setParcEscolhida(v[0]);
              }}
            />
          )}
          {animaisParc && origem && animaisParc.length < origem.cabecas && (
            <Text style={estilos.nota}>
              Neste lote, {formatarNumero(animaisParc.length)} de {formatarNumero(origem.cabecas)} cabeças são desta parceria. Só elas podem sair aqui.
            </Text>
          )}

          {/* ----- quais animais (saídas e troca de lote) ----- */}
          {usaAnimais && origem && tipo !== 'morte' && (
            <>
              <Escolha
                rotulo="Quais animais"
                opcoes={[
                  { valor: 'quantidade', rotulo: 'Por quantidade' },
                  { valor: 'escolher', rotulo: 'Escolher os animais' },
                ]}
                valor={modo}
                aoMudar={setModo}
              />
              {modo[0] === 'quantidade' ? (
                <Campo
                  rotulo="Quantidade de cabeças *"
                  value={quantidade}
                  onChangeText={(t) => setQuantidade(t.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  ajuda="O sistema escolhe primeiro os sem brinco e, entre eles, os de número mais alto."
                  erro={erros.quantidade}
                />
              ) : (
                <SeletorAnimais loteId={origem.id} valor={animais} aoMudar={setAnimais} erro={erros.animais} somente={animaisParc} />
              )}
            </>
          )}

          {/* ----- dados dos animais que entram ----- */}
          {entrada && !comItens && (
            <>
              {tipo === 'nascimento' && criadorFazenda && (
                <Interruptor
                  rotulo="Registrar (gado registrado)"
                  descricao={
                    registrar
                      ? `Cada bezerro recebe o próximo RGN de ${criadorFazenda.sui}: começa em ${brincoRegistro(criadorFazenda.sui, criadorFazenda.rgn_ultimo + 1)}. Esse é o brinco dele para sempre.`
                      : 'Sem registro: os bezerros entram só com o número interno.'
                  }
                  valor={registrar}
                  aoMudar={setRegistrar}
                />
              )}
              {tipo === 'nascimento' && (
                <SeletorLista rotulo="Mãe" valorId={maeId} aoMudar={setMaeId} carregar={carregarMaes} permitirLimpar dicaBusca="Número, brinco ou nome" vazio="Nenhuma fêmea no rebanho." />
              )}
              {!(tipo === 'nascimento' && maeId) && (
                <Campo
                  rotulo="Quantidade de cabeças *"
                  value={quantidade}
                  onChangeText={(t) => setQuantidade(t.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  ajuda="Cada cabeça recebe um número interno."
                  erro={erros.quantidade}
                />
              )}
              {sexoTravado ? (
                <Text style={estilos.nota}>Sexo: {destino!.sexo === 'M' ? 'machos' : 'fêmeas'} (definido pelo lote).</Text>
              ) : (
                <Escolha rotulo="Sexo *" opcoes={SEXOS} valor={sexo} aoMudar={(v) => { setSexo(v); setCategoria([]); }} erro={erros.sexo} />
              )}
              {sexoAtual && tipo !== 'nascimento' && (
                <Escolha rotulo="Categoria" opcoes={CATEGORIAS[sexoAtual].map((c) => ({ valor: c, rotulo: c }))} valor={categoria} aoMudar={setCategoria} />
              )}
              <CampoRaca valorId={racaId} aoMudar={setRacaId} />
              {tipo !== 'nascimento' && <CampoNascimento rotulo="Idade *" valor={nasc} aoMudar={setNasc} baseIso={baseIso} erro={erros.nasc} sexo={sexoAtual ?? null} />}
              <CampoFerro valorId={ferroId} aoMudar={setFerroId} />
            </>
          )}

          {/* ----- negócio ----- */}
          {pessoa && <CampoPessoaBusca rotulo={pessoa.rotulo} valorId={pessoaId} aoMudar={setPessoaId} tipoNovo={pessoa.tipoNovo} />}
          {erros.pessoa ? <Text style={estilos.erroTexto}>{erros.pessoa}</Text> : null}
          {(pessoa || tipo === 'morte') && tipo !== 'nascimento' && tipo !== 'morte' && !comItens && (
            <Campo
              rotulo={
                tipo === 'entrada_parceria' ? 'Peso total de entrada (kg)' : tipo === 'saida_parceria' ? 'Peso total de saída (kg)' : 'Peso total (kg)'
              }
              value={peso}
              onChangeText={(t) => setPeso(t.replace(/[^\d.,]/g, ''))}
              keyboardType="decimal-pad"
              placeholder={tipo === 'compra' ? 'Para preço por @ ou kg' : tipo === 'entrada_parceria' || (tipo === 'saida_parceria' && parceria?.modalidade === 'rendimento') ? 'Obrigatório na parceria por rendimento' : 'Opcional'}
              erro={erros.peso}
            />
          )}
          {tipo === 'saida_parceria' && pesoAuto && peso === pesoAuto.valor && <Text style={estilos.nota}>{pesoAuto.texto}</Text>}
          {tipo === 'saida_parceria' && origem && !ultLote && <Text style={estilos.nota}>O lote não tem pesagem lançada: informe o peso total de saída.</Text>}

          {/* ----- V181: documentos (NF, GTA, outro) com foto; V182: nascimento e morte só com outro documento ----- */}
          {tipo !== 'transferencia_lote' && tipo !== 'transferencia_manga' && (
            <>
              <Secao titulo="Documentos" />
              {comNfGta && (
                <>
                  <View style={estilos.doc}>
                    <Campo rotulo="Nº da nota fiscal" value={nf} onChangeText={setNf} autoCapitalize="characters" autoComplete="off" textContentType="none" />
                    <FotoAnexo rotulo="da NF" pasta="gado" valor={fotoNf} aoMudar={setFotoNf} aoErro={setErro} />
                  </View>
                  <View style={estilos.doc}>
                    <Campo rotulo="Nº da GTA" value={gta} onChangeText={setGta} autoCapitalize="characters" autoComplete="off" textContentType="none" placeholder="Ex.: ES 816265 D" />
                    <FotoAnexo rotulo="da GTA" pasta="gado" valor={fotoGta} aoMudar={setFotoGta} aoErro={setErro} />
                  </View>
                </>
              )}
              <View style={estilos.doc}>
                <Campo
                  rotulo={tipo === 'morte' ? 'Documento (laudo, declaração…)' : tipo === 'nascimento' ? 'Documento (declaração, comunicado…)' : 'Outro documento (recibo, declaração…)'}
                  value={outro}
                  onChangeText={setOutro}
                  autoComplete="off"
                  textContentType="none"
                />
                <FotoAnexo rotulo="do documento" pasta="gado" valor={fotoOutro} aoMudar={setFotoOutro} aoErro={setErro} />
              </View>
              {comNfGta && <Text style={estilos.nota}>
                {nf.trim() || gta.trim()
                  ? saida
                    ? 'Com NF ou GTA, entra também no Estoque de gado. Se a GTA desta saída já estiver em Mais › GTA, ela não conta duas vezes.'
                    : 'Com NF ou GTA, entra também no Estoque de gado (pelo sexo e pela idade de cada animal).'
                  : 'Sem NF nem GTA: não entra no Estoque de gado (só no rebanho do sistema).'}
              </Text>}
              {saida && <Text style={estilos.nota}>Saídas com GTA (vendas, parcerias, transferências): a GTA é emitida em Mais › GTA.</Text>}
            </>
          )}
          <Campo
            rotulo={tipo === 'morte' ? 'Causa / observações' : 'Observações'}
            value={obs}
            onChangeText={setObs}
            multiline
            style={{ minHeight: 80, paddingTop: 12, textAlignVertical: 'top' }}
          />
          {tipo === 'compra' && <ValorCompraAnimais ref={valorCompra} fazendaId={fid} cabecas={Number(quantidade || 0)} pesoBruto={lerNumero(peso) ?? 0} data={data} />}
          {tipo === 'entrada_parceria' && <CondicoesParceria cond={condPar} aoMudar={setCondPar} data={data} cabecas={cabecasParceria(itensPar)} pesoBruto={pesoParceria(itensPar)} />}
          {tipo === 'saida_parceria' && origem && buscandoParceria && <Text style={estilos.nota}>Procurando a parceria do lote…</Text>}
          {tipo === 'saida_parceria' && origem && !buscandoParceria && !parceria && (
            <Text style={estilos.nota}>Este lote não tem parceria aberta lançada pela Entrada por parceria: a saída é lançada sem acerto financeiro.</Text>
          )}
          {tipo === 'saida_parceria' && parceria?.modalidade === 'rendimento' && (
            <AcertoEngorda
              ref={acertoParceria}
              parceria={parceria}
              cabecas={modo[0] === 'escolher' ? animais.length : Number(quantidade || 0)}
              pesoBruto={lerNumero(peso) ?? 0}
              data={data}
              animais={modo[0] === 'escolher' ? animais : []}
            />
          )}
          {tipo === 'saida_parceria' && parceria && parceria.modalidade !== 'rendimento' && (
            <AcertoParceria
              ref={acertoParceria}
              parceria={parceria}
              cabecas={modo[0] === 'escolher' ? animais.length : Number(quantidade || 0)}
              pesoBruto={lerNumero(peso) ?? 0}
              data={data}
            />
          )}

        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 12 },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', marginTop: 8 },
  erroTexto: { fontSize: tam.pequeno, color: cores.erro },
  trocar: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  doc: { gap: 6, padding: 10, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
});
