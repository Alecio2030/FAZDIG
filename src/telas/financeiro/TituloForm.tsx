import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { excluirComEstorno } from '../../lib/excluir';
import { voltarDaConsulta } from '../../lib/voltarConsulta';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import AbasTela from '../../componentes/AbasTela';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import EntradaDocumento from '../../componentes/EntradaDocumento';
import ParcelasIntermediarias, { CampoQtdeIntermediarias, ajustarIntermediarias, erroIntermediarias, gerarSerie, juntarParcelas, somaLinhas, type LinhaParcela } from '../../componentes/ParcelasIntermediarias';
import AutorizarTitulos from './AutorizarTitulos';
import AprovarBaixas from './AprovarBaixas';
import { buscarAutorizacao } from '../../lib/autorizacao';
import { eDono } from '../../lib/acessos';
import PagarTitulos from './PagarTitulos';
import ConsultaTitulos from './ConsultaTitulos';
import { useSessao } from '../../contexto/SessaoContext';
import { ADM, centroDaUnidade, ehParticular, idUnidade, nomeUnidade, opcoesUnidade, valorUnidade } from '../../lib/unidades';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, moedaParaCampo, numeroParaCampo, somenteDigitos } from '../../lib/formatos';
import { chaveNfeValida, codigoBarras, type LeituraNota } from '../../lib/notaFiscal';
import { abrirFotoDocumento, fornecedorPeloDocumento } from '../../lib/documentos';
import { perguntar } from '../../lib/perguntar';
import { listaTiposTitulo, tiposLancamento } from '../../lib/classificacao';
import { aprenderRateio, linhasDoPadrao, mesmoRateio, rateioPadrao, type ItemRateio } from '../../lib/rateioPadrao';
import { r2, textoCompetencia, textosTitulo, type TipoTitulo } from '../../lib/titulos';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { numeroCompra } from '../../lib/numeroCompra';
import { centrosAtivos } from '../../lib/planoTodo';

export type AbaTitulo = 'lancar' | 'autorizar' | 'pagar' | 'aprovar' | 'consultar';
type Rateio = { chave: string; centroId: string | null; perc: string };
type Parcela = { chave: string; venc: string; valor: string };

let cont = 0;
const chave = () => `t${Date.now()}_${cont++}`;
const n = (t: string) => lerNumero(t);

