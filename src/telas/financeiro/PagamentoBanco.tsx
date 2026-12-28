import React, { useCallback, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { useSessao } from '../../contexto/SessaoContext';
import { AVISO_SEM_AUTORIZACAO, buscarAutorizacao, faltaAutorizar, type Autorizacao } from '../../lib/autorizacao';
import { eDono } from '../../lib/acessos';
import { perguntar } from '../../lib/perguntar';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBanco, hojeBR, paraBanco } from '../../lib/datas';
import { BANDEIRAS, nomeCartao, vencimentoFatura, type Cartao } from '../../lib/cartoes';
import { formatarMoeda, moedaParaCampo } from '../../lib/formatos';
import { codigoBarras } from '../../lib/notaFiscal';
import { encargosAtraso, r2, saldoTitulo, textoPrazo, um } from '../../lib/titulos';
import { abrirBanco, bancoDaConta, copiarTexto, plataforma } from '../../lib/bancosApp';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { comSigla } from '../../lib/numeroCompra';
import { irParaOutroTitulo } from '../../lib/outroTitulo';

const digitos = (t: string) => t.replace(/\D/g, '');
/** Pix copia e cola começa com 000201 (padrão EMV do Banco Central). */
const ePixCopiaCola = (t: string) => /^000201/.test(t.trim());

/** Linha digitável com os espaços e pontos de sempre, para conferir de olho. */
function formatarLinha(t: string): string {
  const d = digitos(t);
  if (d.length === 47) return `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} ${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`;
  if (d.length === 48) return `${d.slice(0, 12)} ${d.slice(12, 24)} ${d.slice(24, 36)} ${d.slice(36)}`;
  return t.trim();
}

const FORMAS = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'boleto', rotulo: 'Boleto (normal)' },
  { valor: 'debito', rotulo: 'Débito em conta' },
  { valor: 'dinheiro', rotulo: 'Dinheiro (caixa)' },
  { valor: 'cartao', rotulo: 'Cartão de crédito' },
];
const CARTAO_VAZIO = { nome: '', bandeira: [] as string[], final: '', fech: '', venc: '', conta: null as string | null };

/**
 * V313 – Dinheiro: sai do Caixa (conta do tipo caixa) e vai direto para a baixa.
 * V210 – Formas: Pix, boleto, débito em conta e cartão de crédito (qual cartão).
 * Cartão: o título vai para o vencimento da fatura e é baixado quando a fatura é paga (o dinheiro só sai do banco nesse dia).
 *
 * V183 – Pagar pelo banco.
 * Escolhe a forma (Pix ou boleto) e a conta; o sistema copia o código e abre o aplicativo do banco (no computador, o site).
 * No banco, a pessoa só cola, confere e confirma. Ao voltar, "Já paguei" leva à baixa, que lê o comprovante pela foto.
 */
