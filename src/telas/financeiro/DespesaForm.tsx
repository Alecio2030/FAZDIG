import React, { useCallback, useEffect, useRef, useState } from 'react';
import { excluirComEstorno } from '../../lib/excluir';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import Campo from '../../componentes/Campo';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import PagamentoCartao from '../../componentes/PagamentoCartao';
import { aplicarCartaoCompra, vencimentosMensais } from '../../lib/cartaoFornecedor';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import EntradaDocumento from '../../componentes/EntradaDocumento';
import { useSessao } from '../../contexto/SessaoContext';
import { ADM, NOME_ADM, centroDaUnidade, ehParticular, filtrarUnidade, idUnidade, nomeUnidade, opcoesUnidade, valorUnidade } from '../../lib/unidades';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../../lib/datas';
import Interruptor from '../../componentes/Interruptor';
import { formatarMoeda, formatarNumero, formatarQtd, lerNumero, moedaParaCampo, numeroParaCampo, somenteDigitos } from '../../lib/formatos';
import { codigoBarras, type LeituraNota } from '../../lib/notaFiscal';
import { abrirFotoDocumento, fornecedorPeloDocumento } from '../../lib/documentos';
import { listaTiposDespesa, tiposLancamento } from '../../lib/classificacao';
import { perguntar } from '../../lib/perguntar';
import { somarDias } from '../../lib/reproducao';
import { aprenderRateio, linhasDoPadrao, mesmoRateio, rateioPadrao, type ItemRateio } from '../../lib/rateioPadrao';
import EntradaVoz from '../../componentes/EntradaVoz';
import { interpretarVoz, numerar, pegar } from '../../lib/voz';
import { avisoVoz, combina, dataFalada, dividir, parecidos, positivo, resolverPagamento, type VozDespesa } from '../../lib/vozFinanceiro';
import { listarCartoes } from '../../lib/cartaoFornecedor';
import { acharUnidade, unidadesDe } from '../../lib/assistente';
import { eDono } from '../../lib/acessos';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { numeroCompra } from '../../lib/numeroCompra';
import { centrosAtivos } from '../../lib/planoTodo';

type Rateio = { chave: string; centroId: string | null; perc: string };
type Parcela = { chave: string; venc: string; valor: string };

let cont = 0;
const chave = () => `d${Date.now()}_${cont++}`;
const n = (t: string) => lerNumero(t);
const r2 = (x: number) => Math.round(x * 100) / 100;

type Props = {
  /** compra (tipo despesa) a abrir para alterar */
  abrirId?: string | null;
  /** avisa a tela de Compras que a despesa aberta foi fechada (gravada, excluída ou abandonada) */
  /** motivo (V149): 'gravou' ou 'excluiu', para quem abriu pela Consulta saber para onde voltar */
  aoFechar?: (motivo?: 'gravou' | 'excluiu' | 'saiu') => void;
  /** V172: nota com vários produtos vai para Compras › Produtos (estoque item por item); ausente = não há estoque aqui (Administrativo/Particular) */
  paraProdutos?: (d: LeituraNota, arquivo: string | null) => void;
};

/**
 * Compras › Despesa: aquisição SEM estoque (energia, serviço, manutenção, contador, seguro...).
 * Vai direto para a despesa e para o contas a pagar; se já foi paga, sai na hora do caixa ou do banco.
 * Ninguém escolhe conta do plano: escolhe o tipo da despesa, e a conta vem dos bastidores.
 */
