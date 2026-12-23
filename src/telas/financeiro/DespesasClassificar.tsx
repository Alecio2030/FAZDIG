import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Tela from '../../componentes/Tela';
import AbasTela from '../../componentes/AbasTela';
import Escolha from '../../componentes/Escolha';
import Campo from '../../componentes/Campo';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import EntradaDocumento from '../../componentes/EntradaDocumento';
import { useSessao } from '../../contexto/SessaoContext';
import { ADM, TODAS, idUnidade, nomeUnidade, opcoesUnidade, valorUnidade } from '../../lib/unidades';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarMoeda, lerNumero, moedaParaCampo } from '../../lib/formatos';
import { abrirFotoDocumento, fornecedorPeloDocumento } from '../../lib/documentos';
import { perguntar } from '../../lib/perguntar';
import { somarMes, textoMes } from '../../lib/imobilizado';
import { cores, tam } from '../../tema';

/**
 * V226: Mais › Despesas a classificar.
 * Documento SEM nota fiscal (recibo, Pix, boleto, cupom, vale, anotação de caderno) entra por foto.
 * A IA lê um ou vários lançamentos da foto e escolhe a conta de resultado quando tem segurança;
 * o que ela não souber vai para "Outros a Classificar" (999) da fazenda. Tudo abre para conferir:
 * nada é gravado sem o botão. Cada lançamento vira um título de Contas a pagar ou a receber
 * (vencimento = data), que o financeiro paga ou recebe normalmente.
 * - sem data legível: data do dia do lançamento;
 * - só o valor legível: o resto fica em branco, na data do dia;
 * - sem valor legível: a leitura é rejeitada.
 */

type Conta = { id: string; codigo: string; nome: string };
type TipoLanc = 'pagar' | 'receber';
type Item = {
  chave: string;
  id: string | null;
  numero: number | null;
  tipo: TipoLanc;
  data: string;
  valor: string;
  contaId: string | null;
  pessoaId: string | null;
  descricao: string;
  documento: string;
  tipoDoc: string[];
  arquivo: string | null;
  /** V228: já pago/recebido: dá a baixa na hora no caixa/banco */
  pago: boolean;
  bancoId: string | null;
  avisos: string[];
  erro: string | null;
  gravando: boolean;
};

const TIPOS_DOC = [
  { valor: 'NF', rotulo: 'NF' },
  { valor: 'RC', rotulo: 'RC' },
  { valor: 'PX', rotulo: 'PX' },
  { valor: 'BL', rotulo: 'BL' },
  { valor: 'OD', rotulo: 'OD' },
];
const NOME_DOC: Record<string, string> = { NF: 'Nota fiscal', RC: 'Recibo', PX: 'Pix', BL: 'Boleto', OD: 'Outro documento' };

let cont = 0;
const novaChave = () => `l${Date.now()}_${cont++}`;
const prefixo = (t: TipoLanc) => (t === 'receber' ? '3.' : '4.');

/** A conta "Outros a Classificar" da unidade (a mesma regra do banco: fazenda .01.999, Administrativo .10.999). */
function contaPadrao(contas: Conta[], tipo: TipoLanc, adm: boolean): string | null {
  const lista = contas.filter((c) => c.codigo.startsWith(prefixo(tipo)) && c.codigo.endsWith('.999'));
  const pref = adm ? '10' : '01';
  return (lista.find((c) => c.codigo.split('.')[2] === pref) ?? lista[0])?.id ?? null;
}
/** Plano espelho: a mesma conta na outra unidade (troca o grau 2: 4.01.10.003 → 4.03.10.003). */
function contaEspelho(codigo: string, contas: Conta[]): string | null {
  const p = codigo.split('.');
  return contas.find((c) => {
    const q = c.codigo.split('.');
    return q.length === p.length && q[0] === p[0] && q.slice(2).join('.') === p.slice(2).join('.');
  })?.id ?? null;
}

function itemVazio(contas: Conta[], adm: boolean, pag: { pago: boolean; bancoId: string | null }): Item {
  return {
    chave: novaChave(),
    id: null,
    numero: null,
    tipo: 'pagar',
    data: hojeBR(),
    valor: '',
    contaId: contaPadrao(contas, 'pagar', adm),
    pessoaId: null,
    descricao: '',
    documento: '',
    tipoDoc: [],
    arquivo: null,
    pago: pag.pago,
    bancoId: pag.bancoId,
    avisos: [],
    erro: null,
    gravando: false,
  };
}

