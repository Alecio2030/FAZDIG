import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import CampoMoeda from '../../componentes/CampoMoeda';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import Busca from '../../componentes/Busca';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import PlanoAdaptacao from '../../componentes/PlanoAdaptacao';
import { PLANO_VAZIO, conferirPlano, lerPlano, textoModoUso, type ModoUso, type PlanoAdaptacao as Plano } from '../../lib/adaptacao';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { formatarMoeda, formatarNumero, lerNumero, moedaParaCampo, numeroParaCampo } from '../../lib/formatos';
import { limparBusca } from '../../lib/useBusca';
import { perguntar } from '../../lib/perguntar';
import { ROTULO_TIPO_ALIMENTO, TIPOS_ALIMENTO, textoComposicao } from '../../lib/dietas';
import { conferirAlimento } from '../../lib/formulacao';
import {
  ADITIVOS,
  CHAVES_EXTRAS,
  COMPOSICAO,
  MACROS,
  MICROS,
  NUTRI,
  VITAMINAS,
  composicaoDaMistura,
  lerNumeroLongo,
  textoValor,
  ndtEstimado,
  rotuloParaMs,
  type ChaveNutriente,
  type Composicao,
  type Faixas,
  type QualValor,
} from '../../lib/nutrientes';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const FONTES = [
  { valor: 'tabela', rotulo: 'Valor de tabela' },
  { valor: 'analise', rotulo: 'Análise própria' },
];
// V221: três jeitos de informar a composição
const MODOS = [
  { valor: 'ms', rotulo: 'Valores na MS' },
  { valor: 'rotulo', rotulo: 'Rótulo da ração pronta' },
  { valor: 'mistura', rotulo: 'Mistura feita na fazenda' },
];
const QUAIS = [
  { valor: 'min', rotulo: 'Mínimo' },
  { valor: 'med', rotulo: 'Médio' },
  { valor: 'max', rotulo: 'Máximo' },
];
const PRINCIPAIS = ['ms', 'pb', 'ndt', 'fdn', 'ee'] as const;
const COM_FAIXA = ['ms', 'pb', 'ndt', 'fdn', 'ee', 'ca', 'p'] as const;
type ChaveFaixa = (typeof COM_FAIXA)[number];

