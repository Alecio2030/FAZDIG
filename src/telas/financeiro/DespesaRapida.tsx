import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import EntradaDocumento from '../../componentes/EntradaDocumento';
import Escolha from '../../componentes/Escolha';
import PagamentoCartao from '../../componentes/PagamentoCartao';
import RateioCentros, { rateioDoBanco, rateioInicial, validarRateio, type LinhaRateio } from '../../componentes/RateioCentros';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { useSessao } from '../../contexto/SessaoContext';
import { aplicarCartaoCompra } from '../../lib/cartaoFornecedor';
import { listaTiposDespesa } from '../../lib/classificacao';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../../lib/datas';
import { abrirFotoDocumento, fornecedorPeloDocumento } from '../../lib/documentos';
import { formatarMoeda, lerNumero, moedaParaCampo, somenteDigitos } from '../../lib/formatos';
import { codigoBarras, type LeituraNota } from '../../lib/notaFiscal';
import { numeroCompra } from '../../lib/numeroCompra';
import { perguntar } from '../../lib/perguntar';
import { centrosAtivos } from '../../lib/planoTodo';
import { aprenderRateio, rateioPadrao } from '../../lib/rateioPadrao';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { centroDaUnidade, ehParticular, nomeUnidade, opcoesUnidade } from '../../lib/unidades';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const n = (t: string) => lerNumero(t) ?? 0;
const r2 = (x: number) => Math.round(x * 100) / 100;
type Forma = 'dinheiro' | 'banco' | 'cartao';

/**
 * V320 · Contas a pagar › Pagar despesa à vista: compra ou serviço SEM estoque pago na hora, numa tela só.
 * Grava pelo mesmo caminho de Compras › Despesa (salvar_despesa): despesa, título e baixa de uma vez.
 * Obrigatórios: fazenda, a quem, o que é, centro de custo, principal e com que pagou. A foto é opcional.
 */