export default function DespesasClassificar() {
  const { fazendaAtiva, fazendas, modoAdm } = useSessao();
  const naoParticular = useMemo(() => fazendas.filter((f) => f.tipo !== 'particular'), [fazendas]);
  const inicial = modoAdm || !fazendaAtiva || fazendaAtiva.tipo === 'particular' ? ADM : fazendaAtiva.id;
  const [aba, setAba] = useState<string[]>(['lancar']);
  const [unidade, setUnidade] = useState<string>(inicial);
  const adm = unidade === ADM;
  const [contas, setContas] = useState<Conta[]>([]);
  const contasRef = useRef<Conta[]>([]);
  const [itens, setItens] = useState<Item[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [lancandoTodos, setLancandoTodos] = useState(false);
  // V227: gravou e não sobrou nada para conferir: volta sozinho para a foto do próximo documento
  const [pedirFoto, setPedirFoto] = useState(0);
  const itensRef = useRef<Item[]>([]);
  itensRef.current = itens;
  // V228: "Já pago" e o caixa/banco do último lançamento gravado valem para os próximos
  const ultimoPag = useRef<{ pago: boolean; bancoId: string | null }>({ pago: false, bancoId: null });

  // ---- contas de resultado (grau 4) da unidade: 3 = receitas, 4 = custos e despesas ----
  const carregarContas = useCallback(async (u: string): Promise<Conta[]> => {
    let q = supabase.from('plano_contas').select('id, codigo, nome').eq('analitica', true).eq('ativa', true).or('codigo.like.3.*,codigo.like.4.*');
    q = u === ADM ? q.is('fazenda_id', null).eq('adm', true) : q.eq('fazenda_id', u);
    const d = await consulta<Conta[]>(q.order('codigo'));
    return d;
  }, []);

  useEffect(() => {
    let vivo = true;
    carregarContas(unidade)
      .then((novas) => {
        if (!vivo) return;
        const antigas = contasRef.current;
        contasRef.current = novas;
        setContas(novas);
        // trocou a unidade: os lançamentos ainda não gravados passam para a mesma conta da outra fazenda (plano espelho)
        setItens((l) =>
          l.map((it) => {
            if (it.id) return it;
            const ant = antigas.find((c) => c.id === it.contaId);
            const mesma = ant ? contaEspelho(ant.codigo, novas) : null;
            return { ...it, contaId: mesma ?? contaPadrao(novas, it.tipo, unidade === ADM) };
          }),
        );
      })
      .catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [unidade, carregarContas]);

  const mudar = (chave: string, f: (it: Item) => Item) => setItens((l) => l.map((it) => (it.chave === chave ? f(it) : it)));

  // ---- leitura da foto ----
  async function aplicarLeitura(d: any, arquivo: string | null) {
    setErro(null);
    setAviso(null);
    const lidos: any[] = Array.isArray(d?.lancamentos) ? d.lancamentos : [];
    const comValor = lidos.filter((x) => Number(x?.valor) > 0);
    const rejeitados = lidos.length - comValor.length;
    if (!comValor.length) {
      return setErro('Leitura rejeitada: não foi possível ler o valor. Tire outra foto mais de perto, com boa luz, ou toque em "+ Incluir lançamento" e digite.');
    }
    const cs = contasRef.current;
    const hoje = hojeBanco();
    const novos: Item[] = [];
    for (const x of comValor) {
      const tipo: TipoLanc = x.natureza === 'receber' ? 'receber' : 'pagar';
      const avisos: string[] = [];
      let data = typeof x.data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.data) ? x.data : null;
      if (data && data > hoje) data = null;
      if (!data) avisos.push('data não lida: ficou a de hoje');
      const lida = typeof x.conta_codigo === 'string' ? cs.find((c) => c.codigo === x.conta_codigo.trim() && c.codigo.startsWith(prefixo(tipo))) : null;
      if (!lida) avisos.push('despesa não identificada: vai para Outros a Classificar');
      const nome = typeof x.favorecido?.nome === 'string' ? x.favorecido.nome.trim() : '';
      let pessoaId: string | null = null;
      if (nome || x.favorecido?.cnpj_cpf) {
        // a pagar com CNPJ/CPF válido: acha ou cadastra o fornecedor; a receber: só procura pelo nome
        const f = await fornecedorPeloDocumento(nome, tipo === 'pagar' ? x.favorecido?.cnpj_cpf : null).catch(() => ({ id: null, aviso: null }));
        pessoaId = f.id;
        if (!f.id && nome) avisos.push(`${tipo === 'pagar' ? 'fornecedor' : 'quem pagou'} não cadastrado (${nome}): escolha ou cadastre`);
        else if (f.aviso && /novo/.test(f.aviso)) avisos.push(f.aviso);
      }
      const ref = typeof x.referente === 'string' ? x.referente.trim() : '';
      const historico = nome ? `${tipo === 'pagar' ? 'Pago a' : 'Recebido de'} ${nome}${ref ? ` – ${ref}` : ''}` : ref;
      const td = typeof x.tipo_documento === 'string' && NOME_DOC[x.tipo_documento.toUpperCase()] ? [x.tipo_documento.toUpperCase()] : [];
      novos.push({
        chave: novaChave(),
        id: null,
        numero: null,
        tipo,
        data: data ? doBanco(data) : hojeBR(),
        valor: moedaParaCampo(Number(x.valor)),
        contaId: lida?.id ?? contaPadrao(cs, tipo, adm),
        pessoaId,
        descricao: historico,
        documento: typeof x.numero_documento === 'string' ? x.numero_documento.trim().slice(0, 60) : '',
        tipoDoc: td,
        arquivo,
        pago: ultimoPag.current.pago,
        bancoId: ultimoPag.current.bancoId,
        avisos,
        erro: null,
        gravando: false,
      });
    }
    setItens((l) => [...l.filter((it) => !(it.id === null && !it.valor && !it.descricao)), ...novos]);
    setAviso(
      `${novos.length} ${novos.length === 1 ? 'lançamento lido' : 'lançamentos lidos'}: confira e grave.` +
        (rejeitados ? ` ${rejeitados} ${rejeitados === 1 ? 'foi rejeitado' : 'foram rejeitados'} (valor ilegível).` : ''),
    );
  }

  // ---- gravar ----
  async function gravar(it: Item, emLote = false): Promise<boolean> {
    const valor = lerNumero(it.valor) ?? 0;
    let msg: string | null = null;
    if (valor <= 0) msg = 'Informe o valor.';
    else if (!it.pessoaId) msg = it.tipo === 'pagar' ? 'Informe o fornecedor (escolha ou cadastre pelo nome).' : 'Informe o cliente (escolha ou cadastre pelo nome).'; // V297
    else if (!dataValida(it.data)) msg = 'Data inválida.';
    else if ((paraBanco(it.data) ?? '') > hojeBanco()) msg = 'A data não pode ser futura.';
    else if (it.pago && !it.bancoId) msg = it.tipo === 'pagar' ? 'Já pago: escolha o caixa ou o banco de onde saiu o dinheiro.' : 'Já recebido: escolha o caixa ou o banco em que o dinheiro entrou.';
    if (msg) {
      mudar(it.chave, (x) => ({ ...x, erro: msg }));
      return false;
    }
    // V227: lançamento novo com o mesmo valor e a mesma data de um já gravado nesta unidade (a pagar ou a receber igual): pergunta
    if (!it.id) {
      let q = supabase.from('lancamentos').select('numero, tipo, descricao').eq('tipo', it.tipo).eq('valor', valor).eq('data_emissao', paraBanco(it.data)!);
      q = adm ? q.is('fazenda_id', null) : q.eq('fazenda_id', unidade);
      const { data: ig } = await q.limit(1);
      if (ig?.length) {
        const ok = await perguntar(
          'Lançamento repetido?',
          `Já existe o título nº ${ig[0].numero} a ${ig[0].tipo}, de ${formatarMoeda(valor)} em ${it.data}${ig[0].descricao ? ` (${ig[0].descricao})` : ''}. Gravar mesmo assim?`,
          'Gravar mesmo assim',
          'Não gravar',
        );
        if (!ok) {
          mudar(it.chave, (x) => ({ ...x, erro: `Não gravado: igual ao título nº ${ig[0].numero}. Se for outro documento, toque em Gravar de novo e confirme; se for repetido, toque em Tirar da lista.` }));
          return false;
        }
      }
    }
    mudar(it.chave, (x) => ({ ...x, gravando: true, erro: null }));
    const { data: r, error } = await supabase.rpc('salvar_lanc_classificar', {
      p: {
        id: it.id,
        fazenda_id: idUnidade(unidade),
        tipo: it.tipo,
        data: paraBanco(it.data),
        valor,
        conta_contabil_id: it.contaId,
        pessoa_id: it.pessoaId,
        descricao: it.descricao,
        documento: it.documento,
        tipo_documento: it.tipoDoc[0] ?? null,
        arquivo_documento: it.arquivo ?? '',
        pago: it.pago,
        conta_bancaria_id: it.pago ? it.bancoId : null,
      },
    });
    if (error) {
      const m = /salvar_lanc_classificar/i.test(error.message ?? '') ? 'O banco ainda não tem a atualização da V226.' : traduzirErro(error);
      mudar(it.chave, (x) => ({ ...x, gravando: false, erro: m }));
      return false;
    }
    const res = r as { id: string; numero: number; conta: string; a_classificar: boolean; pago?: boolean; baixa?: string | null };
    const obs = res.pago
      ? res.baixa === 'pendente'
        ? ` ${it.tipo === 'pagar' ? 'O pagamento' : 'O recebimento'} ficou aguardando a aprovação do Produtor.`
        : ` Já ${it.tipo === 'pagar' ? 'saiu do' : 'entrou no'} caixa/banco.`
      : ` Em aberto no Contas a ${it.tipo}.`;
    ultimoPag.current = { pago: it.pago, bancoId: it.bancoId };
    const texto = `${it.id ? 'Alterado' : 'Gravado'}: título nº ${res.numero} a ${it.tipo}, ${formatarMoeda(valor)} – ${res.conta}.${obs}`;
    if (it.id) {
      // alteração: fica na tela, marcada como gravada
      mudar(it.chave, (x) => ({ ...x, id: res.id, numero: res.numero, gravando: false, erro: null, avisos: [] }));
      if (!emLote) setAviso(texto);
      return true;
    }
    // V227: lançamento novo gravado sai da tela (fica na Consulta); se não sobrou nenhum para conferir, pede a próxima foto
    setItens((l) => l.filter((x) => x.chave !== it.chave));
    if (!emLote) {
      setAviso(texto);
      setErro(null);
      if (!itensRef.current.some((x) => !x.id && x.chave !== it.chave)) setPedirFoto((n) => n + 1);
    }
    return true;
  }

  async function lancarTodos() {
    setErro(null);
    setAviso(null);
    const pend = itens.filter((it) => !it.id);
    if (!pend.length) return setAviso('Nada pendente: todos já estão gravados.');
    setLancandoTodos(true);
    let ok = 0;
    for (const it of pend) if (await gravar(it, true)) ok++;
    setLancandoTodos(false);
    const falta = pend.length - ok;
    if (ok) setAviso(`${ok} ${ok === 1 ? 'lançamento gravado' : 'lançamentos gravados'} em Contas a pagar/receber.${falta ? ` Falta corrigir ${falta} (em vermelho).` : ''}`);
    else setErro('Nenhum foi gravado: corrija os que estão em vermelho.');
    if (ok && !falta) setPedirFoto((n) => n + 1);
  }

  function excluir(it: Item) {
    perguntar('Excluir lançamento', `Excluir o título nº ${it.numero} (a ${it.tipo})? Sai do Contas a ${it.tipo} e do resultado${it.pago ? '; o pagamento feito aqui é estornado' : ''}.`, 'Excluir', 'Voltar').then(async (ok) => {
      if (!ok || !it.id) return;
      const { error: e } = await supabase.rpc('excluir_lanc_classificar', { p_id: it.id });
      if (e) return mudar(it.chave, (x) => ({ ...x, erro: traduzirErro(e) }));
      setItens((l) => l.filter((x) => x.chave !== it.chave));
      setAviso(`Título nº ${it.numero} excluído.`);
    });
  }

  /** Alterar um lançamento já gravado (vem da Consulta). */
  async function abrirParaAlterar(id: string) {
    const pend = itens.filter((it) => !it.id && (it.valor || it.descricao));
    if (pend.length && !(await perguntar('Lançamentos não gravados', `Há ${pend.length} lançamento(s) lido(s) e ainda não gravado(s). Descartar para abrir este?`, 'Descartar e abrir', 'Voltar'))) return;
    const { data: l, error } = await supabase
      .from('lancamentos')
      .select('id, numero, tipo, fazenda_id, data_emissao, valor, conta_contabil_id, conta_origem_id, abertura, pessoa_id, descricao, documento, tipo_documento, arquivo_documento, situacao, conta_bancaria_id')
      .eq('id', id)
      .maybeSingle();
    if (error || !l) return setErro(error ? traduzirErro(error) : 'Lançamento não encontrado.');
    const x = l as any;
    setUnidade(valorUnidade(x.fazenda_id));
    setItens([
      {
        chave: novaChave(),
        id: x.id,
        numero: x.numero,
        tipo: x.tipo === 'receber' ? 'receber' : 'pagar',
        data: doBanco(x.data_emissao),
        valor: moedaParaCampo(Number(x.valor)),
        contaId: x.abertura && x.conta_origem_id ? x.conta_origem_id : x.conta_contabil_id,
        pessoaId: x.pessoa_id,
        descricao: x.descricao ?? '',
        documento: x.documento ?? '',
        tipoDoc: x.tipo_documento ? [x.tipo_documento] : [],
        arquivo: x.arquivo_documento ?? null,
        pago: x.situacao === 'pago' || x.situacao === 'parcial',
        bancoId: x.conta_bancaria_id ?? null,
        avisos: [],
        erro: null,
        gravando: false,
      },
    ]);
    setErro(null);
    setAviso(null);
    setAba(['lancar']);
  }

  const abas = (
    <AbasTela
      opcoes={[
        { valor: 'lancar', rotulo: 'Lançar' },
        { valor: 'consultar', rotulo: 'Consultar' },
      ]}
      valor={aba}
      aoMudar={setAba}
    />
  );

  if (aba[0] === 'consultar') {
    return (
      <Tela>
        {abas}
        <Consulta aoAlterar={abrirParaAlterar} />
      </Tela>
    );
  }

  const pendentes = itens.filter((it) => !it.id).length;
  const temGravadoAberto = itens.some((it) => !!it.id);
  const opcoes = opcoesUnidade(naoParticular);

  return (
    <Tela>
      {abas}
      <Escolha
        rotulo="De quem é"
        opcoes={opcoes}
        valor={[unidade]}
        aoMudar={(v) => {
          if (!v[0] || temGravadoAberto) return;
          setUnidade(v[0]);
        }}
      />
      {temGravadoAberto && <Text style={estilos.nota}>Para mudar de fazenda um lançamento já gravado, exclua e lance de novo.</Text>}

      <EntradaDocumento
        titulo="Despesa sem nota fiscal, por foto"
        tipo="despesas_foto"
        rotuloFoto="Foto do documento"
        instrucao="Recibo, Pix, boleto, cupom, vale ou anotação com vários gastos. Enquadre o papel inteiro, com boa luz."
        dica="A IA lê cada lançamento e classifica o que conseguir; o que não souber vai para Outros a Classificar (999). Sem valor legível, a leitura é rejeitada."
        textoLendo="Lendo e classificando… (uns 15 segundos)"
        pedirFoto={pedirFoto}
        extra={async () => ({ contas: contasRef.current.map((c) => ({ codigo: c.codigo, nome: c.nome })), hoje: hojeBanco() })}
        aoLer={(d, arq) => aplicarLeitura(d, arq)}
        aoErro={(m) => setErro(m)}
      />

      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}

      {itens.map((it, k) => (
        <CartaoLancamento
          key={it.chave}
          ordem={k + 1}
          it={it}
          contas={contas}
          adm={adm}
          mudar={(f) => mudar(it.chave, f)}
          gravar={() => gravar(it)}
          tirar={() => setItens((l) => l.filter((x) => x.chave !== it.chave))}
          excluir={() => excluir(it)}
        />
      ))}

      <Botao titulo="+ Incluir lançamento" tipo="secundario" onPress={() => setItens((l) => [...l, itemVazio(contasRef.current, adm, ultimoPag.current)])} />
      {pendentes > 1 && <Botao titulo={`Gravar todos (${pendentes})`} onPress={lancarTodos} carregando={lancandoTodos} />}
      {itens.length > 0 && pendentes === 0 && <Botao titulo="Limpar a tela" tipo="texto" onPress={() => (setItens([]), setAviso(null), setErro(null))} />}
      <Text style={estilos.nota}>Ao gravar, o lançamento sai da tela (fica na Consulta) e a câmera abre sozinha para o próximo documento. Para parar, é só cancelar a foto.</Text>
      <Text style={estilos.nota}>
        Cada lançamento vai para Contas a pagar (despesa) ou Contas a receber (receita), com vencimento na própria data, e entra no resultado da fazenda pela conta escolhida. O pagamento ou o recebimento é feito
        depois, no Financeiro, como os outros títulos.
      </Text>
    </Tela>
  );
}