/** Financeiro › Contas a pagar e Contas a receber (param. "tipo"): Lançar (título novo ou alterar) | Pagar (dar baixa) | Consultar (só mostra). */
export default function TituloForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'TituloForm'>>();
  const { fazendaAtiva, fazendas, modoAdm } = useSessao();
  const fid = fazendaAtiva?.id;
  const tipo: TipoTitulo = params?.tipo ?? 'pagar';
  // De quem é a despesa/receita: uma fazenda ou a Administração (sede). O título em si é do Grupo.
  const [unidade, setUnidade] = useState<string>(modoAdm ? ADM : fid ?? ADM);
  // V137: no Particular, cada título diz de qual sócio é (os sócios são os centros de custo do Particular)
  const particular = ehParticular(idUnidade(unidade), fazendas);
  const tx = textosTitulo(tipo);

  const [aba, setAba] = useState<AbaTitulo>(params?.aba ?? 'lancar');
  // V314: "Pagar outro título" volta para cá, sempre na aba Pagar
  useEffect(() => {
    if (params?.irParaPagar) setAba('pagar');
  }, [params?.irParaPagar]);
  // V294: quantos esperam a aprovação e se o pagamento precisa de autorização
  const [esperam, setEsperam] = useState(0);
  const [exige, setExige] = useState(false);
  const contarAprovar = useCallback(async () => {
    const { count } = await supabase.from('baixas').select('id, lancamento:lancamentos!inner ( tipo )', { count: 'exact', head: true }).eq('situacao', 'pendente').eq('lancamento.tipo', tipo);
    setEsperam(count ?? 0);
    if (tipo === 'pagar') setExige((await buscarAutorizacao().catch(() => null))?.exige ?? false);
  }, [tipo]);
  useFocusEffect(
    useCallback(() => {
      contarAprovar();
    }, [contarAprovar, aba]),
  );
  const [tit, setTit] = useState<any>(null); // título aberto para alterar
  const [proximo, setProximo] = useState<number | null>(null);
  const [emissao, setEmissao] = useState(hojeBR());
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [documento, setDocumento] = useState('');
  const [modo, setModo] = useState<string[]>(['unico']);
  const [valor, setValor] = useState('');
  const [nParc, setNParc] = useState('1');
  const [primeiro, setPrimeiro] = useState('');
  const [intervalo, setIntervalo] = useState('30');
  const [parcelas, setParcelas] = useState<Parcela[]>([]);
  const [nInterm, setNInterm] = useState('0');
  const [interm, setInterm] = useState<LinhaParcela[]>([]);
  const [fixo, setFixo] = useState('');
  const [fim, setFim] = useState('');
  const [contaId, setContaId] = useState<string | null>(null);
  const [rateio, setRateio] = useState<Rateio[]>([]);
  // V174: rateio que veio do padrão guardado da unidade (some se a pessoa mexer)
  const [rateioAuto, setRateioAuto] = useState(false);
  const [padrao, setPadrao] = useState<{ origem: 'tipo' | 'geral' | null; rateio: ItemRateio[] }>({ origem: null, rateio: [] });
  const [guardarPadrao, setGuardarPadrao] = useState<string[]>([]);
  const [tipoDesp, setTipoDesp] = useState<{ chave: string | null; despesa: boolean }>({ chave: null, despesa: false });
  const mexerRateio = (f: (l: Rateio[]) => Rateio[]) => {
    setRateioAuto(false);
    setRateio(f);
  };
  const [bancoId, setBancoId] = useState<string | null>(null);
  const [linha, setLinha] = useState('');
  const [pix, setPix] = useState('');
  const [multa, setMulta] = useState('');
  const [juros, setJuros] = useState('');
  const [agendado, setAgendado] = useState('');
  const [obs, setObs] = useState('');
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [avisoDoc, setAvisoDoc] = useState<string | null>(null);

  const [alterarAberto, setAlterarAberto] = useState(false);
  const [alterarNum, setAlterarNum] = useState('');
  const [alterarErro, setAlterarErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(params?.aviso ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const id: string | null = tit?.id ?? null;
  const continua = modo[0] === 'continua';
  /** título de compra, de venda ou já com pagamento: pessoa, valor e classificação não mudam aqui */
  /** título que vem da colheita: serviço de máquina, fechamento dos colhedores ou vale */
  const daColheita = !!tit && (!!tit.colheita_id || !!tit.fech_colheita_id || !!tit.vale_colheita_id || !!tit.cafe_secagem_id || !!tit.cafe_pilagem_id || !!tit.cafe_movimento_id);
  const travado = !!tit && (!!tit.compra_id || !!tit.venda_id || !!tit.financiamento_id || daColheita || Number(tit.valor_pago) > 0);
  const total = n(valor) ?? 0;
  const somaRateio = rateio.reduce((s, x) => s + (n(x.perc) ?? 0), 0);
  const somaInterm = somaLinhas(interm);
  const somaParcelas = r2(parcelas.reduce((s, x) => s + (n(x.valor) ?? 0), 0) + somaInterm);
  const valorFixo = interm.length ? n(fixo) ?? 0 : 0;

  useLayoutEffect(() => {
    navegacao.setOptions({ title: id ? `Título nº ${tit.numero}` : tx.modulo });
  }, [navegacao, id, tit, tx.modulo]);

  const recarregarTopo = useCallback(async () => {
    if (!fid) return;
    // contas contínuas: garante os títulos até o mês que vem
    await supabase.rpc('gerar_recorrentes', { p_fazenda: fid });
    const { data: u } = await supabase.from('lancamentos').select('numero').eq('tipo', tipo).order('numero', { ascending: false }).limit(1);
    setProximo(((u?.[0]?.numero as number) ?? 0) + 1);
  }, [fid, tipo]);
  useEffect(() => {
    recarregarTopo();
  }, [recarregarTopo]);

  // ---- parcelas: geradas pelo valor, nº, 1º vencimento e intervalo ----
  const manterParcelas = useRef(false); // vencimentos lidos do documento: ficam até a pessoa mexer
  useEffect(() => {
    setInterm((l) => ajustarIntermediarias(l, nInterm));
  }, [nInterm]);
  useEffect(() => {
    if (id || continua) return;
    if (manterParcelas.current) {
      manterParcelas.current = false;
      return;
    }
    const q = Math.max(1, Math.min(120, Number(nParc) || 1));
    const base = paraBanco(primeiro);
    // V170: as normais dividem o que sobra depois das intermediárias (ou têm o valor fixo informado)
    const restante = r2(total - somaInterm);
    if (!base || (restante <= 0 && valorFixo <= 0)) return setParcelas([]);
    setParcelas(gerarSerie(q, base, Number(intervalo) || 30, restante, valorFixo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nParc, primeiro, intervalo, total, id, continua, somaInterm, valorFixo]);
  // V170: com o valor fixo de cada parcela, o valor do título é a soma de tudo
  useEffect(() => {
    if (id || continua || valorFixo <= 0) return;
    const q = Math.max(1, Math.min(120, Number(nParc) || 1));
    setValor(moedaParaCampo(r2(somaInterm + valorFixo * q)));
  }, [id, continua, valorFixo, nParc, somaInterm]);

  // ---- listas ----
  // O que é este título, em linguagem do dia a dia: a conta do plano vem dos bastidores (lib/classificacao).
  // Título antigo com uma conta fora da lista continua aparecendo, com o nome da conta.
  // V174: o tipo escolhido (a conta do plano) diz se é despesa; a despesa da fazenda vai a um centro de custo
  useEffect(() => {
    if (!contaId) return setTipoDesp({ chave: null, despesa: false });
    let vivo = true;
    tiposLancamento()
      .then((l) => {
        const t = l.find((x) => x.conta_id === contaId);
        if (vivo) setTipoDesp({ chave: t?.chave ?? null, despesa: t?.uso === 'despesa' });
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [contaId]);
  useEffect(() => {
    if (tipo !== 'pagar' || id || carregando || particular) return;
    if (rateio.length && !rateioAuto) return;
    let vivo = true;
    rateioPadrao(idUnidade(unidade), tipoDesp.chave).then((r) => {
      if (!vivo) return;
      setPadrao(r);
      if (r.rateio.length) {
        setRateio(linhasDoPadrao(r.rateio, chave));
        setRateioAuto(true);
      } else if (rateioAuto) {
        setRateio([]);
        setRateioAuto(false);
      }
    });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unidade, tipoDesp.chave, id, carregando, particular, tipo]);

  const carregarContas = useCallback(async (): Promise<ItemLista[]> => {
    const lista = await listaTiposTitulo(tipo);
    if (contaId && !lista.some((x) => x.id === contaId)) {
      const { data: c } = await supabase.from('plano_contas').select('id, nome').eq('id', contaId).maybeSingle();
      if (c) lista.push({ id: c.id, titulo: c.nome, oculto: true });
    }
    return lista;
  }, [tipo, contaId]);
  const carregarCentros = useCallback(async (): Promise<ItemLista[]> => {
    const d = await centrosAtivos('id, codigo, nome, fazenda_id, imobilizado_id');
    return d.filter((c) => centroDaUnidade(c, idUnidade(unidade), particular)).map((c) => ({ id: c.id, titulo: `${c.codigo ?? ''} ${c.nome}`.trim(), detalhe: c.imobilizado_id ? 'Ativo: bem em formação' : null }));
  }, [unidade, particular]);
  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, []);

  // ---- entrada pela foto do documento (boleto, conta de consumo, recibo) ----
  async function aplicarDocumento(d: LeituraNota & { multa_perc?: number | null; juros_mes_perc?: number | null; juros_dia_valor?: number | null }, arq: string | null) {
    if (!fid) return;
    setErro(null);
    setAviso(null);
    const atencao: string[] = [];
    const faltou: string[] = [...(d.nao_lido ?? [])];
    const cb = codigoBarras(d.codigo_barras);
    if (cb) {
      const [{ data: jaT }, { data: jaC }] = await Promise.all([
        supabase.from('lancamentos').select('numero').eq('codigo_barras', cb).limit(1),
        supabase.from('compras').select('numero, fazenda_id').eq('codigo_barras', cb).limit(1),
      ]);
      if (jaT?.length) return setErro(`Este boleto/documento (mesmo código de barras) já está no título nº ${jaT[0].numero}.`);
      if (jaC?.length) return setErro(`Este documento já foi lançado na compra nº ${numeroCompra(jaC[0].numero, jaC[0].fazenda_id)}: o título dele já está no contas a pagar.`);
    }
    if (d.tipo_documento === 'cte' || (chaveNfeValida(d.chave) && (d.itens ?? []).length > 0 && d.tipo_documento !== 'conta_consumo')) {
      const seguir = await perguntar(
        d.tipo_documento === 'cte' ? 'Conhecimento de transporte' : 'Nota fiscal de produto',
        'Este documento é lançado em Mais › Compras (entra no estoque e no custo) e o contas a pagar sai de lá. Lançar aqui só como conta a pagar?',
        'Lançar aqui',
        'Voltar',
      );
      if (!seguir) return;
    }
    const forn = await fornecedorPeloDocumento(d.emitente?.nome, d.emitente?.cnpj_cpf);
    if (forn.aviso) atencao.push(forn.aviso);
    const itens = d.itens ?? [];
    const descr =
      d.tipo_documento === 'conta_consumo' ? `Conta de consumo${d.emitente?.nome ? ` – ${d.emitente.nome}` : ''}` : itens.length === 1 ? itens[0].descricao : itens.length > 1 ? `${itens[0].descricao} e outros` : d.emitente?.nome ?? '';
    const dups = (d.duplicatas ?? []).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.vencimento)).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const somaDup = dups.reduce((t, x) => t + (Number(x.valor) || 0), 0);
    const vTotal = d.valor_total ?? (somaDup > 0 ? r2(somaDup) : itens.reduce((t, x) => t + (x.valor_total ?? 0), 0) || null);
    const hoje = paraBanco(hojeBR())!;

    setTit(null);
    setModo(['unico']);
    setPessoaId(forn.id);
    setDescricao(descr.slice(0, 120));
    setDocumento([d.numero, d.serie ? `série ${d.serie}` : null].filter(Boolean).join(' '));
    if (d.data_emissao && d.data_emissao <= hoje) setEmissao(doBanco(d.data_emissao));
    else faltou.push('data de emissão');
    setValor(vTotal ? moedaParaCampo(vTotal) : '');
    if (!vTotal) faltou.push('valor');
    if (dups.length) {
      let valores = dups.map((x) => Number(x.valor) || 0);
      if (vTotal && Math.abs(somaDup - vTotal) >= 0.05) {
        const cada = r2(vTotal / dups.length);
        valores = dups.map((_, i) => (i === dups.length - 1 ? r2(vTotal - cada * (dups.length - 1)) : cada));
        if (dups.length > 1) atencao.push('os valores das parcelas não fecharam com o total: as datas foram mantidas e o valor dividido igualmente, confira');
      }
      manterParcelas.current = true;
      setNParc(String(dups.length));
      setPrimeiro(doBanco(dups[0].vencimento));
      setParcelas(dups.map((x, i) => ({ chave: chave(), venc: doBanco(x.vencimento), valor: moedaParaCampo(valores[i]) })));
    } else {
      setNParc('1');
      setPrimeiro('');
      faltou.push('vencimento');
    }
    setLinha(cb ? somenteDigitos(d.codigo_barras ?? '') : '');
    if (d.codigo_barras && !cb) atencao.push('o código de barras não foi lido inteiro: digite a linha digitável, se quiser guardar');
    setMulta(d.multa_perc ? numeroParaCampo(d.multa_perc) : '');
    const jm = d.juros_mes_perc ?? (d.juros_dia_valor && vTotal ? r2((d.juros_dia_valor / vTotal) * 30 * 100) : null);
    setJuros(jm ? numeroParaCampo(jm) : '');
    setArquivo(arq);

    const partes = ['Documento lido.'];
    if (d.legivel === false) partes.push('Quase nada pôde ser lido: tire outra foto ou digite.');
    if (faltou.length) partes.push(`Não veio na leitura: ${[...new Set(faltou)].join(', ')}.`);
    if (atencao.length) partes.push(`Atenção: ${atencao.join('; ')}.`);
    partes.push('Confira, complete a classificação e grave.');
    setAvisoDoc(partes.join(' '));
  }

  // ---- abrir título para alterar ----
  async function abrir(num: number) {
    if (!fid) return;
    setErro(null);
    setAviso(null);
    setCarregando(true);
    try {
      const ler = () =>
        consulta<any>(
          supabase.from('lancamentos').select('*, rateio:lancamento_rateios ( centro_custo_id, percentual ), compra:compras ( numero, fazenda_id ), venda:vendas ( numero )').eq('tipo', tipo).eq('numero', num).maybeSingle(),
        );
      let t = await ler();
      if (!t) {
        setCarregando(false);
        return setAlterarErro(`Não há título nº ${num}.`);
      }
      // V171 (implantação): título avulso já pago, ou pago em parte, também se altera — estorna e abre em aberto
      const avulsoT = !t.compra_id && !t.venda_id && !t.financiamento_id && !t.frete_id && !t.colheita_id && !t.fech_colheita_id && !t.vale_colheita_id && !t.cafe_secagem_id && !t.cafe_pilagem_id && !t.cafe_movimento_id && !t.cafe_contrato_id;
      if (avulsoT && Number(t.valor_pago) > 0) {
        const ok = await perguntar(
          `Título com ${tx.pagamento}`,
          `O título nº ${num} já tem ${formatarMoeda(Number(t.valor_pago))} ${tx.pago}. Para alterar tudo (valor, ${tx.receber ? 'cliente' : 'fornecedor'}, classificação), o sistema estorna o ${tx.pagamento} (o valor volta para o caixa/banco) e depois você dá a baixa de novo. Só o Produtor e o Administrador podem.${t.situacao === 'pago' ? '' : '\n\nEm "Voltar", o título abre só para mudar vencimento, boleto e encargos.'}`,
          'Estornar e alterar',
          'Voltar',
        );
        if (ok) {
          const { error: eEst } = await supabase.rpc('estornar_pagamentos', { p_campo: 'id', p_id: t.id });
          if (eEst) {
            setCarregando(false);
            return setAlterarErro(traduzirErro(eEst));
          }
          t = await ler();
        }
      }
      if (t.situacao === 'pago') {
        setCarregando(false);
        const m = `O título nº ${num} já está ${tx.pago}. Para alterar, estorne o ${tx.pagamento} na aba ${tx.abaBaixa}.`;
        if (params?.numero === num) setErro(m); // veio da Consulta: a caixinha de alterar está fechada
        return setAlterarErro(m);
      }
      setTit(t);
      setUnidade(valorUnidade(t.fazenda_id));
      setEmissao(doBanco(t.data_emissao));
      setPessoaId(t.pessoa_id);
      setDescricao(t.descricao ?? '');
      setDocumento(t.documento ?? '');
      setValor(moedaParaCampo(t.valor));
      setPrimeiro(doBanco(t.data_vencimento));
      setContaId(t.conta_contabil_id);
      setRateio(((t.rateio as any[]) ?? []).map((x) => ({ chave: chave(), centroId: x.centro_custo_id, perc: numeroParaCampo(x.percentual) })));
      setBancoId(t.conta_bancaria_id);
      setLinha(t.linha_digitavel ?? t.codigo_barras ?? '');
      setPix(t.pix_copia_cola ?? '');
      setMulta(t.multa_perc != null ? numeroParaCampo(t.multa_perc) : '');
      setJuros(t.juros_mes_perc != null ? numeroParaCampo(t.juros_mes_perc) : '');
      setAgendado(t.agendado_para ? doBanco(t.agendado_para) : '');
      setObs(t.observacoes ?? '');
      setArquivo(t.arquivo_documento ?? null);
      setAvisoDoc(null);
      setAlterarAberto(false);
      setAlterarNum('');
      setAlterarErro(null);
      setErros({});
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setCarregando(false);
  }
  function abrirPorNumero() {
    setAlterarErro(null);
    const m = /^0*(\d+)$/.exec(alterarNum.trim());
    if (!m) return setAlterarErro('Digite o número do título.');
    abrir(Number(m[1]));
  }
  useEffect(() => {
    if (params?.numero && fid) abrir(params.numero);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.numero, fid]);

  function limpar() {
    setTit(null);
    setUnidade(modoAdm ? ADM : fid ?? ADM);
    setEmissao(hojeBR());
    setPessoaId(null);
    setDescricao('');
    setDocumento('');
    setModo(['unico']);
    setValor('');
    setNParc('1');
    setPrimeiro('');
    setIntervalo('30');
    setParcelas([]);
    setNInterm('0');
    setInterm([]);
    setFixo('');
    setFim('');
    setContaId(null);
    setRateio([]);
    setRateioAuto(false);
    setGuardarPadrao([]);
    setBancoId(null);
    setLinha('');
    setPix('');
    setMulta('');
    setJuros('');
    setAgendado('');
    setObs('');
    setArquivo(null);
    setAvisoDoc(null);
    setErros({});
  }

  // ---- salvar ----
  async function salvar() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    if (!travado && !pessoaId) e.pessoa = tipo === 'receber' ? 'Informe o cliente (quem paga).' : 'Informe o fornecedor.'; // V297
    if (!descricao.trim()) e.descricao = 'Informe a descrição (o que é a conta).';
    // V310: conta lançada depois de vencida (imposto em atraso, guia reemitida): a emissão abre com a data de hoje e barrava o lançamento
    let emi = emissao;
    if (!travado && dataValida(emi)) {
      const vencs = [primeiro, ...(!id && !continua ? [...parcelas, ...interm].map((x) => x.venc) : [])].filter((v) => dataValida(v)).map((v) => paraBanco(v)!).sort();
      if (vencs.length && vencs[0] < paraBanco(emi)!) {
        const v = doBanco(vencs[0]);
        const usar = await perguntar(
          'Conta já vencida',
          `O vencimento ${v} é antes da data de emissão (${emi}).\n\nSe a conta é atrasada, posso usar ${v} como data de emissão. É essa data que diz em que mês a ${tipo === 'receber' ? 'receita' : 'despesa'} entra no resultado: se quiser outra, toque em Corrigir e mude a emissão.`,
          `Usar ${v}`,
          'Corrigir',
        );
        if (!usar) return setErros({ emissao: `Informe a emissão do documento, até ${v}.` });
        emi = v;
        setEmissao(v);
      }
    }
    if (!dataValida(emi)) e.emissao = 'Informe a data de emissão.';
    if (total <= 0) e.valor = 'Informe o valor.';
    if (!dataValida(primeiro)) e.venc = id ? 'Informe o vencimento.' : continua ? 'Informe o primeiro vencimento.' : 'Informe o vencimento (o primeiro, se for parcelado).';
    else if (dataValida(emi) && paraBanco(primeiro)! < paraBanco(emi)!) e.venc = `O vencimento ${primeiro} é antes da emissão (${emi}). Confira o dia e o ano.`;
    if (!id && !continua && dataValida(emi) && parcelas.some((p) => dataValida(p.venc) && paraBanco(p.venc)! < paraBanco(emi)!))
      e.parcelas = `Há vencimento antes da emissão (${emi}). Confira o dia e o ano.`;
    if (!id && !continua && !e.venc && !e.valor) {
      const eInt = erroIntermediarias(interm);
      if (eInt) e.parcelas = eInt;
      else if (!parcelas.length || parcelas.some((p) => !dataValida(p.venc) || (n(p.valor) ?? 0) <= 0)) e.parcelas = 'Confira o vencimento e o valor de cada parcela.';
      else if (Math.abs(somaParcelas - total) > 0.009) e.parcelas = `As parcelas somam ${formatarMoeda(somaParcelas)} e o valor é ${formatarMoeda(total)}.`;
    }
    if (continua && fim && !dataValida(fim)) e.fim = 'Data inválida.';
    else if (continua && fim && paraBanco(fim)! < paraBanco(primeiro)!) e.fim = 'O último mês não pode ser antes do primeiro vencimento.';
    if (!travado && particular && !rateio.length) e.rateio = 'Diga de qual sócio é (toque em "+ De qual sócio").';
    if (!id && tipo === 'pagar' && !particular && unidade !== ADM && tipoDesp.despesa && !rateio.length)
      e.rateio = 'Diga em qual centro de custo vai esta despesa (toque em "+ Centro de custo"). Se for de vários, divida em %: na primeira vez o rateio fica guardado como padrão.';
    if (!travado && rateio.length) {
      if (rateio.some((x) => !x.centroId)) e.rateio = particular ? 'Escolha o sócio de cada linha.' : 'Escolha o centro de custo de cada linha do rateio.';
      else if (new Set(rateio.map((x) => x.centroId)).size !== rateio.length) e.rateio = 'Há centro de custo repetido no rateio.';
      else if (Math.abs(somaRateio - 100) > 0.001) e.rateio = `O rateio soma ${formatarNumero(somaRateio, 2)}%: precisa fechar 100%.`;
    }
    const digitos = somenteDigitos(linha);
    const cb = digitos ? codigoBarras(digitos) : null;
    if (digitos && !cb) e.linha = 'Linha digitável incompleta: são 47 números (boleto) ou 48 (conta de consumo).';
    if (multa.trim() && (n(multa) == null || n(multa)! < 0)) e.multa = 'Multa inválida.';
    if (juros.trim() && (n(juros) == null || n(juros)! < 0)) e.juros = 'Juros inválidos.';
    if (agendado && !dataValida(agendado)) e.agendado = 'Data inválida.';
    setErros(e);
    const lista = Object.values(e);
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);

    const p: Record<string, unknown> = {
      id,
      tipo,
      // título travado (compra, venda, colheita, financiamento) fica na unidade dele
      fazenda_id: travado ? tit.fazenda_id ?? null : idUnidade(unidade),
      pessoa_id: pessoaId,
      descricao,
      documento,
      conta_contabil_id: contaId,
      conta_bancaria_id: bancoId,
      data_emissao: paraBanco(emi),
      valor: total,
      data_vencimento: paraBanco(primeiro),
      codigo_barras: cb ?? '',
      linha_digitavel: digitos,
      pix_copia_cola: pix.trim(),
      multa_perc: multa.trim() ? n(multa) : '',
      juros_mes_perc: juros.trim() ? n(juros) : '',
      agendado_para: agendado ? paraBanco(agendado) : '',
      arquivo_documento: arquivo ?? '',
      observacoes: obs,
      rateio: rateio.map((x) => ({ centro_custo_id: x.centroId, percentual: n(x.perc) })),
    };
    if (!id && continua) {
      p.continua = true;
      p.fim = fim ? paraBanco(fim) : '';
    } else if (!id) {
      p.parcelas = juntarParcelas(parcelas, interm);
    }
    // V293: mostra o que vai ser gravado e pergunta se está certo
    const { data: quem } = pessoaId ? await supabase.from('pessoas').select('nome').eq('id', pessoaId).single() : { data: null };
    const nParcelas = !id && !continua ? parcelas.length + interm.length : 1;
    const certo = await perguntar(
      'O lançamento está certo?',
      [
        quem?.nome ?? (tx.receber ? 'Sem cliente informado' : 'Sem fornecedor informado'),
        `${descricao.trim()}${documento.trim() ? ` · doc. ${documento.trim()}` : ''}`,
        `Valor: ${formatarMoeda(total)}${nParcelas > 1 ? ` em ${nParcelas} parcelas` : continua && !id ? ' por mês' : ''}`,
        `${nParcelas > 1 || (continua && !id) ? '1º vencimento' : 'Vencimento'}: ${primeiro}`,
        nomeUnidade(travado ? tit.fazenda_id ?? null : idUnidade(unidade), fazendas),
      ].filter(Boolean).join('\n'),
      'Está certo',
      'Corrigir',
    );
    if (!certo) return;
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_titulo', { p });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const res = r as { ids: string[]; numero: number; /** V321: parcelas irmãs sem nome que receberam o mesmo fornecedor/cliente */ completadas?: number };
    const nComp = res.completadas ?? 0;
    if (nComp > 0) await perguntar('Parcelas completadas', `${nComp === 1 ? 'Mais 1 parcela deste lançamento estava' : `Mais ${nComp} parcelas deste lançamento estavam`} sem ${tx.receber ? 'cliente' : 'fornecedor'} e ${nComp === 1 ? 'recebeu' : 'receberam'} o mesmo nome.`, 'Entendi', 'Fechar');
    const aprendeu = !id && tipo === 'pagar' && !particular && tipoDesp.despesa ? await aprenderRateio(idUnidade(unidade), tipoDesp.chave, p.rateio as unknown as ItemRateio[], guardarPadrao.length > 0) : null;
    if (id && params?.numero && voltarDaConsulta(navegacao, String(params.numero), false)) return;
    setAviso(
      (id
        ? `Título nº ${res.numero} alterado.`
        : continua
          ? `Conta contínua gravada: título nº ${res.numero} e os dos meses seguintes (até o mês que vem) já estão no ${tx.modulo.toLowerCase()}. Todo mês entra o próximo, com o valor previsto.`
          : parcelas.length + interm.length > 1
            ? `${interm.length ? `${interm.length} intermediária${interm.length > 1 ? 's' : ''} e ${parcelas.length} parcela${parcelas.length > 1 ? 's' : ''}` : `${parcelas.length} parcelas`} gravadas, a partir do título nº ${res.numero}: ${formatarMoeda(total)}.`
            : `Título nº ${res.numero} gravado: ${formatarMoeda(total)}, vence ${primeiro}.`) + (aprendeu ? ` ${aprendeu}` : ''),
    );
    limpar();
    recarregarTopo();
  }

  function excluir() {
    Alert.alert('Excluir título', `Excluir o título nº ${tit.numero}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { erro: error } = await excluirComEstorno(() => supabase.rpc('excluir_titulo', { p_id: id }), 'id', String(id));
          if (error) return setErro(traduzirErro(error));
          if (params?.numero && voltarDaConsulta(navegacao, String(params.numero), true)) return;
          setAviso(`Título nº ${tit.numero} excluído.`);
          limpar();
          recarregarTopo();
        },
      },
    ]);
  }

  async function encerrarContinua() {
    const mes = textoCompetencia(tit.competencia);
    const ok = await perguntar('Encerrar conta contínua', `O último mês desta conta passa a ser ${mes}. Os títulos dos meses seguintes que ainda não têm pagamento são apagados, e não entram novos. Encerrar?`, 'Encerrar', 'Voltar');
    if (!ok) return;
    const { data: q, error } = await supabase.rpc('encerrar_recorrencia', { p_id: tit.recorrencia_id, p_ultimo_mes: `${tit.competencia}-01` });
    if (error) return setErro(traduzirErro(error));
    setAviso(`Conta contínua encerrada em ${mes}.${Number(q) ? ` ${q} ${Number(q) === 1 ? 'título futuro apagado' : 'títulos futuros apagados'}.` : ''}`);
    limpar();
    recarregarTopo();
  }

  const abas = (
    <AbasTela
      opcoes={[
        { valor: 'lancar', rotulo: 'Lançar' },
        ...(tipo === 'pagar' && (exige || eDono(fazendaAtiva?.perfil)) ? [{ valor: 'autorizar', rotulo: 'Autorizar' }] : []),
        { valor: 'pagar', rotulo: tx.abaBaixa },
        { valor: 'aprovar', rotulo: 'Aprovar', aviso: esperam },
        { valor: 'consultar', rotulo: 'Consultar' },
      ]}
      valor={[aba]}
      aoMudar={(v) => setAba(v[0] as AbaTitulo)}
    />
  );
  if (aba === 'pagar') {
    return (
      <Tela>
        {abas}
        <PagarTitulos tipo={tipo} />
      </Tela>
    );
  }
  if (aba === 'autorizar') {
    return (
      <Tela>
        {abas}
        <AutorizarTitulos aoMudar={contarAprovar} />
      </Tela>
    );
  }
  if (aba === 'aprovar') {
    return (
      <Tela>
        {abas}
        <AprovarBaixas tipo={tipo} aoMudar={contarAprovar} />
      </Tela>
    );
  }
  if (aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaTitulos tipo={tipo} />
      </Tela>
    );
  }
  if (carregando) {
    return (
      <Tela>
        {abas}
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />
      </Tela>
    );
  }

  return (
    <Tela>
      {abas}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {tipo === 'pagar' && !id && <Botao titulo="Já paguei: despesa à vista (mais rápido)" tipo="secundario" onPress={() => navegacao.navigate('DespesaRapida', {})} />}

      <View style={estilos.linha}>
        <View style={estilos.numero}>
          <Text style={estilos.numeroRotulo}>Título nº</Text>
          <Text style={estilos.numeroValor}>{id ? tit.numero : proximo ?? '…'}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data de emissão *" valor={emissao} aoMudar={setEmissao} erro={erros.emissao} />
        </View>
      </View>

      {id ? (
        <Text style={estilos.link} onPress={limpar}>
          Sair deste título e lançar um novo
        </Text>
      ) : alterarAberto ? (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Alterar o título nº" value={alterarNum} onChangeText={(t) => setAlterarNum(t.replace(/\D/g, ''))} keyboardType="number-pad" erro={alterarErro} />
          </View>
          <View style={{ width: 110, paddingTop: 26 }}>
            <Botao titulo="Abrir" tipo="secundario" onPress={abrirPorNumero} />
          </View>
        </View>
      ) : (
        <Text style={estilos.link} onPress={() => setAlterarAberto(true)}>
          Alterar um título já lançado
        </Text>
      )}

      {!id && !tx.receber && (
        <EntradaDocumento
          titulo="Entrada pelo documento"
          tipo="nota_fiscal"
          rotuloFoto="Foto do boleto ou da conta"
          instrucao="Enquadre o boleto, a conta de luz/água/telefone ou o recibo inteiro, com boa luz."
          dica="A leitura traz fornecedor, valor, vencimento, código de barras, multa e juros. Nada é gravado sem o seu Gravar. Nota de mercadoria é lançada em Compras: o título sai de lá."
          aoLer={(d, arq) => aplicarDocumento(d, arq)}
          aoErro={setErro}
        />
      )}
      {avisoDoc && <Aviso tipo="info" texto={avisoDoc} />}
      {arquivo && (
        <Text style={estilos.link} onPress={async () => !(await abrirFotoDocumento(arquivo)) && setErro('Não foi possível abrir a foto do documento.')}>
          📷 Ver a foto do documento
        </Text>
      )}

      {id && tit.compra_id && <Aviso tipo="info" texto={`Título da compra nº ${numeroCompra((Array.isArray(tit.compra) ? tit.compra[0] : tit.compra)?.numero, tit.fazenda_id)}: fornecedor, valor e classificação se alteram na compra. Aqui mudam o vencimento, o boleto, os encargos, o agendamento e as observações.`} />}
      {id && tit.venda_id && <Aviso tipo="info" texto={`Título da venda nº ${(Array.isArray(tit.venda) ? tit.venda[0] : tit.venda)?.numero ?? ''}: comprador, valor e classificação vêm da venda (para mudar, exclua a venda e lance de novo). Aqui mudam o vencimento, os encargos e as observações.`} />}
      {id && tit.financiamento_id && <Aviso tipo="info" texto="Parcela de financiamento ou empréstimo: valor, juros e variação monetária se ajustam em Financeiro › Financiamentos e Empréstimos › Consultar › toque na parcela. Aqui mudam o boleto, os encargos por atraso, o agendamento e as observações." />}
      {id && daColheita && <Aviso tipo="info" texto={`Título do café (${tit.fech_colheita_id ? 'fechamento do pagamento dos colhedores' : tit.vale_colheita_id ? 'vale da colheita' : tit.cafe_secagem_id ? 'serviço de secagem' : tit.cafe_pilagem_id ? 'serviço de pilagem' : tit.cafe_movimento_id ? 'taxa de armazenagem' : 'serviço de máquina da colheita'}): pessoa, valor e classificação vêm de ${tit.cafe_movimento_id ? 'Agrícola › Armazém de café' : tit.cafe_secagem_id || tit.cafe_pilagem_id ? 'Agrícola › Secagem e pilagem' : 'Agrícola › Colheitas'}. Aqui mudam o vencimento, os encargos, o agendamento e as observações.`} />}
      {id && !tit.compra_id && !tit.venda_id && !tit.financiamento_id && !daColheita && Number(tit.valor_pago) > 0 && <Aviso tipo="info" texto={`Título com ${tx.pagamento} de ${formatarMoeda(Number(tit.valor_pago))}: o valor e a classificação não mudam mais. Aqui mudam o vencimento do saldo, o boleto, os encargos, o agendamento e as observações.`} />}
      {id && tit.previsto && <Aviso tipo="info" texto="Valor previsto da conta contínua. Quando a conta do mês chegar, corrija o valor aqui e salve: o título deixa de ser previsto." />}

      {travado ? (
        <View style={estilos.resumo}>
          <Text style={estilos.resumoTitulo}>{descricao || 'Título'}</Text>
          <Text style={estilos.nota}>
            {[documento ? `Doc. ${documento}` : null, tit.financiamento_id && !tit.fazenda_id ? 'Fazenda da despesa a informar' : nomeUnidade(tit.fazenda_id, fazendas), `Valor ${formatarMoeda(total)}`, Number(tit.valor_pago) > 0 ? `saldo ${formatarMoeda(r2(total - Number(tit.valor_pago)))}` : null].filter(Boolean).join(' · ')}
          </Text>
        </View>
      ) : (
        <>
          <Escolha
            rotulo={tx.receber ? 'De quem é esta receita *' : 'De quem é esta despesa *'}
            opcoes={opcoesUnidade(fazendas)}
            valor={[unidade]}
            aoMudar={(v) => {
              if (v[0] !== unidade) {
                setRateio([]);
                setRateioAuto(false);
              }
              setUnidade(v[0]);
            }}
          />
          <CampoPessoaBusca rotulo={`${tx.pessoa} *`} valorId={pessoaId} aoMudar={setPessoaId} tipoNovo={tx.tipoPessoa} erro={erros.pessoa} />
          <Campo rotulo="Descrição *" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder={tx.receber ? 'Ex.: Arrendamento de pasto, serviço de trator' : 'Ex.: Energia do poço, mão de obra da colheita'} erro={erros.descricao} />
          <Campo rotulo="Nº do documento" value={documento} onChangeText={setDocumento} autoCapitalize="characters" />
        </>
      )}

      {/* ---------- valor e vencimento ---------- */}
      <Secao titulo="Valor e vencimento" />
      {!id && (
        <Escolha
          rotulo="Como é esta conta"
          opcoes={[
            { valor: 'unico', rotulo: 'Uma vez / parcelada' },
            { valor: 'continua', rotulo: 'Contínua (todo mês)' },
          ]}
          valor={modo}
          aoMudar={setModo}
        />
      )}
      {!id && continua && <Text style={estilos.nota}>Conta que se repete todo mês ({tx.receber ? 'arrendamento, aluguel recebido' : 'energia, internet, salário, aluguel'}): entra um título por mês, no mesmo dia, com o valor previsto. Quando a conta do mês chegar, você corrige o valor.</Text>}
      {!travado && <CampoMoeda rotulo={continua && !id ? 'Valor deste mês (e previsto dos próximos) *' : 'Valor (R$) *'} valor={valor} aoMudar={setValor} erro={erros.valor} />}
      {id ? (
        <>
          <CampoData rotulo={Number(tit.valor_pago) > 0 ? 'Vencimento do saldo *' : 'Vencimento *'} valor={primeiro} aoMudar={setPrimeiro} erro={erros.venc} />
          {tit.vencimento_original && tit.vencimento_original !== paraBanco(primeiro) && <Text style={estilos.nota}>Vencimento original: {doBanco(tit.vencimento_original)}</Text>}
        </>
      ) : continua ? (
        <>
          <CampoData rotulo="Primeiro vencimento * (o dia se repete todo mês)" valor={primeiro} aoMudar={setPrimeiro} erro={erros.venc} />
          <CampoData rotulo="Último mês (em branco = sem data para acabar)" valor={fim} aoMudar={setFim} erro={erros.fim} />
        </>
      ) : (
        <>
          <View style={estilos.linha}>
            <View style={{ width: 86 }}>
              <Campo rotulo="Parcelas" value={nParc} onChangeText={(t) => setNParc(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
            </View>
            <CampoQtdeIntermediarias valor={nInterm} aoMudar={setNInterm} />
            {Number(nParc) > 1 && (
              <View style={{ width: 96 }}>
                <Campo rotulo="A cada (dias)" value={intervalo} onChangeText={(t) => setIntervalo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
              </View>
            )}
          </View>
          <CampoData rotulo={Number(nParc) > 1 || interm.length ? '1º vencimento das parcelas *' : 'Vencimento *'} valor={primeiro} aoMudar={setPrimeiro} erro={erros.venc} />
          <ParcelasIntermediarias normais={parcelas} setNormais={setParcelas} interm={interm} setInterm={setInterm} fixo={fixo} setFixo={setFixo} total={total} rotuloTotal="o valor" erro={erros.parcelas} />
        </>
      )}

      {/* ---------- classificação ---------- */}
      {!travado && (
        <>
          <Secao titulo="Classificação" />
          <SeletorLista rotulo={tx.receber ? 'O que é esta receita' : 'O que é esta conta'} valorId={contaId} aoMudar={setContaId} carregar={carregarContas} permitirLimpar dicaBusca={tx.receber ? 'Ex.: arrendamento, leite' : 'Ex.: energia, seguro, financiamento'} vazio="Nenhum tipo cadastrado." />
          <Text style={estilos.subtitulo}>{particular ? 'De qual sócio é' : 'Rateio por centro de custo'}</Text>
          {particular && <Text style={estilos.nota}>Particular dos sócios: não entra no resultado das fazendas; vai ao Patrimônio Líquido{tx.receber ? ' como receita do sócio' : ' como despesa do sócio'}.</Text>}
          {rateioAuto && padrao.origem && <Text style={estilos.nota}>Rateio padrão {padrao.origem === 'tipo' ? 'deste tipo de despesa' : 'geral'} da unidade (Financeiro › Parâmetros). Mude se este for diferente.</Text>}
          {rateio.map((x) => (
            <View key={x.chave} style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <SeletorLista rotulo={particular ? 'Sócio' : 'Centro de custo'} valorId={x.centroId} aoMudar={(v) => mexerRateio((l) => l.map((y) => (y.chave === x.chave ? { ...y, centroId: v } : y)))} carregar={carregarCentros} vazio={particular ? 'Nenhum sócio cadastrado neste Particular. Cadastre em Mais › Fazendas › Consultar › toque no Particular.' : 'Nenhum centro de custo. Cadastre em Financeiro › Centros de custo.'} />
              </View>
              <View style={{ width: 80 }}>
                <Campo rotulo="%" value={x.perc} onChangeText={(t) => mexerRateio((l) => l.map((y) => (y.chave === x.chave ? { ...y, perc: t } : y)))} keyboardType="decimal-pad" />
              </View>
              <Pressable onPress={() => mexerRateio((l) => l.filter((y) => y.chave !== x.chave))} hitSlop={8} style={{ paddingTop: 26 }} accessibilityLabel="Tirar centro">
                <Ionicons name="close-circle" size={24} color={cores.textoSuave} />
              </Pressable>
            </View>
          ))}
          <View style={estilos.linhaEntre}>
            <Text style={estilos.link} onPress={() => mexerRateio((l) => [...l, { chave: chave(), centroId: null, perc: numeroParaCampo(r2(Math.max(0, 100 - somaRateio))) }])}>
              + {particular ? (rateio.length ? 'Dividir com outro sócio' : 'De qual sócio') : 'Centro de custo'}
            </Text>
            {rateio.length > 0 && <Text style={[estilos.soma, Math.abs(somaRateio - 100) > 0.001 && { color: cores.erro }]}>Soma {formatarNumero(somaRateio, 2)}%</Text>}
          </View>
          {erros.rateio && <Text style={estilos.erro}>{erros.rateio}</Text>}
          {!id && tipo === 'pagar' && !particular && !rateioAuto && tipoDesp.chave && padrao.origem === 'tipo' && rateio.length > 0 && rateio.every((x) => x.centroId) &&
            !mesmoRateio(padrao.rateio, rateio.map((x) => ({ centro_custo_id: x.centroId!, percentual: n(x.perc) ?? 0 }))) && (
              <Escolha opcoes={[{ valor: 'sim', rotulo: 'Guardar este rateio como o novo padrão deste tipo de despesa' }]} valor={guardarPadrao} aoMudar={setGuardarPadrao} multiplo />
            )}
        </>
      )}

      {/* ---------- pagamento ---------- */}
      <Secao titulo={`Para ${tx.pagar}`} />
      <SeletorLista rotulo="Conta bancária / caixa prevista" valorId={bancoId} aoMudar={setBancoId} carregar={carregarBancos} permitirLimpar vazio="Nenhuma conta. Cadastre em Financeiro › Bancos e caixa." />
      {!tx.receber && (
        <>
          <Campo rotulo="Linha digitável do boleto" value={linha} onChangeText={(t) => setLinha(t.replace(/[^\d .]/g, ''))} keyboardType="number-pad" erro={erros.linha} placeholder="47 ou 48 números" />
          <Campo rotulo="Pix copia e cola" value={pix} onChangeText={setPix} autoCapitalize="none" autoCorrect={false} />
        </>
      )}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Multa por atraso (%)" value={multa} onChangeText={setMulta} keyboardType="decimal-pad" erro={erros.multa} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Juros (% ao mês)" value={juros} onChangeText={setJuros} keyboardType="decimal-pad" erro={erros.juros} />
        </View>
      </View>
      {!tx.receber && <CampoData rotulo="Agendado no banco para (se já agendou)" valor={agendado} aoMudar={setAgendado} erro={erros.agendado} />}
      <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline style={{ minHeight: 72, paddingTop: 12, textAlignVertical: 'top' }} />

      <Botao titulo={id ? 'Salvar alteração' : continua ? 'Gravar conta contínua' : 'Gravar título'} onPress={salvar} carregando={salvando} />
      {id && tit.recorrencia_id && <Botao titulo={`Encerrar esta conta contínua em ${textoCompetencia(tit.competencia)}`} tipo="secundario" onPress={encerrarContinua} />}
      {id && !tit.compra_id && !tit.venda_id && !daColheita && <Botao titulo="Excluir título" tipo="perigo" onPress={excluir} />}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  linhaEntre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  numero: { minWidth: 110, gap: 6 },
  numeroRotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  numeroValor: { fontSize: 30, fontWeight: '800', color: cores.primariaEscura, minHeight: tam.alturaToque, textAlignVertical: 'center' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  erro: { fontSize: tam.pequeno, color: cores.erro },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  subtitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.texto },
  soma: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  parcNum: { width: 28, paddingTop: 36, fontSize: tam.texto, fontWeight: '800', color: cores.textoSuave },
  resumo: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 4 },
  resumoTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
});
