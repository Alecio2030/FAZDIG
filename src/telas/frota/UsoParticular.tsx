import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Alert } from '../../lib/alerta';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBanco, mascaraHora } from '../../lib/datas';
import { agruparDigitacao, formatarMoeda, formatarNumero, formatarQtd, lerNumero, numeroParaCampo } from '../../lib/formatos';
import { escolherImagem } from '../../lib/fotos';
import { lerFotoDocumento } from '../../lib/documentos';
import { carregarVeiculos, itemVeiculo, lerLeiturasAtuais, type LeituraAtual, type Veiculo } from '../../lib/frota';
import { agoraBR, combustivelKm, partesBR, paraTimestamp } from '../../lib/frotaUso';
import { cores, tam } from '../../tema';

const n = (t: string) => lerNumero(t);
const r2 = (x: number) => Math.round(x * 100) / 100;
const nn = (x: number | null | undefined) => String(x ?? '').padStart(2, '0');
/** Só veículos (o particular não usa trator, implemento nem equipamento). */
const TIPOS_PARTICULAR = ['carro', 'caminhonete', 'caminhao', 'moto'];

type Editor = { modo: 'saida' | 'retorno'; saida: any | null; data: string; hora: string; leitura: string; motorista: string };

/**
 * V244: Uso PARTICULAR numa página só (Frota › Uso, tipo Particular).
 * Veículo (só veículos do Imobilizado controlados na Frota) → abrir o uso nº (ou um novo) → responsável e cobrança na abertura →
 * SAÍDA e RETORNO em listas (o retorno com o nº da sua saída e os km rodados) → FECHAMENTO na mesma página.
 */
