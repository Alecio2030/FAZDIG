import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Alert } from '../../lib/alerta';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoMoeda from '../../componentes/CampoMoeda';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import Vazio from '../../componentes/Vazio';
import FotoAnexo from '../../componentes/FotoAnexo';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import RateioCentros, { rateioDoBanco, rateioInicial, validarRateio, type LinhaRateio } from '../../componentes/RateioCentros';
import { centroDaUnidade } from '../../lib/unidades';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBanco, mascaraHora, paraBanco } from '../../lib/datas';
import { agruparDigitacao, formatarMoeda, formatarNumero, formatarQtd, lerNumero, moedaParaCampo, numeroParaCampo } from '../../lib/formatos';
import { escolherImagem } from '../../lib/fotos';
import { lerFotoDocumento } from '../../lib/documentos';
import { carregarProdutosEstoque, carregarVeiculos, itemVeiculo, lerLeiturasAtuais, textoLeitura, type LeituraAtual, type Veiculo } from '../../lib/frota';
import {
  NIVEIS_TANQUE, ROTULO_TIPO_USO, TIPOS_USO, agoraBR, combustivelKm, custoUnitario, diasEntre, opcoesCobranca, paraTimestamp, partesBR, textoCusto, ultimoPreco,
  type CombustivelKm, type CustoUnitario, type TipoUso,
} from '../../lib/frotaUso';
import FechamentoParticular, { TabelaSaidas } from './FechamentoParticular';
import type { PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const n = (t: string) => lerNumero(t);
const r2 = (x: number) => Math.round(x * 100) / 100;
const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

type Apontamento = { chave: string; data: string; ini: string; fim: string; qtd: string; desc: string };
let cont = 0;
const chave = () => `ap${Date.now()}_${cont++}`;

/** Soma dias a uma data dd/mm/aaaa. */
function somarDias(data: string, dias: number): string {
  const b = paraBanco(data);
  if (!b) return '';
  const d = new Date(`${b}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return doBanco(d.toISOString());
}

/**
 * Frota › Uso de veículos e máquinas (V229): uma aba só para
 *  - uso próprio (só registra km/horas por centro de custo; o custo do bem já está na fazenda),
 *  - bem cedido a terceiro (com cobrança: Contas a receber),
 *  - serviço de máquina ou veículo de terceiro (despesa e Contas a pagar; o diesel da fazenda entregue a ele abate),
 *  - uso particular (V239): cada saída numerada com os km e o combustível por km (consumo médio × preço médio do estoque);
 *    várias saídas no mesmo dia e, no fim do dia, o fechamento (Contas a receber a crédito do combustível, ou só registro).
 * Saída e retorno com data/hora (trazidas sozinhas) e hodômetro/horímetro (a última leitura vem sozinha, ou pela foto do painel).
 * No alto, os bens que estão fora agora: tocando, dá o retorno.
 */
export default function UsoForm() {
  const { params } = useRoute<RouteProp<PilhaParams, 'UsoForm'>>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const semFin = fazendaAtiva?.financeiro === false;

  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const [veiculos, setVeiculos] = useState<Veiculo[]>([]);
  const [leituras, setLeituras] = useState<Record<string, LeituraAtual>>({});
  const [fora, setFora] = useState<any[]>([]);

  const [id, setId] = useState<string | null>(null);
  const [numero, setNumero] = useState<number | null>(null);
  const [tipo, setTipo] = useState<string[]>(['proprio']);
  const [veiculoId, setVeiculoId] = useState<string | null>(params?.veiculoId ?? null);
  const [bemT, setBemT] = useState('');
  const [placaT, setPlacaT] = useState('');
  const [medidorT, setMedidorT] = useState<string[]>(['horas']);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [motoristaId, setMotoristaId] = useState<string | null>(null);
  const [quemUsa, setQuemUsa] = useState('');
  const [ressarcir, setRessarcir] = useState<string[]>(['sim']);
  const ag = agoraBR();
  const [iniData, setIniData] = useState(ag.data);
  const [iniHora, setIniHora] = useState(ag.hora);
  const [leitIni, setLeitIni] = useState('');
  const [tanqueIni, setTanqueIni] = useState<string[]>([]);
  const [avariasIni, setAvariasIni] = useState('');
  const [fotoIni, setFotoIni] = useState<string | null>(null);
  const [retornou, setRetornou] = useState(false);
  const [fimData, setFimData] = useState('');
  const [fimHora, setFimHora] = useState('');
  const [leitFim, setLeitFim] = useState('');
  const [tanqueFim, setTanqueFim] = useState<string[]>([]);
  const [avariasFim, setAvariasFim] = useState('');
  const [fotoFim, setFotoFim] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [rateio, setRateio] = useState<LinhaRateio[]>(rateioInicial());
  const [aponts, setAponts] = useState<Apontamento[]>([]);
  const [cobranca, setCobranca] = useState<string[]>(['sem']);
  const [preco, setPreco] = useState('');
  const [valor, setValor] = useState('');
  const [valorEditado, setValorEditado] = useState(false);
  const [receber, setReceber] = useState<string[]>(['prazo']);
  const [contaId, setContaId] = useState<string | null>(null);
  const [prazoDias, setPrazoDias] = useState('30');
  const [venc, setVenc] = useState('');
  const [dieselIns, setDieselIns] = useState<string | null>(null);
  const [dieselLit, setDieselLit] = useState('');
  const [documento, setDocumento] = useState('');
  const [obs, setObs] = useState('');
  const [alterarNum, setAlterarNum] = useState('');
  const [custo, setCusto] = useState<CustoUnitario | null>(null);
  // V239: particular
  const [motoristaNome, setMotoristaNome] = useState('');
  const [motEditado, setMotEditado] = useState(false);
  const [consumo, setConsumo] = useState('');
  const [precoLitro, setPrecoLitro] = useState('');
  const [kmManual, setKmManual] = useState('');
  const [comb, setComb] = useState<CombustivelKm | null>(null);
  const [pendentes, setPendentes] = useState<{ fechId: string; nome: string; dia: string; numero: number; resp: string | null; saidas: number; km: number; valor: number; fora: number }[]>([]);
  const [saidaSeq, setSaidaSeq] = useState<number | null>(null);
  const [fechDia, setFechDia] = useState<{ fechId: string; nome: string } | null>(null);
  // V243: o uso particular escolhido (ou pulado = uso novo) e os usos do veículo que podem receber a saída
  const [usoId, setUsoId] = useState<string | null>(null);
  const [escolheu, setEscolheu] = useState(false);
  const [usosVei, setUsosVei] = useState<any[] | null>(null);
  // V240: cobrança do particular na saída (só o combustível ou valor por km) e o lançamento do dia aberto
  const [cobPart, setCobPart] = useState<string[]>(['combustivel']);
  const [prazoPart, setPrazoPart] = useState('30');
  const [diaSaidas, setDiaSaidas] = useState<any[]>([]);
  const [diaFech, setDiaFech] = useState<any | null>(null);
  // V242: o nº do uso aparece logo ao abrir a tela (o próximo da fazenda)
  const [proxNum, setProxNum] = useState<number | null>(null);

  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [lendoFoto, setLendoFoto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const tp = tipo[0] as TipoUso;
  const terceiro = tp === 'terceiro';
  const part = tp === 'particular';
  const veiculo = veiculos.find((v) => v.id === veiculoId) ?? null;
  const med = terceiro ? medidorT[0] : veiculo?.medidor ?? 'km';
  const un = med === 'horas' ? 'h' : 'km';
  const nomeMed = med === 'horas' ? 'Horímetro' : 'Hodômetro';
  const atual = veiculoId ? leituras[veiculoId] : null;
  const cobs = opcoesCobranca(tp, med);
  const cob = cobs.some((c) => c.valor === cobranca[0]) ? cobranca[0] : cobs[0].valor;
  const somaAponts = aponts.reduce((s, a) => s + (n(a.qtd) ?? 0), 0);
  const rodado = n(leitIni) != null && n(leitFim) != null && n(leitFim)! >= n(leitIni)! ? r2(n(leitFim)! - n(leitIni)!) : null;
  const usoQtd = somaAponts > 0 ? somaAponts : rodado;
  const dias = aponts.length ? new Set(aponts.map((a) => a.data)).size : diasEntre(paraBanco(iniData), retornou ? paraBanco(fimData) : null);
  // V239: particular — km da saída (hodômetro, ou digitado quando o bem não tem) × combustível por km (preço do litro ÷ consumo)
  const kmPart = rodado ?? (med === 'nenhum' ? n(kmManual) : null);
  const porKm = n(consumo) && n(precoLitro) ? Math.round((n(precoLitro)! / n(consumo)!) * 10000) / 10000 : null;
  const cobraPart = part && ressarcir[0] === 'sim';
  const porKmEfetivo = part && cobraPart && cobPart[0] === 'km' ? n(preco) : porKm;
  const qtdCobranca = part ? kmPart : cob === 'diaria' ? dias : cob === 'km' || cob === 'hora' || cob === 'combustivel' ? usoQtd : null;
  const valorCalc = part
    ? kmPart != null && porKmEfetivo != null
      ? r2(kmPart * porKmEfetivo)
      : null
    : cob === 'fechado' || cob === 'sem'
      ? null
      : qtdCobranca != null && n(preco) != null
        ? r2(qtdCobranca * n(preco)!)
        : null;
  const naoRessarcir = false;
  // V242: nº da saída em tela (o retorno leva o mesmo nº) e os acumulados do uso (com esta saída)
  const seqAtual = id ? saidaSeq : diaSaidas.length + 1;
  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : u.quantidade != null ? Number(u.quantidade) : 0);
  const outras = diaSaidas.filter((u) => u.id !== id && u.fim_em);
  const kmEsta = retornou ? kmPart ?? 0 : 0;
  const valorEsta = retornou ? valorCalc ?? 0 : 0;
  const kmAcum = r2(outras.reduce((t, u) => t + kmDe(u), 0) + kmEsta);
  const valorAcum = r2(outras.reduce((t, u) => t + Number(u.valor ?? 0), 0) + valorEsta);
  const cobrarAcum = r2(outras.filter((u) => u.ressarcir).reduce((t, u) => t + Number(u.valor ?? 0), 0) + (cobraPart ? valorEsta : 0));
  const temValor = tp !== 'proprio' && !part && cob !== 'sem';
  const valorNum = n(valor) ?? 0;

  const recarregar = useCallback(async () => {
    if (!fid) return;
    try {
      const [vs, ls, fs, pend] = await Promise.all([
        carregarVeiculos(fid, true),
        lerLeiturasAtuais(),
        consulta<any[]>(
          supabase
            .from('frota_usos')
            .select('id, numero, saida_seq, tipo, inicio_em, bem_terceiro, quem_usa, veiculo:frota_veiculos ( nome ), pessoa:pessoas!frota_usos_pessoa_id_fkey ( nome )')
            .eq('fazenda_id', fid)
            .is('fim_em', null)
            .order('inicio_em'),
        ),
        consulta<any[]>(
          supabase
            .from('frota_uso_fechamentos')
            .select('id, veiculo_id, data, numero, responsavel, veiculo:frota_veiculos ( nome ), saidas:frota_usos!frota_usos_fechamento_id_fkey ( fim_em, leitura_inicio, leitura_fim, quantidade, valor )')
            .eq('fazenda_id', fid)
            .eq('encerrado', false)
            .order('data'),
        ),
      ]);
      setVeiculos(vs);
      setLeituras(ls);
      setFora(fs);
      consulta<any>(supabase.rpc('frota_proximo_numero', { p_faz: fid }))
        .then((x) => setProxNum(x != null ? Number(x) : null))
        .catch(() => setProxNum(null));
      // V241: usos particulares abertos (ainda não encerrados)
      setPendentes(
        pend
          .filter((f) => (f.saidas ?? []).length > 0)
          .map((f) => ({
            fechId: f.id,
            nome: um(f.veiculo)?.nome ?? '',
            dia: f.data,
            numero: f.numero,
            resp: f.responsavel ?? null,
            saidas: f.saidas.length,
            fora: f.saidas.filter((u: any) => !u.fim_em).length,
            km: f.saidas.reduce((t: number, u: any) => t + (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : Number(u.quantidade ?? 0)), 0),
            valor: f.saidas.reduce((t: number, u: any) => t + Number(u.valor ?? 0), 0),
          })),
      );
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [fid]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);

  // bem escolhido: a última leitura vem como a de saída, o centro do cadastro e o custo por km/hora
  useEffect(() => {
    if (!veiculo || terceiro) return setCusto(null);
    if (!id) {
      if (atual?.leitura != null && !leitIni) setLeitIni(numeroParaCampo(atual.leitura));
      if (tp === 'proprio') setRateio(rateioInicial(veiculo.fazenda_id === fid ? veiculo.centro_custo_id : null));
    }
    custoUnitario(veiculo.id).then(setCusto).catch(() => setCusto(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veiculoId, veiculos.length, terceiro]);

  // preço sugerido: o último usado para o mesmo bem/terceiro; sem ele, o custo do bem (combustível ou total)
  useEffect(() => {
    if (id || !fid || part || cob === 'sem' || cob === 'fechado') return;
    let vivo = true;
    (async () => {
      const ult = await ultimoPreco(fid, cob, terceiro ? null : veiculoId, terceiro ? pessoaId : null, terceiro ? bemT.trim() || null : null).catch(() => null);
      if (!vivo) return;
      const doCusto = cob === 'combustivel' ? custo?.combustivel ?? null : (cob === 'km' || cob === 'hora') && custo?.total ? custo.total : null;
      // particular: o custo do bem manda (é ressarcimento, não preço de mercado)
      const sug = tp === 'particular' ? doCusto ?? ult : ult ?? doCusto;
      if (sug != null) setPreco(formatarNumero(sug, 2));
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cob, veiculoId, pessoaId, custo, tp]);

  // V239: particular — consumo médio do veículo e preço médio do combustível no estoque no momento da saída
  useEffect(() => {
    if (!part || !veiculoId || !fid || id) return setComb(null);
    let vivo = true;
    combustivelKm(veiculoId, fid, paraBanco(iniData))
      .then((c) => {
        if (!vivo) return;
        setComb(c);
        setConsumo(c?.consumo_km_l ? formatarNumero(c.consumo_km_l, 2) : '');
        setPrecoLitro(c?.preco_litro ? formatarNumero(c.preco_litro, 4) : '');
      })
      .catch(() => setComb(null));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, veiculoId, fid, id]);

  // V240: nova saída particular — repete a cobrança da última saída particular deste veículo
  useEffect(() => {
    if (!part || !veiculoId || !fid || id) return;
    let vivo = true;
    (async () => {
      const { data: u } = await supabase
        .from('frota_usos')
        .select('ressarcir, pessoa_id, cobranca, preco, prazo_dias, quem_usa, motorista_nome')
        .eq('fazenda_id', fid)
        .eq('veiculo_id', veiculoId)
        .eq('tipo', 'particular')
        .order('inicio_em', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!vivo || !u) return;
      setRessarcir([u.ressarcir ? 'sim' : 'nao']);
      if (u.ressarcir) {
        setPessoaId(u.pessoa_id);
        setCobPart([u.cobranca === 'km' ? 'km' : 'combustivel']);
        if (u.cobranca === 'km' && u.preco != null) setPreco(formatarNumero(Number(u.preco), 2));
        setPrazoPart(u.prazo_dias != null ? String(u.prazo_dias) : '30');
      }
    })();
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, veiculoId, fid, id]);

  // V240: o lançamento do dia deste veículo (saídas particulares do dia e se já foi encerrado)
  const carregarDia = useCallback(async () => {
    if (!part || !usoId) {
      setDiaSaidas([]);
      setDiaFech(null);
      return;
    }
    try {
      const [us, fs] = await Promise.all([
        consulta<any[]>(
          supabase
            .from('frota_usos')
            .select('id, numero, saida_seq, inicio_em, fim_em, leitura_inicio, leitura_fim, quantidade, valor, ressarcir, quem_usa, motorista_nome')
            .eq('fechamento_id', usoId)
            .order('saida_seq'),
        ),
        consulta<any[]>(supabase.from('frota_uso_fechamentos').select('id, numero, data, responsavel, automatico, encerrado').eq('id', usoId)),
      ]);
      setDiaSaidas(us);
      setDiaFech(fs[0] ?? null);
    } catch {
      setDiaSaidas([]);
    }
  }, [part, usoId]);
  useEffect(() => {
    carregarDia();
  }, [carregarDia]);

  // V243: marcou Particular e escolheu o veículo: os usos dele que podem receber a saída (abertos, ou de hoje)
  useEffect(() => {
    if (id) return;
    setUsoId(null);
    setEscolheu(false);
    setUsosVei(null);
    if (!part || !veiculoId || !fid) return;
    let vivo = true;
    consulta<any[]>(
      supabase
        .from('frota_uso_fechamentos')
        .select('id, numero, data, responsavel, cobrar, pessoa_id, cobranca, preco_km, prazo_dias, encerrado, saidas:frota_usos!frota_usos_fechamento_id_fkey ( id, fim_em )')
        .eq('fazenda_id', fid)
        .eq('veiculo_id', veiculoId)
        .or(`encerrado.eq.false,data.eq.${hojeBanco()}`)
        .order('numero', { ascending: false }),
    )
      .then((d) => {
        if (!vivo) return;
        setUsosVei(d);
        if (!d.length) setEscolheu(true); // nenhum uso para escolher: abre um novo
      })
      .catch(() => vivo && (setUsosVei([]), setEscolheu(true)));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, veiculoId, fid, id]);

  function escolherUso(f: any) {
    setUsoId(f.id);
    setEscolheu(true);
    setQuemUsa(f.responsavel ?? '');
    if (!motEditado) setMotoristaNome(f.responsavel ?? '');
    setRessarcir([f.cobrar ? 'sim' : 'nao']);
    setPessoaId(f.cobrar ? f.pessoa_id : null);
    setCobPart([f.cobranca === 'km' ? 'km' : 'combustivel']);
    setPreco(f.preco_km != null ? formatarNumero(Number(f.preco_km), 2) : '');
    setPrazoPart(f.prazo_dias != null ? String(f.prazo_dias) : '30');
  }

  // o valor acompanha o cálculo até a pessoa digitar outro
  useEffect(() => {
    if (!valorEditado && valorCalc != null) setValor(moedaParaCampo(valorCalc));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valorCalc]);

  // vencimento pelo prazo em dias, contado do retorno
  useEffect(() => {
    const d = Number(prazoDias.replace(/\D/g, ''));
    if (retornou && dataValida(fimData) && prazoDias.trim() !== '' && d >= 0) setVenc(somarDias(fimData, d));
  }, [prazoDias, fimData, retornou]);

  const carregarVeiculosLista = useCallback(async (): Promise<ItemLista[]> => veiculos.filter((v) => v.ativo).map((v) => itemVeiculo(v, leituras[v.id])), [veiculos, leituras]);
  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.filter((c) => !c.fazenda_id || c.fazenda_id === fid).map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, [fid]);
  const carregarCentros = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('centros_custo').select('id, codigo, nome, fazenda_id').eq('ativo', true).order('codigo'));
    return d.filter((c) => centroDaUnidade(c, fid)).map((c) => ({ id: c.id, titulo: `${c.codigo ?? ''} ${c.nome}`.trim() }));
  }, [fid]);
  const carregarCombustiveis = useCallback(async () => (fid ? carregarProdutosEstoque(fid, ['combustivel']) : []), [fid]);

  function limpar() {
    const a = agoraBR();
    setId(null);
    setNumero(null);
    setSaidaSeq(null);
    setTipo(['proprio']);
    setVeiculoId(null);
    setBemT('');
    setPlacaT('');
    setMedidorT(['horas']);
    setPessoaId(null);
    setMotoristaId(null);
    setQuemUsa('');
    setRessarcir(['sim']);
    setIniData(a.data);
    setIniHora(a.hora);
    setLeitIni('');
    setTanqueIni([]);
    setAvariasIni('');
    setFotoIni(null);
    setRetornou(false);
    setFimData('');
    setFimHora('');
    setLeitFim('');
    setTanqueFim([]);
    setAvariasFim('');
    setFotoFim(null);
    setDescricao('');
    setRateio(rateioInicial());
    setAponts([]);
    setCobranca(['sem']);
    setPreco('');
    setValor('');
    setValorEditado(false);
    setReceber(['prazo']);
    setPrazoDias('30');
    setVenc('');
    setDieselIns(null);
    setDieselLit('');
    setDocumento('');
    setObs('');
    setCusto(null);
    setMotoristaNome('');
    setMotEditado(false);
    setConsumo('');
    setPrecoLitro('');
    setKmManual('');
    setComb(null);
    setCobPart(['combustivel']);
    setPrazoPart('30');
    setUsoId(null);
    setEscolheu(false);
    setErros({});
  }

  async function abrir(uid: string, darRetorno = false) {
    setCarregando(true);
    setErro(null);
    try {
      const [u, rat, aps] = await Promise.all([
        consulta<any>(supabase.from('frota_usos').select('*').eq('id', uid).single()),
        consulta<any[]>(supabase.from('frota_uso_rateios').select('centro_custo_id, percentual').eq('uso_id', uid)),
        consulta<any[]>(supabase.from('frota_uso_apontamentos').select('*').eq('uso_id', uid).order('data')),
      ]);
      const i = partesBR(u.inicio_em);
      const f = partesBR(u.fim_em);
      setId(u.id);
      setNumero(u.numero);
      setSaidaSeq(u.saida_seq ?? null);
      setTipo([u.tipo]);
      setVeiculoId(u.veiculo_id);
      setBemT(u.bem_terceiro ?? '');
      setPlacaT(u.placa_terceiro ?? '');
      setMedidorT([u.medidor]);
      setPessoaId(u.pessoa_id);
      setMotoristaId(u.motorista_id);
      setQuemUsa(u.quem_usa ?? '');
      setMotoristaNome(u.motorista_nome ?? '');
      setMotEditado(!!u.motorista_nome && u.motorista_nome !== u.quem_usa);
      setConsumo(u.consumo_km_l != null ? formatarNumero(Number(u.consumo_km_l), 2) : '');
      setPrecoLitro(u.preco_litro != null ? formatarNumero(Number(u.preco_litro), 4) : '');
      setKmManual(u.medidor === 'nenhum' && u.quantidade != null ? numeroParaCampo(u.quantidade) : '');
      if (u.tipo === 'particular') {
        setCobPart([u.cobranca === 'km' ? 'km' : 'combustivel']);
        setPrazoPart(u.prazo_dias != null ? String(u.prazo_dias) : '30');
        setUsoId(u.fechamento_id ?? null);
        setEscolheu(true);
      }
      setRessarcir([u.ressarcir ? 'sim' : 'nao']);
      setIniData(i.data);
      setIniHora(i.hora);
      setLeitIni(numeroParaCampo(u.leitura_inicio));
      setTanqueIni(u.tanque_inicio ? [u.tanque_inicio] : []);
      setAvariasIni(u.avarias_inicio ?? '');
      setFotoIni(u.foto_inicio);
      if (u.fim_em) {
        setRetornou(true);
        setFimData(f.data);
        setFimHora(f.hora);
      } else if (darRetorno) {
        const a = agoraBR();
        setRetornou(true);
        setFimData(a.data);
        setFimHora(a.hora);
      } else {
        setRetornou(false);
        setFimData('');
        setFimHora('');
      }
      setLeitFim(numeroParaCampo(u.leitura_fim));
      setTanqueFim(u.tanque_fim ? [u.tanque_fim] : []);
      setAvariasFim(u.avarias_fim ?? '');
      setFotoFim(u.foto_fim);
      setDescricao(u.descricao ?? '');
      setRateio(rateioDoBanco(rat));
      setAponts(aps.map((a) => ({ chave: chave(), data: doBanco(a.data), ini: a.hora_inicio?.slice(0, 5) ?? '', fim: a.hora_fim?.slice(0, 5) ?? '', qtd: numeroParaCampo(a.quantidade), desc: a.descricao ?? '' })));
      setCobranca([u.cobranca]);
      setPreco(u.preco != null ? formatarNumero(Number(u.preco), 2) : '');
      setValor(Number(u.valor) > 0 ? moedaParaCampo(u.valor) : '');
      setValorEditado(Number(u.valor) > 0);
      setReceber([u.avista ? 'avista' : 'prazo']);
      setContaId(u.conta_bancaria_id);
      setPrazoDias('');
      setVenc(u.vencimento ? doBanco(u.vencimento) : '');
      setDieselIns(u.diesel_insumo_id);
      setDieselLit(numeroParaCampo(u.diesel_litros));
      setObs(u.observacoes ?? '');
      setAba('cadastrar');
      setErros({});
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setCarregando(false);
  }
  useEffect(() => {
    if (params?.id) abrir(params.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.id]);

  async function abrirPorNumero() {
    const m = /^0*(\d+)$/.exec(alterarNum.trim());
    if (!m || !fid) return setErro('Digite o número do uso.');
    // V241: no uso particular há várias saídas com o mesmo nº de uso: abre a que está fora ou a última
    const { data: us } = await supabase
      .from('frota_usos')
      .select('id, fim_em, saida_seq')
      .eq('fazenda_id', fid)
      .eq('numero', Number(m[1]))
      .order('saida_seq', { ascending: false, nullsFirst: false });
    const u = (us ?? []).find((x) => !x.fim_em) ?? (us ?? [])[0];
    if (!u) return setErro(`Não há uso nº ${m[1]} nesta fazenda.`);
    setAlterarNum('');
    abrir(u.id);
  }

  // V229: leitura do painel pela foto (a IA lê o hodômetro/horímetro e o marcador do tanque; a pessoa confere)
  async function lerPainel(qual: 'ini' | 'fim') {
    setErro(null);
    const r = await escolherImagem(true, { quality: 0.7, ladoWeb: 1600 });
    if ('negado' in r) return setErro('Sem permissão para usar a câmera. Libere nas configurações do aparelho.');
    if (!r.foto) return;
    setLendoFoto(qual);
    const res = await lerFotoDocumento('painel', r.foto.base64, r.foto.mimeType);
    setLendoFoto(null);
    if ('erro' in res) return setErro(res.erro);
    const d = res.dados ?? {};
    if (d.leitura == null) return setErro('Não deu para ler o número do painel. Digite, por favor (ou tire outra foto mais de perto).');
    const t = numeroParaCampo(Number(d.leitura));
    if (qual === 'ini') {
      setLeitIni(t);
      if (d.nivel_tanque) setTanqueIni([d.nivel_tanque]);
      if (res.arquivo && !fotoIni) setFotoIni(res.arquivo);
    } else {
      setLeitFim(t);
      if (d.nivel_tanque) setTanqueFim([d.nivel_tanque]);
      if (res.arquivo && !fotoFim) setFotoFim(res.arquivo);
    }
    setAviso(`Lido no painel: ${formatarQtd(Number(d.leitura), 1)} ${d.medidor === 'horas' ? 'h' : un}. Confira antes de gravar.`);
  }

  function mudarAp(k: string, campo: keyof Apontamento, v: string) {
    setAponts(aponts.map((a) => (a.chave === k ? { ...a, [campo]: v } : a)));
  }
  function horasAp(a: Apontamento, ini: string, fim: string): Apontamento {
    const m = (h: string) => (/^\d{2}:\d{2}$/.test(h) ? Number(h.slice(0, 2)) * 60 + Number(h.slice(3)) : null);
    const x = m(ini);
    const y = m(fim);
    if (x == null || y == null || med !== 'horas') return { ...a, ini, fim };
    let d = y - x;
    if (d <= 0) d += 1440;
    return { ...a, ini, fim, qtd: formatarNumero(d / 60, 2) };
  }

  async function salvar() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    const iniTs = paraTimestamp(iniData, iniHora);
    const fimTs = retornou ? paraTimestamp(fimData, fimHora) : null;
    if (!dataValida(iniData) || !iniTs) e.ini = `Informe a data de ${terceiro ? 'chegada' : 'saída'}.`;
    if (retornou && (!dataValida(fimData) || !fimTs)) e.fim = `Informe a data de ${terceiro ? 'saída da máquina' : 'retorno'}.`;
    if (fimTs && iniTs && fimTs < iniTs) e.fim = 'O retorno é antes da saída.';
    if (!terceiro && !veiculoId) e.veiculo = 'Escolha o veículo ou a máquina da fazenda.';
    if (terceiro && !bemT.trim()) e.bem = 'Diga qual é a máquina ou o veículo do terceiro.';
    if (terceiro && !pessoaId) e.pessoa = 'Informe o fornecedor (dono da máquina).';
    if (tp === 'cedido' && !pessoaId) e.pessoa = 'Informe para quem foi cedido.';
    if (med !== 'nenhum' && !terceiro && n(leitIni) == null) e.leitIni = `Informe o ${nomeMed.toLowerCase()} da saída.`;
    if (retornou && med !== 'nenhum' && !terceiro && n(leitFim) == null && !aponts.length) e.leitFim = `Informe o ${nomeMed.toLowerCase()} do retorno.`;
    if (rodado == null && n(leitIni) != null && n(leitFim) != null) e.leitFim = `O ${nomeMed.toLowerCase()} do retorno é menor que o da saída.`;
    if (part && retornou && med === 'nenhum' && n(kmManual) == null) e.kmManual = 'Informe os km rodados nesta saída.';
    if (cobraPart && !pessoaId) e.pessoa = 'Informe quem vai pagar os km.';
    if (part && !quemUsa.trim()) e.quemUsa = 'Informe quem está usando (o responsável pelo uso).';
    if (cobraPart && cobPart[0] === 'km' && !(n(preco)! > 0)) e.precoKm = 'Informe o valor por km.';
    if (aponts.some((a) => !dataValida(a.data))) e.aponts = 'Confira a data de cada apontamento.';
    const rat = validarRateio(rateio, terceiro && retornou);
    if (rat.erro) e.rateio = rat.erro;
    if (retornou && temValor) {
      if (!(valorNum > 0) && !(tp === 'particular')) e.valor = 'Informe o valor (ou escolha "Sem cobrança").';
      if (valorNum > 0) {
        if (tp === 'particular' && ressarcir[0] === 'sim' && !pessoaId) e.pessoa = 'Informe quem vai ressarcir.';
        if (receber[0] === 'avista' && !contaId) e.conta = 'Escolha o caixa ou o banco.';
        else if (receber[0] === 'prazo' && !dataValida(venc)) e.venc = 'Informe o prazo (dias ou vencimento).';
      }
    }
    if (terceiro && (n(dieselLit) ?? 0) > 0 && !dieselIns) e.diesel = 'Escolha o combustível do tanque que foi entregue.';
    setErros(e);
    const lista = [...new Set(Object.values(e))];
    if (lista.length) return setErro(lista.length === 1 ? lista[0] : `Falta corrigir:\n• ${lista.join('\n• ')}`);

    const p = {
      id,
      fazenda_id: fid,
      tipo: tp,
      fechamento_id: part ? usoId : null,
      veiculo_id: terceiro ? null : veiculoId,
      bem_terceiro: bemT,
      placa_terceiro: placaT,
      medidor: med,
      pessoa_id: tp === 'proprio' || (part && !cobraPart) ? null : pessoaId,
      motorista_id: part ? null : motoristaId,
      motorista_nome: part ? motoristaNome || quemUsa : null,
      quem_usa: quemUsa,
      ressarcir: ressarcir[0] === 'sim',
      inicio_em: iniTs,
      leitura_inicio: n(leitIni),
      tanque_inicio: tanqueIni[0] ?? null,
      avarias_inicio: avariasIni,
      foto_inicio: fotoIni,
      fim_em: fimTs,
      leitura_fim: retornou ? n(leitFim) : null,
      tanque_fim: retornou ? tanqueFim[0] ?? null : null,
      avarias_fim: retornou ? avariasFim : '',
      foto_fim: retornou ? fotoFim : null,
      descricao,
      rateio: tp === 'proprio' || terceiro ? rat.rateio : [],
      apontamentos: terceiro || tp === 'cedido' ? aponts.map((a) => ({ data: paraBanco(a.data), hora_inicio: a.ini || null, hora_fim: a.fim || null, quantidade: n(a.qtd), descricao: a.desc })) : [],
      cobranca: tp === 'proprio' ? 'sem' : part ? cobPart[0] : cob,
      preco: part ? porKmEfetivo : n(preco),
      prazo_dias: cobraPart ? Number(prazoPart || '30') : null,
      quantidade: part ? (med === 'nenhum' ? n(kmManual) : null) : qtdCobranca,
      consumo_km_l: part ? n(consumo) : null,
      preco_litro: part ? n(precoLitro) : null,
      valor: temValor ? valorNum : 0,
      avista: receber[0] === 'avista',
      conta_bancaria_id: receber[0] === 'avista' ? contaId : null,
      vencimento: receber[0] === 'prazo' && dataValida(venc) ? paraBanco(venc) : null,
      diesel_insumo_id: terceiro ? dieselIns : null,
      diesel_litros: terceiro ? n(dieselLit) : null,
      documento,
      observacoes: obs,
    };
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_uso_frota', { p });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const res = r as { numero: number; fechado: boolean; valor: number; lancado: string | null; recebido: string | null; compra_numero?: number; diesel?: number; a_pagar?: number; combustivel?: number; manutencao?: number };
    const nome = terceiro ? bemT.trim() : veiculo?.nome ?? '';
    const partes = [`Uso nº ${res.numero} (${ROTULO_TIPO_USO[tp]} · ${nome}) ${id ? 'alterado' : 'lançado'}${res.fechado ? '' : ': está fora, aparece no alto da tela para dar o retorno'}.`];
    if (rodado != null && res.fechado) partes.push(`${formatarQtd(rodado, 1)} ${un} rodados.`);
    // V230: a cobrança é ressarcimento: crédito nas contas de combustível e manutenção do bem
    const contas = [res.combustivel ? `combustível ${formatarMoeda(res.combustivel)}` : null, res.manutencao ? `manutenção ${formatarMoeda(res.manutencao)}` : null].filter(Boolean).join(' e ');
    if (res.lancado === 'receber')
      partes.push(
        `${res.recebido ? `Recebido ${formatarMoeda(res.valor)}${res.recebido === 'pendente' ? ' (aguardando a confirmação do dono)' : ''}` : `${formatarMoeda(res.valor)} no Contas a receber`}, como ressarcimento (crédito em ${contas}).`,
      );
    if (res.lancado === 'pagar')
      partes.push(
        `Despesa de ${formatarMoeda(res.valor)} (compra nº ${res.compra_numero})${res.diesel ? `, menos ${formatarMoeda(res.diesel)} de diesel da fazenda` : ''}: ${res.a_pagar ? `${formatarMoeda(res.a_pagar)} ${res.recebido ? 'pagos' : 'no Contas a pagar'}` : 'nada a pagar'}.`,
      );
    const kp = (r as { km_particular?: number }).km_particular;
    if (tp === 'proprio' && res.fechado && kp) partes.push(`Descontados ${formatarQtd(Number(kp), 1)} km das saídas particulares feitas no meio: uso da fazenda ${formatarQtd(Math.max((rodado ?? 0) - Number(kp), 0), 1)} km.`);
    if (tp === 'proprio' && res.fechado) partes.push('Uso próprio: só registro (o custo do bem já está na fazenda).');
    // V239: particular — o dinheiro vai no fechamento do dia; a cada retorno, pergunta se encerra o uso do dia
    const rp = r as { km?: number; dia?: string; fechamento?: string | null; fechamento_id?: string };
    if (part) {
      partes.length = 0;
      const sd = (r as { saida?: number }).saida;
      partes.push(`Uso nº ${res.numero} · Saída ${sd ?? ''} (particular · ${nome}) ${res.fechado ? 'retornou' : id ? 'alterada' : 'registrada: está fora, aparece no alto da tela para dar o retorno'}.`);
      if (res.fechado && rp.km != null) partes.push(`Retorno ${sd ?? ''}: ${formatarQtd(Number(rp.km), 1)} km${res.valor ? ` · ${cobraPart ? 'a cobrar' : 'combustível (só registro)'} ${formatarMoeda(res.valor)}` : ''}.`);
      if (res.fechado) partes.push(`Acumulado do uso nº ${res.numero}: ${formatarQtd(kmAcum, 1)} km · custo ${formatarMoeda(valorAcum)}${cobrarAcum > 0 ? ` · a cobrar ${formatarMoeda(cobrarAcum)}` : ''}.`);
      if (res.fechado) partes.push(`O uso nº ${res.numero} continua aberto para outras saídas no dia; se não encerrar, fecha sozinho às 23:59.`);
      if (rp.fechamento === 'refeito') partes.push('O fechamento do dia foi refeito com a alteração.');
      if (rp.fechamento === 'reaberto') partes.push('O dia estava fechado e foi reaberto (há saída fora).');
    }
    setAviso(partes.join(' '));
    const vid = veiculoId;
    limpar();
    recarregar();
    if (part && res.fechado && vid && rp.fechamento_id && rp.fechamento !== 'refeito') {
      const alvo = { fechId: rp.fechamento_id, nome };
      Alert.alert(
        `Encerrar o uso nº ${res.numero} do dia?`,
        `${nome} · ${doBanco(rp.dia)}: até aqui ${formatarQtd(kmAcum, 1)} km · custo ${formatarMoeda(valorAcum)}. Encerrar agora? Se ainda pode haver outra saída hoje, deixe aberto: a próxima entra como nova saída no mesmo uso, e o sistema encerra sozinho às 23:59.`,
        [
          { text: 'Deixar aberto', style: 'cancel' },
          { text: 'Encerrar agora', onPress: () => setFechDia(alvo) },
        ],
      );
    }
  }

  function excluir() {
    Alert.alert('Excluir', `Excluir o uso nº ${numero}? O que ele lançou no Contas a receber/pagar e no estoque sai junto.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('excluir_uso_frota', { p_id: id });
          if (error) return setErro(traduzirErro(error));
          setAviso(`Uso nº ${numero} excluído.`);
          limpar();
          recarregar();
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

  const abas = <AbasCadastro aba={aba} aoMudar={setAba} rotuloCadastrar="Lançar" />;
  if (fechDia && fid) {
    return (
      <Tela>
        <FechamentoParticular
          fazendaId={fid}
          fechamentoId={fechDia.fechId}
          nomeVeiculo={fechDia.nome}
          semFin={semFin}
          aoConcluir={(m) => {
            setFechDia(null);
            setAviso(m);
            recarregar();
          }}
          aoVoltar={() => setFechDia(null)}
        />
      </Tela>
    );
  }
  if (aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaUsos aoAbrir={(x) => abrir(x)} />
      </Tela>
    );
  }

  const precoRotulo = cob === 'km' ? 'R$ por km' : cob === 'hora' ? 'R$ por hora' : cob === 'diaria' ? 'R$ por diária' : cob === 'combustivel' ? `Combustível por ${un}` : 'Preço';
  const qtdTexto =
    qtdCobranca == null
      ? cob === 'diaria'
        ? 'Dias: dê o retorno'
        : `Falta o ${nomeMed.toLowerCase()} ${terceiro ? 'ou os apontamentos' : 'do retorno'}`
      : `${formatarQtd(qtdCobranca, 2)} ${cob === 'diaria' ? (qtdCobranca === 1 ? 'diária' : 'diárias') : un}`;
  const esperando = part && !!veiculo && !id && !escolheu;
  const rotIni = terceiro ? 'Chegou na fazenda' : part ? `Saída ${seqAtual ?? ''}` : 'Saída';
  const rotFim = terceiro ? 'Fim do serviço (foi embora)' : part ? `Retorno ${seqAtual ?? ''}` : 'Retorno';

  return (
    <Tela>
      {abas}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      {!id && fora.length > 0 && (
        <View style={estilos.fora}>
          <Text style={estilos.foraTitulo}>Fora agora ({fora.length}) · toque para dar o retorno</Text>
          {fora.map((u) => {
            const i = partesBR(u.inicio_em);
            const horas = (Date.now() - Date.parse(u.inicio_em)) / 3600000;
            return (
              <Pressable key={u.id} onPress={() => abrir(u.id, true)} style={({ pressed }) => [estilos.foraItem, pressed && { opacity: 0.7 }]}>
                <Ionicons name="return-down-back-outline" size={18} color={cores.primaria} />
                <Text style={estilos.foraTexto}>
                  <Text style={{ fontWeight: '800' }}>
                    Uso nº {u.numero}
                    {u.saida_seq ? ` · Saída ${u.saida_seq}` : ''} · {um(u.veiculo)?.nome ?? u.bem_terceiro}
                  </Text>
                  {` · ${ROTULO_TIPO_USO[u.tipo]}${um(u.pessoa)?.nome ? ` · ${um(u.pessoa).nome}` : u.quem_usa ? ` · ${u.quem_usa}` : ''} · desde ${i.data} ${i.hora}`}
                  {horas > 24 ? `  (${Math.floor(horas / 24)} dia${horas >= 48 ? 's' : ''})` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {!id && pendentes.length > 0 && (
        <View style={estilos.fora}>
          <Text style={estilos.foraTitulo}>Usos particulares abertos ({pendentes.length}) · toque para ver ou encerrar</Text>
          {pendentes.map((p) => (
            <Pressable key={p.fechId} onPress={() => setFechDia({ fechId: p.fechId, nome: p.nome })} style={({ pressed }) => [estilos.foraItem, pressed && { opacity: 0.7 }]}>
              <Ionicons name="lock-closed-outline" size={18} color={cores.primaria} />
              <Text style={estilos.foraTexto}>
                <Text style={{ fontWeight: '800' }}>
                  Uso nº {p.numero} · {p.nome} · {doBanco(p.dia)}
                  {p.resp ? ` · ${p.resp}` : ''}
                </Text>
                {` · ${p.saidas} saída${p.saidas === 1 ? '' : 's'}${p.fora ? ` (${p.fora} fora)` : ''} · ${formatarQtd(p.km, 1)} km · ${formatarMoeda(p.valor)}`}
              </Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={estilos.linha}>
        <View style={estilos.numero}>
          <Text style={estilos.numeroRotulo}>Uso nº</Text>
          <Text style={estilos.numeroValor}>{id ? numero : part && diaFech ? diaFech.numero : proxNum ?? '…'}</Text>
          {part && <Text style={estilos.numeroRotulo}>Saída {seqAtual ?? ''}</Text>}
        </View>
        {id ? (
          <Text style={[estilos.link, { paddingTop: 14 }]} onPress={limpar}>
            Sair deste e lançar outro
          </Text>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Abrir o uso nº" value={alterarNum} onChangeText={(t) => setAlterarNum(t.replace(/\D/g, ''))} keyboardType="number-pad" />
            </View>
            <View style={{ width: 100, paddingTop: 26 }}>
              <Botao titulo="Abrir" tipo="secundario" onPress={abrirPorNumero} />
            </View>
          </>
        )}
      </View>

      <Escolha rotulo="Tipo de uso" opcoes={TIPOS_USO.map((t) => ({ valor: t.valor, rotulo: t.rotulo }))} valor={tipo} aoMudar={(v) => v.length && setTipo(v)} />
      <Text style={estilos.nota}>{TIPOS_USO.find((t) => t.valor === tp)?.explica}</Text>

      {/* ---------- o bem ---------- */}
      {terceiro ? (
        <>
          <CampoPessoaBusca rotulo="Fornecedor (dono da máquina) *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="fornecedor" erro={erros.pessoa} />
          <View style={estilos.linha}>
            <View style={{ flex: 2 }}>
              <Campo rotulo="Máquina ou veículo *" value={bemT} onChangeText={setBemT} placeholder="Ex.: Retroescavadeira JCB, caminhão caçamba" erro={erros.bem} />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Placa / série" value={placaT} onChangeText={(t) => setPlacaT(t.toUpperCase())} autoCapitalize="characters" />
            </View>
          </View>
          <Escolha
            rotulo="Controla por"
            opcoes={[
              { valor: 'horas', rotulo: 'Horímetro (h)' },
              { valor: 'km', rotulo: 'Hodômetro (km)' },
              { valor: 'nenhum', rotulo: 'Não tem' },
            ]}
            valor={medidorT}
            aoMudar={(v) => v.length && setMedidorT(v)}
          />
        </>
      ) : (
        <>
          <SeletorLista rotulo="Veículo ou máquina da fazenda *" valorId={veiculoId} aoMudar={setVeiculoId} carregar={carregarVeiculosLista} dicaBusca="Nome, código ou placa" erro={erros.veiculo} vazio="Nenhum bem na Frota. Cadastre no Imobilizado marcando “Controlar na Frota”." />
          {veiculo && med !== 'nenhum' && (
            <Text style={estilos.nota}>
              Última leitura: {textoLeitura(atual?.leitura, med)}
              {atual?.data ? ` em ${doBanco(atual.data)}` : ''}
            </Text>
          )}
          {custo && textoCusto(custo) && <Text style={estilos.nota}>{textoCusto(custo)}</Text>}
          {tp === 'cedido' && <CampoPessoaBusca rotulo="Cedido para (cliente) *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" erro={erros.pessoa} />}
          {part && veiculo && !id && !escolheu && (
            <View style={estilos.caixa}>
              <Text style={estilos.rotuloMenor}>Abrir o uso nº?</Text>
              {usosVei == null ? (
                <ActivityIndicator color={cores.primaria} />
              ) : (
                usosVei.map((f) => {
                  const s = f.saidas ?? [];
                  const foraN = s.filter((x: any) => !x.fim_em).length;
                  return (
                    <Pressable key={f.id} onPress={() => escolherUso(f)} style={({ pressed }) => [estilos.foraItem, pressed && { opacity: 0.7 }]}>
                      <Ionicons name="folder-open-outline" size={18} color={cores.primaria} />
                      <Text style={estilos.foraTexto}>
                        <Text style={{ fontWeight: '800' }}>Uso nº {f.numero}</Text>
                        {` · ${doBanco(f.data)}${f.responsavel ? ` · ${f.responsavel}` : ''} · ${s.length} saída${s.length === 1 ? '' : 's'}${foraN ? ` (${foraN} fora)` : ''}${f.encerrado ? ' · encerrado (reabre)' : ''}`}
                      </Text>
                    </Pressable>
                  );
                })
              )}
              <Botao titulo={`Pular: abrir um uso novo${proxNum ? ` (nº ${proxNum})` : ''}`} tipo="secundario" onPress={() => (setUsoId(null), setEscolheu(true))} />
              <Text style={estilos.nota}>O uso é de um responsável só. Outra pessoa usando o veículo: pule e abra um uso novo.</Text>
            </View>
          )}
          {part && veiculo && escolheu && (
            <>
              {usoId ? (
                <Text style={estilos.destaque}>Quem está usando: {quemUsa || '—'}</Text>
              ) : (
                <Campo
                  rotulo="Quem está usando (responsável pelo uso) *"
                  value={quemUsa}
                  onChangeText={(t) => {
                    setQuemUsa(t);
                    if (!motEditado) setMotoristaNome(t);
                  }}
                  placeholder="Nome do sócio, filho, parente, funcionário…"
                  erro={erros.quemUsa}
                />
              )}
              {usoId && <Text style={estilos.nota}>Outro responsável? Volte e abra um uso novo.</Text>}

              <Secao titulo={`Cobrança do uso${usoId ? ` nº ${diaFech?.numero ?? ''}` : ' (combinada na abertura)'}`} />
              <Escolha
                rotulo="Vai cobrar?"
                opcoes={[
                  { valor: 'sim', rotulo: 'Sim (Contas a receber)' },
                  { valor: 'nao', rotulo: 'Não (só registro)' },
                ]}
                valor={ressarcir}
                aoMudar={(v) => v.length && setRessarcir(v)}
              />
              {cobraPart && (
                <>
                  <CampoPessoaBusca rotulo="Quem vai pagar *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" erro={erros.pessoa} />
                  <Escolha
                    rotulo="Forma"
                    opcoes={[
                      { valor: 'combustivel', rotulo: 'Combustível gasto' },
                      { valor: 'km', rotulo: `Valor por ${un} rodado` },
                    ]}
                    valor={cobPart}
                    aoMudar={(v) => v.length && setCobPart(v)}
                  />
                  <View style={estilos.linha}>
                    {cobPart[0] === 'km' && (
                      <View style={{ flex: 1 }}>
                        <Campo rotulo={`Vr. por ${un} rodado *`} value={preco} onChangeText={(t) => setPreco(agruparDigitacao(t))} keyboardType="decimal-pad" erro={erros.precoKm} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="Prazo para pagar (dias)" value={prazoPart} onChangeText={(t) => setPrazoPart(t.replace(/\D/g, ''))} keyboardType="number-pad" />
                    </View>
                  </View>
                </>
              )}
              {porKm != null && (
                <Text style={estilos.nota}>
                  Combustível por {un} hoje: {formatarNumero(n(precoLitro)!, 4)} o litro ÷ {formatarNumero(n(consumo)!, 2)} {un}/L = {formatarNumero(porKm, 4)} por {un}. O valor final sai no fechamento do uso.
                </Text>
              )}
              <Text style={estilos.nota}>Sem encerrar, o uso fecha sozinho às 23:59 e lança esta cobrança.</Text>

              <Text style={estilos.rotuloMenor}>
                Uso nº {diaFech?.numero ?? proxNum ?? ''} · {veiculo.nome} ·{' '}
                {diaFech?.encerrado ? `encerrado${diaFech.automatico ? ' (automático às 23:59)' : ''} — a nova saída reabre o uso` : diaSaidas.length ? 'aberto' : 'abrindo agora'}
              </Text>
              {!diaSaidas.length && <Text style={estilos.nota}>Esta será a Saída 01. Cada saída tem o seu retorno com o mesmo nº.</Text>}
              <TabelaSaidas saidas={diaSaidas} atualId={id} aoTocar={(u) => (u.id === id ? null : abrir(u.id, !u.fim_em))} />
              {diaSaidas.length > 0 && (
                <>
                  <Text style={estilos.destaque}>
                    Acumulado do uso: {formatarQtd(kmAcum, 1)} {un} · custo {formatarMoeda(valorAcum)}
                  </Text>
                  {retornou && !diaSaidas.some((u) => u.id === id && u.fim_em) && <Text style={estilos.nota}>Já inclui esta saída ({formatarQtd(kmEsta, 1)} {un}).</Text>}
                  <Text style={estilos.link} onPress={() => diaFech && setFechDia({ fechId: diaFech.id, nome: veiculo.nome })}>
                    {diaFech?.encerrado ? 'Ver o fechamento do uso' : `Fechar o uso nº ${diaFech?.numero ?? ''}`}
                  </Text>
                </>
              )}
            </>
          )}
        </>
      )}
      {!esperando && (
        <>
      {part ? (
        <Campo
          rotulo="Motorista / operador"
          value={motoristaNome}
          onChangeText={(t) => {
            setMotoristaNome(t);
            setMotEditado(true);
          }}
          placeholder="O mesmo de quem está usando"
        />
      ) : (
        <CampoPessoaBusca rotulo={terceiro ? 'Operador / motorista (se souber)' : 'Motorista / operador'} valorId={motoristaId} aoMudar={setMotoristaId} tipoNovo="funcionario" />
      )}
      <Campo rotulo={terceiro ? 'Serviço' : 'Descrição da viagem ou do serviço'} value={descricao} onChangeText={setDescricao} multiline style={{ minHeight: 56, paddingTop: 12, textAlignVertical: 'top' }} />

      {/* ---------- saída ---------- */}
      <Secao titulo={rotIni} />
      <View style={estilos.linha}>
        <View style={{ flex: 1.3 }}>
          <CampoData rotulo="Data *" valor={iniData} aoMudar={setIniData} erro={erros.ini} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Hora" value={iniHora} onChangeText={(t) => setIniHora(mascaraHora(t))} keyboardType="number-pad" placeholder="hh:mm" />
        </View>
      </View>
      {med !== 'nenhum' && (
        <View style={estilos.linha}>
          <View style={{ flex: 1.3 }}>
            <Campo rotulo={`${nomeMed} (${un})${terceiro ? '' : ' *'}`} value={leitIni} onChangeText={(t) => setLeitIni(agruparDigitacao(t))} keyboardType="decimal-pad" erro={erros.leitIni} />
          </View>
          <View style={{ flex: 1, paddingTop: 26 }}>
            <Botao titulo={lendoFoto === 'ini' ? 'Lendo…' : 'Foto do painel'} tipo="secundario" carregando={lendoFoto === 'ini'} onPress={() => lerPainel('ini')} />
          </View>
        </View>
      )}
      <Escolha rotulo="Tanque" opcoes={NIVEIS_TANQUE} valor={tanqueIni} aoMudar={(v) => setTanqueIni(tanqueIni[0] === v[0] ? [] : v)} />
      <Campo rotulo="Avarias / observações da vistoria" value={avariasIni} onChangeText={setAvariasIni} placeholder="Ex.: risco na porta direita; pneu traseiro gasto" />
      <FotoAnexo rotulo={terceiro ? 'da chegada' : 'da saída'} pasta="frota" valor={fotoIni} aoMudar={setFotoIni} aoErro={setErro} />

      {/* ---------- apontamentos (serviço de vários dias) ---------- */}
      {(terceiro || tp === 'cedido') && (
        <>
          <Secao titulo="Apontamentos por dia (opcional)" />
          <Text style={estilos.nota}>Serviço de vários dias: lance cada dia aqui e feche no fim com um título só. Com apontamentos, a cobrança usa a soma deles.</Text>
          {aponts.map((a) => (
            <View key={a.chave} style={estilos.caixa}>
              <View style={estilos.linha}>
                <View style={{ flex: 1.3 }}>
                  <CampoData rotulo="Dia" valor={a.data} aoMudar={(v) => mudarAp(a.chave, 'data', v)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Início" value={a.ini} onChangeText={(t) => setAponts(aponts.map((x) => (x.chave === a.chave ? horasAp(x, mascaraHora(t), x.fim) : x)))} keyboardType="number-pad" placeholder="hh:mm" />
                </View>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Fim" value={a.fim} onChangeText={(t) => setAponts(aponts.map((x) => (x.chave === a.chave ? horasAp(x, x.ini, mascaraHora(t)) : x)))} keyboardType="number-pad" placeholder="hh:mm" />
                </View>
              </View>
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <Campo rotulo={med === 'nenhum' ? 'Quantidade' : un === 'h' ? 'Horas' : 'Km'} value={a.qtd} onChangeText={(t) => mudarAp(a.chave, 'qtd', agruparDigitacao(t))} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 2 }}>
                  <Campo rotulo="O que fez" value={a.desc} onChangeText={(t) => mudarAp(a.chave, 'desc', t)} />
                </View>
                <Pressable onPress={() => setAponts(aponts.filter((x) => x.chave !== a.chave))} style={{ paddingTop: 34 }} accessibilityLabel="Tirar o dia">
                  <Ionicons name="trash-outline" size={20} color={cores.erro} />
                </Pressable>
              </View>
            </View>
          ))}
          {erros.aponts && <Text style={estilos.erro}>{erros.aponts}</Text>}
          <Text style={estilos.link} onPress={() => setAponts([...aponts, { chave: chave(), data: aponts.length ? somarDias(aponts[aponts.length - 1].data, 1) : iniData, ini: '', fim: '', qtd: '', desc: '' }])}>
            + Lançar um dia
          </Text>
          {somaAponts > 0 && (
            <Text style={estilos.destaque}>
              Soma: {formatarQtd(somaAponts, 2)} {med === 'nenhum' ? '' : un} em {new Set(aponts.map((a) => a.data)).size} dia(s)
            </Text>
          )}
        </>
      )}

      {/* ---------- retorno ---------- */}
      <Secao titulo={rotFim} />
      {!retornou ? (
        <Botao
          titulo={terceiro ? 'Informar o fim do serviço' : 'Dar o retorno agora'}
          tipo="secundario"
          onPress={() => {
            const a = agoraBR();
            setRetornou(true);
            setFimData(a.data);
            setFimHora(a.hora);
          }}
        />
      ) : (
        <>
          <View style={estilos.linha}>
            <View style={{ flex: 1.3 }}>
              <CampoData rotulo="Data *" valor={fimData} aoMudar={setFimData} erro={erros.fim} />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Hora" value={fimHora} onChangeText={(t) => setFimHora(mascaraHora(t))} keyboardType="number-pad" placeholder="hh:mm" />
            </View>
          </View>
          {med !== 'nenhum' && (
            <View style={estilos.linha}>
              <View style={{ flex: 1.3 }}>
                <Campo rotulo={`${nomeMed} (${un})`} value={leitFim} onChangeText={(t) => setLeitFim(agruparDigitacao(t))} keyboardType="decimal-pad" erro={erros.leitFim} />
              </View>
              <View style={{ flex: 1, paddingTop: 26 }}>
                <Botao titulo={lendoFoto === 'fim' ? 'Lendo…' : 'Foto do painel'} tipo="secundario" carregando={lendoFoto === 'fim'} onPress={() => lerPainel('fim')} />
              </View>
            </View>
          )}
          {part && med === 'nenhum' && (
            <>
              <Campo rotulo="Km rodados nesta saída *" value={kmManual} onChangeText={(t) => setKmManual(agruparDigitacao(t))} keyboardType="decimal-pad" erro={erros.kmManual} />
              <Text style={estilos.nota}>Este bem está sem hodômetro no cadastro da Frota. Marcando “Hodômetro (km)” lá, os km saem sozinhos da saída e do retorno.</Text>
            </>
          )}
          {part && kmPart != null && (
            <View style={estilos.caixa}>
              <Text style={estilos.destaque}>
                Retorno {seqAtual ?? ''}: {formatarQtd(kmPart, 1)} {un} percorridos{valorCalc != null ? ` · custo ${formatarMoeda(valorCalc)}` : ''}
              </Text>
              <Text style={estilos.parA}>
                Acumulado do uso nº {diaFech?.numero ?? proxNum ?? ''}: {formatarQtd(kmAcum, 1)} {un} · custo {formatarMoeda(valorAcum)}
                {cobrarAcum > 0 ? ` · a cobrar ${formatarMoeda(cobrarAcum)}` : ''}
              </Text>
            </View>
          )}
          {rodado != null && !part && (
            <Text style={estilos.destaque}>
              Rodou {formatarQtd(rodado, 1)} {un}
              {custo?.total && !terceiro ? ` · custo estimado ${formatarMoeda(rodado * custo.total)}` : ''}
            </Text>
          )}
          <Escolha rotulo="Tanque" opcoes={NIVEIS_TANQUE} valor={tanqueFim} aoMudar={(v) => setTanqueFim(tanqueFim[0] === v[0] ? [] : v)} />
          {tanqueIni[0] && tanqueFim[0] && NIVEIS_TANQUE.findIndex((x) => x.valor === tanqueFim[0]) < NIVEIS_TANQUE.findIndex((x) => x.valor === tanqueIni[0]) && (
            <Text style={estilos.alerta}>Voltou com menos combustível do que saiu ({tanqueIni[0]} → {tanqueFim[0]}).</Text>
          )}
          <Campo rotulo="Avarias na volta" value={avariasFim} onChangeText={setAvariasFim} placeholder="Em branco = voltou como saiu" />
          <FotoAnexo rotulo={terceiro ? 'do fim do serviço' : 'do retorno'} pasta="frota" valor={fotoFim} aoMudar={setFotoFim} aoErro={setErro} />
          {!id && (
            <Text style={estilos.link} onPress={() => setRetornou(false)}>
              Ainda não voltou (deixar fora)
            </Text>
          )}
        </>
      )}

      {/* ---------- centro de custo ---------- */}
      {(tp === 'proprio' || terceiro) && (
        <>
          <Secao titulo={terceiro ? 'Centro de custo *' : 'Centro de custo (onde o bem trabalhou)'} />
          <RateioCentros linhas={rateio} aoMudar={setRateio} carregar={carregarCentros} valor={terceiro ? valorNum || null : null} erro={erros.rateio} vazio="Nenhum centro de custo nesta fazenda." />
          {tp === 'proprio' && <Text style={estilos.nota}>Só para o relatório de uso (km/horas por centro). O combustível e a manutenção já entram pelos abastecimentos e manutenções: não conta duas vezes.</Text>}
          {terceiro && <Text style={estilos.nota}>Serviço na lavoura: se as horas já estão lançadas na Atividade agrícola, não lance o valor aqui também.</Text>}
        </>
      )}

      {/* ---------- cobrança ---------- */}
      {tp !== 'proprio' && !part && (
        <>
          <Secao titulo={terceiro ? 'Quanto vai pagar' : tp === 'particular' ? 'Custo do uso particular' : 'Cobrança'} />
          {tp === 'particular' && (
            <Escolha
              rotulo="Vai ressarcir?"
              opcoes={[
                { valor: 'sim', rotulo: 'Sim (Contas a receber)' },
                { valor: 'nao', rotulo: 'Não (só registro)' },
              ]}
              valor={ressarcir}
              aoMudar={(v) => v.length && setRessarcir(v)}
            />
          )}
          {naoRessarcir && <Text style={estilos.nota}>Empréstimo sem ressarcimento (amigo, funcionário): fica só o registro do uso. Não gera despesa para os sócios nem lançamento no financeiro.</Text>}
          {!naoRessarcir && (
          <>
          <Escolha rotulo="Forma" opcoes={cobs} valor={[cob]} aoMudar={(v) => v.length && (setCobranca(v), setValorEditado(false))} />
          {cob !== 'sem' && cob !== 'fechado' && (
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Campo rotulo={precoRotulo} value={preco} onChangeText={(t) => (setPreco(agruparDigitacao(t)), setValorEditado(false))} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1, paddingTop: 30 }}>
                <Text style={estilos.destaque}>× {qtdTexto}</Text>
              </View>
            </View>
          )}
          {cob === 'combustivel' && <Text style={estilos.nota}>Combustível por {un} = consumo médio × preço do litro (dos abastecimentos). Pode alterar.</Text>}
          {(tp === 'cedido' || tp === 'particular') && cob !== 'sem' && (
            <Text style={estilos.nota}>É ressarcimento de despesas: entra a crédito das contas de combustível{cob === 'combustivel' ? '' : ' e de manutenção (pela proporção dos gastos do bem)'}, não como receita.</Text>
          )}
          {cob !== 'sem' && (
            <CampoMoeda
              rotulo={`Valor${cob === 'fechado' ? ' *' : ' (pode alterar)'}`}
              valor={valor}
              aoMudar={(t) => {
                setValor(t);
                setValorEditado(true);
              }}
              erro={erros.valor}
            />
          )}

          </>
          )}

          {terceiro && (
            <>
              <Text style={estilos.rotuloMenor}>Diesel do tanque da fazenda entregue a ele (abate do valor)</Text>
              <View style={estilos.linha}>
                <View style={{ flex: 2 }}>
                  <SeletorLista rotulo="Combustível do estoque" valorId={dieselIns} aoMudar={setDieselIns} carregar={carregarCombustiveis} erro={erros.diesel} permitirLimpar vazio="Nenhum combustível no estoque desta fazenda." />
                </View>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Litros" value={dieselLit} onChangeText={(t) => setDieselLit(agruparDigitacao(t))} keyboardType="decimal-pad" />
                </View>
              </View>
              {(n(dieselLit) ?? 0) > 0 && <Text style={estilos.nota}>Sai do estoque pelo custo médio e é descontado do que vai pagar (encontro de contas).</Text>}
              <Campo rotulo="Nº do recibo / nota" value={documento} onChangeText={setDocumento} autoCapitalize="characters" />
            </>
          )}

          {cob !== 'sem' && valorNum > 0 && (
            <>
              {tp === 'particular' && ressarcir[0] === 'sim' && <CampoPessoaBusca rotulo="Quem vai pagar *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" erro={erros.pessoa} />}
              {!naoRessarcir && (
                <>
                  <Escolha
                    rotulo={terceiro ? 'Pagamento' : 'Recebimento'}
                    opcoes={[
                      { valor: 'prazo', rotulo: terceiro ? 'A pagar' : 'A receber' },
                      ...(semFin ? [] : [{ valor: 'avista', rotulo: terceiro ? 'Paguei na hora' : 'Recebi na hora' }]),
                    ]}
                    valor={receber}
                    aoMudar={(v) => v.length && setReceber(v)}
                  />
                  {receber[0] === 'avista' ? (
                    <SeletorLista rotulo={terceiro ? 'De onde saiu o dinheiro *' : 'Onde entrou o dinheiro *'} valorId={contaId} aoMudar={setContaId} carregar={carregarBancos} erro={erros.conta} />
                  ) : (
                    <View style={estilos.linha}>
                      <View style={{ flex: 1 }}>
                        <Campo rotulo="Prazo (dias)" value={prazoDias} onChangeText={(t) => setPrazoDias(t.replace(/\D/g, ''))} keyboardType="number-pad" />
                      </View>
                      <View style={{ flex: 1.3 }}>
                        <CampoData rotulo="Vencimento *" valor={venc} aoMudar={(v) => (setVenc(v), setPrazoDias(''))} erro={erros.venc} />
                      </View>
                    </View>
                  )}
                  {!retornou && <Text style={estilos.nota}>O título só é lançado quando der o {terceiro ? 'fim do serviço' : 'retorno'}.</Text>}
                </>
              )}
            </>
          )}
        </>
      )}

      <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline style={{ minHeight: 56, paddingTop: 12, textAlignVertical: 'top' }} />
      <Botao titulo={id ? 'Salvar' : retornou ? (part ? 'Gravar saída e retorno' : 'Lançar uso') : terceiro ? 'Registrar chegada' : 'Registrar saída'} onPress={salvar} carregando={salvando} />
        </>
      )}
      {id && <Botao titulo="Excluir uso" tipo="perigo" onPress={excluir} />}
    </Tela>
  );
}

function Par({ a, b, forte }: { a: string; b: string; forte?: boolean }) {
  return (
    <View style={estilos.par}>
      <Text style={[estilos.parA, forte && { fontWeight: '800', color: cores.texto }]}>{a}</Text>
      <Text style={[estilos.parB, forte && { fontWeight: '800' }]}>{b}</Text>
    </View>
  );
}

function periodo(p: string): { de: string; ate: string } {
  const hoje = hojeBanco();
  const [a, m] = hoje.split('-').map(Number);
  const iso = (ano: number, mes: number, dia: number) => new Date(Date.UTC(ano, mes - 1, dia)).toISOString().slice(0, 10);
  if (p === 'mes_passado') return { de: iso(a, m - 1, 1), ate: iso(a, m, 0) };
  if (p === 'ano') return { de: `${a}-01-01`, ate: hoje };
  if (p === '12m') return { de: iso(a, m - 11, 1), ate: hoje };
  return { de: `${hoje.slice(0, 7)}-01`, ate: hoje };
}

/** Consulta: os usos do período por tipo, com os totais por bem e por terceiro. Tocando, abre. */
function ConsultaUsos({ aoAbrir }: { aoAbrir: (id: string) => void }) {
  const { fazendaAtiva } = useSessao();
  const [per, setPer] = useState<string[]>(['mes']);
  const [filtro, setFiltro] = useState<string[]>(['todos']);
  const [lista, setLista] = useState<any[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const { de, ate } = periodo(per[0]);

  useEffect(() => {
    setLista(null);
    (async () => {
      try {
        let q = supabase
          .from('frota_usos')
          .select('*, veiculo:frota_veiculos ( nome ), pessoa:pessoas!frota_usos_pessoa_id_fkey ( nome ), motorista:pessoas!frota_usos_motorista_id_fkey ( nome ), rateios:frota_uso_rateios ( percentual, centro:centros_custo ( codigo, nome ) )')
          .eq('fazenda_id', fazendaAtiva?.id)
          .gte('inicio_em', `${de}T00:00:00-03:00`)
          .lte('inicio_em', `${ate}T23:59:59-03:00`)
          .order('inicio_em', { ascending: false });
        if (filtro[0] !== 'todos') q = q.eq('tipo', filtro[0]);
        setLista(await consulta<any[]>(q));
      } catch (e) {
        setErro(traduzirErro(e));
        setLista([]);
      }
    })();
  }, [de, ate, filtro, fazendaAtiva?.id]);

  const unid = (u: any) => (u.medidor === 'horas' ? 'h' : u.medidor === 'km' ? 'km' : '');
  const uso = (u: any) => (u.tipo === 'proprio' && u.quantidade != null ? Number(u.quantidade) : u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : u.cobranca !== 'diaria' && u.quantidade != null ? Number(u.quantidade) : 0);
  const resumo = useMemo(() => {
    const porBem: Record<string, { nome: string; un: string; usos: number; qtd: number; proprio: number; cedido: number; particular: number; receita: number }> = {};
    const porTerc: Record<string, { nome: string; usos: number; qtd: string; valor: number }> = {};
    const porCentro: Record<string, { nome: string; qtd: number; un: string }> = {};
    for (const u of lista ?? []) {
      const q = uso(u);
      if (u.tipo === 'terceiro') {
        const k = um(u.pessoa)?.nome ?? '—';
        porTerc[k] = porTerc[k] ?? { nome: k, usos: 0, qtd: '', valor: 0 };
        porTerc[k].usos++;
        porTerc[k].valor += Number(u.valor ?? 0);
        continue;
      }
      const k = um(u.veiculo)?.nome ?? '—';
      const b = (porBem[k] = porBem[k] ?? { nome: k, un: unid(u), usos: 0, qtd: 0, proprio: 0, cedido: 0, particular: 0, receita: 0 });
      b.usos++;
      b.qtd += q;
      if (u.tipo === 'proprio') b.proprio += q;
      if (u.tipo === 'cedido') b.cedido += q;
      if (u.tipo === 'particular') b.particular += q;
      if (u.tipo === 'cedido' || (u.tipo === 'particular' && u.ressarcir)) b.receita += Number(u.valor ?? 0);
      if (u.tipo === 'proprio') {
        for (const r of u.rateios ?? []) {
          const c = um(r.centro);
          const ck = `${c?.codigo ?? ''} ${c?.nome ?? ''}`.trim() + ` (${unid(u)})`;
          porCentro[ck] = porCentro[ck] ?? { nome: ck, qtd: 0, un: unid(u) };
          porCentro[ck].qtd += (q * Number(r.percentual)) / 100;
        }
      }
    }
    return { porBem: Object.values(porBem), porTerc: Object.values(porTerc), porCentro: Object.values(porCentro) };
  }, [lista]);

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Escolha
        rotulo="Período (pela saída)"
        opcoes={[
          { valor: 'mes', rotulo: 'Este mês' },
          { valor: 'mes_passado', rotulo: 'Mês passado' },
          { valor: 'ano', rotulo: 'Este ano' },
          { valor: '12m', rotulo: '12 meses' },
        ]}
        valor={per}
        aoMudar={(v) => v.length && setPer(v)}
      />
      <Escolha rotulo="Tipo" opcoes={[{ valor: 'todos', rotulo: 'Todos' }, ...TIPOS_USO.map((t) => ({ valor: t.valor, rotulo: t.rotulo }))]} valor={filtro} aoMudar={(v) => v.length && setFiltro(v)} />
      {!lista && <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />}
      {lista && lista.length === 0 && <Vazio icone="car-sport-outline" texto="Nenhum uso neste período." />}
      {lista && lista.length > 0 && (
        <>
          {resumo.porBem.length > 0 && (
            <View style={estilos.resultado}>
              <Text style={estilos.resTitulo}>Por bem da fazenda</Text>
              {resumo.porBem.map((b) => (
                <View key={b.nome} style={{ gap: 2 }}>
                  <Par a={`${b.nome} (${b.usos})`} b={`${formatarQtd(b.qtd, 1)} ${b.un}`} forte />
                  <Text style={estilos.nota}>
                    {[b.proprio ? `próprio ${formatarQtd(b.proprio, 1)}` : null, b.cedido ? `cedido ${formatarQtd(b.cedido, 1)}` : null, b.particular ? `particular ${formatarQtd(b.particular, 1)}` : null, b.receita ? `cobrado ${formatarMoeda(b.receita)}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {resumo.porCentro.length > 0 && (
            <>
              <Secao titulo="Uso próprio por centro de custo" />
              {resumo.porCentro.map((c) => (
                <Par key={c.nome} a={c.nome} b={formatarQtd(c.qtd, 1)} />
              ))}
            </>
          )}
          {resumo.porTerc.length > 0 && (
            <>
              <Secao titulo="Serviços de terceiros" />
              {resumo.porTerc.map((t) => (
                <Par key={t.nome} a={`${t.nome} (${t.usos})`} b={formatarMoeda(t.valor)} />
              ))}
            </>
          )}
          <Secao titulo="Usos" />
          <Lista>
            {lista.map((u) => {
              const i = partesBR(u.inicio_em);
              const f = partesBR(u.fim_em);
              const q = uso(u);
              return (
                <Linha
                  key={u.id}
                  titulo={`Uso nº ${u.numero}${u.saida_seq ? ` · Saída ${u.saida_seq}` : ''} · ${um(u.veiculo)?.nome ?? u.bem_terceiro} · ${ROTULO_TIPO_USO[u.tipo]}`}
                  linhas={[
                    `${i.data} ${i.hora} → ${u.fim_em ? `${f.data} ${f.hora}` : 'FORA'}${q ? ` · ${formatarQtd(q, 1)} ${unid(u)}` : ''}`,
                    [um(u.pessoa)?.nome, u.quem_usa, u.motorista_nome && u.motorista_nome !== u.quem_usa ? u.motorista_nome : null, um(u.motorista)?.nome, u.descricao].filter(Boolean).join(' · '),
                    u.avarias_fim ? `Avarias na volta: ${u.avarias_fim}` : null,
                  ]}
                  direita={Number(u.valor) > 0 ? formatarMoeda(Number(u.valor)) : undefined}
                  onPress={() => aoAbrir(u.id)}
                />
              );
            })}
          </Lista>
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  numero: { minWidth: 90, paddingTop: 4 },
  numeroRotulo: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  numeroValor: { fontSize: tam.titulo - 4, fontWeight: '800', color: cores.cafe },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  rotuloMenor: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.cafe, marginTop: 6 },
  destaque: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  alerta: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.erro },
  erro: { fontSize: tam.pequeno, color: cores.erro },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 8 },
  fora: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 10, gap: 6 },
  foraTitulo: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.primariaEscura },
  foraItem: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingVertical: 4 },
  foraTexto: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto },
  resultado: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 12, gap: 6 },
  resTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  par: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  parA: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  parB: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
});