// V222: campos do rótulo (níveis de garantia, na matéria natural, como vem no saco), com a unidade de cada linha.
// O rótulo costuma vir em g/kg ou mg/kg ("por kg de produto"); toque na unidade para trocar (g/kg · % · mg/kg).
type GrupoRot = 'composicao' | 'macro' | 'micro' | 'vitamina' | 'aditivo';
type CampoRot = { chave: string; rotulo: string; uns: string[]; grupo: GrupoRot };
const UN_P = ['g/kg', '%', 'mg/kg'];
const UN_M = ['mg/kg', 'g/kg'];
const CAMPOS_ROTULO: CampoRot[] = [
  { chave: 'umidade', rotulo: 'Umidade (máx.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'pb', rotulo: 'Proteína bruta (mín.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'nnp', rotulo: 'NNP equiv. proteína (máx.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'ee', rotulo: 'Extrato etéreo (mín.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'fb', rotulo: 'Fibra bruta (máx.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'fda', rotulo: 'FDA (máx.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'fdn', rotulo: 'FDN (se trouxer)', uns: UN_P, grupo: 'composicao' },
  { chave: 'mm', rotulo: 'Matéria mineral (máx.)', uns: UN_P, grupo: 'composicao' },
  { chave: 'ndt', rotulo: 'NDT (se trouxer)', uns: UN_P, grupo: 'composicao' },
  { chave: 'ca', rotulo: 'Cálcio (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 'ca_max', rotulo: 'Cálcio (máx.)', uns: UN_P, grupo: 'macro' },
  { chave: 'p', rotulo: 'Fósforo (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 'na', rotulo: 'Sódio (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 'k', rotulo: 'Potássio (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 's', rotulo: 'Enxofre (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 'mg', rotulo: 'Magnésio (mín.)', uns: UN_P, grupo: 'macro' },
  { chave: 'co', rotulo: 'Cobalto', uns: UN_M, grupo: 'micro' },
  { chave: 'cu', rotulo: 'Cobre', uns: UN_M, grupo: 'micro' },
  { chave: 'iodo', rotulo: 'Iodo', uns: UN_M, grupo: 'micro' },
  { chave: 'mn', rotulo: 'Manganês', uns: UN_M, grupo: 'micro' },
  { chave: 'se', rotulo: 'Selênio', uns: UN_M, grupo: 'micro' },
  { chave: 'zn', rotulo: 'Zinco', uns: UN_M, grupo: 'micro' },
  { chave: 'cr', rotulo: 'Cromo', uns: UN_M, grupo: 'micro' },
  { chave: 'fe', rotulo: 'Ferro', uns: UN_M, grupo: 'micro' },
  { chave: 'fluor', rotulo: 'Flúor (máx.)', uns: UN_M, grupo: 'micro' },
  { chave: 'vit_a', rotulo: 'Vitamina A', uns: ['UI/kg'], grupo: 'vitamina' },
  { chave: 'vit_d', rotulo: 'Vitamina D3', uns: ['UI/kg'], grupo: 'vitamina' },
  { chave: 'vit_e', rotulo: 'Vitamina E', uns: ['UI/kg'], grupo: 'vitamina' },
  { chave: 'monensina', rotulo: 'Monensina sódica', uns: UN_M, grupo: 'aditivo' },
  { chave: 'lasalocida', rotulo: 'Lasalocida', uns: UN_M, grupo: 'aditivo' },
  { chave: 'virginiamicina', rotulo: 'Virginiamicina', uns: UN_M, grupo: 'aditivo' },
  { chave: 'levedura', rotulo: 'Saccharomyces (levedura viva)', uns: ['UFC/kg'], grupo: 'aditivo' },
  { chave: 'mos', rotulo: 'Mananoligossacarídeo (MOS)', uns: UN_M, grupo: 'aditivo' },
  { chave: 'betaglucana', rotulo: 'Betaglucanas', uns: UN_M, grupo: 'aditivo' },
];
const TITULO_GRUPO: Record<GrupoRot, string> = {
  composicao: 'Composição',
  macro: 'Macrominerais',
  micro: 'Microminerais',
  vitamina: 'Vitaminas',
  aditivo: 'Aditivos (ionóforos, probióticos, prebióticos)',
};
/** % das linhas que no cadastro ficam em % (composição e macro); as outras ficam em mg/kg, UI/kg ou UFC/kg. */
const ehPerc = (c: CampoRot) => c.grupo === 'composicao' || c.grupo === 'macro';
/** Valor do rótulo convertido para a unidade do cadastro (ainda na matéria natural). */
function rotParaCadastro(c: CampoRot, v: number, un: string): number {
  if (ehPerc(c)) return un === 'g/kg' ? v / 10 : un === 'mg/kg' ? v / 10000 : v;
  return un === 'g/kg' ? v * 1000 : v;
}
const lerRot = (c: { chave: string }, t: string) => (c.chave === 'levedura' ? lerNumeroLongo(t) : lerNumero(t));

type Componente = { chave: string; alimentoId: string | null; nome: string; perc: string; ms: number; nutri: Composicao };
let seq = 0;
const novaChave = () => `c${Date.now()}_${seq++}`;
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const num = (v: any) => (v == null || v === '' ? null : Number(v));
const vazioTexto = (): Record<string, string> => ({});

/** Linha de composição com EE e os minerais que tiver. */
function textoMinerais(a: any): string | null {
  const p = [...MACROS, ...MICROS]
    .filter((k) => a[k] != null && Number(a[k]) > 0)
    .map((k) => `${NUTRI[k].rotulo} ${formatarNumero(Number(a[k]), NUTRI[k].casas)}${NUTRI[k].unidade === '%' ? '%' : ''}`);
  return p.length ? p.join(' · ') : null;
}

/** V222: fibras, NNP, vitaminas e aditivos que o alimento tiver. */
function textoOutros(a: any): string | null {
  const p = [...COMPOSICAO, ...VITAMINAS, ...ADITIVOS]
    .filter((k) => a[k] != null && Number(a[k]) > 0)
    .map((k) => `${NUTRI[k].rotulo} ${textoValor(NUTRI[k], Number(a[k]))}${NUTRI[k].unidade === '%' ? '%' : ` ${NUTRI[k].unidade}`}`);
  return p.length ? p.join(' · ') : null;
}

/** Banco de alimentos das dietas: composição (MS, PB, NDT, FDN, EE, minerais) e preço. */
export default function AlimentoForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'AlimentoForm'>>();
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const [editId, setEditId] = useState<string | null>(null);
  const [origemBase, setOrigemBase] = useState(false);
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<string[]>(['concentrado']);
  const [fonte, setFonte] = useState<string[]>(['tabela']);
  const [modo, setModo] = useState<string[]>(['ms']);
  // valores na MS (texto dos campos)
  const [val, setVal] = useState<Record<string, string>>(vazioTexto);
  const [faixas, setFaixas] = useState<Faixas>({});
  const [qual, setQual] = useState<string[]>(['med']);
  const [verFaixa, setVerFaixa] = useState(false);
  const [verMinerais, setVerMinerais] = useState(false);
  // rótulo da ração pronta (na matéria natural)
  const [rot, setRot] = useState<Record<string, string>>(vazioTexto);
  const [unRot, setUnRot] = useState<Record<string, string>>({});
  // V222: modo de uso do fabricante (mistura, consumo, dose e adaptação)
  const [verUso, setVerUso] = useState(false);
  const [usoTexto, setUsoTexto] = useState('');
  const [usoCons, setUsoCons] = useState({ min: '', max: '' });
  const [usoDose, setUsoDose] = useState({ min: '', max: '' });
  const [usoDosePv, setUsoDosePv] = useState({ min: '', max: '' });
  const [usoMisPerc, setUsoMisPerc] = useState('');
  const [usoMisCom, setUsoMisCom] = useState<{ id: string | null; nome: string | null }>({ id: null, nome: null });
  const [usoPlano, setUsoPlano] = useState<Plano>({ ...PLANO_VAZIO });
  const [verOutros, setVerOutros] = useState(false);
  // mistura feita na fazenda
  const [comps, setComps] = useState<Componente[]>([]);
  const [preco, setPreco] = useState('');
  const [ativo, setAtivo] = useState<string[]>(['sim']);
  const [insumoId, setInsumoId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  const md = modo[0] as 'ms' | 'rotulo' | 'mistura';
  const setV = (k: string, t: string) => setVal((x) => ({ ...x, [k]: t }));
  const setR = (k: string, t: string) => setRot((x) => ({ ...x, [k]: t }));
  const unDe = (c: CampoRot) => (unRot[c.chave] && c.uns.includes(unRot[c.chave]) ? unRot[c.chave] : c.uns[0]);
  const trocarUn = (c: CampoRot) => setUnRot((u) => ({ ...u, [c.chave]: c.uns[(c.uns.indexOf(unDe(c)) + 1) % c.uns.length] }));

  const carregarTodos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('alimentos').select('*').order('nome'));
    return d.map((a) => ({ id: a.id, titulo: a.nome + (a.ativo ? '' : ' (inativo)'), detalhe: textoComposicao(a) }));
  }, []);
  const carregarComponentes = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('alimentos').select('*').eq('ativo', true).order('nome'));
    return d.filter((a) => a.id !== editId && a.modo_cadastro !== 'mistura').map((a) => ({ id: a.id, titulo: a.nome, detalhe: textoComposicao(a) }));
  }, [editId]);
  const carregarInsumos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('insumos').select('id, nome, categoria, unidade, conteudo_qtd, conteudo_medida').eq('ativo', true).order('nome'));
    return d.map((i) => ({ id: i.id, titulo: i.nome, detalhe: `${i.categoria ?? ''} · ${i.unidade ?? ''}${i.conteudo_qtd ? ` de ${numeroParaCampo(i.conteudo_qtd)} ${i.conteudo_medida ?? ''}` : ''}` }));
  }, []);

  function limpar() {
    setEditId(null);
    setOrigemBase(false);
    setNome('');
    setTipo(['concentrado']);
    setFonte(['tabela']);
    setModo(['ms']);
    setVal({});
    setFaixas({});
    setQual(['med']);
    setRot({});
    setUnRot({});
    setComps([]);
    setUsoTexto('');
    setUsoCons({ min: '', max: '' });
    setUsoDose({ min: '', max: '' });
    setUsoDosePv({ min: '', max: '' });
    setUsoMisPerc('');
    setUsoMisCom({ id: null, nome: null });
    setUsoPlano({ ...PLANO_VAZIO });
    setVerUso(false);
    setPreco('');
    setAtivo(['sim']);
    setInsumoId(null);
    setErros({});
  }

  async function escolherParaAlterar(aid: string | null) {
    setAviso(null);
    setErro(null);
    if (!aid) return limpar();
    const { data: a, error } = await supabase.from('alimentos').select('*').eq('id', aid).single();
    if (error || !a) return setErro(traduzirErro(error));
    setEditId(a.id);
    setOrigemBase(a.origem === 'base');
    setNome(a.nome);
    setTipo([a.tipo]);
    setFonte([a.fonte]);
    setModo([a.modo_cadastro ?? 'ms']);
    const v: Record<string, string> = {};
    for (const k of ['ms', 'pb', 'ndt', 'fdn', ...CHAVES_EXTRAS]) v[k] = a[k] != null ? numeroParaCampo(a[k]) : '';
    if (CHAVES_EXTRAS.some((k) => [...COMPOSICAO, ...VITAMINAS, ...ADITIVOS].includes(k) && a[k] != null)) setVerOutros(true);
    setVal(v);
    setFaixas((a.faixas as Faixas) ?? {});
    setQual([a.usar_valor ?? 'med']);
    const r: Record<string, string> = {};
    const rj = (a.rotulo as Record<string, any>) ?? {};
    for (const [k, x] of Object.entries(rj)) if (k !== '_un') r[k] = x != null ? numeroParaCampo(x) : '';
    setRot(r);
    // V222: rótulo gravado antes (sem unidade) estava em % e mg/kg
    setUnRot(rj._un ?? Object.fromEntries(CAMPOS_ROTULO.filter(ehPerc).map((c) => [c.chave, '%'])));
    const u = (a.uso as ModoUso) ?? {};
    const tx = (x: any) => (x != null ? numeroParaCampo(x) : '');
    setUsoTexto(u.texto ?? '');
    setUsoCons({ min: tx(u.consumoPvMin), max: tx(u.consumoPvMax) });
    setUsoDose({ min: tx(u.doseMinG), max: tx(u.doseMaxG) });
    setUsoDosePv({ min: tx(u.dosePvMin), max: tx(u.dosePvMax) });
    setUsoMisPerc(tx(u.misturaPerc));
    setUsoMisCom({ id: u.misturaComId ?? null, nome: u.misturaComNome ?? null });
    setUsoPlano(lerPlano(u.adaptacao));
    setVerUso(textoModoUso(u).length > 0 || !!u.texto);
    setPreco(moedaParaCampo(a.preco_kg_mn));
    setAtivo([a.ativo ? 'sim' : 'nao']);
    setInsumoId(a.insumo_id ?? null);
    if (a.modo_cadastro === 'mistura') {
      const rc = await consulta<any[]>(supabase.from('alimento_receita').select('ordem, perc_mn, comp:alimentos!alimento_receita_componente_id_fkey ( * )').eq('alimento_id', a.id).order('ordem'));
      setComps(
        rc.map((x) => {
          const c = Array.isArray(x.comp) ? x.comp[0] : x.comp;
          return { chave: novaChave(), alimentoId: c?.id ?? null, nome: c?.nome ?? '?', perc: numeroParaCampo(x.perc_mn), ms: Number(c?.ms ?? 0), nutri: nutriDe(c) };
        }),
      );
    } else setComps([]);
  }

  /** Composição de um alimento do banco (PB, NDT, FDN e os extras). */
  function nutriDe(a: any): Composicao {
    const o: Composicao = {};
    if (!a) return o;
    for (const k of ['pb', 'ndt', 'fdn', ...CHAVES_EXTRAS] as ChaveNutriente[]) o[k] = num(a[k]);
    return o;
  }

  // ---- faixa: mínimo / médio / máximo ----
  function usarFaixa(q: QualValor) {
    setQual([q]);
    setVal((x) => {
      const y = { ...x };
      for (const k of COM_FAIXA) {
        const f = faixas[k];
        const v = f?.[q] ?? f?.med;
        if (v != null) y[k] = numeroParaCampo(v);
      }
      return y;
    });
  }
  const setFaixa = (k: ChaveFaixa, lado: 'min' | 'max', t: string) =>
    setFaixas((f) => ({ ...f, [k]: { ...(f[k] ?? {}), med: f[k]?.med ?? lerNumero(val[k] ?? '') ?? null, [lado]: lerNumero(t) } }));

  // ---- rótulo: converte para a MS (V222: cada linha na sua unidade) ----
  const doRotulo = useMemo(() => {
    const mn: Record<string, number | null> = {};
    for (const c of CAMPOS_ROTULO) {
      const v = lerRot(c, rot[c.chave] ?? '');
      mn[c.chave] = v == null ? null : rotParaCadastro(c, v, unDe(c));
    }
    const umid = mn.umidade;
    const ms = umid != null ? 100 - umid : null;
    if (ms == null || ms <= 0 || ms > 100) return null;
    const c = (k: string) => rotuloParaMs(mn[k], ms);
    // cálcio: com mínimo e máximo, a média
    const caMin = c('ca');
    const caMax = c('ca_max');
    const ca = caMin != null && caMax != null ? (caMin + caMax) / 2 : caMin ?? caMax;
    const pb = c('pb') ?? 0;
    const ee = c('ee') ?? 0;
    const mm = c('mm') ?? 0;
    const nnp = c('nnp');
    const fda = c('fda');
    const fb = c('fb');
    // FDN: a do rótulo; sem ela, estimada pela FDA (× 1,6) ou pela fibra bruta (× 2,2)
    const fdnR = c('fdn');
    const fdn = fdnR ?? (fda != null ? fda * 1.6 : fb != null ? fb * 2.2 : 0);
    const fdnEstimada = fdnR == null && (fda != null || fb != null);
    const ndtR = c('ndt');
    const ndt = ndtR != null ? ndtR : ndtEstimado({ pb, ee, fdn, mm, nnp });
    const out: Record<string, number | null> = { ms, pb, ndt, fdn: Math.round(fdn * 100) / 100, ee, ca, fda, fb, mm: c('mm'), nnp };
    for (const k of [...MACROS, ...MICROS, ...VITAMINAS, ...ADITIVOS]) if (k !== 'ca') out[k] = c(k);
    return { valores: out, ndtEstimado: ndtR == null, fdnEstimada, nnp };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rot, unRot]);

  // ---- mistura: composição pela receita ----
  const daMistura = useMemo(
    () => composicaoDaMistura(comps.map((c) => ({ perc: lerNumero(c.perc) ?? 0, ms: c.ms, nutri: c.nutri }))),
    [comps],
  );
  const somaMistura = comps.reduce((s, c) => s + (lerNumero(c.perc) ?? 0), 0);
  async function addComponente(aid: string | null) {
    if (!aid) return;
    const { data: a } = await supabase.from('alimentos').select('*').eq('id', aid).single();
    if (!a) return;
    setComps((v) => [...v, { chave: novaChave(), alimentoId: a.id, nome: a.nome, perc: '', ms: Number(a.ms), nutri: nutriDe(a) }]);
  }

  /** Valores finais (na MS) que vão para o banco, conforme o modo. */
  function valoresFinais(): Record<string, number | null> {
    if (md === 'rotulo') return doRotulo?.valores ?? {};
    if (md === 'mistura') {
      const o: Record<string, number | null> = { ms: daMistura.ms };
      for (const k of ['pb', 'ndt', 'fdn', ...CHAVES_EXTRAS]) o[k] = (daMistura.nutri as any)[k] ?? null;
      return o;
    }
    const o: Record<string, number | null> = {};
    for (const k of ['ms', 'pb', 'ndt', 'fdn', ...CHAVES_EXTRAS]) o[k] = (val[k] ?? '').trim() ? lerRot({ chave: k }, val[k]) : null;
    return o;
  }

  async function salvar() {
    setErro(null);
    setAviso(null);
    const e: Record<string, string> = {};
    const v = valoresFinais();
    const pr = lerNumero(preco);
    if (!nome.trim()) e.nome = 'Informe o nome.';
    if (md === 'rotulo' && !doRotulo) e.umidade = 'Informe a umidade do rótulo.';
    if (md === 'mistura') {
      if (comps.length < 2) e.mistura = 'Escolha pelo menos 2 componentes.';
      else if (Math.abs(somaMistura - 100) > 0.5) e.mistura = `A receita soma ${formatarNumero(somaMistura, 2)}%: precisa fechar 100%.`;
    }
    const ee = v.ee ?? 0;
    if (v.ms == null || v.ms <= 0 || v.ms > 100) e.ms = 'De 0 a 100%.';
    if (v.pb == null || v.pb < 0 || v.pb > 300) e.pb = 'Informe a PB.';
    if (v.ndt == null || v.ndt < 0 || v.ndt > (ee >= 50 ? 200 : 100)) e.ndt = ee >= 50 ? 'De 0 a 200% (gordura).' : 'De 0 a 100%.';
    if (v.fdn == null || v.fdn < 0 || v.fdn > 100) e.fdn = 'De 0 a 100%.';
    for (const k of CHAVES_EXTRAS) if (v[k] != null && (v[k]! < 0 || (NUTRI[k].unidade === '%' && v[k]! > (k === 'nnp' ? 300 : 100)))) e[k] = 'Valor inválido.';
    // V222: modo de uso
    const misP = lerNumero(usoMisPerc);
    if (usoMisPerc.trim() && (misP == null || misP <= 0 || misP >= 100)) e.usoMis = 'O % na mistura vai de 0 a 100.';
    else if (misP != null && !usoMisCom.id) e.usoMis = 'Escolha com qual alimento se mistura.';
    const ePlano = conferirPlano(usoPlano);
    if (ePlano) e.usoPlano = ePlano;
    if (preco.trim() && (pr == null || pr < 0)) e.preco = 'Valor inválido.';
    setErros(e);
    if (Object.keys(e).length) return setErro(Object.values(e).length === 1 ? Object.values(e)[0] : 'Confira os campos marcados em vermelho.');
    const suspeito = conferirAlimento({ nome: nome.trim(), tipo: tipo[0], ms: v.ms!, pb: v.pb!, ndt: v.ndt!, fdn: v.fdn! });
    if (suspeito && !(await perguntar('Confira os valores', `${suspeito}. Esses valores estão fora do usual e a formulação da dieta vai usá-los assim. Gravar mesmo assim?`, 'Gravar mesmo assim', 'Corrigir'))) return;

    const rotuloJson: Record<string, any> = {};
    if (md === 'rotulo') {
      for (const c of CAMPOS_ROTULO) rotuloJson[c.chave] = (rot[c.chave] ?? '').trim() ? lerRot(c, rot[c.chave]) : null;
      rotuloJson._un = Object.fromEntries(CAMPOS_ROTULO.map((c) => [c.chave, unDe(c)]));
    }
    const nn = (t: string) => (t.trim() ? lerNumero(t) : null);
    const uso: ModoUso = {
      texto: usoTexto.trim() || null,
      consumoPvMin: nn(usoCons.min),
      consumoPvMax: nn(usoCons.max),
      doseMinG: nn(usoDose.min),
      doseMaxG: nn(usoDose.max),
      dosePvMin: nn(usoDosePv.min),
      dosePvMax: nn(usoDosePv.max),
      misturaPerc: nn(usoMisPerc),
      misturaComId: nn(usoMisPerc) != null ? usoMisCom.id : null,
      misturaComNome: nn(usoMisPerc) != null ? usoMisCom.nome : null,
      adaptacao: usoPlano.ativo ? usoPlano : null,
    };
    const registro: Record<string, unknown> = {
      nome: nome.trim(),
      tipo: tipo[0],
      fonte: md === 'ms' ? fonte[0] : md === 'rotulo' ? 'rotulo' : 'mistura',
      ms: v.ms,
      pb: v.pb,
      ndt: v.ndt,
      fdn: v.fdn,
      preco_kg_mn: pr,
      ativo: ativo[0] === 'sim',
      insumo_id: insumoId,
      modo_cadastro: md,
      usar_valor: qual[0],
      faixas: md === 'ms' ? faixas : {},
      rotulo: md === 'rotulo' ? rotuloJson : null,
      uso: textoModoUso(uso).length || uso.texto ? uso : null,
    };
    for (const k of CHAVES_EXTRAS) registro[k] = v[k] != null ? (k === 'levedura' ? Math.round(v[k]!) : Math.round(v[k]! * 1000) / 1000) : null;
    if (!editId) registro.origem = 'usuario';
    setSalvando(true);
    try {
      let aid = editId;
      if (editId) {
        const { error } = await supabase.from('alimentos').update(registro).eq('id', editId);
        if (error) throw error;
      } else {
        const { data: ins, error } = await supabase.from('alimentos').insert(registro).select('id').single();
        if (error) throw error;
        aid = ins.id;
      }
      // V221: receita da mistura
      if (aid) {
        const { error: eDel } = await supabase.from('alimento_receita').delete().eq('alimento_id', aid);
        if (eDel) throw eDel;
        if (md === 'mistura') {
          const { error: eIns } = await supabase
            .from('alimento_receita')
            .insert(comps.map((c, i) => ({ alimento_id: aid, componente_id: c.alimentoId, perc_mn: lerNumero(c.perc) ?? 0, ordem: i + 1 })));
          if (eIns) throw eIns;
        }
      }
      let extra = '';
      // V222: mistura recomendada pelo fabricante (ex.: 15% do núcleo + 85% de milho grão inteiro)
      if (aid && uso.misturaPerc && uso.misturaComId) {
        const nomeMis = `Mistura ${formatarNumero(uso.misturaPerc, 0)}% ${registro.nome} + ${formatarNumero(100 - uso.misturaPerc, 0)}% ${uso.misturaComNome ?? ''}`.trim();
        const { data: ja } = await supabase.from('alimentos').select('id').ilike('nome', nomeMis).limit(1);
        if (!ja?.length && (await perguntar('Mistura recomendada', `Cadastrar também a "${nomeMis}" para usar na dieta? No trato, ela sai do estoque pelos dois produtos.`, 'Cadastrar a mistura', 'Agora não'))) {
          const { data: duo } = await supabase.from('alimentos').select('*').in('id', [aid, uso.misturaComId]);
          const pa = (duo ?? []).find((x: any) => x.id === aid);
          const pc = (duo ?? []).find((x: any) => x.id === uso.misturaComId);
          if (pa && pc) {
            const comp = composicaoDaMistura([
              { perc: uso.misturaPerc, ms: Number(pa.ms), nutri: nutriDe(pa) },
              { perc: 100 - uso.misturaPerc, ms: Number(pc.ms), nutri: nutriDe(pc) },
            ]);
            const reg: Record<string, unknown> = { nome: nomeMis, tipo: 'concentrado', fonte: 'mistura', modo_cadastro: 'mistura', origem: 'usuario', ativo: true, ms: comp.ms, faixas: {}, usar_valor: 'med' };
            for (const k of ['pb', 'ndt', 'fdn', ...CHAVES_EXTRAS]) reg[k] = (comp.nutri as any)[k] ?? (['pb', 'ndt', 'fdn'].includes(k) ? 0 : null);
            if (uso.consumoPvMin || uso.consumoPvMax || uso.adaptacao) reg.uso = { consumoPvMin: uso.consumoPvMin, consumoPvMax: uso.consumoPvMax, adaptacao: uso.adaptacao, texto: uso.texto };
            const { data: nova, error: eM } = await supabase.from('alimentos').insert(reg).select('id').single();
            if (eM) throw eM;
            const { error: eR } = await supabase.from('alimento_receita').insert([
              { alimento_id: nova.id, componente_id: aid, perc_mn: uso.misturaPerc, ordem: 1 },
              { alimento_id: nova.id, componente_id: uso.misturaComId, perc_mn: 100 - uso.misturaPerc, ordem: 2 },
            ]);
            if (eR) throw eR;
            extra = ` Mistura cadastrada: ${nomeMis}.`;
          }
        }
      }
      setAviso(`${registro.nome} ${editId ? 'alterado' : 'cadastrado'}.${extra}`);
      limpar();
    } catch (ex) {
      setErro(traduzirErro(ex));
    } finally {
      setSalvando(false);
    }
  }

  // V149: excluir alimento cadastrado errado (se já estiver em alguma dieta ou mistura, o sistema não deixa)
  async function excluir() {
    if (!editId) return;
    setErro(null);
    setAviso(null);
    const { count } = await supabase.from('dieta_itens').select('id', { count: 'exact', head: true }).eq('alimento_id', editId);
    if (count) return setErro(`${nome} está em ${count === 1 ? '1 dieta' : `${count} dietas`}: tire das dietas antes de excluir, ou marque como inativo.`);
    const { count: cm } = await supabase.from('alimento_receita').select('id', { count: 'exact', head: true }).eq('componente_id', editId);
    if (cm) return setErro(`${nome} faz parte de ${cm === 1 ? '1 mistura' : `${cm} misturas`}: tire das misturas antes de excluir, ou marque como inativo.`);
    if (!(await perguntar('Excluir alimento', `Excluir ${nome}?`, 'Excluir', 'Cancelar'))) return;
    const { error } = await supabase.from('alimentos').delete().eq('id', editId);
    if (error) return setErro(traduzirErro(error));
    setAviso(`${nome} excluído.`);
    limpar();
  }

  const abas = <AbasCadastro aba={aba} aoMudar={setAba} />;
  if (aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaAlimentos />
      </Tela>
    );
  }

  const campoNut = (k: string, rotulo: string) => (
    <View style={{ flex: 1, minWidth: 96 }} key={k}>
      <Campo
        rotulo={rotulo}
        value={val[k] ?? ''}
        onChangeText={(t) => setV(k, t)}
        keyboardType="decimal-pad"
        erro={erros[k]}
        ajuda={faixas[k as ChaveFaixa]?.min != null && faixas[k as ChaveFaixa]?.max != null ? `${numeroParaCampo(faixas[k as ChaveFaixa]!.min!)} a ${numeroParaCampo(faixas[k as ChaveFaixa]!.max!)}` : undefined}
      />
    </View>
  );
  const temFaixa = COM_FAIXA.some((k) => faixas[k]?.min != null || faixas[k]?.max != null);
  const vf = md === 'ms' ? null : valoresFinais();

  return (
    <Tela>
      {abas}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      <SeletorLista rotulo="Alterar um alimento já cadastrado" valorId={editId} aoMudar={escolherParaAlterar} carregar={carregarTodos} permitirLimpar dicaBusca="Nome do alimento" />

      <Secao titulo={editId ? 'Alterar alimento' : 'Novo alimento'} />
      {origemBase && <Text style={estilos.nota}>Alimento da base de referência do sistema. Pode ajustar os valores para o que você tem (ou pelo laudo).</Text>}
      <Campo rotulo="Nome *" value={nome} onChangeText={setNome} autoCapitalize="sentences" placeholder="Ex.: Silagem de milho" erro={erros.nome} />
      <Escolha rotulo="Tipo" opcoes={TIPOS_ALIMENTO} valor={tipo} aoMudar={setTipo} />
      <Escolha rotulo="Como informar a composição" opcoes={MODOS} valor={modo} aoMudar={(v) => v[0] && setModo(v)} />

      {/* ---------- valores na MS ---------- */}
      {md === 'ms' && (
        <>
          <Escolha rotulo="Origem dos valores" opcoes={FONTES} valor={fonte} aoMudar={setFonte} />
          <Secao titulo="Composição" />
          <Text style={estilos.nota}>MS em % do alimento como vai no cocho. PB, NDT, FDN e EE em % da matéria seca.</Text>
          {temFaixa && (
            <>
              <Escolha rotulo="Usar o valor" opcoes={QUAIS} valor={qual} aoMudar={(v) => v[0] && usarFaixa(v[0] as QualValor)} />
              <Text style={estilos.nota}>Os alimentos variam de um lote para outro: escolha o valor que mais parece com o que você tem. Embaixo de cada campo, a faixa das tabelas.</Text>
            </>
          )}
          <View style={estilos.grade}>
            {campoNut('ms', 'MS % *')}
            {campoNut('pb', 'PB % *')}
            {campoNut('ndt', 'NDT % *')}
            {campoNut('fdn', 'FDN % *')}
            {campoNut('ee', 'EE %')}
          </View>
          <Pressable onPress={() => setVerMinerais(!verMinerais)} style={estilos.abrir} accessibilityRole="button">
            <Ionicons name={verMinerais ? 'chevron-up' : 'chevron-down'} size={18} color={cores.primaria} />
            <Text style={estilos.link}>Minerais (macro em % da MS; micro em mg/kg da MS)</Text>
          </Pressable>
          {verMinerais && (
            <>
              <View style={estilos.grade}>{MACROS.map((k) => campoNut(k, `${NUTRI[k].rotulo} %`))}</View>
              <View style={estilos.grade}>{MICROS.map((k) => campoNut(k, `${NUTRI[k].rotulo} mg/kg`))}</View>
              <Text style={estilos.nota}>Em branco = sem dado (não conta na dieta). Os microminerais costumam vir do sal mineral: nos grãos e volumosos pode deixar em branco.</Text>
            </>
          )}
          {/* V222: fibras, cinzas, NNP, vitaminas e aditivos */}
          <Pressable onPress={() => setVerOutros(!verOutros)} style={estilos.abrir} accessibilityRole="button">
            <Ionicons name={verOutros ? 'chevron-up' : 'chevron-down'} size={18} color={cores.primaria} />
            <Text style={estilos.link}>FDA, fibra bruta, cinzas, NNP, vitaminas e aditivos</Text>
          </Pressable>
          {verOutros && (
            <>
              <View style={estilos.grade}>{COMPOSICAO.map((k) => campoNut(k, `${NUTRI[k].rotulo} %`))}</View>
              <Text style={estilos.nota}>% da MS. NNP = proteína equivalente vinda da ureia (a ureia pura tem cerca de 281%).</Text>
              <View style={estilos.grade}>{VITAMINAS.map((k) => campoNut(k, `${NUTRI[k].rotulo} UI/kg`))}</View>
              <View style={estilos.grade}>{ADITIVOS.map((k) => campoNut(k, `${NUTRI[k].rotulo} ${NUTRI[k].unidade}`))}</View>
              <Text style={estilos.nota}>Vitaminas em UI e aditivos em mg por kg da MS; levedura em UFC/kg (aceita 3,59E+09).</Text>
            </>
          )}
          <Pressable onPress={() => setVerFaixa(!verFaixa)} style={estilos.abrir} accessibilityRole="button">
            <Ionicons name={verFaixa ? 'chevron-up' : 'chevron-down'} size={18} color={cores.primaria} />
            <Text style={estilos.link}>Faixa de referência (mínimo e máximo)</Text>
          </Pressable>
          {verFaixa &&
            COM_FAIXA.map((k) => (
              <View key={k} style={estilos.linha}>
                <Text style={[estilos.nota, { width: 54, paddingTop: 30 }]}>{k === 'ms' ? 'MS' : NUTRI[k as ChaveNutriente].rotulo}</Text>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Mínimo" value={faixas[k]?.min != null ? numeroParaCampo(faixas[k]!.min!) : ''} onChangeText={(t) => setFaixa(k, 'min', t)} keyboardType="decimal-pad" />
                </View>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Máximo" value={faixas[k]?.max != null ? numeroParaCampo(faixas[k]!.max!) : ''} onChangeText={(t) => setFaixa(k, 'max', t)} keyboardType="decimal-pad" />
                </View>
              </View>
            ))}
        </>
      )}

      {/* ---------- rótulo da ração pronta ---------- */}
      {md === 'rotulo' && (
        <>
          <Secao titulo="Níveis de garantia do rótulo" />
          <Text style={estilos.nota}>Digite como está no saco (por kg de produto). Toque na unidade ao lado do campo para trocar (g/kg · % · mg/kg). O sistema converte para a matéria seca. Em branco = o rótulo não traz.</Text>
          {(Object.keys(TITULO_GRUPO) as GrupoRot[]).map((g) => (
            <View key={g} style={{ gap: 6 }}>
              <Text style={estilos.grupoRot}>{TITULO_GRUPO[g]}</Text>
              <View style={estilos.grade}>
                {CAMPOS_ROTULO.filter((c) => c.grupo === g).map((c) => (
                  <View key={c.chave} style={{ flex: 1, minWidth: 150, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
                    <View style={{ flex: 1 }}>
                      <Campo
                        rotulo={c.rotulo}
                        value={rot[c.chave] ?? ''}
                        onChangeText={(t) => setR(c.chave, t)}
                        keyboardType={c.chave === 'levedura' ? 'default' : 'decimal-pad'}
                        placeholder={c.chave === 'levedura' ? 'Ex.: 3,59E+09' : undefined}
                        erro={erros[c.chave]}
                      />
                    </View>
                    <Pressable onPress={() => trocarUn(c)} disabled={c.uns.length < 2} style={[estilos.un, c.uns.length < 2 && { borderColor: 'transparent' }]} accessibilityRole="button" accessibilityLabel={`Unidade de ${c.rotulo}`}>
                      <Text style={estilos.unTexto}>{unDe(c)}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          ))}
          {doRotulo && (
            <View style={estilos.cartao}>
              <Text style={estilos.cartaoTitulo}>Na matéria seca</Text>
              <Text style={estilos.calc}>
                MS {formatarNumero(doRotulo.valores.ms!, 1)}% · PB {formatarNumero(doRotulo.valores.pb!, 1)}% · NDT {formatarNumero(doRotulo.valores.ndt!, 1)}%
                {doRotulo.ndtEstimado ? ' (estimado)' : ''} · FDN {formatarNumero(doRotulo.valores.fdn!, 1)}% · EE {formatarNumero(doRotulo.valores.ee!, 1)}%
              </Text>
              {textoMinerais(doRotulo.valores) && <Text style={estilos.nota}>{textoMinerais(doRotulo.valores)}</Text>}
              {textoOutros(doRotulo.valores) && <Text style={estilos.nota}>{textoOutros(doRotulo.valores)}</Text>}
              {doRotulo.ndtEstimado && <Text style={estilos.nota}>NDT estimado pela PB (sem a da ureia), EE, FDN e matéria mineral do rótulo. Se o fabricante informar o NDT, digite acima.</Text>}
              {doRotulo.fdnEstimada && <Text style={estilos.nota}>FDN estimada pela FDA (ou pela fibra bruta) do rótulo, que é o máximo garantido. Se tiver o laudo, use "Valores na MS".</Text>}
              {doRotulo.nnp != null && doRotulo.nnp > 0 && (
                <Text style={estilos.alerta}>Tem NNP (ureia): {formatarNumero(doRotulo.nnp, 1)}% da MS em equivalente proteico. Respeite a dose do fabricante.</Text>
              )}
            </View>
          )}
        </>
      )}

      {/* ---------- mistura feita na fazenda ---------- */}
      {md === 'mistura' && (
        <>
          <Secao titulo="Receita da mistura (% de cada componente, como vai no misturador)" />
          {comps.map((c) => (
            <View key={c.chave} style={[estilos.linha, { alignItems: 'flex-end' }]}>
              <View style={{ flex: 1 }}>
                <Text style={estilos.itemNome}>{c.nome}</Text>
                <Text style={estilos.nota}>MS {formatarNumero(c.ms, 0)}%</Text>
              </View>
              <View style={{ width: 96 }}>
                <Campo rotulo="%" value={c.perc} onChangeText={(t) => setComps((v) => v.map((x) => (x.chave === c.chave ? { ...x, perc: t } : x)))} keyboardType="decimal-pad" />
              </View>
              <Pressable onPress={() => setComps((v) => v.filter((x) => x.chave !== c.chave))} hitSlop={10} style={{ paddingBottom: 12 }} accessibilityLabel={`Tirar ${c.nome}`}>
                <Ionicons name="close-circle" size={24} color={cores.textoSuave} />
              </Pressable>
            </View>
          ))}
          <SeletorLista rotulo={comps.length ? 'Adicionar outro componente' : 'Adicionar componente'} valorId={null} aoMudar={addComponente} carregar={carregarComponentes} erro={erros.mistura} dicaBusca="Nome do alimento" />
          {comps.length > 0 && (
            <Text style={[estilos.nota, Math.abs(somaMistura - 100) > 0.5 && { color: cores.erro }]}>Total da receita: {formatarNumero(somaMistura, 2)}%</Text>
          )}
          {comps.length > 1 && vf && (
            <View style={estilos.cartao}>
              <Text style={estilos.cartaoTitulo}>Composição da mistura (na MS)</Text>
              <Text style={estilos.calc}>
                MS {formatarNumero(vf.ms ?? 0, 1)}% · PB {formatarNumero(vf.pb ?? 0, 1)}% · NDT {formatarNumero(vf.ndt ?? 0, 1)}% · FDN {formatarNumero(vf.fdn ?? 0, 1)}%
                {vf.ee != null ? ` · EE ${formatarNumero(vf.ee, 1)}%` : ''}
              </Text>
              {textoMinerais(vf) && <Text style={estilos.nota}>{textoMinerais(vf)}</Text>}
              {daMistura.faltam.length > 0 && <Text style={estilos.nota}>Algum componente sem dado de {daMistura.faltam.map((k: ChaveNutriente) => NUTRI[k].rotulo).join(', ')}: esses valores podem estar por baixo.</Text>}
              <Text style={estilos.nota}>No trato, a mistura sai do estoque pelos componentes (cada um do seu produto do estoque), na proporção da receita.</Text>
            </View>
          )}
        </>
      )}

      {/* V222: modo de uso do fabricante — vale para qualquer dieta que usar este alimento */}
      <Pressable onPress={() => setVerUso(!verUso)} style={estilos.abrir} accessibilityRole="button">
        <Ionicons name={verUso ? 'chevron-up' : 'chevron-down'} size={18} color={cores.primaria} />
        <Text style={estilos.link}>Modo de uso (orientação do fabricante)</Text>
      </Pressable>
      {verUso && (
        <View style={[estilos.cartao, { gap: 10, backgroundColor: cores.cartao, borderWidth: 1, borderColor: cores.borda }]}>
          <Text style={estilos.nota}>
            Preencha o que o rótulo orientar. Na dieta, o sistema confere a mistura, o consumo e a dose e oferece a adaptação do fabricante.
          </Text>
          <Campo rotulo="Modo de uso (texto do rótulo)" value={usoTexto} onChangeText={setUsoTexto} multiline style={{ minHeight: 80, paddingTop: 10, textAlignVertical: 'top' }} />
          <Text style={estilos.grupoRot}>Mistura recomendada</Text>
          <View style={estilos.linha}>
            <View style={{ width: 120 }}>
              <Campo rotulo="% deste produto" value={usoMisPerc} onChangeText={setUsoMisPerc} keyboardType="decimal-pad" placeholder="Ex.: 15" erro={erros.usoMis} />
            </View>
            <View style={{ flex: 1 }}>
              <SeletorLista
                rotulo={`com ${lerNumero(usoMisPerc) ? `${formatarNumero(100 - (lerNumero(usoMisPerc) ?? 0), 1)}% de` : ''}`}
                valorId={usoMisCom.id}
                aoMudar={async (idc) => {
                  const l = idc ? (await carregarComponentes()).find((x) => x.id === idc) : null;
                  setUsoMisCom({ id: idc, nome: l?.titulo ?? null });
                }}
                carregar={carregarComponentes}
                permitirLimpar
                dicaBusca="Ex.: Milho grão inteiro"
              />
            </View>
          </View>
          <Text style={estilos.grupoRot}>Consumo da dieta depois da adaptação (% do peso vivo, como vai no cocho)</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="De" value={usoCons.min} onChangeText={(t) => setUsoCons((x) => ({ ...x, min: t }))} keyboardType="decimal-pad" placeholder="Ex.: 1,8" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Até" value={usoCons.max} onChangeText={(t) => setUsoCons((x) => ({ ...x, max: t }))} keyboardType="decimal-pad" placeholder="Ex.: 2,2" />
            </View>
          </View>
          <Text style={estilos.grupoRot}>Dose do produto por cabeça (quando o rótulo der assim)</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="g/cab/dia de" value={usoDose.min} onChangeText={(t) => setUsoDose((x) => ({ ...x, min: t }))} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="até" value={usoDose.max} onChangeText={(t) => setUsoDose((x) => ({ ...x, max: t }))} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="ou % do PV de" value={usoDosePv.min} onChangeText={(t) => setUsoDosePv((x) => ({ ...x, min: t }))} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="até" value={usoDosePv.max} onChangeText={(t) => setUsoDosePv((x) => ({ ...x, max: t }))} keyboardType="decimal-pad" />
            </View>
          </View>
          <Text style={estilos.grupoRot}>Adaptação recomendada</Text>
          <PlanoAdaptacao plano={usoPlano} aoMudar={setUsoPlano} temVolumoso={null} erro={erros.usoPlano} />
        </View>
      )}

      {md !== 'mistura' && (
        <>
          <Secao titulo="Estoque" />
          <SeletorLista rotulo="Produto do estoque" valorId={insumoId} aoMudar={setInsumoId} carregar={carregarInsumos} permitirLimpar dicaBusca="Nome do produto" vazio="Nenhum produto no estoque." />
          <Text style={estilos.nota}>
            Ligado a um produto do estoque, o trato do lote baixa o estoque dele sozinho e o custo vem do custo médio de lá. O produto precisa estar em kg (ou ter o conteúdo da embalagem em kg).
          </Text>
          <Secao titulo="Preço" />
          <CampoMoeda rotulo="Preço por kg (como vai no cocho)" valor={preco} aoMudar={setPreco} erro={erros.preco} />
          {insumoId && <Text style={estilos.nota}>Na dieta vale o custo médio do estoque; este preço só é usado enquanto o produto não tiver entrada com valor.</Text>}
        </>
      )}

      {editId && <Escolha rotulo="Situação" opcoes={[{ valor: 'sim', rotulo: 'Ativo' }, { valor: 'nao', rotulo: 'Inativo' }]} valor={ativo} aoMudar={setAtivo} />}

      <Botao titulo={editId ? 'Salvar alterações' : 'Cadastrar alimento'} onPress={salvar} carregando={salvando} />
      {editId && <Botao titulo="Cancelar alteração" tipo="secundario" onPress={limpar} />}
      {editId && <Botao titulo="Excluir alimento" tipo="perigo" onPress={excluir} />}
      {params?.id === undefined && navegacao.canGoBack() && <Text style={estilos.nota}>Depois de cadastrar, volte para a dieta: o alimento já aparece na lista.</Text>}
      <Text style={estilos.nota}>Os valores de tabela são referências médias e não substituem o laudo do alimento nem o nutricionista.</Text>
    </Tela>
  );
}

/** Consulta dos alimentos: pelo nome ou a relação toda. Mostra todos os dados; não altera nada. */
function ConsultaAlimentos() {
  const [busca, setBusca] = useState('');
  const [todos, setTodos] = useState<any[] | null>(null);
  const [verLista, setVerLista] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const termo = semAcento(limparBusca(busca));

  useFocusEffect(
    useCallback(() => {
      consulta<any[]>(supabase.from('alimentos').select('*').order('tipo').order('nome'))
        .then(setTodos)
        .catch((e) => setErro(traduzirErro(e)));
    }, []),
  );

  const mostrados = todos ? (termo ? todos.filter((a) => semAcento(a.nome).includes(termo)) : verLista ? todos : []) : null;
  const ORIGEM: Record<string, string> = { rotulo: 'rótulo da ração', mistura: 'mistura da fazenda', analise: 'análise própria', tabela: 'valor de tabela' };

  return (
    <>
      <Busca valor={busca} aoMudar={setBusca} dica="Nome do alimento" />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {mostrados === null ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : termo && mostrados.length === 0 ? (
        <Text style={estilos.dica}>Nada encontrado com "{busca.trim()}".</Text>
      ) : mostrados.length > 0 ? (
        <Lista>
          {mostrados.map((a) => (
            <Linha
              key={a.id}
              titulo={a.nome}
              inativo={!a.ativo}
              linhas={[
                `${ROTULO_TIPO_ALIMENTO[a.tipo] ?? a.tipo} · ${ORIGEM[a.fonte] ?? a.fonte}${a.origem === 'base' ? ' (base do sistema)' : ''}`,
                textoComposicao(a) + (a.ee != null ? ` · EE ${formatarNumero(Number(a.ee), 1)}%` : ''),
                textoMinerais(a),
                textoOutros(a),
                ...textoModoUso(a.uso),
              ]}
              direita={a.preco_kg_mn != null ? `${formatarMoeda(a.preco_kg_mn)}/kg` : 'sem preço'}
              onPress={() => {}}
            />
          ))}
        </Lista>
      ) : null}
      {!termo && <Botao titulo={verLista ? 'Fechar a relação' : 'Relação dos alimentos'} tipo="secundario" onPress={() => setVerLista(!verLista)} />}
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  abrir: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  grupoRot: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura, marginTop: 4 },
  un: { minWidth: 58, height: 44, marginBottom: 2, borderWidth: 1, borderColor: cores.primaria, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  unTexto: { fontSize: tam.pequeno, fontWeight: '700', color: cores.primaria },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 20 },
  alerta: { fontSize: tam.pequeno, color: cores.cafe, fontWeight: '700' },
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  cartao: { backgroundColor: cores.sucessoFundo, borderRadius: tam.raio, padding: 12, gap: 4 },
  cartaoTitulo: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.primariaEscura },
  calc: { fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600' },
  itemNome: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
});
