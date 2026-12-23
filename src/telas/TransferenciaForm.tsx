import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '../lib/alerta';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../componentes/Tela';
import Campo from '../componentes/Campo';
import CampoData from '../componentes/CampoData';
import Botao from '../componentes/Botao';
import Aviso from '../componentes/Aviso';
import Escolha from '../componentes/Escolha';
import Secao from '../componentes/Secao';
import Lista from '../componentes/Lista';
import Linha from '../componentes/Linha';
import Vazio from '../componentes/Vazio';
import SeletorLista, { type ItemLista } from '../componentes/SeletorLista';
import AbasCadastro, { type Aba } from '../componentes/AbasCadastro';
import { useSessao } from '../contexto/SessaoContext';
import { centroDaUnidade, idUnidade, nomeUnidade, opcoesUnidade } from '../lib/unidades';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../lib/datas';
import { formatarMoeda, formatarQtd, lerNumero } from '../lib/formatos';
import { ROTULO_CAT_IMOB } from '../lib/imobilizado';
import { perguntar } from '../lib/perguntar';
import { abrirFotoDocumento } from '../lib/documentos';
import { faixaPorChave } from '../lib/faixas';
import { BotoesFoto, lerFotoGta } from '../componentes/GtasVenda';
import ItensTransferenciaGado from '../componentes/ItensTransferenciaGado';
import { acharPelaDescricao, erroItemGado, fazendasFiscais, itemGadoTransfVazio, lerNotaTransferencia, type FazendaFiscal, type GtaTransf, type ItemGadoTransf } from '../lib/transferencias';
import type { NavPilha, PilhaParams } from '../navegacao/rotas';
import { cores, tam } from '../tema';

type Tipo = 'estoque' | 'bem' | 'gado';
type ItemTransf = { chave: string; insumoId: string | null; qtd: string };
let cont = 0;
const novoItem = (): ItemTransf => ({ chave: `t${Date.now()}_${cont++}`, insumoId: null, qtd: '' });
const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const n = (t: string) => lerNumero(t);
const ROTULO_TIPO: Record<string, string> = { estoque: 'Produtos do estoque', bem: 'Bem do imobilizado', gado: 'Gado' };
const ROTULO_DESTINO: Record<string, string> = { estoque: 'para o estoque', centro: 'direto no centro de custo', imobilizado: 'para o imobilizado', lote: 'para o lote' };

/**
 * V152: Mais › Transferências entre fazendas do Grupo.
 * - Produtos do estoque: entram no estoque da outra fazenda (pelo custo médio daqui) ou vão direto
 *   para um centro de custo de lá (aplicação, inclusive um bem em formação).
 * - Bem do imobilizado: muda de fazenda com o mesmo código patrimonial (o da fazenda de aquisição).
 * - Gado (V297): por itens (quantidade, sexo, idade, raça e brinco ou registro se tiver); o lote é opcional.
 * V297: a foto da NF preenche a tela (os valores dela não entram: vale o custo do estoque ou do imobilizado);
 * no gado, também a foto da GTA. No fim, pergunta se quer emitir a NF-e pelo sistema.
 * Não gera conta a pagar nem a receber: tudo é do Grupo.
 */