// ---------------------------------------------------------------------------------------------

function CartaoLancamento({
  ordem,
  it,
  contas,
  adm,
  mudar,
  gravar,
  tirar,
  excluir,
}: {
  ordem: number;
  it: Item;
  contas: Conta[];
  adm: boolean;
  mudar: (f: (it: Item) => Item) => void;
  gravar: () => void;
  tirar: () => void;
  excluir: () => void;
}) {
  const conta = contas.find((c) => c.id === it.contaId);
  const aClassificar = !!conta && conta.codigo.endsWith('.999');
  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco').eq('ativa', true).order('nome'));
    return d.map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, []);
  const carregarContas = useCallback(
    async (): Promise<ItemLista[]> =>
      contas.filter((c) => c.codigo.startsWith(prefixo(it.tipo))).map((c) => ({ id: c.id, titulo: `${c.codigo} ${c.nome}`, detalhe: c.codigo.endsWith('.999') ? 'Despesa a classificar' : null })),
    [contas, it.tipo],
  );

  return (
    <View style={[estilos.cartao, it.erro ? { borderColor: cores.erro } : it.id ? { borderColor: cores.sucesso } : null]}>
      <View style={estilos.topo}>
        <Text style={estilos.titulo}>
          {it.id ? `Título nº ${it.numero} · a ${it.tipo}` : `Lançamento ${ordem}`}
          {it.id ? '  ✓ gravado' : ''}
        </Text>
        {aClassificar && <Text style={estilos.selo}>A classificar</Text>}
      </View>
      {it.avisos.map((a) => (
        <Text key={a} style={estilos.avisoLinha}>
          • {a}
        </Text>
      ))}

      <Escolha
        opcoes={[
          { valor: 'pagar', rotulo: 'A pagar' },
          { valor: 'receber', rotulo: 'A receber' },
        ]}
        valor={[it.tipo]}
        aoMudar={(v) => {
          const t = (v[0] as TipoLanc) ?? it.tipo;
          if (t === it.tipo) return;
          mudar((x) => {
            const atual = contas.find((c) => c.id === x.contaId);
            const ok = atual && atual.codigo.startsWith(prefixo(t));
            return { ...x, tipo: t, contaId: ok ? x.contaId : contaPadrao(contas, t, adm) };
          });
        }}
      />
      <View style={estilos.dupla}>
        <View style={estilos.metade}>
          <CampoData rotulo="Data" valor={it.data} aoMudar={(t) => mudar((x) => ({ ...x, data: t }))} />
        </View>
        <View style={estilos.metade}>
          <CampoMoeda rotulo="Valor *" valor={it.valor} aoMudar={(t) => mudar((x) => ({ ...x, valor: t }))} />
        </View>
      </View>
      <SeletorLista
        rotulo={it.tipo === 'pagar' ? 'Despesa (conta contábil)' : 'Receita (conta contábil)'}
        valorId={it.contaId}
        aoMudar={(id) => mudar((x) => ({ ...x, contaId: id ?? contaPadrao(contas, x.tipo, adm) }))}
        carregar={carregarContas}
        dicaBusca="Buscar pelo nome ou código"
      />
      <Campo
        rotulo="Histórico (a quem foi pago e a que se refere)"
        value={it.descricao}
        onChangeText={(t) => mudar((x) => ({ ...x, descricao: t }))}
        placeholder={it.tipo === 'pagar' ? 'Ex.: Pago a João – conserto da cerca' : 'Ex.: Recebido de Pedro – aluguel de pasto'}
        multiline
      />
      <CampoPessoaBusca
        rotulo={it.tipo === 'pagar' ? 'Fornecedor *' : 'Cliente (quem pagou) *'}
        valorId={it.pessoaId}
        aoMudar={(id) => mudar((x) => ({ ...x, pessoaId: id }))}
        tipoNovo={it.tipo === 'pagar' ? 'fornecedor' : 'cliente'}
      />
      <View style={estilos.dupla}>
        <View style={estilos.metade}>
          <Campo rotulo="Nº do documento" value={it.documento} onChangeText={(t) => mudar((x) => ({ ...x, documento: t }))} />
        </View>
        <View style={estilos.metade}>
          <Escolha rotulo="Tipo do documento" opcoes={TIPOS_DOC} valor={it.tipoDoc} aoMudar={(v) => mudar((x) => ({ ...x, tipoDoc: v.slice(-1) }))} />
        </View>
      </View>
      <Text style={estilos.legenda}>NF nota fiscal · RC recibo · PX Pix · BL boleto · OD outro documento</Text>
      <Escolha
        rotulo="Situação"
        opcoes={[
          { valor: 'aberto', rotulo: it.tipo === 'pagar' ? 'A pagar (em aberto)' : 'A receber (em aberto)' },
          { valor: 'pago', rotulo: it.tipo === 'pagar' ? 'Já pago' : 'Já recebido' },
        ]}
        valor={[it.pago ? 'pago' : 'aberto']}
        aoMudar={(v) => v[0] && mudar((x) => ({ ...x, pago: v[0] === 'pago' }))}
      />
      {it.pago && (
        <SeletorLista
          rotulo={it.tipo === 'pagar' ? 'Saiu de (caixa ou banco) *' : 'Entrou em (caixa ou banco) *'}
          valorId={it.bancoId}
          aoMudar={(id) => mudar((x) => ({ ...x, bancoId: id }))}
          carregar={carregarBancos}
        />
      )}

      {it.erro && <Aviso tipo="erro" texto={it.erro} />}
      <View style={estilos.acoes}>
        {it.arquivo && (
          <Pressable onPress={() => abrirFotoDocumento(it.arquivo!)} style={estilos.link} hitSlop={8}>
            <Ionicons name="image-outline" size={18} color={cores.primaria} />
            <Text style={estilos.linkTexto}>Ver foto</Text>
          </Pressable>
        )}
        {it.id ? (
          <Pressable onPress={excluir} style={estilos.link} hitSlop={8}>
            <Ionicons name="trash-outline" size={18} color={cores.erro} />
            <Text style={[estilos.linkTexto, { color: cores.erro }]}>Excluir</Text>
          </Pressable>
        ) : (
          <Pressable onPress={tirar} style={estilos.link} hitSlop={8}>
            <Ionicons name="close-circle-outline" size={18} color={cores.textoSuave} />
            <Text style={[estilos.linkTexto, { color: cores.textoSuave }]}>Tirar da lista</Text>
          </Pressable>
        )}
      </View>
      <Botao titulo={it.id ? 'Gravar alteração' : 'Gravar'} onPress={gravar} carregando={it.gravando} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------

type Linha = {
  id: string;
  numero: number;
  tipo: TipoLanc;
  fazenda_id: string | null;
  data_emissao: string;
  valor: number;
  descricao: string | null;
  documento: string | null;
  tipo_documento: string | null;
  situacao: string;
  arquivo_documento: string | null;
  abertura: boolean;
  created_at: string;
  conta: { codigo: string; nome: string } | null;
  conta_ori: { codigo: string; nome: string } | null;
  pessoa: { nome: string } | null;
};

/** Consulta: os lançamentos feitos aqui, por mês e fazenda. Alterar abre o lançamento na aba Lançar. */
function Consulta({ aoAlterar }: { aoAlterar: (id: string) => void }) {
  const { fazendas, fazendaAtiva, modoAdm } = useSessao();
  const naoParticular = fazendas.filter((f) => f.tipo !== 'particular');
  const [quem, setQuem] = useState<string[]>([modoAdm || !fazendaAtiva ? TODAS : fazendaAtiva.id]);
  const [modo, setModo] = useState<string[]>(['ultimos']);
  const [mes, setMes] = useState(hojeBanco().slice(0, 7));
  const [so999, setSo999] = useState<string[]>([]);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    const [a, m] = mes.split('-').map(Number);
    const ate = `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`;
    let q = supabase
      .from('lancamentos')
      .select(
        'id, numero, tipo, fazenda_id, data_emissao, valor, descricao, documento, tipo_documento, situacao, arquivo_documento, abertura, created_at, conta:plano_contas!lancamentos_conta_contabil_id_fkey ( codigo, nome ), conta_ori:plano_contas!lancamentos_conta_origem_id_fkey ( codigo, nome ), pessoa:pessoas ( nome )',
      )
      .eq('origem', 'foto_classificar');
    if (quem[0] === ADM) q = q.is('fazenda_id', null);
    else if (quem[0] !== TODAS) q = q.eq('fazenda_id', quem[0]);
    // V227: "Últimos lançados" = pela hora em que foi gravado (recibos antigos têm data de outros meses)
    const { data, error } =
      modo[0] === 'mes'
        ? await q.gte('data_emissao', `${mes}-01`).lte('data_emissao', ate).order('data_emissao', { ascending: false }).order('numero', { ascending: false })
        : await q.order('created_at', { ascending: false }).limit(100);
    if (error) return setErro(/origem|tipo_documento/i.test(error.message ?? '') ? 'O banco ainda não tem a atualização da V226.' : traduzirErro(error));
    setLinhas((data as any[]) ?? []);
  }, [mes, quem, modo]);

  useFocusEffect(
    useCallback(() => {
      setLinhas(null);
      carregar();
    }, [carregar]),
  );

  const e999 = (l: Linha) => (l.conta?.codigo ?? '').endsWith('.999') || (l.abertura && (l.conta_ori?.codigo ?? '').endsWith('.999'));
  const vistas = (linhas ?? []).filter((l) => !so999.length || e999(l));
  const totPagar = vistas.filter((l) => l.tipo === 'pagar').reduce((s, l) => s + Number(l.valor), 0);
  const totReceber = vistas.filter((l) => l.tipo === 'receber').reduce((s, l) => s + Number(l.valor), 0);
  const qtd999 = (linhas ?? []).filter(e999).length;

  return (
    <>
      <Escolha rotulo="De quem" opcoes={[{ valor: TODAS, rotulo: 'Todas' }, ...opcoesUnidade(naoParticular)]} valor={quem} aoMudar={(v) => v[0] && setQuem(v)} />
      <Escolha
        rotulo="Ver"
        opcoes={[
          { valor: 'ultimos', rotulo: 'Últimos lançados' },
          { valor: 'mes', rotulo: 'Pelo mês da data' },
        ]}
        valor={modo}
        aoMudar={(v) => v[0] && setModo(v)}
      />
      {modo[0] === 'mes' && (
        <View style={estilos.meses}>
          <Pressable onPress={() => setMes(somarMes(mes, -1))} hitSlop={10} accessibilityLabel="Mês anterior" style={estilos.seta}>
            <Ionicons name="chevron-back" size={26} color={cores.primaria} />
          </Pressable>
          <Text style={estilos.mes}>{textoMes(mes)}</Text>
          <Pressable onPress={() => setMes(somarMes(mes, 1))} hitSlop={10} accessibilityLabel="Próximo mês" style={estilos.seta}>
            <Ionicons name="chevron-forward" size={26} color={cores.primaria} />
          </Pressable>
        </View>
      )}
      <Escolha opcoes={[{ valor: 's', rotulo: `Só os a classificar (999)${linhas ? `: ${qtd999}` : ''}` }]} valor={so999} aoMudar={setSo999} multiplo />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {!linhas ? (
        !erro && <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : !vistas.length ? (
        <Text style={estilos.nota}>{modo[0] === 'mes' ? 'Nenhum lançamento com data neste mês.' : 'Nenhum lançamento ainda.'}</Text>
      ) : (
        <>
          <View style={estilos.cartao}>
            <View style={estilos.par}>
              <Text style={estilos.parRotulo}>A pagar (despesas)</Text>
              <Text style={estilos.parValor}>{formatarMoeda(totPagar)}</Text>
            </View>
            <View style={estilos.par}>
              <Text style={estilos.parRotulo}>A receber (receitas)</Text>
              <Text style={estilos.parValor}>{formatarMoeda(totReceber)}</Text>
            </View>
          </View>
          <Secao titulo={`${vistas.length} ${vistas.length === 1 ? 'lançamento' : 'lançamentos'}`} />
          {vistas.map((l) => {
            const a999 = (l.conta?.codigo ?? '').endsWith('.999') || (l.abertura && (l.conta_ori?.codigo ?? '').endsWith('.999'));
            return (
              <View key={l.id} style={estilos.cartao}>
                <View style={estilos.topo}>
                  <Text style={estilos.titulo}>
                    {doBanco(l.data_emissao)} · nº {l.numero} · a {l.tipo}
                  </Text>
                  <Text style={[estilos.valor, l.tipo === 'receber' && { color: cores.sucesso }]}>{formatarMoeda(Number(l.valor))}</Text>
                </View>
                <Text style={estilos.legenda}>
                  {quem[0] === TODAS ? `${nomeUnidade(l.fazenda_id, fazendas)} · ` : ''}lançado em {doBanco(l.created_at.slice(0, 10))}
                </Text>
                {!!l.descricao && <Text style={estilos.texto}>{l.descricao}</Text>}
                {l.abertura ? (
                  <Text style={[estilos.texto, a999 && { color: cores.erro, fontWeight: '700' }]}>
                    Saldo de abertura (data antes do início do sistema){l.conta_ori ? ` · ${l.conta_ori.codigo} ${l.conta_ori.nome}` : ''}
                    {a999 ? ' (a classificar)' : ''}
                  </Text>
                ) : (
                  <Text style={[estilos.texto, a999 && { color: cores.erro, fontWeight: '700' }]}>
                    {l.conta ? `${l.conta.codigo} ${l.conta.nome}` : 'Sem conta'}
                    {a999 ? ' (a classificar)' : ''}
                  </Text>
                )}
                <Text style={estilos.legenda}>
                  {[l.pessoa?.nome, l.tipo_documento ? `${NOME_DOC[l.tipo_documento] ?? l.tipo_documento}${l.documento ? ` ${l.documento}` : ''}` : l.documento, l.situacao === 'pago' ? 'pago/recebido' : 'em aberto']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <View style={estilos.acoes}>
                  {l.arquivo_documento && (
                    <Pressable onPress={() => abrirFotoDocumento(l.arquivo_documento!)} style={estilos.link} hitSlop={8}>
                      <Ionicons name="image-outline" size={18} color={cores.primaria} />
                      <Text style={estilos.linkTexto}>Ver foto</Text>
                    </Pressable>
                  )}
                  <Pressable onPress={() => aoAlterar(l.id)} style={estilos.link} hitSlop={8}>
                    <Ionicons name="create-outline" size={18} color={cores.primaria} />
                    <Text style={estilos.linkTexto}>Alterar</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura, flexShrink: 1 },
  selo: { fontSize: tam.pequeno, fontWeight: '800', color: cores.erro, backgroundColor: cores.erroFundo, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  avisoLinha: { fontSize: tam.pequeno, color: cores.info, lineHeight: 18 },
  dupla: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  metade: { flex: 1, minWidth: 150 },
  legenda: { fontSize: tam.pequeno, color: cores.textoSuave },
  acoes: { flexDirection: 'row', gap: 18, flexWrap: 'wrap' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  linkTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  meses: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  seta: { padding: 6 },
  mes: { fontSize: tam.subtitulo + 2, fontWeight: '800', color: cores.primariaEscura, minWidth: 110, textAlign: 'center' },
  par: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  parRotulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  parValor: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  valor: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  texto: { fontSize: tam.pequeno + 1, color: cores.texto },
});