export default function PagamentoBanco() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'PagamentoBanco'>>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;

  const [aut, setAut] = useState<Autorizacao | null>(null);
  const [t, setT] = useState<any>(null);
  const [forma, setForma] = useState<string[]>([]);
  const [codigo, setCodigo] = useState('');
  const [contas, setContas] = useState<any[]>([]);
  const [bancoId, setBancoId] = useState<string | null>(null);
  const [caixaSel, setCaixaSel] = useState<string[]>([]); // V313: de qual caixa saiu o dinheiro
  const [pj, setPj] = useState<string[]>(['pf']);
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [trabalhando, setTrabalhando] = useState(false);
  // V210: cartão de crédito
  const [cartoes, setCartoes] = useState<Cartao[]>([]);
  const [cartaoSel, setCartaoSel] = useState<string[]>([]);
  const [dataCartao, setDataCartao] = useState(hojeBR());
  const [novoCartao, setNovoCartao] = useState<typeof CARTAO_VAZIO | null>(null);
  // fatura do cartão em que o título está
  const [fatura, setFatura] = useState<any[]>([]);
  const [dataFatura, setDataFatura] = useState(hojeBR());
  const [contaFatura, setContaFatura] = useState<string | null>(null);

  useLayoutEffect(() => {
    navegacao.setOptions({ title: t ? `Pagar título nº ${t.numero}` : 'Pagar pelo banco' });
  }, [navegacao, t]);

  const carregar = useCallback(async () => {
    try {
      const [tit, cs] = await Promise.all([
        consulta<any>(supabase.from('lancamentos').select('*, pessoa:pessoas ( id, nome, pix )').eq('id', params.id).single()),
        consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, agencia, conta, tipo').eq('ativa', true).order('nome')),
      ]);
      setT(tit);
      setAut(await buscarAutorizacao());
      setContas(cs);
      const cxs = cs.filter((c) => c.tipo === 'caixa');
      setCaixaSel((s) => (s.length ? s : cxs.some((c) => c.id === tit.conta_bancaria_id) ? [tit.conta_bancaria_id] : cxs.length === 1 ? [cxs[0].id] : []));
      // cartões (tabela da V210: se o banco ainda não foi atualizado, só fica sem cartões)
      const { data: crt } = await supabase.from('cartoes_credito').select('*').eq('ativo', true).order('nome');
      const lista = (crt as Cartao[] | null) ?? [];
      setCartoes(lista);
      setCartaoSel((s) => (s.length ? s : tit.cartao_id ? [tit.cartao_id] : lista.length === 1 ? [lista[0].id] : []));
      if (tit.cartao_id) {
        const { data: ft } = await supabase
          .from('lancamentos')
          .select('id, numero, descricao, valor, valor_pago, data_emissao, cartao_data, pessoa:pessoas ( nome )')
          .eq('cartao_id', tit.cartao_id)
          .eq('data_vencimento', tit.data_vencimento)
          .eq('tipo', 'pagar')
          .in('situacao', ['aberto', 'parcial'])
          .order('cartao_data');
        setFatura((ft as any[]) ?? []);
        setContaFatura((c) => c ?? lista.find((x) => x.id === tit.cartao_id)?.conta_bancaria_id ?? null);
      } else setFatura([]);
      setBancoId((b) => b ?? tit.conta_bancaria_id ?? null);
      // forma e código: o que o título já tem; senão a chave Pix do fornecedor
      setForma((f) => {
        if (f.length) return f;
        if (tit.forma_pagamento === 'debito' || tit.forma_pagamento === 'cartao' || tit.forma_pagamento === 'dinheiro') return [tit.forma_pagamento];
        if (tit.pix_copia_cola) return ['pix'];
        if (tit.linha_digitavel || tit.codigo_barras) return ['boleto'];
        if (um(tit.pessoa)?.pix) return ['pix'];
        return [];
      });
      setCodigo((c) => c || (tit.pix_copia_cola ?? (tit.linha_digitavel ? formatarLinha(tit.linha_digitavel) : tit.codigo_barras ?? '') ?? ''));
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [params.id]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const carregarContas = useCallback(async (): Promise<ItemLista[]> => {
    // (contas de banco: o caixa não paga boleto, débito nem fatura)
    const s = fid ? await supabase.rpc('saldo_contas', { p_fazenda: fid }) : { data: [] as any[] };
    const saldos = ((s as any).data as any[]) ?? [];
    return contas
      .filter((c) => c.tipo !== 'caixa')
      .map((c) => {
        const sd = saldos.find((x) => x.id === c.id);
        return { id: c.id, titulo: c.nome, detalhe: [c.banco, c.agencia ? `ag. ${c.agencia}` : null, c.conta ? `c/c ${c.conta}` : null, sd ? `saldo ${formatarMoeda(Number(sd.saldo))}` : null].filter(Boolean).join(' · ') };
      });
  }, [contas, fid]);

  if (erro && !t) return <Tela><Aviso tipo="erro" texto={erro} /></Tela>;
  if (!t) return <Tela rolar={false}><ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} /></Tela>;

  const fornecedor = um(t.pessoa);
  const saldo = saldoTitulo(t);
  const enc = encargosAtraso(saldo, t.data_vencimento, hojeBanco(), t.multa_perc, t.juros_mes_perc);
  const aPagar = r2(saldo + enc.multa + enc.juros);
  const conta = contas.find((c) => c.id === bancoId) ?? null;
  const banco = bancoDaConta(conta);
  const caixas = contas.filter((c) => c.tipo === 'caixa');
  const plat = plataforma();
  const pago = t.situacao === 'pago' || t.situacao === 'cancelado';

  const noCartao = !!t.cartao_id && !pago;
  const cartaoDoTitulo = cartoes.find((c) => c.id === t.cartao_id) ?? null;
  const totalFatura = r2(fatura.reduce((s, x) => s + Number(x.valor) - Number(x.valor_pago ?? 0), 0));
  const cartaoEscolhido = cartoes.find((c) => c.id === cartaoSel[0]) ?? null;
  const vencPrevisto = cartaoEscolhido && dataValida(dataCartao) ? vencimentoFatura(cartaoEscolhido, paraBanco(dataCartao)!) : null;

  // V294: na fatura, todos os títulos dela precisam estar autorizados
  const dono = eDono(fazendaAtiva?.perfil);
  const travado = !pago && (noCartao ? fatura.some((x) => faltaAutorizar(aut, x.id, dono)) : faltaAutorizar(aut, t.id, dono));

  const cod = codigo.trim();
  const copiaCola = forma[0] === 'pix' && ePixCopiaCola(cod);
  const chavePix = forma[0] === 'pix' && !!cod && !copiaCola;
  const barras = forma[0] === 'boleto' ? codigoBarras(cod) : null;

  function validar(): string | null {
    if (!forma[0]) return 'Escolha a forma de pagamento.';
    if (!cod) return forma[0] === 'pix' ? 'Informe a chave Pix do fornecedor ou cole o Pix copia e cola.' : 'Cole ou digite a linha digitável (ou o código de barras) do boleto.';
    if (forma[0] === 'boleto' && !barras) return 'A linha digitável do boleto não confere: são 47 números (boleto) ou 48 (conta de consumo). Confira.';
    if (!bancoId) return 'Escolha a conta de onde sai o dinheiro.';
    return null;
  }

  /** Guarda o código no título (e a chave Pix no fornecedor, se ele não tinha) e a conta escolhida como prevista. */
  async function guardar() {
    const upd: Record<string, unknown> = { conta_bancaria_id: bancoId, forma_pagamento: forma[0] ?? null };
    if (forma[0] === 'pix' && copiaCola) upd.pix_copia_cola = cod;
    if (forma[0] === 'boleto' && barras) {
      upd.codigo_barras = barras;
      upd.linha_digitavel = digitos(cod).length >= 47 ? digitos(cod) : t.linha_digitavel ?? null;
    }
    await supabase.from('lancamentos').update(upd).eq('id', t.id); // sem acesso completo, só não guarda
    if (chavePix && fornecedor?.id && !fornecedor.pix) await supabase.from('pessoas').update({ pix: cod }).eq('id', fornecedor.id);
  }

  async function copiarEAbrir() {
    setErro(null);
    setAviso(null);
    const e = validar();
    if (e) return setErro(e);
    setTrabalhando(true);
    await guardar();
    const texto = forma[0] === 'boleto' ? digitos(cod) : cod;
    const copiou = await copiarTexto(texto);
    const abriu = await abrirBanco(banco, { pj: pj[0] === 'pj', nomeLivre: conta?.banco });
    setTrabalhando(false);
    setAberto(true);
    const oQue = forma[0] === 'boleto' ? 'A linha digitável' : copiaCola ? 'O Pix copia e cola' : 'A chave Pix';
    const partes = [copiou ? `${oQue} foi copiada.` : `Não deu para copiar sozinho: copie ${oQue.toLowerCase()} abaixo, segurando o dedo no texto.`];
    if (abriu === 'app') partes.push(plat === 'ios' ? `Toque em "Abrir" na página do app ${banco?.nome}.` : `Abrindo o app ${banco?.nome}.`);
    else if (abriu === 'site') partes.push(`Abrimos o site do ${banco?.nome}: entre no internet banking.`);
    else if (abriu === 'loja') partes.push('Não achamos o app deste banco: escolha-o na loja de aplicativos ou abra o app pelo celular.');
    else partes.push('Abra o app do seu banco.');
    partes.push(
      forma[0] === 'boleto'
        ? 'No banco: Pagar boleto › colar o código › conferir o valor › confirmar.'
        : copiaCola
          ? 'No banco: Pix › Pix copia e cola › colar › conferir › confirmar.'
          : `No banco: Pix › colar a chave › valor ${formatarMoeda(aPagar)} › conferir o nome (${fornecedor?.nome ?? 'fornecedor'}) › confirmar.`,
    );
    partes.push('Depois volte aqui e toque em "Já paguei".');
    setAviso(partes.join(' '));
  }

  /** Débito em conta: o banco já debitou; guarda a forma e a conta e vai para a baixa. */
  async function jaDebitado() {
    setErro(null);
    if (!bancoId) return setErro('Escolha a conta em que foi debitado.');
    setTrabalhando(true);
    await supabase.from('lancamentos').update({ conta_bancaria_id: bancoId, forma_pagamento: 'debito' }).eq('id', t.id);
    setTrabalhando(false);
    navegacao.navigate('TituloBaixa', { id: t.id });
  }

  /** V313 – Dinheiro: guarda a forma e o caixa e vai para a baixa. */
  async function pagoEmDinheiro() {
    setErro(null);
    if (!caixaSel[0]) return setErro('Escolha de qual caixa saiu o dinheiro.');
    setTrabalhando(true);
    const { error } = await supabase.from('lancamentos').update({ conta_bancaria_id: caixaSel[0], forma_pagamento: 'dinheiro' }).eq('id', t.id);
    setTrabalhando(false);
    if (error) return setErro(traduzirErro(error));
    navegacao.navigate('TituloBaixa', { id: t.id });
  }

  async function gravarCartao() {
    if (!novoCartao) return;
    setErro(null);
    const fech = Number(novoCartao.fech);
    const venc = Number(novoCartao.venc);
    if (!novoCartao.nome.trim()) return setErro('Informe o nome do cartão (ex.: Sicoob Agro, Nubank PJ).');
    if (!(fech >= 1 && fech <= 31)) return setErro('Informe o dia do fechamento da fatura (1 a 31).');
    if (!(venc >= 1 && venc <= 31)) return setErro('Informe o dia do vencimento da fatura (1 a 31).');
    setTrabalhando(true);
    const { data, error } = await supabase
      .from('cartoes_credito')
      .insert({
        nome: novoCartao.nome.trim(),
        bandeira: novoCartao.bandeira[0] ?? null,
        final: novoCartao.final.replace(/\D/g, '').slice(-4) || null,
        dia_fechamento: fech,
        dia_vencimento: venc,
        conta_bancaria_id: novoCartao.conta,
      })
      .select('*')
      .single();
    setTrabalhando(false);
    if (error) return setErro(/cartoes_credito/.test(error.message) ? 'O banco ainda não tem os cartões: rode o arquivo V210-banco.sql no Supabase.' : traduzirErro(error));
    setCartoes((l) => [...l, data as Cartao].sort((a, b) => a.nome.localeCompare(b.nome)));
    setCartaoSel([(data as Cartao).id]);
    setNovoCartao(null);
    setAviso('Cartão cadastrado.');
  }

  async function passarNoCartao() {
    setErro(null);
    setAviso(null);
    if (!cartaoSel[0]) return setErro('Escolha o cartão.');
    if (!dataValida(dataCartao)) return setErro('Informe a data em que passou no cartão.');
    if (!(await perguntar('Passar no cartão: está certo?', `${comSigla(t.descricao, { id: t.fazenda_id }) ?? 'Título'} · nº ${t.numero}\nValor: ${formatarMoeda(aPagar)}\nData: ${dataCartao}`, 'Está certo', 'Corrigir'))) return;
    setTrabalhando(true);
    const { data, error } = await supabase.rpc('titulo_no_cartao', { p: { lancamento_id: t.id, cartao_id: cartaoSel[0], data: paraBanco(dataCartao) } });
    setTrabalhando(false);
    if (error) return setErro(traduzirErro(error));
    setAviso(`Título passado no cartão: foi para a fatura que vence em ${doBanco((data as any)?.vencimento)}. A baixa é dada quando a fatura for paga.`);
    carregar();
  }

  async function tirarDoCartao() {
    setErro(null);
    setTrabalhando(true);
    const { error } = await supabase.rpc('tirar_do_cartao', { p_id: t.id });
    setTrabalhando(false);
    if (error) return setErro(traduzirErro(error));
    setForma([]);
    setAviso('Título tirado do cartão: voltou ao vencimento original.');
    carregar();
  }

  async function pagarFatura() {
    setErro(null);
    setAviso(null);
    if (!contaFatura) return setErro('Escolha a conta de onde saiu o dinheiro da fatura.');
    if (!dataValida(dataFatura) || paraBanco(dataFatura)! > hojeBanco()) return setErro('Informe a data do pagamento da fatura (não pode ser futura).');
    if (!(await perguntar('O pagamento da fatura está certo?', `Fatura que vence em ${doBanco(t.data_vencimento)}\nTotal: ${formatarMoeda(totalFatura)}\nPago em ${dataFatura}`, 'Está certo', 'Corrigir'))) return;
    setTrabalhando(true);
    const { data, error } = await supabase.rpc('pagar_fatura_cartao', { p: { cartao_id: t.cartao_id, vencimento: t.data_vencimento, conta_bancaria_id: contaFatura, data: paraBanco(dataFatura) } });
    setTrabalhando(false);
    if (error) return setErro(traduzirErro(error));
    setAviso(`Fatura paga: ${(data as any)?.titulos} ${(data as any)?.titulos === 1 ? 'título baixado' : 'títulos baixados'}, ${formatarMoeda(Number((data as any)?.total ?? 0))}.`);
    carregar();
  }

  async function copiarValor() {
    const ok = await copiarTexto(moedaParaCampo(aPagar));
    setAviso(ok ? `Valor ${formatarMoeda(aPagar)} copiado.` : `Valor: ${formatarMoeda(aPagar)}`);
  }

  return (
    <Tela>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="info" texto={aviso} />}

      <View style={estilos.cartao}>
        <Text style={estilos.titulo}>Nº {t.numero} · {comSigla(t.descricao, { id: t.fazenda_id }) ?? 'Título'}</Text>
        {fornecedor?.nome && <Text style={estilos.linhaInfo}>{fornecedor.nome}</Text>}
        <Text style={estilos.linhaInfo}>
          Vencimento {doBanco(t.data_vencimento)} · {textoPrazo(t)}
        </Text>
        <View style={estilos.valorLinha}>
          <View style={{ flex: 1 }}>
            <Text style={estilos.rotulo}>{enc.dias > 0 && (enc.multa || enc.juros) ? 'A pagar (com multa e juros do título)' : 'A pagar'}</Text>
            <Text style={estilos.valor}>{formatarMoeda(aPagar)}</Text>
            {enc.dias > 0 && (enc.multa > 0 || enc.juros > 0) && (
              <Text style={estilos.nota}>
                Saldo {formatarMoeda(saldo)} + multa {formatarMoeda(enc.multa)} + juros {formatarMoeda(enc.juros)} ({enc.dias} dias). O boleto pode calcular diferente: vale o que o banco mostrar.
              </Text>
            )}
          </View>
          <Botao titulo="Copiar valor" tipo="secundario" onPress={copiarValor} />
        </View>
      </View>

      {pago ? (
        <>
          <Aviso tipo="sucesso" texto="Este título já está quitado." />
          <Botao titulo="Pagar outro título" onPress={() => irParaOutroTitulo(navegacao, 'pagar')} />
        </>
      ) : travado ? (
        <Aviso tipo="info" texto={noCartao ? `Há títulos desta fatura sem autorização: nº ${fatura.filter((x) => faltaAutorizar(aut, x.id, dono)).map((x) => x.numero).join(', ')}. O Produtor autoriza em Contas a pagar › Autorizar.` : AVISO_SEM_AUTORIZACAO} />
      ) : noCartao ? (
        <>
          <Secao titulo="Fatura do cartão" />
          <View style={estilos.cartao}>
            <Text style={estilos.titulo}>💳 {nomeCartao(cartaoDoTitulo) || 'Cartão de crédito'}</Text>
            <Text style={estilos.linhaInfo}>
              Fatura que vence em {doBanco(t.data_vencimento)}
              {t.cartao_data ? ` · passado no cartão em ${doBanco(t.cartao_data)}` : ''}
              {t.vencimento_original ? ` · vencimento original ${doBanco(t.vencimento_original)}` : ''}
            </Text>
            {fatura.map((x) => (
              <View key={x.id} style={estilos.faturaLinha}>
                <Text style={[estilos.linhaInfo, { flex: 1 }]}>
                  Nº {x.numero} · {comSigla(x.descricao, { id: x.fazenda_id }) ?? 'Título'}
                  {um(x.pessoa)?.nome ? ` · ${um(x.pessoa).nome}` : ''}
                </Text>
                <Text style={estilos.linhaInfo}>{formatarMoeda(r2(Number(x.valor) - Number(x.valor_pago ?? 0)))}</Text>
              </View>
            ))}
            <View style={estilos.valorLinha}>
              <View style={{ flex: 1 }}>
                <Text style={estilos.rotulo}>Total desta fatura no sistema</Text>
                <Text style={estilos.valor}>{formatarMoeda(totalFatura)}</Text>
              </View>
            </View>
            <Text style={estilos.nota}>A fatura do banco pode ter outras compras que não passaram pelo sistema: lance-as no contas a pagar e passe no cartão, ou pague a diferença como despesa.</Text>
          </View>
          <CampoData rotulo="Data do pagamento da fatura" valor={dataFatura} aoMudar={setDataFatura} />
          <SeletorLista rotulo="Saiu de qual conta *" valorId={contaFatura} aoMudar={setContaFatura} carregar={carregarContas} vazio="Nenhuma conta bancária. Cadastre em Financeiro › Bancos e caixa." />
          <Botao titulo={`Paguei a fatura: dar a baixa (${formatarMoeda(totalFatura)})`} onPress={pagarFatura} carregando={trabalhando} />
          <Text style={estilos.nota}>Dá a baixa de todos os títulos desta fatura, pela conta escolhida. A despesa de cada um continua no centro de custo dele.</Text>
          {t.situacao === 'aberto' && (
            <Text style={estilos.link} onPress={tirarDoCartao}>
              Tirar este título do cartão (volta ao vencimento original)
            </Text>
          )}
          <Botao titulo="Pagar outro título" tipo="secundario" onPress={() => irParaOutroTitulo(navegacao, 'pagar')} />
        </>
      ) : (
        <>
          <Secao titulo="1. Forma e conta" />
          <Escolha
            rotulo="Forma de pagamento"
            opcoes={t.situacao === 'aberto' ? FORMAS : FORMAS.filter((f) => f.valor !== 'cartao')}
            valor={forma}
            aoMudar={(v) => {
              if (!v.length) return;
              setForma(v);
              if (v[0] === 'pix' || v[0] === 'boleto') setCodigo(v[0] === 'pix' ? t.pix_copia_cola ?? fornecedor?.pix ?? '' : t.linha_digitavel ? formatarLinha(t.linha_digitavel) : t.codigo_barras ?? '');
              setAberto(false);
            }}
          />
          {forma[0] === 'debito' && (
            <>
              <SeletorLista rotulo="Debitado em qual conta *" valorId={bancoId} aoMudar={setBancoId} carregar={carregarContas} vazio="Nenhuma conta bancária. Cadastre em Financeiro › Bancos e caixa." />
              <Text style={estilos.nota}>Débito automático ou débito autorizado: o banco tira o valor da conta no vencimento. Quando o débito aparecer no extrato, dê a baixa (com o print do extrato, se quiser).</Text>
              <Botao titulo="Já foi debitado: lançar a baixa" onPress={jaDebitado} carregando={trabalhando} />
            </>
          )}
          {forma[0] === 'dinheiro' &&
            (caixas.length === 0 ? (
              <Aviso tipo="info" texto="Nenhum caixa cadastrado. Cadastre em Financeiro › Bancos e caixa, com o tipo Caixa (dinheiro)." />
            ) : (
              <>
                <Escolha rotulo="De qual caixa saiu *" opcoes={caixas.map((c) => ({ valor: c.id, rotulo: c.nome }))} valor={caixaSel} aoMudar={(v) => v.length && setCaixaSel(v)} />
                <Text style={estilos.nota}>Na tela seguinte, confira a data e o valor (com multa e juros, se houver) e toque em Pago. O valor sai do saldo do caixa.</Text>
                <Botao titulo="Pago em dinheiro: lançar a baixa" onPress={pagoEmDinheiro} carregando={trabalhando} />
              </>
            ))}
          {forma[0] === 'cartao' && (
            <>
              {cartoes.length > 0 && (
                <Escolha rotulo="Qual cartão *" opcoes={cartoes.map((c) => ({ valor: c.id, rotulo: nomeCartao(c) }))} valor={cartaoSel} aoMudar={(v) => v.length && setCartaoSel(v)} />
              )}
              {novoCartao ? (
                <View style={estilos.codigo}>
                  <Text style={estilos.titulo}>Novo cartão</Text>
                  <Campo rotulo="Nome do cartão *" value={novoCartao.nome} onChangeText={(x) => setNovoCartao({ ...novoCartao, nome: x })} placeholder="Ex.: Sicoob Agro, BB Ourocard" />
                  <Escolha rotulo="Bandeira" opcoes={BANDEIRAS} valor={novoCartao.bandeira} aoMudar={(v) => setNovoCartao({ ...novoCartao, bandeira: v })} />
                  <View style={estilos.linhaCampos}>
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="Final (4 números)" value={novoCartao.final} onChangeText={(x) => setNovoCartao({ ...novoCartao, final: x })} keyboardType="number-pad" maxLength={4} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="Dia que fecha *" value={novoCartao.fech} onChangeText={(x) => setNovoCartao({ ...novoCartao, fech: x })} keyboardType="number-pad" maxLength={2} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="Dia que vence *" value={novoCartao.venc} onChangeText={(x) => setNovoCartao({ ...novoCartao, venc: x })} keyboardType="number-pad" maxLength={2} />
                    </View>
                  </View>
                  <SeletorLista rotulo="Conta que paga a fatura" valorId={novoCartao.conta} aoMudar={(id) => setNovoCartao({ ...novoCartao, conta: id })} carregar={carregarContas} vazio="Nenhuma conta bancária." />
                  <Text style={estilos.nota}>Só os 4 últimos números: o número inteiro do cartão nunca é guardado.</Text>
                  <Botao titulo="Gravar o cartão" onPress={gravarCartao} carregando={trabalhando} />
                  <Botao titulo="Cancelar" tipo="texto" onPress={() => setNovoCartao(null)} />
                </View>
              ) : (
                <Text style={estilos.link} onPress={() => setNovoCartao({ ...CARTAO_VAZIO })}>
                  + Cadastrar {cartoes.length ? 'outro' : 'o'} cartão
                </Text>
              )}
              {cartaoEscolhido && !novoCartao && (
                <>
                  <CampoData rotulo="Passou no cartão em" valor={dataCartao} aoMudar={setDataCartao} />
                  {vencPrevisto && (
                    <Text style={estilos.nota}>
                      Fecha dia {cartaoEscolhido.dia_fechamento}, vence dia {cartaoEscolhido.dia_vencimento}: vai para a fatura que vence em <Text style={{ fontWeight: '700' }}>{doBanco(vencPrevisto)}</Text>. O título sai do vencimento de hoje e a baixa é dada quando pagar a fatura.
                    </Text>
                  )}
                  <Botao titulo="Passar no cartão" onPress={passarNoCartao} carregando={trabalhando} />
                </>
              )}
            </>
          )}
          {(forma[0] === 'pix' || forma[0] === 'boleto' || !forma[0]) && (
            <>
          {forma[0] === 'pix' && (
            <Campo
              rotulo="Chave Pix do fornecedor ou Pix copia e cola"
              value={codigo}
              onChangeText={(x) => setCodigo(x)}
              autoCapitalize="none"
              autoCorrect={false}
              multiline={codigo.length > 60}
              ajuda={
                copiaCola
                  ? 'Pix copia e cola: o valor e o recebedor já vêm no código.'
                  : cod
                    ? fornecedor?.pix && cod === fornecedor.pix
                      ? 'Chave Pix do cadastro do fornecedor.'
                      : 'Chave Pix (CPF/CNPJ, celular, e-mail ou aleatória). Se o fornecedor não tiver, fica gravada no cadastro dele.'
                    : 'Cole o Pix copia e cola da cobrança ou digite a chave Pix.'
              }
            />
          )}
          {forma[0] === 'boleto' && (
            <Campo
              rotulo="Linha digitável ou código de barras"
              value={codigo}
              onChangeText={(x) => setCodigo(x)}
              keyboardType="number-pad"
              autoCorrect={false}
              multiline
              ajuda={cod ? (barras ? 'Código conferido.' : 'Faltam números ou há erro de digitação: confira.') : 'Cole a linha digitável do boleto (ou digite os números).'}
            />
          )}

          <SeletorLista rotulo="Conta de onde sai o dinheiro *" valorId={bancoId} aoMudar={(id) => { setBancoId(id); setAberto(false); }} carregar={carregarContas} vazio="Nenhuma conta bancária. Cadastre em Financeiro › Bancos e caixa." />
          {conta && !banco && <Text style={estilos.nota}>Não reconhecemos o banco desta conta ("{conta.banco || conta.nome}"): o código é copiado e você abre o app do banco.</Text>}
          {banco && (banco.androidPJ || banco.chave === 'bradesco' || banco.chave === 'santander') && plat === 'android' && (
            <Escolha
              rotulo={`App do ${banco.nome}`}
              opcoes={[
                { valor: 'pf', rotulo: 'Conta pessoa física' },
                { valor: 'pj', rotulo: 'Conta empresa' },
              ]}
              valor={pj}
              aoMudar={(v) => v.length && setPj(v)}
            />
          )}

          <Secao titulo="2. Pagar no banco" />
          <Botao
            titulo={banco ? (plat === 'pc' ? `Copiar e abrir o site do ${banco.nome}` : `Copiar e abrir o app ${banco.nome}`) : 'Copiar o código'}
            onPress={copiarEAbrir}
            carregando={trabalhando}
          />
          {aberto && cod && (
            <View style={estilos.codigo}>
              <Text style={estilos.rotulo}>{forma[0] === 'boleto' ? 'Linha digitável' : copiaCola ? 'Pix copia e cola' : 'Chave Pix'}</Text>
              <Text style={estilos.codigoTexto} selectable>
                {forma[0] === 'boleto' ? formatarLinha(cod) : cod}
              </Text>
            </View>
          )}
          <Text style={estilos.nota}>
            O sistema não entra no seu banco: ele copia o código e abre o app. Lá você cola, confere o valor e o recebedor e confirma com a sua senha ou digital. É a mesma segurança de sempre.
          </Text>

          <Secao titulo="3. Dar a baixa" />
          <Botao titulo="Já paguei: lançar a baixa com o comprovante" tipo={aberto ? 'primario' : 'secundario'} onPress={() => navegacao.navigate('TituloBaixa', { id: t.id })} />
          <Text style={estilos.nota}>Na baixa, tire a foto ou o print do comprovante: o sistema lê a data, o valor, os juros e a autenticação. A conta escolhida aqui já vem marcada.</Text>
            </>
          )}
        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 14, gap: 6 },
  titulo: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.texto },
  linhaInfo: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  valorLinha: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  rotulo: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  valor: { fontSize: tam.subtitulo + 4, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  codigo: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 4 },
  faturaLinha: { flexDirection: 'row', gap: 8, paddingVertical: 3, borderBottomWidth: 1, borderBottomColor: cores.borda },
  linhaCampos: { flexDirection: 'row', gap: 8 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  codigoTexto: { fontSize: tam.texto, color: cores.texto, fontFamily: 'monospace' },
});