export default function UsoParticular({
  fazendaId,
  usoInicial,
  aoMensagem,
  aoMudou,
}: {
  fazendaId: string;
  usoInicial?: { usoId: string; veiculoId: string } | null;
  aoMensagem: (m: string | null) => void;
  aoMudou: () => void;
}) {
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [leituras, setLeituras] = useState<Record<string, LeituraAtual>>({});
  const [veiculoId, setVeiculoId] = useState<string | null>(usoInicial?.veiculoId ?? null);
  const [usos, setUsos] = useState<any[] | null>(null);
  const [escolheu, setEscolheu] = useState(!!usoInicial);
  const [usoId, setUsoId] = useState<string | null>(usoInicial?.usoId ?? null);
  const [uso, setUso] = useState<any | null>(null);
  const [saidas, setSaidas] = useState<any[]>([]);
  const [proxNum, setProxNum] = useState<number | null>(null);
  // abertura (responsável e cobrança)
  const [quemUsa, setQuemUsa] = useState('');
  const [cobrar, setCobrar] = useState<string[]>(['nao']);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [forma, setForma] = useState<string[]>(['combustivel']);
  const [precoKm, setPrecoKm] = useState('');
  const [prazo, setPrazo] = useState('30');
  const [mudarCob, setMudarCob] = useState(false);
  // saída / retorno
  const [ed, setEd] = useState<Editor | null>(null);
  const [lendo, setLendo] = useState(false);
  // fechamento
  const [consumo, setConsumo] = useState('');
  const [precoLitro, setPrecoLitro] = useState('');
  const [fonte, setFonte] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const veiculo = veiculos.find((v) => v.id === veiculoId) ?? null;
  const ultLeitura = veiculoId ? leituras[veiculoId]?.leitura ?? null : null;

  // veículos e leituras
  useEffect(() => {
    Promise.all([carregarVeiculos(fazendaId), lerLeiturasAtuais()])
      .then(([vs, ls]) => {
        setVeiculos(vs.filter((v) => TIPOS_PARTICULAR.includes(v.tipo)));
        setLeituras(ls);
      })
      .catch((e) => setErro(traduzirErro(e)));
    consulta<any>(supabase.rpc('frota_proximo_numero', { p_faz: fazendaId }))
      .then((x) => setProxNum(x != null ? Number(x) : null))
      .catch(() => setProxNum(null));
  }, [fazendaId]);

  // usos do veículo que podem receber a saída (abertos, ou de hoje)
  useEffect(() => {
    if (!veiculoId) return setUsos(null);
    let vivo = true;
    consulta<any[]>(
      supabase
        .from('frota_uso_fechamentos')
        .select('id, numero, data, responsavel, encerrado, saidas:frota_usos!frota_usos_fechamento_id_fkey ( id, fim_em )')
        .eq('fazenda_id', fazendaId)
        .eq('veiculo_id', veiculoId)
        .or(`encerrado.eq.false,data.eq.${hojeBanco()}`)
        .order('numero', { ascending: false }),
    )
      .then((d) => {
        if (!vivo) return;
        setUsos(d);
        if (!d.length && !usoId) setEscolheu(true);
      })
      .catch(() => vivo && (setUsos([]), setEscolheu(true)));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veiculoId, fazendaId]);

  // o uso escolhido: cabeçalho, saídas e valores do fechamento
  const carregarUso = useCallback(async () => {
    if (!usoId) {
      setUso(null);
      setSaidas([]);
      return;
    }
    try {
      const [f, us] = await Promise.all([
        consulta<any>(supabase.from('frota_uso_fechamentos').select('*').eq('id', usoId).single()),
        consulta<any[]>(
          supabase
            .from('frota_usos')
            .select('id, numero, saida_seq, inicio_em, fim_em, leitura_inicio, leitura_fim, quantidade, valor, quem_usa, motorista_nome')
            .eq('fechamento_id', usoId)
            .order('saida_seq'),
        ),
      ]);
      setUso(f);
      setSaidas(us);
      setQuemUsa(f.responsavel ?? '');
      setCobrar([f.cobrar ? 'sim' : 'nao']);
      setPessoaId(f.pessoa_id);
      setForma([f.cobranca === 'km' ? 'km' : 'combustivel']);
      setPrecoKm(f.preco_km != null ? formatarNumero(Number(f.preco_km), 2) : '');
      setPrazo(f.prazo_dias != null ? String(f.prazo_dias) : '30');
      const c = await combustivelKm(f.veiculo_id, fazendaId, f.data).catch(() => null);
      const cons = f.encerrado && f.consumo_km_l != null ? Number(f.consumo_km_l) : c?.consumo_km_l ?? null;
      const pl = f.encerrado && f.preco_litro != null ? Number(f.preco_litro) : c?.preco_litro ?? null;
      setConsumo(cons ? formatarNumero(cons, 2) : '');
      setPrecoLitro(pl ? formatarNumero(pl, 4) : '');
      setFonte(c?.fonte_preco === 'estoque' ? `custo médio do ${c.combustivel ?? 'combustível'} no estoque` : c?.fonte_preco ? 'média dos últimos abastecimentos' : null);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [usoId, fazendaId]);
  useEffect(() => {
    carregarUso();
  }, [carregarUso]);

  // editor aberto sozinho: retorno da saída que está fora; ou a 1ª saída de um uso novo
  useEffect(() => {
    if (!escolheu || ed) return;
    const fora = saidas.find((u) => !u.fim_em);
    if (fora) return abrirRetorno(fora);
    if (!usoId) novaSaida();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [escolheu, saidas, usoId]);

  function escolherVeiculo(v: string | null) {
    setVeiculoId(v);
    setUsoId(null);
    setEscolheu(false);
    setEd(null);
    setQuemUsa('');
    setCobrar(['nao']);
    setPessoaId(null);
    setMudarCob(false);
  }

  function novaSaida() {
    const a = agoraBR();
    const ult = saidas.length ? saidas[saidas.length - 1] : null;
    const leit = ult?.leitura_fim ?? ultLeitura;
    setEd({ modo: 'saida', saida: null, data: a.data, hora: a.hora, leitura: leit != null ? numeroParaCampo(Number(leit)) : '', motorista: quemUsa });
  }
  function abrirSaida(u: any) {
    const i = partesBR(u.inicio_em);
    setEd({ modo: 'saida', saida: u, data: i.data, hora: i.hora, leitura: numeroParaCampo(u.leitura_inicio), motorista: u.motorista_nome ?? u.quem_usa ?? '' });
  }
  function abrirRetorno(u: any) {
    const f = u.fim_em ? partesBR(u.fim_em) : agoraBR();
    setEd({ modo: 'retorno', saida: u, data: f.data, hora: f.hora, leitura: u.leitura_fim != null ? numeroParaCampo(u.leitura_fim) : '', motorista: u.motorista_nome ?? '' });
  }

  async function lerPainel() {
    if (!ed) return;
    setErro(null);
    const r = await escolherImagem(true, { quality: 0.7, ladoWeb: 1600 });
    if ('negado' in r) return setErro('Sem permissão para usar a câmera. Libere nas configurações do aparelho.');
    if (!r.foto) return;
    setLendo(true);
    const res = await lerFotoDocumento('painel', r.foto.base64, r.foto.mimeType);
    setLendo(false);
    if ('erro' in res) return setErro(res.erro);
    const l = res.dados?.leitura;
    if (l == null) return setErro('Não deu para ler o hodômetro. Digite, por favor (ou tire outra foto mais de perto).');
    setEd({ ...ed, leitura: numeroParaCampo(Number(l)) });
    aoMensagem(`Lido no painel: ${formatarQtd(Number(l), 0)} km. Confira antes de gravar.`);
  }

  async function gravar() {
    if (!ed || !veiculo) return;
    setErro(null);
    aoMensagem(null);
    const cob = cobrar[0] === 'sim';
    if (!quemUsa.trim()) return setErro('Informe quem está usando (o responsável pelo uso).');
    if (cob && !pessoaId) return setErro('Informe quem vai pagar.');
    if (cob && forma[0] === 'km' && !(n(precoKm)! > 0)) return setErro('Informe o valor por km rodado.');
    if (!dataValida(ed.data)) return setErro('Confira a data.');
    const ts = paraTimestamp(ed.data, ed.hora);
    const leit = n(ed.leitura);
    if (leit == null) return setErro('Informe o hodômetro.');
    const s = ed.saida;
    let ini: string | null, li: number | null, fim: string | null, lf: number | null;
    if (ed.modo === 'saida') {
      ini = ts;
      li = leit;
      fim = s?.fim_em ?? null;
      lf = s?.leitura_fim != null ? Number(s.leitura_fim) : null;
    } else {
      ini = s.inicio_em;
      li = s.leitura_inicio != null ? Number(s.leitura_inicio) : null;
      fim = ts;
      lf = leit;
      if (li != null && leit < li) return setErro(`O hodômetro do retorno é menor que o da saída (${formatarQtd(li, 0)} km).`);
    }
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_uso_frota', {
      p: {
        id: s?.id ?? null,
        fazenda_id: fazendaId,
        tipo: 'particular',
        fechamento_id: usoId,
        veiculo_id: veiculo.id,
        medidor: veiculo.medidor,
        quem_usa: quemUsa.trim(),
        motorista_nome: (ed.modo === 'saida' ? ed.motorista : s?.motorista_nome) || quemUsa.trim(),
        ressarcir: cob,
        pessoa_id: cob ? pessoaId : null,
        cobranca: forma[0],
        preco: forma[0] === 'km' ? n(precoKm) : null,
        prazo_dias: cob ? Number(prazo || '30') : null,
        inicio_em: ini,
        leitura_inicio: li,
        fim_em: fim,
        leitura_fim: lf,
        rateio: [],
        apontamentos: [],
        valor: 0,
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const x = r as { numero: number; saida?: number; km?: number; fechamento_id?: string };
    const novoUso = x.fechamento_id ?? usoId;
    setEd(null);
    setEscolheu(true);
    if (novoUso !== usoId) setUsoId(novoUso ?? null);
    else await carregarUso();
    aoMudou();
    if (ed.modo === 'saida') {
      aoMensagem(`Uso nº ${x.numero} · Saída ${nn(x.saida)} gravada.`);
    } else {
      aoMensagem(`Uso nº ${x.numero} · Retorno ${nn(x.saida)}: ${formatarQtd(Number(x.km ?? 0), 1)} km rodados.`);
      if (!s?.fim_em)
        Alert.alert(`Encerrar o uso nº ${x.numero} do dia?`, 'Se ainda houver outra saída hoje, deixe aberto. Sem encerrar, o sistema encerra sozinho às 23:59.', [
          { text: 'Deixar aberto', style: 'cancel' },
          { text: 'Encerrar agora', onPress: () => encerrar(novoUso ?? null) },
        ]);
    }
  }

  function excluirSaida() {
    const s = ed?.saida;
    if (!s) return;
    Alert.alert('Excluir saída', `Excluir a Saída ${nn(s.saida_seq)} (e o seu retorno)?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('excluir_uso_frota', { p_id: s.id });
          if (error) return setErro(traduzirErro(error));
          setEd(null);
          aoMensagem(`Saída ${nn(s.saida_seq)} excluída.`);
          if (saidas.length === 1) {
            setUsoId(null);
            setEscolheu(false);
          } else await carregarUso();
          aoMudou();
        },
      },
    ]);
  }

  // ---------- fechamento ----------
  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : Number(u.quantidade ?? 0));
  const kmTotal = r2(saidas.filter((u) => u.fim_em).reduce((t, u) => t + kmDe(u), 0));
  const fora = saidas.some((u) => !u.fim_em);
  const porKmInf = forma[0] === 'km';
  const cons = n(consumo);
  const pl = n(precoLitro);
  const custoKm = porKmInf ? n(precoKm) : cons && pl ? Math.round((pl / cons) * 10000) / 10000 : null;
  const litros = !porKmInf && cons ? r2(kmTotal / cons) : null;
  const valorTotal = custoKm != null ? r2(kmTotal * custoKm) : null;

  async function encerrar(id: string | null) {
    const alvo = id ?? usoId;
    if (!alvo) return;
    setErro(null);
    const cob = cobrar[0] === 'sim';
    if (porKmInf && !(n(precoKm)! > 0)) return setErro('Informe o valor por km rodado.');
    if (cob && !pessoaId) return setErro('Informe quem vai pagar.');
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('fechar_particular_uso', {
      p: {
        id: alvo,
        cobrar: cob,
        pessoa_id: cob ? pessoaId : null,
        cobranca: forma[0],
        preco_km: porKmInf ? n(precoKm) : null,
        consumo_km_l: porKmInf ? null : cons,
        preco_litro: porKmInf ? null : pl,
        prazo_dias: Number(prazo || '30'),
        avista: false,
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const x = r as { numero: number; km: number; litros: number | null; valor: number; cobrado: number; lancado: string | null };
    aoMensagem(
      `Uso nº ${x.numero} encerrado: ${formatarQtd(Number(x.km), 1)} km${x.litros != null ? `, ${formatarQtd(Number(x.litros), 2)} L` : ''}, valor ${formatarMoeda(Number(x.valor))}. ` +
        (x.lancado ? `${formatarMoeda(Number(x.cobrado))} no Contas a receber, a crédito da despesa de combustível.` : 'Sem cobrança: só registro.'),
    );
    if (alvo === usoId) await carregarUso();
    aoMudou();
  }

  function reabrir() {
    if (!uso) return;
    Alert.alert('Reabrir o uso', `Reabrir o uso nº ${uso.numero}? O que ele lançou no Contas a receber sai junto; as saídas continuam.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Reabrir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('reabrir_particular_dia', { p_id: uso.id });
          if (error) return setErro(traduzirErro(error));
          aoMensagem(`Uso nº ${uso.numero} reaberto.`);
          await carregarUso();
          aoMudou();
        },
      },
    ]);
  }

  const carregarLista = useCallback(async (): Promise<ItemLista[]> => veiculos.filter((v) => v.ativo).map((v) => itemVeiculo(v, leituras[v.id])), [veiculos, leituras]);

  // ---------- tela ----------
  const kmEd = ed?.modo === 'retorno' && ed.saida?.leitura_inicio != null && n(ed.leitura) != null ? r2(n(ed.leitura)! - Number(ed.saida.leitura_inicio)) : null;
  const seqNova = saidas.length + 1;
  const textoCob =
    cobrar[0] === 'sim'
      ? `cobra ${forma[0] === 'km' ? `${precoKm || '—'} por km` : 'o combustível gasto'}, prazo ${prazo || 30} dias`
      : 'sem cobrança (só registro)';

  const linhaEditor = ed && (
    <View style={estilos.editor}>
      <Text style={estilos.titEd}>
        {ed.modo === 'saida' ? 'Saída' : 'Retorno'} {nn(ed.saida?.saida_seq ?? seqNova)}
        {ed.saida && (ed.modo === 'saida' || ed.saida.fim_em) ? ' (alterar)' : ''}
      </Text>
      <View style={estilos.linha}>
        <View style={{ flex: 1.3 }}>
          <CampoData rotulo="Data" valor={ed.data} aoMudar={(v) => setEd({ ...ed, data: v })} />
        </View>
        <View style={{ flex: 0.9 }}>
          <Campo rotulo="Hora" value={ed.hora} onChangeText={(t) => setEd({ ...ed, hora: mascaraHora(t) })} keyboardType="number-pad" placeholder="hh:mm" />
        </View>
        <View style={{ flex: 1.3 }}>
          <Campo rotulo="Hodômetro (km) *" value={ed.leitura} onChangeText={(t) => setEd({ ...ed, leitura: agruparDigitacao(t) })} keyboardType="decimal-pad" />
        </View>
        <Pressable onPress={lerPainel} style={{ paddingTop: 30 }} accessibilityLabel="Ler o hodômetro pela foto">
          {lendo ? <ActivityIndicator color={cores.primaria} /> : <Ionicons name="camera-outline" size={24} color={cores.primaria} />}
        </Pressable>
      </View>
      {ed.modo === 'saida' && <Campo rotulo="Motorista" value={ed.motorista} onChangeText={(t) => setEd({ ...ed, motorista: t })} placeholder="O mesmo de quem está usando" />}
      {kmEd != null && <Text style={estilos.destaque}>Km rod.: {formatarQtd(kmEd, 1)} km</Text>}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Botao titulo={ed.modo === 'saida' ? 'Gravar saída' : 'Gravar retorno'} onPress={gravar} carregando={salvando} />
        </View>
        {(saidas.length > 0 || ed.saida) && (
          <View style={{ flex: 1 }}>
            <Botao titulo="Cancelar" tipo="secundario" onPress={() => setEd(null)} />
          </View>
        )}
      </View>
      {ed.saida && ed.modo === 'saida' && (
        <Text style={estilos.linkPerigo} onPress={excluirSaida}>
          Excluir esta saída
        </Text>
      )}
    </View>
  );

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <SeletorLista rotulo="Veículo *" valorId={veiculoId} aoMudar={escolherVeiculo} carregar={carregarLista} dicaBusca="Nome, código ou placa" vazio="Nenhum veículo na Frota. Cadastre no Imobilizado marcando “Controlar na Frota”." />

      {veiculo && !escolheu && (
        <View style={estilos.caixa}>
          <Text style={estilos.titEd}>Abrir o uso nº?</Text>
          {usos == null ? (
            <ActivityIndicator color={cores.primaria} />
          ) : (
            usos.map((f) => {
              const s = f.saidas ?? [];
              const foraN = s.filter((x: any) => !x.fim_em).length;
              return (
                <Pressable key={f.id} onPress={() => (setUsoId(f.id), setEscolheu(true), setEd(null))} style={({ pressed }) => [estilos.item, pressed && { opacity: 0.7 }]}>
                  <Ionicons name="folder-open-outline" size={18} color={cores.primaria} />
                  <Text style={estilos.itemTxt}>
                    <Text style={{ fontWeight: '800' }}>Uso nº {f.numero}</Text>
                    {` · ${doBanco(f.data)}${f.responsavel ? ` · ${f.responsavel}` : ''} · ${s.length} saída${s.length === 1 ? '' : 's'}${foraN ? ' (fora)' : ''}${f.encerrado ? ' · encerrado' : ' · USO EM ABERTO'}`}
                  </Text>
                </Pressable>
              );
            })
          )}
          <Botao titulo={`Pular: abrir um uso novo${proxNum ? ` (nº ${proxNum})` : ''}`} tipo="secundario" onPress={() => (setUsoId(null), setEscolheu(true))} />
          <Text style={estilos.nota}>O uso é de um responsável só. Outra pessoa usando o veículo: abra um uso novo.</Text>
        </View>
      )}

      {veiculo && escolheu && (
        <>
          <View style={estilos.cab}>
            <Text style={estilos.cabNum}>Uso nº {uso?.numero ?? proxNum ?? ''}</Text>
            <Text style={estilos.cabTxt}>
              {uso ? doBanco(uso.data) : agoraBR().data}
              {uso?.encerrado ? `  ·  encerrado${uso.automatico ? ' às 23:59' : ''}` : uso ? '  ·  USO EM ABERTO' : ''}
            </Text>
          </View>

          {!usoId || mudarCob ? (
            <>
              {!usoId ? (
                <Campo rotulo="Quem está usando (responsável) *" value={quemUsa} onChangeText={setQuemUsa} placeholder="Nome do sócio, filho, parente, funcionário…" />
              ) : null}
              <Escolha
                rotulo="Vai cobrar?"
                opcoes={[
                  { valor: 'sim', rotulo: 'Sim (Contas a receber)' },
                  { valor: 'nao', rotulo: 'Não (só registro)' },
                ]}
                valor={cobrar}
                aoMudar={(v) => v.length && setCobrar(v)}
              />
              {cobrar[0] === 'sim' && (
                <>
                  <CampoPessoaBusca rotulo="Quem vai pagar *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" />
                  <View style={estilos.linha}>
                    <View style={{ flex: 1.6 }}>
                      <Escolha
                        rotulo="Forma"
                        opcoes={[
                          { valor: 'combustivel', rotulo: 'Combustível gasto' },
                          { valor: 'km', rotulo: 'Valor por km' },
                        ]}
                        valor={forma}
                        aoMudar={(v) => v.length && setForma(v)}
                      />
                    </View>
                  </View>
                  <View style={estilos.linha}>
                    {forma[0] === 'km' && (
                      <View style={{ flex: 1 }}>
                        <Campo rotulo="Vr. por km rodado *" value={precoKm} onChangeText={(t) => setPrecoKm(agruparDigitacao(t))} keyboardType="decimal-pad" />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="Prazo (dias)" value={prazo} onChangeText={(t) => setPrazo(t.replace(/\D/g, ''))} keyboardType="number-pad" />
                    </View>
                  </View>
                </>
              )}
            </>
          ) : (
            <Text style={estilos.resumo}>
              <Text style={{ fontWeight: '800', color: cores.texto }}>{quemUsa}</Text> · {textoCob}{' '}
              <Text style={estilos.link} onPress={() => setMudarCob(true)}>
                alterar
              </Text>
            </Text>
          )}

          {/* ---------- SAÍDA ---------- */}
          <Secao titulo="SAÍDA" />
          {saidas.map((u) => {
            const i = partesBR(u.inicio_em);
            const mot = u.motorista_nome && u.motorista_nome !== quemUsa ? `   ${u.motorista_nome}` : '';
            return (
              <Text key={`s${u.id}`} style={[estilos.lin, ed?.saida?.id === u.id && ed.modo === 'saida' && estilos.atual]} onPress={() => abrirSaida(u)}>
                {nn(u.saida_seq)}{'   '}{i.data}{'   '}{i.hora} h{'   '}{u.leitura_inicio != null ? `${formatarQtd(Number(u.leitura_inicio), 0)} km` : ''}
                {mot}
              </Text>
            );
          })}
          {ed?.modo === 'saida' && linhaEditor}
          {!ed && !fora && !uso?.encerrado && <Botao titulo={`+ Nova saída (${nn(seqNova)})`} tipo="secundario" onPress={novaSaida} />}
          {!ed && !fora && uso?.encerrado && <Botao titulo={`+ Nova saída (${nn(seqNova)}) — reabre o uso`} tipo="secundario" onPress={novaSaida} />}

          {/* ---------- RETORNO ---------- */}
          {saidas.length > 0 && (
            <>
              <Secao titulo="RETORNO" />
              {saidas
                .filter((u) => u.fim_em)
                .map((u) => {
                  const f = partesBR(u.fim_em);
                  return (
                    <Text key={`r${u.id}`} style={[estilos.lin, ed?.saida?.id === u.id && ed.modo === 'retorno' && estilos.atual]} onPress={() => abrirRetorno(u)}>
                      {nn(u.saida_seq)}{'   '}{f.data}{'   '}{f.hora} h{'   '}{u.leitura_fim != null ? `${formatarQtd(Number(u.leitura_fim), 0)} km` : ''}
                      {'   '}Km rod.: {formatarQtd(kmDe(u), 1)} km
                    </Text>
                  );
                })}
              {ed?.modo === 'retorno' && linhaEditor}
              {!ed && fora && (
                <Botao titulo={`Dar o retorno ${nn(saidas.find((u) => !u.fim_em)?.saida_seq)}`} onPress={() => abrirRetorno(saidas.find((u) => !u.fim_em))} />
              )}
            </>
          )}

          {/* ---------- FECHAMENTO ---------- */}
          {saidas.length > 0 && !fora && (
            <>
              <Secao titulo="FECHAMENTO" />
              {!porKmInf && (
                <View style={estilos.linha}>
                  <View style={{ flex: 1 }}>
                    <Campo rotulo="Média de consumo (km por litro)" value={consumo} onChangeText={(t) => setConsumo(agruparDigitacao(t))} keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Campo rotulo="Vr. litro combustível" value={precoLitro} onChangeText={(t) => setPrecoLitro(agruparDigitacao(t))} keyboardType="decimal-pad" />
                  </View>
                </View>
              )}
              <View style={estilos.grade}>
                {!porKmInf && <Par a="Média de consumo" b={cons ? `${formatarNumero(cons, 2)} km por litro` : '—'} />}
                {!porKmInf && <Par a="Custo por km (vr. litro ÷ média)" b={custoKm != null ? formatarNumero(custoKm, 4) : '—'} />}
                <Par a="Km rodados" b={`${formatarQtd(kmTotal, 1)} km`} />
                {!porKmInf && <Par a="Vr. litro combustível" b={pl ? formatarNumero(pl, 4) : '—'} />}
                {porKmInf && <Par a="Vr. por km rodado" b={n(precoKm) != null ? formatarNumero(n(precoKm)!, 2) : '—'} />}
                {!porKmInf && <Par a="Total de litros gastos" b={litros != null ? `${formatarQtd(litros, 2)} L` : '—'} />}
                <Par a="Valor total" b={valorTotal != null ? formatarMoeda(valorTotal) : '—'} forte />
              </View>
              {!porKmInf && fonte && <Text style={estilos.nota}>Média pelos abastecimentos do veículo; vr. do litro: {fonte}. Pode alterar.</Text>}
              {porKmInf && <Text style={estilos.nota}>Com o valor por km informado, não calcula os litros nem busca o valor do litro.</Text>}
              <Text style={estilos.nota}>{cobrarTexto(cobrar[0] === 'sim')}</Text>
              <Botao titulo={uso?.encerrado ? 'Encerrar de novo (refazer)' : `Encerrar o uso nº ${uso?.numero ?? ''}`} onPress={() => encerrar(null)} carregando={salvando} />
              {uso?.encerrado && <Botao titulo="Reabrir o uso" tipo="perigo" onPress={reabrir} />}
            </>
          )}
        </>
      )}
    </>
  );
}

function cobrarTexto(cob: boolean) {
  return cob
    ? 'Ao encerrar, o valor vai ao Contas a receber de quem paga, a crédito da despesa de combustível do veículo (ressarcimento, não receita). Sem encerrar, fecha sozinho às 23:59.'
    : 'Sem cobrança: o encerramento só registra os km e o custo. Sem encerrar, fecha sozinho às 23:59.';
}

function Par({ a, b, forte }: { a: string; b: string; forte?: boolean }) {
  return (
    <View style={estilos.par}>
      <Text style={[estilos.parA, forte && { fontWeight: '800', color: cores.texto }]}>{a}</Text>
      <Text style={[estilos.parB, forte && { fontWeight: '800' }]}>{b}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  linkPerigo: { fontSize: tam.pequeno + 1, color: cores.erro, fontWeight: '700' },
  destaque: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 8 },
  editor: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 10, gap: 8 },
  titEd: { fontSize: tam.pequeno + 2, fontWeight: '800', color: cores.cafe },
  item: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingVertical: 4 },
  itemTxt: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto },
  cab: { flexDirection: 'row', alignItems: 'baseline', gap: 12, marginTop: 4 },
  cabNum: { fontSize: tam.titulo - 4, fontWeight: '800', color: cores.cafe },
  cabTxt: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  resumo: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  lin: { fontSize: tam.texto, color: cores.texto, fontVariant: ['tabular-nums'], paddingVertical: 3 },
  atual: { fontWeight: '800', color: cores.primaria },
  grade: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 10, gap: 6 },
  par: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  parA: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  parB: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
});