export default function DespesaForm({ abrirId, aoFechar, paraProdutos }: Props) {
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva, fazendas, modoAdm } = useSessao();
  const fid = fazendaAtiva?.id;
  // De quem é a despesa: uma fazenda, o Administrativo ou o Particular. O contas a pagar e o pagamento são do Grupo.
  const [unidade, setUnidade] = useState<string>(modoAdm ? ADM : fid ?? ADM);
  // V137: no Particular, cada despesa diz de qual sócio é (os sócios são os centros de custo do Particular)
  const particular = ehParticular(idUnidade(unidade), fazendas);

  const [id, setId] = useState<string | null>(null);
  const [numero, setNumero] = useState<number | null>(null);
  const [proximo, setProximo] = useState<number | null>(null);
  const [data, setData] = useState(hojeBR());
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [tipoDesp, setTipoDesp] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [documento, setDocumento] = useState('');
  const [valor, setValor] = useState('');
  const [rateio, setRateio] = useState<Rateio[]>([]);
  // V174: rateio que veio do padrão guardado (some se a pessoa mexer; troca sozinho com o tipo da despesa)
  const [rateioAuto, setRateioAuto] = useState(false);
  const [padrao, setPadrao] = useState<{ origem: 'tipo' | 'geral' | null; rateio: ItemRateio[] }>({ origem: null, rateio: [] });
  const [guardarPadrao, setGuardarPadrao] = useState<string[]>([]);
  /** a pessoa mexeu no rateio: deixa de ser o padrão */
  const mexerRateio = (f: (l: Rateio[]) => Rateio[]) => {
    setRateioAuto(false);
    setRateio(f);
  };
  const [pagto, setPagto] = useState<string[]>(['pago']);
  const [bancoId, setBancoId] = useState<string | null>(null);
  const [cartaoId, setCartaoId] = useState<string | null>(null); // V273: pago com cartão (fornecedor do cartão)
  const [nParc, setNParc] = useState('1');
  const [primeiro, setPrimeiro] = useState('');
  const [intervalo, setIntervalo] = useState('30');
  const [parcelas, setParcelas] = useState<Parcela[]>([]);
  // V311: já paguei com atraso: vencimento (em `primeiro`), data do pagamento, multa e juros
  const [atraso, setAtraso] = useState(false);
  const [dataPag, setDataPag] = useState('');
  const [multa, setMulta] = useState('');
  const [juros, setJuros] = useState('');
  const [linha, setLinha] = useState('');
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [obs, setObs] = useState('');

  const [sugestao, setSugestao] = useState<string | null>(null);
  const [avisoDoc, setAvisoDoc] = useState<string | null>(null);
  const [alterarAberto, setAlterarAberto] = useState(false);
  const [alterarNum, setAlterarNum] = useState('');
  const [alterarErro, setAlterarErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const pago = pagto[0] === 'pago';
  const noCartao = pagto[0] === 'cartao';
  const comAtraso = pago && atraso;
  const total = n(valor) ?? 0;
  const totalPago = r2(total + (n(multa) ?? 0) + (n(juros) ?? 0));
  const somaRateio = rateio.reduce((s, x) => s + (n(x.perc) ?? 0), 0);
  const somaParcelas = parcelas.reduce((s, x) => s + (n(x.valor) ?? 0), 0);

  const recarregarTopo = useCallback(async () => {
    if (!fid) return;
    const { data: u } = await supabase.from('compras').select('numero').order('numero', { ascending: false }).limit(1);
    setProximo(((u?.[0]?.numero as number) ?? 0) + 1);
  }, [fid]);
  useEffect(() => {
    recarregarTopo();
  }, [recarregarTopo]);

  // ---- parcelas (a pagar): geradas pelo valor, nº, 1º vencimento e intervalo ----
  const manterParcelas = useRef(false); // vencimentos lidos do documento ou da despesa aberta: ficam até a pessoa mexer
  useEffect(() => {
    if (pago || carregando) return;
    if (manterParcelas.current) {
      manterParcelas.current = false;
      return;
    }
    const q = Math.max(1, Math.min(60, Number(nParc) || 1));
    const base = paraBanco(primeiro);
    if (!base || total <= 0) return setParcelas([]);
    const cada = Math.floor((total / q) * 100) / 100;
    const ultima = r2(total - cada * (q - 1));
    // V273: no cartão, uma parcela por fatura (mês a mês)
    const vencs = noCartao ? vencimentosMensais(primeiro, q) : [];
    setParcelas(Array.from({ length: q }, (_, i) => ({ chave: chave(), venc: noCartao ? vencs[i] : doBanco(somarDias(base, i * (Number(intervalo) || 30))), valor: moedaParaCampo(i === q - 1 ? ultima : cada) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nParc, primeiro, intervalo, total, pago, noCartao, carregando]);

  // ---- listas ----
  const carregarCentros = useCallback(async (): Promise<ItemLista[]> => {
    const d = await centrosAtivos('id, codigo, nome, fazenda_id, imobilizado_id');
    return d.filter((c) => centroDaUnidade(c, idUnidade(unidade), particular)).map((c) => ({ id: c.id, titulo: `${c.codigo ?? ''} ${c.nome}`.trim(), detalhe: c.imobilizado_id ? 'Ativo: bem em formação' : null }));
  }, [unidade, particular]);
  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, []);

  // ---- V174: rateio padrão da unidade (do tipo da despesa ou o geral) ----
  useEffect(() => {
    if (id || carregando || particular) return;
    if (rateio.length && !rateioAuto) return;
    let vivo = true;
    rateioPadrao(idUnidade(unidade), tipoDesp).then((r) => {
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
  }, [unidade, tipoDesp, id, carregando, particular]);

  // ---- memória por fornecedor: a última despesa dele sugere o tipo, o centro de custo e o pagamento ----
  const semMemoria = useRef(false); // despesa aberta para alterar: não sugere por cima do que está gravado
  /** "como está a tela": por padrão o que a pessoa já preencheu; depois da foto, o que a leitura trouxe */
  async function escolherFornecedor(pid: string | null, tela?: { tipo: string | null; descricao: string; temRateio: boolean; banco: string | null; pagtoDefinido: boolean }) {
    const t0 = tela ?? { tipo: tipoDesp, descricao, temRateio: rateio.length > 0 && !rateioAuto, banco: bancoId, pagtoDefinido: parcelas.length > 0 };
    setPessoaId(pid);
    setSugestao(null);
    if (!pid || !fid || id || semMemoria.current) return;
    try {
      const { data: ult } = await filtrarUnidade(
        supabase
          .from('compras')
          .select('tipo_despesa, conta_bancaria_id, pago_na_hora, cartao_pessoa_id, itens:compra_itens ( descricao ), rateio:compra_rateios ( centro_custo_id, percentual )'),
        unidade,
      )
        .eq('tipo', 'despesa')
        .eq('pessoa_id', pid)
        .order('created_at', { ascending: false })
        .limit(1);
      const u = ult?.[0] as any;
      if (!u?.tipo_despesa) return;
      const nomeTipo = (await tiposLancamento()).find((t) => t.chave === u.tipo_despesa)?.nome;
      if (!nomeTipo) return;
      const usou: string[] = [];
      if (!t0.tipo) {
        setTipoDesp(u.tipo_despesa);
        usou.push(nomeTipo);
      }
      const descAnt = (u.itens as any[])?.[0]?.descricao as string | undefined;
      if (!t0.descricao.trim() && descAnt && descAnt !== nomeTipo) setDescricao(descAnt);
      if (!t0.temRateio && (u.rateio as any[])?.length) {
        setRateio((u.rateio as any[]).map((x) => ({ chave: chave(), centroId: x.centro_custo_id, perc: numeroParaCampo(x.percentual) })));
        setRateioAuto(false);
        usou.push('centro de custo');
      }
      if (!t0.banco && u.conta_bancaria_id) {
        setBancoId(u.conta_bancaria_id);
        usou.push('conta de pagamento');
      }
      if (!t0.pagtoDefinido) {
        setPagto([u.cartao_pessoa_id ? 'cartao' : u.pago_na_hora ? 'pago' : 'prazo']);
        if (u.cartao_pessoa_id) setCartaoId(u.cartao_pessoa_id);
      }
      if (usou.length) setSugestao(`Sugerido pela última despesa deste fornecedor: ${usou.join(', ')}. Mude o que for diferente.`);
    } catch {
      /* sem sugestão: a tela segue em branco */
    }
  }

  // ---- entrada pela foto do documento (conta de luz, boleto, recibo, nota de serviço) ----
  async function aplicarDocumento(d: LeituraNota, arq: string | null) {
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
      if (jaC?.length) return setErro(`Este documento (mesmo código de barras) já foi lançado na compra nº ${numeroCompra(jaC[0].numero, jaC[0].fazenda_id)}.`);
      if (jaT?.length) return setErro(`Este boleto/documento já está no título nº ${jaT[0].numero} do contas a pagar.`);
    }
    if (d.tipo_documento === 'cte') {
      const seguir = await perguntar('Conhecimento de transporte', 'Frete de mercadoria comprada é lançado em Produtos (ele entra no custo do produto). Lançar aqui só como despesa?', 'Lançar como despesa', 'Voltar');
      if (!seguir) return;
    }
    const itens = d.itens ?? [];
    // V172: nota com produtos não se junta numa linha: cada produto entra no estoque separado
    const comProdutos = d.tipo_documento !== 'conta_consumo' && d.tipo_documento !== 'cte' && itens.length >= 2;
    if (comProdutos && paraProdutos) {
      const irProdutos = await perguntar(
        `Nota com ${itens.length} produtos`,
        `Produtos entram no estoque um a um (quantidade, unidade, valor unitário e desconto de cada item). Lançar em Produtos? Use "Despesa mesmo" só para serviço ou gasto que não vai para o estoque.`,
        'Lançar em Produtos',
        'Despesa mesmo',
      );
      if (irProdutos) return paraProdutos(d, arq);
    } else if (comProdutos) {
      atencao.push(`a nota tem ${itens.length} produtos: se forem para o estoque, lance dentro da fazenda (página de rosto › caixinha da fazenda › Compras › Produtos), um item por produto`);
    }
    const forn = await fornecedorPeloDocumento(d.emitente?.nome, d.emitente?.cnpj_cpf);
    if (forn.aviso) atencao.push(forn.aviso);
    const descr = d.tipo_documento === 'conta_consumo' ? '' : itens.length === 1 ? itens[0].descricao : itens.length > 1 ? `${itens[0].descricao} e outros` : '';
    const dups = (d.duplicatas ?? []).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.vencimento)).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    const somaDup = dups.reduce((t, x) => t + (Number(x.valor) || 0), 0);
    const vTotal = d.valor_total ?? (somaDup > 0 ? r2(somaDup) : itens.reduce((t, x) => t + (x.valor_total ?? 0), 0) || null);
    const hoje = paraBanco(hojeBR())!;

    limpar();
    if (d.data_emissao && d.data_emissao <= hoje) setData(doBanco(d.data_emissao));
    else faltou.push('data');
    setDescricao(descr.slice(0, 120));
    setDocumento([d.numero, d.serie ? `série ${d.serie}` : null].filter(Boolean).join(' '));
    setValor(vTotal ? moedaParaCampo(vTotal) : '');
    if (!vTotal) faltou.push('valor');
    const aVencer = dups.filter((x) => x.vencimento > hoje);
    if (dups.length && aVencer.length) {
      let valores = dups.map((x) => Number(x.valor) || 0);
      if (vTotal && Math.abs(somaDup - vTotal) >= 0.05) {
        const cada = r2(vTotal / dups.length);
        valores = dups.map((_, i) => (i === dups.length - 1 ? r2(vTotal - cada * (dups.length - 1)) : cada));
        if (dups.length > 1) atencao.push('os valores das parcelas não fecharam com o total: as datas foram mantidas e o valor dividido igualmente, confira');
      }
      manterParcelas.current = true;
      setPagto(['prazo']);
      setNParc(String(dups.length));
      setPrimeiro(doBanco(dups[0].vencimento));
      setParcelas(dups.map((x, i) => ({ chave: chave(), venc: doBanco(x.vencimento), valor: moedaParaCampo(valores[i]) })));
      atencao.push(`o documento vence ${doBanco(dups[0].vencimento)}: ficou "A pagar". Se já pagou, marque "Já paguei"`);
    } else {
      atencao.push('sem vencimento futuro no documento: ficou "Já paguei". Se ainda vai pagar, marque "A pagar" e informe o vencimento');
    }
    setLinha(cb ? somenteDigitos(d.codigo_barras ?? '') : '');
    setArquivo(arq);
    // V172: na despesa com vários itens, a relação de cada um fica nas observações
    if (itens.length >= 2 && d.tipo_documento !== 'conta_consumo')
      setObs(
        'Itens da nota:\n' +
          itens
            .map((x) => `• ${x.descricao}${x.quantidade != null ? ` – ${formatarQtd(x.quantidade)} ${x.unidade ?? ''}` : ''}${x.valor_total != null ? ` – ${formatarMoeda(r2(x.valor_total - (x.desconto ?? 0)))}` : ''}`)
            .join('\n'),
      );
    // o fornecedor por último: a memória dele sugere o tipo de despesa e o centro de custo
    await escolherFornecedor(forn.id, { tipo: null, descricao: descr, temRateio: false, banco: null, pagtoDefinido: true });

    const partes = ['Documento lido.'];
    if (d.legivel === false) partes.push('Quase nada pôde ser lido: tire outra foto ou digite.');
    if (faltou.length) partes.push(`Não veio na leitura: ${[...new Set(faltou)].join(', ')}.`);
    if (atencao.length) partes.push(`Atenção: ${atencao.join('; ')}.`);
    partes.push('Confira o tipo da despesa e grave. Nada é gravado sem o seu Gravar.');
    setAvisoDoc(partes.join(' '));
  }

  /** V304 – despesa falada: a IA entende, a tela se preenche e a pessoa confere. Nada é gravado aqui. */
  async function interpretarFala(texto: string, doAssistente?: boolean): Promise<string | null> {
    let pes: any[];
    let cartoes: Awaited<ReturnType<typeof listarCartoes>>;
    let contas: ItemLista[];
    let tipos: ItemLista[];
    try {
      [pes, cartoes, contas, tipos] = await Promise.all([
        consulta<any[]>(supabase.from('pessoas').select('id, nome, nome_fantasia').eq('ativo', true).order('nome')),
        listarCartoes(),
        carregarBancos(),
        listaTiposDespesa(),
      ]);
    } catch (e) {
      return traduzirErro(e);
    }
    pes = parecidos(pes, texto, (x) => `${x.nome} ${x.nome_fantasia ?? ''}`, 40);
    cartoes = cartoes.filter((c) => c.ativo);
    const r = await interpretarVoz<VozDespesa>('despesa', texto, {
      tipos_despesa: numerar(tipos, (t) => t.titulo),
      pessoas: numerar<any>(pes, (x) => x.nome, (x) => (x.nome_fantasia && x.nome_fantasia !== x.nome ? x.nome_fantasia : undefined)),
      cartoes: numerar(cartoes, (c) => c.nome),
      contas: numerar(contas, (c) => c.titulo),
    });
    if ('erro' in r) return r.erro;
    const d = r.dados;
    if (d.entendido === false) return 'Não entendi a despesa. Diga o que foi, o valor, de quem é e como pagou.';

    const conferir: string[] = [];
    const naoAchado: string[] = [...(d.nao_achado ?? [])];
    const quando = dataFalada(d.data, paraBanco(hojeBR())!);
    if (quando.aviso) conferir.push(quando.aviso);
    const forn = pegar<any>(pes, d.fornecedor?.n);
    if (!forn) {
      if (d.fornecedor?.falado) naoAchado.push(`fornecedor: ${d.fornecedor.falado}`);
      conferir.push('escolha de quem é (fornecedor)');
    } else if (!combina(d.fornecedor?.falado, `${forn.nome} ${forn.nome_fantasia ?? ''}`)) conferir.push(`o fornecedor ficou ${forn.nome} (foi falado “${d.fornecedor!.falado}”)`);
    const tipo = pegar(tipos, d.tipo);
    conferir.push(tipo ? `o tipo ficou “${tipo.titulo}”` : 'escolha “O que é” (o tipo da despesa)');
    const v = positivo(d.valor);
    if (!v) conferir.push('informe o valor');
    const pg = resolverPagamento(d.pagamento, quando.data);
    conferir.push(...pg.avisos);
    const conta = pegar(contas, d.pagamento?.conta);
    const cartao = pg.forma === 'cartao' ? pegar(cartoes, d.pagamento?.cartao) ?? (cartoes.length === 1 ? cartoes[0] : null) : null;
    if (pg.forma === 'cartao') conferir.push(cartao ? 'o cartão e o vencimento da fatura' : 'escolha qual cartão');

    // fazenda dita na própria tela: marca em "De quem é esta despesa" (e avisa)
    const emUso = modoAdm ? ADM : fid ?? ADM;
    const dita = doAssistente ? null : acharUnidade(texto, unidadesDe(fazendas));
    const novaUnidade = dita?.certa?.id ?? emUso;
    if (dita?.certa && novaUnidade !== emUso) conferir.push(`a despesa ficou em ${dita.certa.nome}, como foi falado`);
    if (dita && !dita.certa && dita.provaveis.length) conferir.push('de qual fazenda é a despesa');

    const descr = (d.descricao ?? '').trim().slice(0, 120);
    limpar();
    setErro(null);
    setAviso(null);
    if (novaUnidade !== emUso) setUnidade(novaUnidade);
    setData(doBanco(quando.data));
    setTipoDesp(tipo?.id ?? null);
    setDescricao(descr);
    setDocumento((d.documento ?? '').trim());
    setValor(v ? moedaParaCampo(v) : '');
    setPagto([pg.forma === 'avista' ? 'pago' : pg.forma]);
    setNParc(String(pg.parcelas));
    setCartaoId(cartao?.id ?? null);
    setBancoId(pg.forma === 'avista' ? conta?.id ?? null : null);
    if (pg.forma === 'prazo') {
      const partes = dividir(v ?? 0, pg.vencimentos.length);
      manterParcelas.current = true;
      setPrimeiro(doBanco(pg.vencimentos[0]));
      setParcelas(pg.vencimentos.map((x, i) => ({ chave: chave(), venc: doBanco(x), valor: v ? moedaParaCampo(partes[i]) : '' })));
    }
    setObs((d.observacoes ?? '').trim());
    // a memória do fornecedor completa o que não foi falado; noutra fazenda não vale (o centro de custo é de cada uma)
    if (forn && novaUnidade === emUso) await escolherFornecedor(forn.id, { tipo: tipo?.id ?? null, descricao: descr, temRateio: false, banco: conta?.id ?? null, pagtoDefinido: pg.falada });
    else setPessoaId(forn?.id ?? null);
    setAvisoDoc(avisoVoz(texto, 'Gravar despesa', conferir, naoAchado));
    return null;
  }

  // ---- abrir despesa para alterar ----
  async function abrir(cid: string) {
    setErro(null);
    setAviso(null);
    setCarregando(true);
    try {
      const c = await consulta<any>(
        supabase
          .from('compras')
          .select('*, itens:compra_itens ( descricao ), rateio:compra_rateios ( centro_custo_id, percentual ), parcelas:lancamentos ( valor, data_vencimento, parcela, linha_digitavel, baixas ( data, multa, juros, situacao ) )')
          .eq('id', cid)
          .single(),
      );
      if (c.tipo !== 'despesa') {
        setCarregando(false);
        return setErro(`A compra nº ${numeroCompra(c.numero, c.fazenda_id)} é de produtos: toque em "Produtos (estoque)" para alterar.`);
      }
      semMemoria.current = true;
      const tipoNome = (await tiposLancamento()).find((t) => t.chave === c.tipo_despesa)?.nome;
      const desc = (c.itens as any[])?.[0]?.descricao ?? '';
      setId(c.id);
      setUnidade(valorUnidade(c.fazenda_id));
      setNumero(c.numero);
      setData(doBanco(c.data));
      setPessoaId(c.pessoa_id);
      setTipoDesp(c.tipo_despesa);
      setDescricao(desc === tipoNome ? '' : desc);
      setDocumento(c.numero_documento ?? '');
      setValor(moedaParaCampo(c.valor_total));
      setRateio(((c.rateio as any[]) ?? []).map((x) => ({ chave: chave(), centroId: x.centro_custo_id, perc: numeroParaCampo(x.percentual) })));
      setBancoId(c.conta_bancaria_id);
      const ps = ((c.parcelas as any[]) ?? []).sort((a, b) => a.parcela - b.parcela);
      setPagto([c.cartao_pessoa_id ? 'cartao' : c.pago_na_hora ? 'pago' : 'prazo']);
      setCartaoId(c.cartao_pessoa_id ?? null);
      if (!c.pago_na_hora && ps.length) {
        manterParcelas.current = true;
        setNParc(String(ps.length));
        setPrimeiro(doBanco(ps[0].data_vencimento));
        setParcelas(ps.map((x) => ({ chave: chave(), venc: doBanco(x.data_vencimento), valor: moedaParaCampo(x.valor) })));
      } else {
        setNParc('1');
        const b = ((ps[0]?.baixas as any[]) ?? []).find((x) => x.situacao === 'pendente' || x.situacao === 'confirmada');
        const tarde = c.pago_na_hora && !!b && (b.data !== c.data || ps[0].data_vencimento !== c.data || Number(b.multa) + Number(b.juros) > 0);
        setAtraso(tarde);
        setPrimeiro(tarde ? doBanco(ps[0].data_vencimento) : '');
        setDataPag(tarde ? doBanco(b.data) : '');
        setMulta(tarde && Number(b.multa) ? moedaParaCampo(b.multa) : '');
        setJuros(tarde && Number(b.juros) ? moedaParaCampo(b.juros) : '');
        setParcelas([]);
      }
      setLinha(ps[0]?.linha_digitavel ?? '');
      setArquivo(c.arquivo_documento ?? null);
      setObs(c.observacoes ?? '');
      setSugestao(null);
      setAvisoDoc(null);
      setErros({});
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setCarregando(false);
  }
  useEffect(() => {
    if (abrirId) abrir(abrirId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirId]);

  async function abrirPorNumero() {
    setAlterarErro(null);
    const m = /^0*(\d+)$/.exec(alterarNum.trim());
    if (!m || !fid) return setAlterarErro('Digite o número da compra.');
    const { data: c } = await supabase.from('compras').select('id, tipo').eq('numero', Number(m[1])).maybeSingle();
    if (!c) return setAlterarErro(`Não há compra nº ${m[1]}.`);
    if (c.tipo !== 'despesa') return setAlterarErro(`A compra nº ${m[1]} é de ${c.tipo === 'animais' ? 'animais' : 'produtos'}: não se altera aqui.`);
    setAlterarAberto(false);
    setAlterarNum('');
    abrir(c.id);
  }

  function limpar() {
    setUnidade(modoAdm ? ADM : fid ?? ADM);
    semMemoria.current = false;
    manterParcelas.current = false;
    setId(null);
    setNumero(null);
    setData(hojeBR());
    setPessoaId(null);
    setTipoDesp(null);
    setDescricao('');
    setDocumento('');
    setValor('');
    setRateio([]);
    setRateioAuto(false);
    setGuardarPadrao([]);
    setPagto(['pago']);
    setBancoId(null);
    setCartaoId(null);
    setNParc('1');
    setPrimeiro('');
    setAtraso(false);
    setDataPag('');
    setMulta('');
    setJuros('');
    setIntervalo('30');
    setParcelas([]);
    setLinha('');
    setArquivo(null);
    setObs('');
    setSugestao(null);
    setAvisoDoc(null);
    setErros({});
  }
  function sair() {
    limpar();
    aoFechar?.('saiu');
  }

  // ---- salvar ----
  async function salvar() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    if (!data || !dataValida(data)) e.data = 'Informe a data da despesa.';
    if (!pessoaId) e.pessoa = 'Informe o fornecedor (de quem é a despesa).'; // V297
    if (!tipoDesp) e.tipo = 'Escolha o que é esta despesa.';
    if (total <= 0) e.valor = 'Informe o valor.';
    if (particular && !rateio.length) e.rateio = 'Diga de qual sócio é esta despesa (toque em "+ De qual sócio").';
    // V174: na fazenda toda despesa vai a um centro de custo (talhão, lote, Agrícola, Pecuária ou Despesas Operacionais)
    if (!particular && unidade !== ADM && !rateio.length) e.rateio = 'Diga em qual centro de custo vai esta despesa (toque em "+ Talhão, lote ou outro centro de custo"). Se for de vários, divida em %: na primeira vez o rateio fica guardado como padrão.';
    if (rateio.length) {
      if (rateio.some((x) => !x.centroId)) e.rateio = particular ? 'Escolha o sócio de cada linha.' : 'Escolha o centro de custo de cada linha.';
      else if (new Set(rateio.map((x) => x.centroId)).size !== rateio.length) e.rateio = 'Há centro de custo repetido.';
      else if (Math.abs(somaRateio - 100) > 0.001) e.rateio = `A divisão soma ${formatarNumero(somaRateio, 2)}%: precisa fechar 100%.`;
    }
    if (pago) {
      if (!bancoId) e.banco = 'Escolha o caixa ou o banco de onde saiu o dinheiro.';
      if (comAtraso) {
        const doc = dataValida(data) ? paraBanco(data)! : null;
        if (!dataValida(dataPag)) e.dataPag = 'Informe a data em que foi pago.';
        else if (paraBanco(dataPag)! > hojeBanco()) e.dataPag = 'A data do pagamento não pode ser futura.';
        else if (doc && paraBanco(dataPag)! < doc) e.dataPag = `O pagamento (${dataPag}) é antes da data da despesa (${data}). No alto da tela vai a data do documento.`;
        if (!dataValida(primeiro)) e.venc = 'Informe o vencimento.';
        else if (doc && paraBanco(primeiro)! < doc) e.venc = `O vencimento (${primeiro}) é antes da data da despesa (${data}). No alto da tela vai a data do documento, e não a do pagamento.`;
      }
    } else if (noCartao && !cartaoId) e.cartao = 'Escolha qual cartão (ou cadastre o cartão).';
    else if (!dataValida(primeiro)) e.venc = noCartao ? 'Informe o vencimento da fatura.' : Number(nParc) > 1 ? 'Informe o primeiro vencimento.' : 'Informe o vencimento.';
    else if (!e.valor) {
      if (!parcelas.length || parcelas.some((p) => !dataValida(p.venc) || (n(p.valor) ?? 0) <= 0)) e.parcelas = 'Confira o vencimento e o valor de cada parcela.';
      else if (Math.abs(somaParcelas - total) > 0.009) e.parcelas = `As parcelas somam ${formatarMoeda(somaParcelas)} e o valor é ${formatarMoeda(total)}.`;
    }
    const digitos = somenteDigitos(linha);
    const cb = digitos ? codigoBarras(digitos) : null;
    if (digitos && !cb) e.linha = 'Linha digitável incompleta: são 47 números (boleto) ou 48 (conta de consumo).';
    setErros(e);
    const lista = Object.values(e);
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);

    // V299: o aviso de lançamento repetido vem do banco (src/lib/duplicado.ts)
    const p = {
      id,
      fazenda_id: idUnidade(unidade),
      data: paraBanco(data),
      pessoa_id: pessoaId,
      tipo_despesa: tipoDesp,
      descricao,
      numero_documento: documento,
      valor: total,
      pago,
      conta_bancaria_id: noCartao ? null : bancoId,
      ...(comAtraso ? { data_pagamento: paraBanco(dataPag), data_vencimento: paraBanco(primeiro), multa: n(multa) ?? 0, juros: n(juros) ?? 0 } : {}),
      rateio: rateio.map((x) => ({ centro_custo_id: x.centroId, percentual: n(x.perc) })),
      parcelas: pago ? [] : parcelas.map((x) => ({ vencimento: paraBanco(x.venc), valor: n(x.valor) })),
      codigo_barras: cb ?? '',
      linha_digitavel: digitos,
      arquivo_documento: arquivo ?? '',
      observacoes: obs,
    };
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_despesa', { p });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const res = r as { id: string; numero: number; total: number; pago: boolean; baixa: string | null; parcelas: number };
    // V273: no cartão, a conta a pagar vai para o nome do cartão (e sai dele se mudou a forma de pagar)
    const eCartao = noCartao || id ? await aplicarCartaoCompra(res.id, noCartao ? cartaoId : null) : null;
    const destino = res.pago
      ? res.baixa === 'pendente'
        ? 'O pagamento ficou aguardando a aprovação do Produtor, em Contas a pagar.'
        : `Já saiu do caixa/banco escolhido${comAtraso ? `: ${formatarMoeda(totalPago)} em ${dataPag}, com multa e juros` : ''}.`
      : noCartao
        ? `${res.parcelas > 1 ? `${res.parcelas} parcelas lançadas` : 'Lançada'} no contas a pagar do cartão, 1ª fatura ${primeiro}.${eCartao ? ` Atenção: o cartão não foi aplicado (${eCartao}).` : ''}`
        : res.parcelas > 1
          ? `${res.parcelas} parcelas lançadas no contas a pagar.`
          : `Lançada no contas a pagar, vence ${primeiro}.`;
    const aprendeu = particular ? null : await aprenderRateio(idUnidade(unidade), tipoDesp, p.rateio as unknown as ItemRateio[], guardarPadrao.length > 0);
    setAviso(`Despesa gravada na compra nº ${numeroCompra(res.numero, idUnidade(unidade))}: ${formatarMoeda(res.total)}. ${destino}${aprendeu ? ` ${aprendeu}` : ''}`);
    limpar();
    aoFechar?.('gravou');
    recarregarTopo();
  }

  function excluir() {
    Alert.alert('Excluir despesa', `Excluir a compra nº ${numeroCompra(numero, idUnidade(unidade))}? Sai da despesa, do contas a pagar${pago ? ' e o pagamento volta para o caixa/banco' : ''}.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { erro: error } = await excluirComEstorno(() => supabase.rpc('excluir_compra', { p_id: id }), 'compra_id', String(id));
          if (error) return setErro(traduzirErro(error));
          setAviso(`Compra nº ${numeroCompra(numero, idUnidade(unidade))} excluída.`);
          limpar();
          aoFechar?.('excluiu');
          recarregarTopo();
        },
      },
    ]);
  }

  if (carregando) return <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />;

  return (
    <>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      <View style={estilos.linha}>
        <View style={estilos.numero}>
          <Text style={estilos.numeroRotulo}>Compra nº</Text>
          <Text style={estilos.numeroValor}>{proximo == null && !id ? '…' : numeroCompra(id ? numero : proximo, idUnidade(unidade))}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} erro={erros.data} />
        </View>
      </View>

      {id ? (
        <Text style={estilos.link} onPress={sair}>
          Sair desta despesa e lançar uma nova
        </Text>
      ) : alterarAberto ? (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Alterar a compra nº" value={alterarNum} onChangeText={(t) => setAlterarNum(t.replace(/\D/g, ''))} keyboardType="number-pad" erro={alterarErro} />
          </View>
          <View style={{ width: 110, paddingTop: 26 }}>
            <Botao titulo="Abrir" tipo="secundario" onPress={abrirPorNumero} />
          </View>
        </View>
      ) : (
        <Text style={estilos.link} onPress={() => setAlterarAberto(true)}>
          Alterar uma despesa já lançada
        </Text>
      )}

      {!id && (
        <EntradaDocumento
          titulo="Entrada pelo documento"
          tipo="nota_fiscal"
          rotuloFoto="Foto da conta, boleto ou recibo"
          instrucao="Enquadre a conta de luz, o boleto, o recibo ou a nota de serviço inteira, com boa luz."
          dica="A leitura traz fornecedor, valor, data e vencimento, e o sistema sugere o tipo pela última despesa do fornecedor. Nada é gravado sem o seu Gravar."
          aoLer={(d, arq) => aplicarDocumento(d, arq)}
          aoErro={setErro}
        />
      )}
      {!id && eDono(fazendaAtiva?.perfil) && (
        <EntradaVoz
          exemplo="Paguei hoje 350 reais ao João pelo conserto da bomba do poço, no Pix"
          dica="O que foi, o valor, de quem é e como pagou (ou quando vence)"
          recebe={{ tela: 'despesa', unidade: modoAdm ? ADM : fid ?? ADM }}
          aoInterpretar={interpretarFala}
        />
      )}
      {avisoDoc && <Aviso tipo="info" texto={avisoDoc} />}
      {arquivo && (
        <Text style={estilos.link} onPress={async () => !(await abrirFotoDocumento(arquivo)) && setErro('Não foi possível abrir a foto do documento.')}>
          📷 Ver a foto do documento
        </Text>
      )}

      <CampoPessoaBusca rotulo="De quem (fornecedor) *" valorId={pessoaId} aoMudar={(v) => escolherFornecedor(v)} tipoNovo="fornecedor" erro={erros.pessoa} />
      {sugestao && <Text style={estilos.sugestao}>{sugestao}</Text>}
      <SeletorLista rotulo="O que é *" valorId={tipoDesp} aoMudar={setTipoDesp} carregar={listaTiposDespesa} erro={erros.tipo} dicaBusca="Ex.: energia, seguro, manutenção" vazio="Nenhum tipo de despesa cadastrado." />
      <Campo rotulo="Detalhe (opcional)" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder="Ex.: Conta de luz do poço, troca de pneu do trator" />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <CampoMoeda rotulo="Valor (R$) *" valor={valor} aoMudar={setValor} erro={erros.valor} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Nº do documento" value={documento} onChangeText={setDocumento} autoCapitalize="characters" />
        </View>
      </View>

      {/* ---------- para onde vai ---------- */}
      <Secao titulo="Para onde vai" />
      <Escolha
        rotulo="De quem é esta despesa *"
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
      {rateio.length === 0 && !particular && unidade === ADM && <Text style={estilos.nota}>Sem escolher nada, fica como despesa geral do {NOME_ADM}. Para dividir entre centros, adicione o centro de custo.</Text>}
      {rateio.length === 0 && !particular && unidade !== ADM && <Text style={estilos.nota}>Diga em qual centro de custo de {nomeUnidade(idUnidade(unidade), fazendas)} vai esta despesa: um talhão, um lote, o Agrícola, a Pecuária ou as Despesas Operacionais. Se for de vários, divida em %. Na primeira vez o rateio fica guardado como padrão.</Text>}
      {rateioAuto && padrao.origem && <Text style={estilos.nota}>Rateio padrão {padrao.origem === 'tipo' ? 'deste tipo de despesa' : 'geral'} de {unidade === ADM ? NOME_ADM : nomeUnidade(idUnidade(unidade), fazendas)} (Financeiro › Parâmetros). Mude se esta for diferente.</Text>}
      {particular && <Text style={estilos.nota}>Despesa particular: não entra no resultado das fazendas; vai ao Patrimônio Líquido como despesa do sócio. Diga de qual sócio é (ou divida entre eles).</Text>}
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
          + {particular ? (rateio.length ? 'Dividir com outro sócio' : 'De qual sócio') : rateio.length ? 'Dividir com outro centro de custo' : 'Talhão, lote ou outro centro de custo'}
        </Text>
        {rateio.length > 1 && <Text style={[estilos.soma, Math.abs(somaRateio - 100) > 0.001 && { color: cores.erro }]}>Soma {formatarNumero(somaRateio, 2)}%</Text>}
      </View>
      {erros.rateio && <Text style={estilos.erro}>{erros.rateio}</Text>}
      {!particular && !rateioAuto && tipoDesp && padrao.origem === 'tipo' && rateio.length > 0 && rateio.every((x) => x.centroId) &&
        !mesmoRateio(padrao.rateio, rateio.map((x) => ({ centro_custo_id: x.centroId!, percentual: n(x.perc) ?? 0 }))) && (
          <Escolha opcoes={[{ valor: 'sim', rotulo: 'Guardar este rateio como o novo padrão deste tipo de despesa' }]} valor={guardarPadrao} aoMudar={setGuardarPadrao} multiplo />
        )}

      {/* ---------- pagamento ---------- */}
      <Secao titulo="Pagamento" />
      <Escolha
        opcoes={[
          { valor: 'pago', rotulo: 'Já paguei' },
          { valor: 'prazo', rotulo: 'A pagar' },
          { valor: 'cartao', rotulo: 'Cartão de crédito' },
        ]}
        valor={pagto}
        aoMudar={(v) => {
          setPagto(v);
          // o documento lido já trouxe um vencimento que passou: abre os campos do atraso
          if (v[0] === 'pago' && dataValida(primeiro) && paraBanco(primeiro)! < hojeBanco()) setAtraso(true);
        }}
      />
      {pago ? (
        <>
          <SeletorLista rotulo="De onde saiu o dinheiro *" valorId={bancoId} aoMudar={setBancoId} carregar={carregarBancos} erro={erros.banco} vazio="Nenhuma conta. Cadastre em Financeiro › Bancos e caixa." />
          <Interruptor
            rotulo="Paguei com atraso"
            descricao="Para informar o vencimento, a data do pagamento, a multa e os juros."
            valor={atraso}
            aoMudar={setAtraso}
          />
          {atraso ? (
            <>
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <CampoData rotulo="Vencimento *" valor={primeiro} aoMudar={setPrimeiro} erro={erros.venc} />
                </View>
                <View style={{ flex: 1 }}>
                  <CampoData rotulo="Data do pagamento *" valor={dataPag} aoMudar={setDataPag} erro={erros.dataPag} />
                </View>
              </View>
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <CampoMoeda rotulo="Multa" valor={multa} aoMudar={setMulta} />
                </View>
                <View style={{ flex: 1 }}>
                  <CampoMoeda rotulo="Juros" valor={juros} aoMudar={setJuros} />
                </View>
              </View>
              <Text style={estilos.soma}>Total pago {formatarMoeda(totalPago)}</Text>
              <Text style={estilos.nota}>No campo Valor vai o valor original, sem multa e juros. Eles entram em Despesas Financeiras › Juros. A data no alto da tela é a do documento: diz em que mês a despesa entra no resultado.</Text>
            </>
          ) : (
            <Text style={estilos.nota}>Sai do caixa ou do banco na data da despesa. Não fica nada em aberto no contas a pagar.</Text>
          )}
        </>
      ) : (
        <>
          {noCartao ? (
            <PagamentoCartao cartaoId={cartaoId} aoMudarCartao={setCartaoId} dataCompra={data} vencimento={primeiro} aoMudarVencimento={setPrimeiro} parcelas={nParc} aoMudarParcelas={setNParc} erroCartao={erros.cartao} erroVenc={erros.venc} />
          ) : (
          <View style={estilos.linha}>
            <View style={{ width: 86 }}>
              <Campo rotulo="Parcelas" value={nParc} onChangeText={(t) => setNParc(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <CampoData rotulo={Number(nParc) > 1 ? '1º vencimento *' : 'Vencimento *'} valor={primeiro} aoMudar={setPrimeiro} erro={erros.venc} />
            </View>
            {Number(nParc) > 1 && (
              <View style={{ width: 96 }}>
                <Campo rotulo="A cada (dias)" value={intervalo} onChangeText={(t) => setIntervalo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
              </View>
            )}
          </View>
          )}
          {parcelas.length > 1 &&
            parcelas.map((x, k) => (
              <View key={x.chave} style={estilos.linha}>
                <Text style={estilos.parcNum}>{k + 1}ª</Text>
                <View style={{ flex: 1 }}>
                  <CampoData rotulo="Vencimento" valor={x.venc} aoMudar={(t) => setParcelas((l) => l.map((y) => (y.chave === x.chave ? { ...y, venc: t } : y)))} />
                </View>
                <View style={{ flex: 1 }}>
                  <CampoMoeda rotulo="Valor" valor={x.valor} aoMudar={(t) => setParcelas((l) => l.map((y) => (y.chave === x.chave ? { ...y, valor: t } : y)))} />
                </View>
              </View>
            ))}
          {parcelas.length > 1 && <Text style={[estilos.soma, Math.abs(somaParcelas - total) > 0.009 && { color: cores.erro }]}>Parcelas somam {formatarMoeda(somaParcelas)}</Text>}
          {erros.parcelas && <Text style={estilos.erro}>{erros.parcelas}</Text>}
          {!noCartao && (
            <>
              <SeletorLista rotulo="Conta bancária / caixa prevista" valorId={bancoId} aoMudar={setBancoId} carregar={carregarBancos} permitirLimpar vazio="Nenhuma conta. Cadastre em Financeiro › Bancos e caixa." />
              <Campo rotulo="Linha digitável do boleto (opcional)" value={linha} onChangeText={(t) => setLinha(t.replace(/[^\d. ]/g, ''))} keyboardType="number-pad" erro={erros.linha} />
              <Text style={estilos.nota}>Fica em aberto em Financeiro › Contas a pagar. O pagamento (baixa) é dado lá.</Text>
            </>
          )}
        </>
      )}

      <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline style={{ minHeight: 72, paddingTop: 12, textAlignVertical: 'top' }} />

      {!id && (
        <View style={estilos.dicas}>
          <Text style={estilos.nota}>
            Plantio de lavoura permanente (horas máquina, mudas, mão de obra) é Ativo: lance acima em Imobilizado (bem) › Lavouras Permanentes, ou escolha a lavoura no centro de custo.
          </Text>
          <Text style={estilos.nota}>
            Trator, implemento ou benfeitoria não é despesa do mês: é um bem.{' '}
            <Text style={estilos.linkLinha} onPress={() => navegacao.navigate('ImobilizadoForm', {})}>
              Lançar em Imobilizado
            </Text>
          </Text>
          <Text style={estilos.nota}>
            Conta que se repete todo mês (energia, internet, salário) pode entrar sozinha:{' '}
            <Text style={estilos.linkLinha} onPress={() => navegacao.navigate('TituloForm', {})}>
              Contas a pagar › Contínua
            </Text>
          </Text>
        </View>
      )}

      <Botao titulo={id ? 'Salvar despesa' : 'Gravar despesa'} onPress={salvar} carregando={salvando} />
      {id && <Botao titulo="Excluir despesa" tipo="perigo" onPress={excluir} />}
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  linhaEntre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  numero: { minWidth: 110, gap: 6 },
  numeroRotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  numeroValor: { fontSize: 30, fontWeight: '800', color: cores.primariaEscura, minHeight: tam.alturaToque, textAlignVertical: 'center' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  linkLinha: { color: cores.primaria, fontWeight: '700' },
  erro: { fontSize: tam.pequeno, color: cores.erro },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  sugestao: { fontSize: tam.pequeno, color: cores.cafe, fontWeight: '600', lineHeight: 19 },
  soma: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  parcNum: { width: 28, paddingTop: 36, fontSize: tam.texto, fontWeight: '800', color: cores.textoSuave },
  dicas: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 8 },
});