export default function TransferenciaForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'TransferenciaForm'>>();
  const { fazendaAtiva, fazendas, modoAdm } = useSessao();
  const origem = modoAdm ? null : fazendaAtiva?.id ?? null;
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const [tipo, setTipo] = useState<Tipo[]>([modoAdm ? 'bem' : params?.tipo ?? 'estoque']);
  const [para, setPara] = useState<string[]>([]);
  const [data, setData] = useState(hojeBR());
  const [destino, setDestino] = useState<string[]>(['estoque']);
  const [centroId, setCentroId] = useState<string | null>(null);
  const [itens, setItens] = useState<ItemTransf[]>([novoItem()]);
  const [bemId, setBemId] = useState<string | null>(null);
  const [gado, setGado] = useState<ItemGadoTransf[]>([itemGadoTransfVazio()]);
  const [fiscais, setFiscais] = useState<FazendaFiscal[]>([]);
  const [nf, setNf] = useState({ numero: '', serie: '', chave: '', foto: null as string | null });
  const [gtas, setGtas] = useState<GtaTransf[]>([]);
  const [lendo, setLendo] = useState<'nf' | 'gta' | null>(null);
  const [avisoNf, setAvisoNf] = useState<string | null>(null);
  const [valores, setValores] = useState<any>(null); // valor, depreciação acumulada e valor contábil do bem
  const [obs, setObs] = useState('');
  const [desfazerNum, setDesfazerNum] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(params?.aviso ?? null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [saldos, setSaldos] = useState<Record<string, { nome: string; unidade: string; saldo: number }>>({});

  const t = tipo[0];
  const paraId = para[0] ? idUnidade(para[0]) : undefined;
  // estoque e gado só existem nas fazendas; bem e aplicação direta também vão para o Administrativo
  const soFazendas = t === 'gado' || (t === 'estoque' && destino[0] === 'estoque');
  const opcoesPara = opcoesUnidade(fazendas, !soFazendas).filter((o) => idUnidade(o.valor) !== origem && !fazendas.some((f) => f.id === o.valor && f.tipo === 'particular'));

  useEffect(() => {
    fazendasFiscais().then(setFiscais).catch(() => undefined);
  }, []);
  useEffect(() => {
    setValores(null);
    if (t !== 'bem' || !bemId || !dataValida(data)) return;
    let vivo = true;
    supabase.rpc('bem_valores', { p_id: bemId, p_data: paraBanco(data) }).then(({ data: v }) => vivo && setValores(v));
    return () => {
      vivo = false;
    };
  }, [t, bemId, data]);

  // saldo dos produtos da fazenda de origem
  const carregarSaldos = useCallback(async () => {
    if (!origem) return;
    const [ins, movs] = await Promise.all([
      consulta<any[]>(supabase.from('insumos').select('id, nome, unidade').order('nome')),
      consulta<any[]>(supabase.from('estoque_movimentos').select('insumo_id, tipo, quantidade').eq('fazenda_id', origem).limit(50000)),
    ]);
    const s: Record<string, number> = {};
    for (const m of movs) s[m.insumo_id] = (s[m.insumo_id] ?? 0) + (m.tipo === 'saida' ? -Number(m.quantidade) : Number(m.quantidade));
    const r: Record<string, { nome: string; unidade: string; saldo: number }> = {};
    for (const i of ins) if ((s[i.id] ?? 0) > 0.0005) r[i.id] = { nome: i.nome, unidade: i.unidade ?? '', saldo: s[i.id] };
    setSaldos(r);
  }, [origem]);
  useEffect(() => {
    carregarSaldos().catch((e) => setErro(traduzirErro(e)));
  }, [carregarSaldos]);

  const carregarProdutos = useCallback(
    async (): Promise<ItemLista[]> => Object.entries(saldos).map(([id, x]) => ({ id, titulo: x.nome, detalhe: `Estoque: ${formatarQtd(x.saldo, 2)} ${x.unidade}` })),
    [saldos],
  );
  const carregarCentrosDestino = useCallback(async (): Promise<ItemLista[]> => {
    if (paraId === undefined) return [];
    const d = await consulta<any[]>(supabase.from('centros_custo').select('id, codigo, nome, fazenda_id, imobilizado_id').eq('ativo', true).order('codigo'));
    return d
      .filter((c) => centroDaUnidade(c, paraId))
      .map((c) => ({ id: c.id, titulo: `${c.codigo ?? ''} ${c.nome}`.trim(), detalhe: c.imobilizado_id ? 'Bem em formação' : null }));
  }, [paraId]);
  const carregarBens = useCallback(async (): Promise<ItemLista[]> => {
    let q = supabase.from('imobilizados').select('id, numero, nome, codigo_patrimonial, categoria, fazenda_id').eq('situacao', 'ativo').order('numero');
    q = origem ? q.eq('fazenda_id', origem) : q.is('fazenda_id', null);
    const d = await consulta<any[]>(q);
    return d.map((b) => ({ id: b.id, titulo: `${b.codigo_patrimonial ? `${b.codigo_patrimonial} · ` : ''}${b.nome}`, detalhe: `Bem nº ${b.numero} · ${ROTULO_CAT_IMOB[b.categoria] ?? b.categoria}` }));
  }, [origem]);
  const lotesDe = useCallback(async (faz: string | null | undefined): Promise<ItemLista[]> => {
    if (!faz) return [];
    const [ls, an] = await Promise.all([
      consulta<any[]>(supabase.from('lotes').select('id, numero, descricao, sexo, categoria').eq('fazenda_id', faz).eq('situacao', 'ativo').order('numero')),
      consulta<any[]>(supabase.from('animais').select('lote_id').eq('fazenda_id', faz).eq('situacao', 'ativo').limit(50000)),
    ]);
    const q: Record<string, number> = {};
    for (const a of an) if (a.lote_id) q[a.lote_id] = (q[a.lote_id] ?? 0) + 1;
    return ls.map((l) => ({
      id: l.id,
      titulo: `Lote ${l.numero}${l.descricao ? ` · ${l.descricao}` : ''}`,
      detalhe: [l.sexo === 'M' ? 'Machos' : l.sexo === 'F' ? 'Fêmeas' : 'Misto', `${q[l.id] ?? 0} cab.`].join(' · '),
    }));
  }, []);
  const carregarLotesOrigem = useCallback(() => lotesDe(origem), [lotesDe, origem]);
  const carregarLotesDestino = useCallback(() => lotesDe(paraId), [lotesDe, paraId]);

  function limpar() {
    setPara([]);
    setCentroId(null);
    setItens([novoItem()]);
    setBemId(null);
    setGado([itemGadoTransfVazio()]);
    setNf({ numero: '', serie: '', chave: '', foto: null });
    setGtas([]);
    setAvisoNf(null);
    setObs('');
    setErros({});
  }

  /** V297: a foto da NF preenche destino, data, documento e itens; os valores dela não entram */
  async function fotografarNf(camera: boolean) {
    setErro(null);
    if (!origem) return setErro('Abra o sistema na fazenda de onde sai a transferência para ler a NF.');
    setLendo('nf');
    try {
      const fz = fiscais.length ? fiscais : await fazendasFiscais();
      const r = await lerNotaTransferencia(camera, origem, fz);
      if (!r) return setLendo(null);
      if ('erro' in r) {
        setLendo(null);
        return setErro(r.erro);
      }
      const avisos = [...r.avisos];
      setNf({ numero: r.numero, serie: r.serie, chave: r.chave, foto: r.arquivo });
      if (r.data) setData(doBanco(r.data));
      if (r.paraId && opcoesPara.some((o) => o.valor === r.paraId)) setPara([r.paraId]);
      if (r.gtas.length && t === 'gado') setGtas((l) => (l.length ? l : r.gtas));
      if (t === 'gado') {
        const racas = await consulta<{ id: string; nome: string }[]>(supabase.from('racas').select('id, nome'));
        const novos = r.itens.map((x) => itemGadoTransfVazio({ quantidade: x.cabecas ? String(Math.round(x.cabecas)) : '', sexo: x.sexo, faixa: x.faixa, racaId: acharPelaDescricao(x.descricao, racas)?.id ?? null, info: x.descricao }));
        if (novos.length) setGado(novos);
        if (novos.some((x) => !x.racaId || !x.faixa || !x.sexo || !x.quantidade)) avisos.push('complete nos itens o que a nota não diz (raça, idade, sexo ou quantidade)');
        avisos.push('informe os brincos ou registros, se tiver');
      } else if (t === 'estoque') {
        const lista = Object.entries(saldos).map(([id, x]) => ({ id, nome: x.nome }));
        const novos: ItemTransf[] = [];
        for (const x of r.itens) {
          const p = acharPelaDescricao(x.descricao, lista);
          if (!p) avisos.push(`"${x.descricao}" não foi achado no estoque desta fazenda: escolha o produto`);
          const rep = p && novos.find((y) => y.insumoId === p.id);
          if (rep) rep.qtd = formatarQtd((n(rep.qtd) ?? 0) + (x.quantidade ?? 0), 3);
          else novos.push({ ...novoItem(), insumoId: p?.id ?? null, qtd: x.quantidade ? formatarQtd(x.quantidade, 3) : '' });
          const un = p ? saldos[p.id]?.unidade : '';
          if (p && x.unidade && un && x.unidade.toLowerCase() !== un.toLowerCase()) avisos.push(`${p.nome}: a nota está em ${x.unidade} e o estoque em ${un}: confira a quantidade`);
        }
        if (novos.length) setItens(novos);
      } else {
        const bens = await consulta<any[]>(supabase.from('imobilizados').select('id, nome, codigo_patrimonial').eq('situacao', 'ativo').eq('fazenda_id', origem));
        const b = acharPelaDescricao(r.itens.map((x) => x.descricao).join(' '), bens.map((x) => ({ id: x.id, nome: x.nome, codigo: x.codigo_patrimonial })));
        if (b) setBemId(b.id);
        else avisos.push('o bem não foi achado pela descrição da nota: escolha abaixo');
        if (r.itens.length > 1) avisos.push('a nota tem mais de um item: cada bem é uma transferência');
      }
      setAvisoNf(`NF nº ${r.numero} lida. Confira antes de transferir${avisos.length ? `: ${avisos.join('; ')}` : ''}.`);
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setLendo(null);
  }

  async function fotografarGta(camera: boolean) {
    setErro(null);
    setLendo('gta');
    try {
      const d = fiscais.find((f) => f.id === paraId);
      const r = await lerFotoGta(camera, d ? { doc: d.doc, codigo: d.codigo } : null, null);
      if (r && 'erro' in r) setErro(r.erro.replace(/o comprador desta venda é/g, 'o destino desta transferência é').replace(/do comprador/g, 'de destino').replace('não entra na venda', 'não vale para a transferência').replace('do mesmo comprador', 'da mesma fazenda'));
      else if (r) {
        const g = { numero: r.linha.numero ?? '', serie: r.linha.serie ?? '', uf: r.linha.uf ?? '', arquivo: r.linha.arquivo ?? null };
        setGtas((l) => (l.some((x) => x.numero === g.numero) ? l.map((x) => (x.numero === g.numero ? g : x)) : [...l.filter((x) => x.numero.trim()), g]));
        // sem nenhum item informado, a GTA já abre um item por sexo e idade
        if (gado.every((x) => !x.quantidade && !x.sexo && !x.brincos)) {
          const novos = Object.entries(r.linha.q ?? {}).map(([k, v]) => itemGadoTransfVazio({ quantidade: String(v), sexo: k[0] as 'M' | 'F', faixa: k.slice(1) }));
          if (novos.length) setGado(novos);
        }
      }
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setLendo(null);
  }

  async function transferir() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    if (!dataValida(data)) e.data = 'Informe a data.';
    if (paraId === undefined) e.para = 'Escolha para onde vai.';
    let usados: ItemTransf[] = [];
    if (t === 'estoque') {
      if (!origem) e.tipo = 'O Administrativo não tem estoque.';
      if (destino[0] === 'centro' && !centroId) e.centro = 'Escolha o centro de custo de destino.';
      usados = itens.filter((x) => x.insumoId || x.qtd.trim());
      if (!usados.length) e.itens = 'Informe os produtos e as quantidades.';
      for (const x of usados) {
        const s = x.insumoId ? saldos[x.insumoId] : null;
        if (!x.insumoId) e.itens = 'Escolha o produto de cada linha.';
        else if (!(n(x.qtd)! > 0)) e.itens = `Informe a quantidade de ${s?.nome ?? 'cada produto'}.`;
        else if (s && n(x.qtd)! > s.saldo + 0.0005) e.itens = `${s.nome}: só há ${formatarQtd(s.saldo, 2)} ${s.unidade} no estoque.`;
      }
      if (new Set(usados.map((x) => x.insumoId)).size !== usados.length) e.itens = 'Há produto repetido.';
    } else if (t === 'bem') {
      if (!bemId) e.bem = 'Escolha o bem.';
    } else {
      if (!origem) e.tipo = 'O Administrativo não tem gado.';
      gado.forEach((x, i) => {
        const m = erroItemGado(x, i);
        if (m) e[`g${i}`] = m;
      });
      const rep = gado.flatMap((x) => x.animais).find((id, i, l) => l.indexOf(id) !== i);
      if (rep) e.gRep = 'O mesmo animal está em mais de um item.';
      if (gado.some((x) => x.brincos.trim() && !x.animais.length && !x.novos.length)) e.gBusca = 'Toque fora do campo dos brincos e espere a busca terminar.';
    }
    setErros(e);
    const lista = Object.values(e);
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);

    setSalvando(true);
    const base = { fazenda_id: origem, para_fazenda_id: paraId, data: paraBanco(data), observacoes: obs, nf_numero: nf.numero.trim(), nf_serie: nf.serie.trim(), nf_chave: nf.chave, foto_nf: nf.foto ?? '', gtas: t === 'gado' ? gtas.filter((g) => g.numero.trim()) : [] };
    const nomePara = nomeUnidade(paraId, fazendas);
    let texto = '';
    let feita = '';
    if (t === 'estoque') {
      const { data: r, error } = await supabase.rpc('transferir_estoque', {
        p: { ...base, destino: destino[0], centro_custo_id: destino[0] === 'centro' ? centroId : null, itens: usados.map((x) => ({ insumo_id: x.insumoId, quantidade: n(x.qtd) })) },
      });
      setSalvando(false);
      if (error) return setErro(traduzirErro(error));
      const rr = r as any;
      feita = rr.id;
      texto = `Transferência nº ${rr.numero}: ${rr.itens} ${rr.itens === 1 ? 'produto' : 'produtos'} (${formatarMoeda(Number(rr.valor))} pelo custo médio) ${destino[0] === 'centro' ? 'aplicados direto no centro de custo' : 'para o estoque'} de ${nomePara}.`;
      carregarSaldos();
    } else if (t === 'bem') {
      const { data: r, error } = await supabase.rpc('transferir_bem', { p: { ...base, id: bemId, centro_custo_id: centroId } });
      setSalvando(false);
      if (error) return setErro(traduzirErro(error));
      const rr = r as any;
      feita = rr.id;
      const vb = rr.valores ?? {};
      texto = `Transferência nº ${rr.numero}: bem nº ${rr.bem}${rr.codigo ? ` (${rr.codigo}, o código continua o mesmo)` : ''} agora está em ${nomePara}, com o valor de ${formatarMoeda(Number(vb.valor_original ?? 0))}, a depreciação acumulada de ${formatarMoeda(Number(vb.depreciacao ?? 0))} e o valor contábil de ${formatarMoeda(Number(vb.contabil ?? 0))}. A depreciação daqui em diante vai para lá; a que já passou fica nas despesas daqui.`;
    } else {
      const { data: r, error } = await supabase.rpc('transferir_gado_itens', {
        p: { ...base, itens: gado.map((x) => ({ quantidade: Number(x.quantidade), sexo: x.sexo, faixa_de: Number(x.faixa), raca_id: x.racaId, animais: x.animais, brincos_novos: x.novos, lote_origem_id: x.loteOrigem, lote_destino_id: x.loteDestino })) },
      });
      setSalvando(false);
      if (error) return setErro(traduzirErro(error));
      const rr = r as any;
      feita = rr.id;
      texto = `Transferência nº ${rr.numero}: ${rr.cabecas} ${rr.cabecas === 1 ? 'cabeça' : 'cabeças'} para ${nomePara}${Number(rr.valor) > 0 ? `, pelo custo de ${formatarMoeda(Number(rr.valor))}` : ''}, com o mesmo brinco, registro e histórico.${rr.sem_cadastro ? ` ${rr.sem_cadastro} saíram só pela quantidade e entraram cadastradas lá.` : ''}${rr.renumerados ? ` ${rr.renumerados} ${rr.renumerados === 1 ? 'animal ganhou' : 'animais ganharam'} outro nº interno (o nº já existia lá).` : ' Os números internos foram mantidos.'}`;
    }
    const semNf = !nf.numero.trim() && !!origem && fazendas.some((f) => f.id === paraId && f.tipo === 'fazenda');
    setAviso(texto);
    limpar();
    // V297: sem NF informada, emite pelo sistema (já preenchida); autorizada, o nº entra sozinho na transferência
    if (semNf && feita && (await perguntar('Emitir a NF-e?', `${texto}\n\nQuer emitir agora a NF-e desta transferência? Ela já vem preenchida.`, 'Emitir agora', 'Depois'))) {
      navegacao.navigate('NotaFiscalAvulsa', { transferenciaId: feita });
    }
  }

  async function desfazer() {
    setErro(null);
    const m = /^0*(\d+)$/.exec(desfazerNum.trim());
    if (!m) return setErro('Digite o número da transferência.');
    let q = supabase.from('transferencias').select('id, numero, tipo').eq('numero', Number(m[1]));
    q = origem ? q.eq('fazenda_id', origem) : q.is('fazenda_id', null);
    const { data: tr } = await q.maybeSingle();
    if (!tr) return setErro(`Não há transferência nº ${m[1]} saindo daqui.`);
    Alert.alert('Desfazer', `Desfazer a transferência nº ${tr.numero} (${ROTULO_TIPO[tr.tipo]})? Tudo volta para cá.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desfazer',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('excluir_transferencia', { p_id: tr.id });
          if (error) return setErro(traduzirErro(error));
          setDesfazerNum('');
          setAviso(`Transferência nº ${tr.numero} desfeita.`);
          carregarSaldos();
        },
      },
    ]);
  }

  const abas = <AbasCadastro aba={aba} aoMudar={setAba} rotuloCadastrar="Transferir" />;
  if (aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaTransferencias origem={origem} />
      </Tela>
    );
  }

  return (
    <Tela>
      {abas}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Text style={estilos.de}>Sai de: {nomeUnidade(origem, fazendas)}</Text>
      <Text style={estilos.nota}>Tudo é do Grupo: a transferência não gera conta a pagar nem a receber, só muda onde as coisas estão e quem recebe o custo.</Text>
      {(t === 'gado' || t === 'estoque') && (
        <Text style={estilos.nota}>Só entre fazendas do mesmo CPF/CNPJ, cada uma com a sua Inscrição Estadual. CPF diferente é venda (Mais › Vendas).</Text>
      )}

      <Escolha
        rotulo="O que vai *"
        opcoes={(modoAdm ? (['bem'] as Tipo[]) : (['estoque', 'bem', 'gado'] as Tipo[])).map((v) => ({ valor: v, rotulo: ROTULO_TIPO[v] }))}
        valor={tipo}
        aoMudar={(v) => {
          setTipo(v as Tipo[]);
          setPara([]);
          setCentroId(null);
          setErros({});
        }}
        erro={erros.tipo}
      />
      {t === 'estoque' && (
        <Escolha
          rotulo="Lá, entra *"
          opcoes={[
            { valor: 'estoque', rotulo: 'No estoque da outra fazenda' },
            { valor: 'centro', rotulo: 'Direto num centro de custo (aplicação, obra ou lavoura em formação)' },
          ]}
          valor={destino}
          aoMudar={(v) => {
            setDestino(v);
            setCentroId(null);
            if (v[0] === 'estoque' && para[0] && !fazendas.some((f) => f.id === para[0])) setPara([]);
          }}
        />
      )}
      <Escolha
        rotulo="Para onde vai *"
        opcoes={opcoesPara}
        valor={para}
        aoMudar={(v) => {
          setPara(v);
          setCentroId(null);
          setGado((l) => l.map((x) => ({ ...x, loteDestino: null })));
        }}
        erro={erros.para}
      />
      <CampoData rotulo="Data *" valor={data} aoMudar={setData} erro={erros.data} />

      <Secao titulo="Nota fiscal" />
      {origem ? <BotoesFoto rotulo="Foto da NF" aoEscolher={fotografarNf} lendo={lendo === 'nf'} /> : null}
      {avisoNf && <Aviso tipo="info" texto={avisoNf} />}
      <View style={estilos.linha}>
        <View style={{ flex: 2 }}>
          <Campo rotulo="Nº da NF já emitida" value={nf.numero} onChangeText={(v) => setNf((x) => ({ ...x, numero: v.replace(/\D/g, '').slice(0, 9), chave: '' }))} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Série" value={nf.serie} onChangeText={(v) => setNf((x) => ({ ...x, serie: v.replace(/\D/g, '').slice(0, 3), chave: '' }))} keyboardType="number-pad" />
        </View>
      </View>
      {nf.foto && <Text style={estilos.link} onPress={() => abrirFotoDocumento(nf.foto!)}>Ver a foto da NF</Text>}
      <Text style={estilos.nota}>Os valores da nota não entram: vale o {t === 'bem' ? 'valor do bem no imobilizado' : 'custo médio do estoque'}. Sem NF, deixe em branco: ao transferir, o sistema pergunta se quer emitir.</Text>

      {t === 'estoque' && (
        <>
          <Secao titulo="Produtos" />
          {itens.map((x) => {
            const s = x.insumoId ? saldos[x.insumoId] : null;
            return (
              <View key={x.chave} style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <SeletorLista
                    rotulo="Produto"
                    valorId={x.insumoId}
                    aoMudar={(v) => setItens((l) => l.map((y) => (y.chave === x.chave ? { ...y, insumoId: v } : y)))}
                    carregar={carregarProdutos}
                    vazio="Nenhum produto com saldo nesta fazenda."
                  />
                </View>
                <View style={{ width: 100 }}>
                  <Campo rotulo={s?.unidade ? `Qtde. (${s.unidade})` : 'Qtde.'} value={x.qtd} onChangeText={(v) => setItens((l) => l.map((y) => (y.chave === x.chave ? { ...y, qtd: v } : y)))} keyboardType="decimal-pad" />
                </View>
                {itens.length > 1 && (
                  <Pressable onPress={() => setItens((l) => l.filter((y) => y.chave !== x.chave))} hitSlop={8} style={{ paddingTop: 30 }} accessibilityLabel="Tirar produto">
                    <Ionicons name="close-circle" size={24} color={cores.textoSuave} />
                  </Pressable>
                )}
              </View>
            );
          })}
          <Text style={estilos.link} onPress={() => setItens((l) => [...l, novoItem()])}>
            + Produto
          </Text>
          {erros.itens && <Text style={estilos.erro}>{erros.itens}</Text>}
          <Text style={estilos.nota}>Sai pelo custo médio daqui e, no estoque de lá, entra com esse mesmo custo. O código do produto é o mesmo em todas as fazendas.</Text>
          {destino[0] === 'centro' && paraId !== undefined && (
            <SeletorLista rotulo="Centro de custo de lá *" valorId={centroId} aoMudar={setCentroId} carregar={carregarCentrosDestino} erro={erros.centro} vazio="Nenhum centro de custo lá." />
          )}
        </>
      )}

      {t === 'bem' && (
        <>
          <Secao titulo="Bem" />
          <SeletorLista rotulo="Bem do imobilizado *" valorId={bemId} aoMudar={setBemId} carregar={carregarBens} dicaBusca="Código, nome ou nº" erro={erros.bem} vazio="Nenhum bem em uso alocado aqui." />
          {valores && (
            <View style={estilos.quadro}>
              <Text style={estilos.quadroLinha}>Valor do bem: {formatarMoeda(Number(valores.valor_original))}</Text>
              <Text style={estilos.quadroLinha}>Depreciação acumulada: {formatarMoeda(Number(valores.depreciacao))}</Text>
              <Text style={[estilos.quadroLinha, { fontWeight: '800' }]}>Valor contábil: {formatarMoeda(Number(valores.contabil))}</Text>
            </View>
          )}
          {paraId !== undefined && (
            <SeletorLista rotulo="Centro de custo de lá (depreciação)" valorId={centroId} aoMudar={setCentroId} carregar={carregarCentrosDestino} permitirLimpar vazio="Nenhum centro de custo lá." />
          )}
          <Text style={estilos.nota}>O bem leva todos os dados: valor, depreciação acumulada, vida útil, nota de compra e o código patrimonial da fazenda onde foi adquirido (ex.: FI 012). Sem centro escolhido, a depreciação vai para o centro principal de lá.</Text>
        </>
      )}

      {t === 'gado' && origem && (
        <>
          <Secao titulo="GTA" />
          <BotoesFoto rotulo={gtas.length ? 'Foto de outra GTA' : 'Foto da GTA'} aoEscolher={fotografarGta} lendo={lendo === 'gta'} />
          {gtas.map((g, i) => (
            <View key={i} style={estilos.linha}>
              <View style={{ flex: 2 }}>
                <Campo rotulo="Nº da GTA" value={g.numero} onChangeText={(v) => setGtas((l) => l.map((x, k) => (k === i ? { ...x, numero: v.trim() } : x)))} />
              </View>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Série" value={g.serie} onChangeText={(v) => setGtas((l) => l.map((x, k) => (k === i ? { ...x, serie: v.toUpperCase().slice(0, 5) } : x)))} autoCapitalize="characters" />
              </View>
              <View style={{ flex: 1 }}>
                <Campo rotulo="UF" value={g.uf} onChangeText={(v) => setGtas((l) => l.map((x, k) => (k === i ? { ...x, uf: v.toUpperCase().slice(0, 2) } : x)))} autoCapitalize="characters" />
              </View>
              <Pressable onPress={() => setGtas((l) => l.filter((_, k) => k !== i))} hitSlop={8} style={{ paddingTop: 30 }} accessibilityLabel="Tirar a GTA">
                <Ionicons name="close-circle" size={24} color={cores.textoSuave} />
              </Pressable>
            </View>
          ))}
          <Text style={estilos.link} onPress={() => setGtas((l) => [...l, { numero: '', serie: '', uf: '', arquivo: null }])}>
            + Digitar o nº da GTA
          </Text>

          <Secao titulo="Animais" />
          <ItensTransferenciaGado itens={gado} setItens={setGado} origemId={origem} temDestino={!!paraId} dataIso={paraBanco(data) ?? hojeBanco()} carregarLotesOrigem={carregarLotesOrigem} carregarLotesDestino={carregarLotesDestino} />
          <Text style={estilos.nota}>O lote é opcional. O animal leva tudo: brinco, registro, genealogia, DEPs, pesos, reprodução e sanidade. O nº interno se mantém, a não ser que já exista lá. O gado vai pelo custo médio desta fazenda.</Text>
        </>
      )}

      <Campo rotulo="Observações" value={obs} onChangeText={setObs} autoCapitalize="sentences" />
      <Botao titulo="Transferir" onPress={transferir} carregando={salvando} />

      <Secao titulo="Lançou errado?" />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Desfazer a transferência nº" value={desfazerNum} onChangeText={(v) => setDesfazerNum(v.replace(/\D/g, ''))} keyboardType="number-pad" />
        </View>
        <View style={{ width: 120, paddingTop: 26 }}>
          <Botao titulo="Desfazer" tipo="secundario" onPress={desfazer} />
        </View>
      </View>
      <Text style={estilos.nota}>Bem do imobilizado não se desfaz: transfira de volta.</Text>
    </Tela>
  );
}

/** Consulta: as transferências que saíram daqui ou chegaram aqui, com os itens. Só mostra. */
function ConsultaTransferencias({ origem }: { origem: string | null }) {
  const navegacao = useNavigation<NavPilha>();
  const { fazendas } = useSessao();
  const [lista, setLista] = useState<any[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sentido, setSentido] = useState<string[]>(['todas']);

  useEffect(() => {
    let q = supabase
      .from('transferencias')
      .select('*, itens:transferencia_itens ( quantidade, valor, insumo:insumos ( nome, unidade, codigo ) ), animais:transferencia_animais ( numero_origem, numero_destino ), bem:imobilizados ( numero, nome, codigo_patrimonial ), gado:transferencia_gado ( ordem, quantidade, sexo, faixa_de, brincos, raca:racas ( nome ), de:lotes!transferencia_gado_lote_origem_id_fkey ( numero ), para:lotes!transferencia_gado_lote_destino_id_fkey ( numero ) ), centro:centros_custo ( codigo, nome )')
      .order('data', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(80);
    const f = origem ?? null;
    if (sentido[0] === 'saidas') q = f ? q.eq('fazenda_id', f) : q.is('fazenda_id', null);
    else if (sentido[0] === 'entradas') q = f ? q.eq('para_fazenda_id', f) : q.is('para_fazenda_id', null);
    else q = f ? q.or(`fazenda_id.eq.${f},para_fazenda_id.eq.${f}`) : q.or('fazenda_id.is.null,para_fazenda_id.is.null');
    consulta<any[]>(q).then(setLista).catch((e) => setErro(traduzirErro(e)));
  }, [origem, sentido]);

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Escolha
        opcoes={[
          { valor: 'todas', rotulo: 'Todas' },
          { valor: 'saidas', rotulo: 'Saíram daqui' },
          { valor: 'entradas', rotulo: 'Chegaram aqui' },
        ]}
        valor={sentido}
        aoMudar={setSentido}
      />
      {!lista ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : lista.length === 0 ? (
        <Vazio icone="swap-horizontal-outline" texto="Nenhuma transferência." />
      ) : (
        <Lista>
          {lista.map((x) => {
            const bem = um(x.bem);
            const c = um(x.centro);
            const linhas: (string | null)[] = [`${nomeUnidade(x.fazenda_id, fazendas)} → ${nomeUnidade(x.para_fazenda_id, fazendas)} · ${ROTULO_DESTINO[x.destino] ?? ''}`];
            if (x.tipo === 'estoque') for (const i of (x.itens as any[]) ?? []) linhas.push(`${um(i.insumo)?.codigo ? `${um(i.insumo).codigo} · ` : ''}${um(i.insumo)?.nome ?? ''}: ${formatarQtd(Number(i.quantidade), 2)} ${um(i.insumo)?.unidade ?? ''} · ${formatarMoeda(Number(i.valor))}`);
            if (x.tipo === 'bem' && bem) linhas.push(`Bem nº ${bem.numero}${bem.codigo_patrimonial ? ` · ${bem.codigo_patrimonial}` : ''} · ${bem.nome}`);
            if (x.tipo === 'bem' && x.valor_original != null) linhas.push(`Valor ${formatarMoeda(Number(x.valor_original))} · depreciação acumulada ${formatarMoeda(Number(x.depreciacao_acumulada ?? 0))} · contábil ${formatarMoeda(Number(x.valor))}`);
            if (x.tipo === 'gado') {
              const an = (x.animais as any[]) ?? [];
              const trocados = an.filter((a) => a.numero_origem != null && a.numero_origem !== a.numero_destino);
              linhas.push(`${an.length} ${an.length === 1 ? 'cabeça' : 'cabeças'}${trocados.length ? ` · renumerados: ${trocados.map((a) => `${a.numero_origem}→${a.numero_destino}`).join(', ')}` : ''}`);
            }
            for (const g of [...((x.gado as any[]) ?? [])].sort((a, b) => a.ordem - b.ordem))
              linhas.push(`${g.quantidade} ${String(g.sexo).trim() === 'M' ? 'machos' : 'fêmeas'}, ${faixaPorChave(`${String(g.sexo).trim()}${g.faixa_de}`)?.rotulo ?? ''}, ${um(g.raca)?.nome ?? ''}${um(g.de) ? ` · do lote ${um(g.de).numero}` : ''}${um(g.para) ? ` · para o lote ${um(g.para).numero}` : ''}${g.brincos ? ` · ${g.brincos}` : ''}`);
            const docs = [x.nf_numero && `NF ${x.nf_numero}${x.nf_serie ? ` série ${x.nf_serie}` : ''}`, x.gta_numero && `GTA ${x.gta_numero}`].filter(Boolean).join(' · ');
            linhas.push(docs || 'Sem NF');
            if (c) linhas.push(`Centro: ${c.codigo} ${c.nome}`);
            if (x.observacoes) linhas.push(x.observacoes);
            return (
              <View key={x.id}>
              <Linha
                titulo={`Nº ${x.numero} · ${doBanco(x.data)} · ${ROTULO_TIPO[x.tipo]}`}
                linhas={linhas}
                direita={Number(x.valor) > 0 ? formatarMoeda(Number(x.valor)) : undefined}
                onPress={() => {}}
              />
              <View style={estilos.acoes}>
                {x.foto_nf ? <Text style={estilos.link} onPress={() => abrirFotoDocumento(x.foto_nf)}>Foto da NF</Text> : null}
                {((x.gtas as any[]) ?? []).filter((g) => g.arquivo).map((g) => <Text key={g.numero} style={estilos.link} onPress={() => abrirFotoDocumento(g.arquivo)}>Foto da GTA {g.numero}</Text>)}
                {x.nfe_nota_id ? <Text style={estilos.link} onPress={() => navegacao.navigate('NotaFiscalDetalhe', { id: x.nfe_nota_id })}>Abrir a NF-e</Text> : null}
                {!x.nf_numero && origem && x.fazenda_id === origem && x.para_fazenda_id ? <Text style={estilos.link} onPress={() => navegacao.navigate('NotaFiscalAvulsa', { transferenciaId: x.id })}>Emitir a NF-e</Text> : null}
              </View>
              </View>
            );
          })}
        </Lista>
      )}
      <Text style={estilos.nota}>A numeração é da unidade de onde saiu.</Text>
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  de: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, paddingHorizontal: 14, paddingBottom: 8 },
  quadro: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 3 },
  quadroLinha: { fontSize: tam.pequeno + 1, color: cores.texto },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  erro: { fontSize: tam.pequeno, color: cores.erro },
});