export default function DespesaRapida() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'DespesaRapida'>>();
  const { fazendaAtiva, fazendas, modoAdm } = useSessao();
  // sempre de uma fazenda (ou do Particular): despesa sem fazenda não existe aqui
  const opcoes = opcoesUnidade(fazendas, false);
  const inicial = [params?.unidade, modoAdm ? null : fazendaAtiva?.id].find((x) => !!x && opcoes.some((o) => o.valor === x)) ?? null;
  const [faz, setFaz] = useState<string | null>(inicial);
  const particular = ehParticular(faz, fazendas);

  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [tipo, setTipo] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [documento, setDocumento] = useState('');
  const [rateio, setRateio] = useState<LinhaRateio[]>(rateioInicial());
  const mexeuRateio = useRef(false);
  const [data, setData] = useState(hojeBR());
  const [dataDoc, setDataDoc] = useState('');
  const [principal, setPrincipal] = useState('');
  const [juros, setJuros] = useState('');
  const [multa, setMulta] = useState('');
  const [forma, setForma] = useState<Forma | null>(null);
  const [contaId, setContaId] = useState<string | null>(null);
  const [cartaoId, setCartaoId] = useState<string | null>(null);
  const [fatura, setFatura] = useState('');
  const [linha, setLinha] = useState('');
  const [arquivo, setArquivo] = useState<string | null>(null);

  const [contas, setContas] = useState<any[]>([]);
  const [avisoDoc, setAvisoDoc] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const vPrincipal = n(principal);
  const encargos = forma === 'cartao' ? 0 : r2(n(juros) + n(multa));
  const total = r2(vPrincipal + encargos);

  const lerContas = useCallback(async () => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, tipo').eq('ativa', true).order('nome'));
    setContas(d);
    return d;
  }, []);
  useEffect(() => {
    lerContas().catch((e) => setErro(traduzirErro(e)));
  }, [lerContas]);
  const daForma = (d: any[], f: Forma | null) => d.filter((c) => (c.tipo === 'caixa') === (f === 'dinheiro'));
  const carregarContas = async (): Promise<ItemLista[]> => daForma(await lerContas(), forma).map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));

  function mudarForma(f: Forma) {
    setForma(f);
    // um caixa só (ou um banco só): já vem escolhido
    const l = daForma(contas, f);
    if (f !== 'cartao' && !l.some((c) => c.id === contaId)) setContaId(l.length === 1 ? l[0].id : null);
  }

  const carregarCentros = useCallback(async (): Promise<ItemLista[]> => {
    if (!faz) return [];
    const d = await centrosAtivos('id, codigo, nome, fazenda_id, imobilizado_id');
    return d.filter((c) => centroDaUnidade(c, faz)).map((c) => ({ id: c.id, titulo: `${c.codigo ?? ''} ${c.nome}`.trim(), detalhe: c.imobilizado_id ? 'Ativo: bem em formação' : null }));
  }, [faz]);

  // centro de custo: vem do padrão da fazenda para este tipo de despesa, enquanto a pessoa não mexer
  useEffect(() => {
    if (!faz || particular || mexeuRateio.current) return;
    let vivo = true;
    rateioPadrao(faz, tipo).then((r) => {
      if (vivo && !mexeuRateio.current) setRateio(r.rateio.length ? rateioDoBanco(r.rateio) : rateioInicial());
    });
    return () => {
      vivo = false;
    };
  }, [faz, tipo, particular]);

  function mudarFazenda(v: string) {
    if (v === faz) return;
    setFaz(v);
    mexeuRateio.current = false; // o centro de custo é de cada fazenda
    setRateio(rateioInicial());
  }

  /** A última despesa do fornecedor completa o que ainda está em branco. */
  async function escolherPessoa(pid: string | null, tipoAtual = tipo) {
    setPessoaId(pid);
    if (!pid || !faz || tipoAtual) return;
    const { data: u } = await supabase.from('compras').select('tipo_despesa').eq('tipo', 'despesa').eq('fazenda_id', faz).eq('pessoa_id', pid).order('created_at', { ascending: false }).limit(1);
    const t = (u?.[0] as any)?.tipo_despesa as string | undefined;
    if (t && (await listaTiposDespesa()).some((x) => x.id === t)) setTipo((x) => x ?? t);
  }

  /** Foto do documento: preenche para conferir; nada é gravado aqui. */
  async function aplicarDocumento(d: LeituraNota, arq: string | null) {
    setErro(null);
    setAviso(null);
    const hoje = hojeBanco();
    const falta: string[] = [];
    const atencao: string[] = [];
    const cb = codigoBarras(d.codigo_barras);
    if (cb) {
      const [{ data: jaC }, { data: jaT }] = await Promise.all([
        supabase.from('compras').select('numero, fazenda_id').eq('codigo_barras', cb).limit(1),
        supabase.from('lancamentos').select('numero').eq('codigo_barras', cb).limit(1),
      ]);
      if (jaC?.length) return setErro(`Este documento já foi lançado na compra nº ${numeroCompra(jaC[0].numero, jaC[0].fazenda_id)}. Se ainda não foi pago, pague pelo título, na aba Pagar.`);
      if (jaT?.length) return setErro(`Este documento já está no título nº ${jaT[0].numero}. Pague por ele, na aba Pagar.`);
    }
    const itens = d.itens ?? [];
    const dups = (d.duplicatas ?? []).filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.vencimento));
    const valor = d.valor_total ?? (r2(dups.reduce((t, x) => t + (Number(x.valor) || 0), 0)) || r2(itens.reduce((t, x) => t + (x.valor_total ?? 0), 0)) || null);
    const forn = await fornecedorPeloDocumento(d.emitente?.nome, d.emitente?.cnpj_cpf);
    if (forn.aviso) atencao.push(forn.aviso);
    setArquivo(arq);
    setPrincipal(valor ? moedaParaCampo(valor) : '');
    if (!valor) falta.push('o valor');
    if (!forn.id) falta.push('a quem foi pago');
    setDataDoc(d.data_emissao && d.data_emissao <= hoje ? doBanco(d.data_emissao) : '');
    setDocumento([d.numero, d.serie ? `série ${d.serie}` : null].filter(Boolean).join(' '));
    setDescricao(d.tipo_documento === 'conta_consumo' || !itens.length ? '' : `${itens[0].descricao}${itens.length > 1 ? ' e outros' : ''}`.slice(0, 120));
    setLinha(cb ? somenteDigitos(d.codigo_barras ?? '') : '');
    if (itens.length >= 2 && d.tipo_documento !== 'conta_consumo') atencao.push(`a nota tem ${itens.length} produtos: o que vai para o estoque se lança em Compras › Produtos`);
    if (dups.length > 1) atencao.push(`o documento tem ${dups.length} parcelas: esta tela é só para o que foi pago de uma vez`);
    if (dups.length === 1 && dups[0].vencimento < hoje) atencao.push(`venceu em ${doBanco(dups[0].vencimento)}: se pagou juros ou multa, informe`);
    await escolherPessoa(forn.id);
    setAvisoDoc(['Documento lido.', falta.length ? `Falta informar ${falta.join(' e ')}.` : null, atencao.length ? `Atenção: ${atencao.join('; ')}.` : null, 'Confira tudo antes de gravar.'].filter(Boolean).join(' '));
  }

  function limpar() {
    // a fazenda, a data e com que pagou ficam: normalmente se lançam várias seguidas
    setPessoaId(null);
    setTipo(null);
    setDescricao('');
    setDocumento('');
    mexeuRateio.current = false;
    setRateio(rateioInicial());
    setDataDoc('');
    setPrincipal('');
    setJuros('');
    setMulta('');
    setLinha('');
    setArquivo(null);
    setAvisoDoc(null);
    setErros({});
  }

  async function gravar() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    const hoje = hojeBanco();
    const pg = dataValida(data) ? paraBanco(data)! : null;
    const doc = dataDoc.trim() ? (dataValida(dataDoc) ? paraBanco(dataDoc)! : null) : pg;
    if (!faz) e.faz = 'Escolha de qual fazenda é a despesa.';
    if (!pessoaId) e.pessoa = 'Informe a quem foi pago.';
    if (!tipo) e.tipo = 'Informe o que é.';
    const rat = validarRateio(rateio, true);
    if (faz && rat.erro) e.rateio = particular ? 'Escolha de qual sócio é a despesa (a divisão precisa fechar 100%).' : rat.erro;
    if (!(vPrincipal > 0)) e.principal = 'Informe o valor do principal.';
    if (!pg) e.data = 'Informe a data do pagamento.';
    else if (pg > hoje) e.data = 'A data do pagamento não pode ser futura.';
    if (!doc && pg) e.dataDoc = 'Data do documento inválida.';
    else if (doc && pg && doc > pg) e.dataDoc = 'A data do documento não pode ser depois do pagamento.';
    if (!forma) e.forma = 'Informe com que pagou.';
    else if (forma === 'cartao') {
      if (!cartaoId) e.cartao = 'Escolha qual cartão.';
      if (!dataValida(fatura)) e.fatura = 'Informe o vencimento da fatura.';
    } else if (!contaId) e.conta = forma === 'dinheiro' ? 'Escolha de qual caixa saiu o dinheiro.' : 'Escolha de qual banco saiu o dinheiro.';
    setErros(e);
    const l = Object.values(e);
    if (l.length) return setErro(l.length === 1 ? l[0] : `Falta corrigir:\n• ${l.join('\n• ')}`);

    const [{ data: quem }, tipos] = await Promise.all([supabase.from('pessoas').select('nome').eq('id', pessoaId!).single(), listaTiposDespesa()]);
    const certo = await perguntar(
      'O pagamento está certo?',
      [
        `${quem?.nome ?? ''} · ${tipos.find((t) => t.id === tipo)?.titulo ?? ''}${descricao.trim() ? ` · ${descricao.trim()}` : ''}`,
        `Despesa de: ${nomeUnidade(faz, fazendas)}`,
        `${forma === 'cartao' ? 'Passado no cartão' : 'Pago'} em ${data}: ${formatarMoeda(total)}`,
        encargos > 0 ? `Principal ${formatarMoeda(vPrincipal)}${n(juros) ? `, juros ${formatarMoeda(n(juros))}` : ''}${n(multa) ? `, multa ${formatarMoeda(n(multa))}` : ''}` : null,
        forma === 'cartao' ? `Fatura que vence em ${fatura}` : `Saiu de: ${contas.find((c) => c.id === contaId)?.nome ?? ''}`,
      ].filter(Boolean).join('\n'),
      'Está certo',
      'Corrigir',
    );
    if (!certo) return;

    const cartao = forma === 'cartao';
    const digitos = somenteDigitos(linha);
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_despesa', {
      p: {
        fazenda_id: faz,
        data: doc,
        pessoa_id: pessoaId,
        tipo_despesa: tipo,
        descricao,
        numero_documento: documento,
        valor: vPrincipal,
        pago: !cartao,
        conta_bancaria_id: cartao ? null : contaId,
        ...(cartao ? {} : { data_pagamento: pg, data_vencimento: doc, multa: n(multa), juros: n(juros) }),
        rateio: rat.rateio,
        parcelas: cartao ? [{ vencimento: paraBanco(fatura), valor: vPrincipal }] : [],
        codigo_barras: digitos ? codigoBarras(digitos) ?? '' : '',
        linha_digitavel: digitos,
        arquivo_documento: arquivo ?? '',
        observacoes: '',
      },
    });
    if (error) {
      setSalvando(false);
      return setErro(traduzirErro(error));
    }
    const res = r as { id: string; numero: number; baixa: string | null };
    const falhaCartao = cartao ? await aplicarCartaoCompra(res.id, cartaoId) : null;
    const guardou = particular ? null : await aprenderRateio(faz, tipo, rat.rateio);
    setSalvando(false);
    setAviso(
      [
        `Despesa de ${formatarMoeda(total)} gravada na compra nº ${numeroCompra(res.numero, faz)}.`,
        cartao ? `Vai na fatura do cartão que vence em ${fatura}.${falhaCartao ? ` Atenção: o cartão não foi aplicado (${falhaCartao}).` : ''}` : res.baixa === 'pendente' ? 'O pagamento foi para a aba Aprovar; o saldo só muda depois da aprovação.' : 'O saldo da conta já foi atualizado.',
        guardou,
      ].filter(Boolean).join(' '),
    );
    limpar();
  }

  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {aviso && <Botao titulo="Voltar para Contas a pagar" tipo="secundario" onPress={() => navegacao.goBack()} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      <Escolha rotulo="De qual fazenda é a despesa *" opcoes={opcoes} valor={faz ? [faz] : []} aoMudar={(v) => mudarFazenda(v[0])} erro={erros.faz} />

      <EntradaDocumento
        titulo="Foto do documento (opcional)"
        tipo="nota_fiscal"
        rotuloFoto="Tirar foto"
        instrucao="Enquadre a nota, o recibo ou a conta inteira, com boa luz."
        dica="Preenche a quem pagou, o valor, a data e o nº do documento, e a foto fica guardada na despesa."
        aoLer={(d, arq) => aplicarDocumento(d, arq)}
        aoErro={setErro}
        aceitaArquivo
      />
      {avisoDoc && <Aviso tipo="info" texto={avisoDoc} />}
      {arquivo && (
        <Text style={estilos.link} onPress={async () => !(await abrirFotoDocumento(arquivo)) && setErro('Não foi possível abrir a foto do documento.')}>
          📷 Ver a foto do documento
        </Text>
      )}

      <Secao titulo="O que é" />
      <CampoPessoaBusca rotulo="A quem pagou *" valorId={pessoaId} aoMudar={(v) => escolherPessoa(v)} tipoNovo="fornecedor" erro={erros.pessoa} />
      <SeletorLista rotulo="O que é *" valorId={tipo} aoMudar={setTipo} carregar={listaTiposDespesa} erro={erros.tipo} dicaBusca="Ex.: energia, manutenção, alimentação" vazio="Nenhum tipo de despesa cadastrado." />
      <Campo rotulo="Detalhe (opcional)" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder="Ex.: conserto da bomba do poço" />
      {faz ? (
        <RateioCentros
          key={faz}
          rotulo={particular ? 'Sócio *' : 'Centro de custo *'}
          linhas={rateio}
          aoMudar={(l) => {
            mexeuRateio.current = true;
            setRateio(l);
          }}
          carregar={carregarCentros}
          valor={vPrincipal}
          erro={erros.rateio}
        />
      ) : (
        <Text style={estilos.nota}>Escolha a fazenda para informar o centro de custo.</Text>
      )}

      <Secao titulo="Com que pagou" />
      <Escolha opcoes={[{ valor: 'dinheiro', rotulo: 'Dinheiro (caixa)' }, { valor: 'banco', rotulo: 'Banco (Pix, débito, boleto)' }, { valor: 'cartao', rotulo: 'Cartão de crédito' }]} valor={forma ? [forma] : []} aoMudar={(v) => mudarForma(v[0] as Forma)} erro={erros.forma} />
      <CampoData rotulo={forma === 'cartao' ? 'Data da compra *' : 'Data do pagamento *'} valor={data} aoMudar={setData} erro={erros.data} />
      {forma === 'cartao' ? (
        <PagamentoCartao cartaoId={cartaoId} aoMudarCartao={setCartaoId} dataCompra={data} vencimento={fatura} aoMudarVencimento={setFatura} erroCartao={erros.cartao} erroVenc={erros.fatura} />
      ) : forma ? (
        <SeletorLista key={forma} rotulo={forma === 'dinheiro' ? 'De qual caixa *' : 'De qual banco *'} valorId={contaId} aoMudar={setContaId} carregar={carregarContas} erro={erros.conta} vazio="Nenhuma conta. Cadastre em Financeiro › Bancos e caixa." />
      ) : null}

      <Secao titulo="Valores" />
      <CampoMoeda rotulo="Principal *" valor={principal} aoMudar={setPrincipal} erro={erros.principal} />
      {forma !== 'cartao' && (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <CampoMoeda rotulo="Juros" valor={juros} aoMudar={setJuros} />
          </View>
          <View style={{ flex: 1 }}>
            <CampoMoeda rotulo="Multa" valor={multa} aoMudar={setMulta} />
          </View>
        </View>
      )}
      {encargos > 0 && <Text style={estilos.nota}>Juros e multa vão para Despesas Financeiras, na data do pagamento.</Text>}
      <View style={estilos.total}>
        <Text style={estilos.totalRotulo}>Total pago</Text>
        <Text style={estilos.totalValor}>{formatarMoeda(total)}</Text>
      </View>
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Nº do documento" value={documento} onChangeText={setDocumento} autoCapitalize="characters" />
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data do documento" valor={dataDoc} aoMudar={setDataDoc} erro={erros.dataDoc} />
        </View>
      </View>
      <Text style={estilos.nota}>A data do documento diz em que mês a despesa entra no resultado. Em branco, vale a do pagamento.</Text>

      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo="Gravar o pagamento" onPress={gravar} carregando={salvando} />
      {aviso && <Aviso tipo="sucesso" texto={`${aviso} Pode lançar a próxima.`} />}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12 },
  totalRotulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  totalValor: { fontSize: tam.subtitulo + 2, fontWeight: '800', color: cores.primariaEscura },
});
