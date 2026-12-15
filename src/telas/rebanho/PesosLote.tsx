import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarNumero, lerNumero, numeroParaCampo } from '../../lib/formatos';
import { gmd, type PesoLote } from '../../lib/lotes';
import { compararBrinco } from '../../lib/rebanho';
import { cores, tam } from '../../tema';

const VAZIO = '–';
const kg = (n: number | null | undefined, casas = 1) => (n == null ? VAZIO : formatarNumero(n, casas));

/** Lê as pesagens do lote: Inicial e parciais registradas + pesagens de controle do lote (Pecuário › Pesagem). */
export async function lerPesosLote(loteId: string, pesagemInicialId?: string | null): Promise<PesoLote[]> {
  const regs = await consulta<any[]>(
    supabase.from('lote_pesos').select('id, data, cabecas, peso_total, peso_medio, pesagem_id, inicial').eq('lote_id', loteId).order('data').order('created_at'),
  );
  const usadas = new Set<string>(regs.map((r) => r.pesagem_id).filter(Boolean));
  if (pesagemInicialId) usadas.add(pesagemInicialId);
  const pes = await consulta<any[]>(supabase.from('pesagens').select('id, numero, data, itens:pesagem_itens ( quantidade, peso_bruto_kg )').eq('lote_id', loteId).order('data'));
  const idsNum = regs.map((r) => r.pesagem_id).filter((x) => x && !pes.some((p) => p.id === x));
  const numeros: Record<string, number> = Object.fromEntries(pes.map((p) => [p.id, p.numero]));
  if (idsNum.length) for (const p of await consulta<any[]>(supabase.from('pesagens').select('id, numero').in('id', idsNum))) numeros[p.id] = p.numero;
  const lista: PesoLote[] = regs.map((r) => ({
    id: r.id,
    data: r.data,
    cabecas: r.cabecas,
    total: r.peso_total == null ? null : Number(r.peso_total),
    medio: r.peso_medio == null ? null : Number(r.peso_medio),
    pesagemId: r.pesagem_id,
    pesagemNumero: r.pesagem_id ? numeros[r.pesagem_id] ?? null : null,
    inicial: r.inicial,
  }));
  for (const p of pes) {
    if (usadas.has(p.id)) continue;
    const cab = (p.itens ?? []).reduce((s: number, i: any) => s + (i.quantidade ?? 0), 0);
    const tot = (p.itens ?? []).reduce((s: number, i: any) => s + Number(i.peso_bruto_kg ?? 0), 0);
    lista.push({ id: null, data: p.data, cabecas: cab || null, total: tot || null, medio: cab ? tot / cab : null, pesagemId: p.id, pesagemNumero: p.numero, inicial: false });
  }
  // Inicial primeiro; depois as parciais por data
  return lista.sort((a, b) => (a.inicial !== b.inicial ? (a.inicial ? -1 : 1) : a.data.localeCompare(b.data)));
}

/** V219: a última pesagem de cada lote (a mais recente pela data; no mesmo dia, a última lançada). */
export async function ultimasPesagens(loteIds: string[]): Promise<Record<string, PesoLote>> {
  const out: Record<string, PesoLote> = {};
  if (!loteIds.length) return out;
  for (let i = 0; i < loteIds.length; i += 100) {
    const ids = loteIds.slice(i, i + 100);
    const regs = await consulta<any[]>(
      supabase
        .from('lote_pesos')
        .select('id, lote_id, data, cabecas, peso_total, peso_medio, pesagem_id, inicial, created_at')
        .in('lote_id', ids)
        .order('data', { ascending: false })
        .order('created_at', { ascending: false }),
    );
    for (const r of regs) {
      if (out[r.lote_id]) continue;
      out[r.lote_id] = {
        id: r.id,
        data: r.data,
        cabecas: r.cabecas,
        total: r.peso_total == null ? null : Number(r.peso_total),
        medio: r.peso_medio == null ? null : Number(r.peso_medio),
        pesagemId: r.pesagem_id,
        pesagemNumero: null,
        inicial: r.inicial,
      };
    }
    // pesagens de controle (Pecuário › Pesagem) do lote, ainda não registradas nele
    const pes = await consulta<any[]>(
      supabase.from('pesagens').select('id, numero, data, lote_id, itens:pesagem_itens ( quantidade, peso_bruto_kg )').in('lote_id', ids).order('data', { ascending: false }),
    );
    for (const p of pes) {
      const atual = out[p.lote_id];
      if (atual && (atual.data > p.data || atual.pesagemId === p.id)) continue;
      const cab = (p.itens ?? []).reduce((s: number, x: any) => s + (x.quantidade ?? 0), 0);
      const tot = (p.itens ?? []).reduce((s: number, x: any) => s + Number(x.peso_bruto_kg ?? 0), 0);
      if (!tot) continue;
      out[p.lote_id] = { id: null, data: p.data, cabecas: cab || null, total: tot, medio: cab ? tot / cab : null, pesagemId: p.id, pesagemNumero: p.numero, inicial: false };
    }
  }
  return out;
}

/** V219: "27/11/2026 · total 2.270,0 kg · médio 567,50 kg (4 cab.)" */
export function textoUltimaPesagem(p: PesoLote | null | undefined): string | null {
  if (!p || (p.total == null && p.medio == null)) return null;
  return [
    doBanco(p.data),
    p.total != null ? `total ${formatarNumero(p.total, 1)} kg` : null,
    p.medio != null ? `médio ${formatarNumero(p.medio, 2)} kg${p.cabecas ? ` (${formatarNumero(p.cabecas)} cab.)` : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** V218: pesagem do lote já lançada nesta data (lote_pesos ou pesagem de controle), ou null. */
export async function pesagemNaData(loteId: string, dataIso: string | null, pesagemInicialId?: string | null): Promise<PesoLote | null> {
  if (!dataIso) return null;
  const lista = await lerPesosLote(loteId, pesagemInicialId);
  return lista.find((p) => p.data === dataIso) ?? null;
}

/** V218: avisa que já tem pesagem na data e pergunta Sim (lança assim mesmo) ou Não (volta para alterar a data). */
export function confirmarMesmaData(p: PesoLote, aoSim: () => void, aoNao: () => void) {
  const det = [
    p.inicial ? 'pesagem inicial' : p.pesagemNumero ? `pesagem nº ${p.pesagemNumero}` : 'pesagem',
    p.cabecas != null ? `${formatarNumero(p.cabecas)} cab.` : null,
    p.total != null ? `total ${formatarNumero(p.total, 1)} kg` : null,
    p.medio != null ? `médio ${formatarNumero(p.medio, 2)} kg` : null,
  ]
    .filter(Boolean)
    .join(', ');
  Alert.alert(
    'Já existe pesagem nesta data',
    `O lote já tem ${det} em ${doBanco(p.data)}.\n\nLançar outra pesagem na MESMA data?`,
    [
      { text: 'Não, alterar a data', style: 'cancel', onPress: aoNao },
      { text: 'Sim, lançar', onPress: aoSim },
    ],
  );
}

/** Busca uma pesagem pelo nº na fazenda: cabeças, total, médio, data e os pesos por brinco. */
export async function buscarPesagem(fazendaId: string, numero: number) {
  const lista = await consulta<any[]>(
    supabase
      .from('pesagens')
      .select('id, numero, data, lote_id, sexo, raca_id, ferro_id, nascimento_ref, nascimento_aproximado, origem_pessoa_id, itens:pesagem_itens ( ordem, quantidade, peso_bruto_kg, brinco, ferro_id )')
      .eq('fazenda_id', fazendaId)
      .eq('numero', numero)
      .limit(1),
  );
  const x = lista[0];
  if (!x) return null;
  const itens = ((x.itens ?? []) as any[]).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));
  const cab = itens.reduce((s, i) => s + (i.quantidade ?? 0), 0);
  const total = itens.reduce((s, i) => s + Number(i.peso_bruto_kg ?? 0), 0);
  const porBrinco = itens.filter((i) => i.quantidade === 1 && i.brinco).map((i) => ({ brinco: String(i.brinco).toUpperCase(), peso: Number(i.peso_bruto_kg), ferroId: i.ferro_id as string | null }));
  // V265: uma entrada por cabeça (pesada em grupo = peso médio do grupo, sem brinco), para a lista do confinamento
  const porCabeca = itens.flatMap((i) => {
    const q = Math.min(i.quantidade ?? 1, 500);
    return Array.from({ length: q }, () => ({ brinco: q === 1 ? String(i.brinco ?? '').trim().toUpperCase() : '', peso: Number(i.peso_bruto_kg ?? 0) / Math.max(1, i.quantidade ?? 1) }));
  });
  return { ...x, cabecas: cab, total, medio: cab ? total / cab : null, porBrinco, porCabeca };
}

/** V246: pesagens ainda não usadas (em nenhum lote, venda ou movimentação), dos últimos 15 dias: as 3 mais recentes. */
export async function pesagensEmAberto(fazendaId: string, limite = 3) {
  const desde = new Date(Date.now() - 15 * 86400000).toISOString().slice(0, 10);
  const pes = await consulta<any[]>(
    supabase
      .from('pesagens')
      .select('id, numero, data, objetivo, itens:pesagem_itens ( quantidade, peso_bruto_kg, brinco )')
      .eq('fazenda_id', fazendaId)
      .gte('data', desde)
      .order('data', { ascending: false })
      .order('numero', { ascending: false })
      .limit(40),
  );
  if (!pes.length) return [];
  const ids = pes.map((p) => p.id);
  const [lp, lt, mv, vd, vi] = await Promise.all([
    consulta<any[]>(supabase.from('lote_pesos').select('pesagem_id').in('pesagem_id', ids)),
    consulta<any[]>(supabase.from('lotes').select('pesagem_inicial_id').in('pesagem_inicial_id', ids)),
    consulta<any[]>(supabase.from('movimentacoes').select('pesagem_id').in('pesagem_id', ids)),
    consulta<any[]>(supabase.from('vendas').select('pesagem_id').in('pesagem_id', ids)),
    consulta<any[]>(supabase.from('venda_itens').select('pesagem_id').in('pesagem_id', ids)),
  ]);
  const usadas = new Set<string>([...lp, ...mv, ...vd, ...vi].map((x) => x.pesagem_id).concat(lt.map((x) => x.pesagem_inicial_id)).filter(Boolean));
  return pes
    .filter((p) => !usadas.has(p.id))
    .slice(0, limite)
    .map((p) => {
      const it = (p.itens ?? []) as any[];
      const cab = it.reduce((t, i) => t + (i.quantidade ?? 0), 0);
      const total = it.reduce((t, i) => t + Number(i.peso_bruto_kg ?? 0), 0);
      return { id: p.id as string, numero: p.numero as number, data: p.data as string, cabecas: cab, total, medio: cab ? total / cab : null, comBrinco: it.some((i) => i.brinco) };
    });
}

/** V246: escolher a pesagem: as 3 últimas em aberto (15 dias) e, se não for nenhuma delas, buscar outra pelo nº. */
export function EscolherPesagem({
  fazendaId,
  aoEscolher,
  carregando,
  versao = 0,
}: {
  fazendaId: string;
  aoEscolher: (numero: number) => void;
  carregando?: boolean;
  versao?: number;
}) {
  const [lista, setLista] = useState<Awaited<ReturnType<typeof pesagensEmAberto>> | null>(null);
  const [outra, setOutra] = useState('');
  useEffect(() => {
    pesagensEmAberto(fazendaId)
      .then(setLista)
      .catch(() => setLista([]));
  }, [fazendaId, versao]);
  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Puxar a pesagem</Text>
      {lista == null ? (
        <ActivityIndicator color={cores.primaria} />
      ) : lista.length ? (
        lista.map((p) => (
          <Text key={p.id} style={estilos.escolha} onPress={() => aoEscolher(p.numero)}>
            Pesagem nº {p.numero} · {doBanco(p.data)} · {formatarNumero(p.cabecas)} cab. · {kg(p.total)} kg{p.medio != null ? ` · médio ${kg(p.medio)} kg` : ''}
            {p.comBrinco ? ' · com brinco' : ''}
          </Text>
        ))
      ) : (
        <Text style={estilos.nota}>Nenhuma pesagem em aberto nos últimos 15 dias.</Text>
      )}
      <View style={estilos.linhaCampos}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Outra pesagem nº" value={outra} onChangeText={(t) => setOutra(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
        </View>
        <View style={{ width: 110, paddingTop: 26 }}>
          <Botao titulo="Buscar" tipo="secundario" carregando={carregando} onPress={() => Number(outra) && aoEscolher(Number(outra))} />
        </View>
      </View>
    </View>
  );
}

/** V266: pesos guardados de vários animais, por data (um por dia, o último lançado). Em partes, para não passar do limite da consulta. */
export async function lerPesosAnimais(ids: string[], desde?: string | null): Promise<Record<string, { data: string; peso: number }[]>> {
  const por: Record<string, { data: string; peso: number }[]> = {};
  for (let i = 0; i < ids.length; i += 60) {
    const ps = await consulta<any[]>(
      supabase.from('animal_pesos').select('animal_id, data, peso_kg').in('animal_id', ids.slice(i, i + 60)).gte('data', desde ?? '1900-01-01').order('data').order('created_at'),
    );
    for (const p of ps) {
      const l = (por[p.animal_id] ??= []);
      if (l.length && l[l.length - 1].data === p.data) l[l.length - 1] = { data: p.data, peso: Number(p.peso_kg) };
      else l.push({ data: p.data, peso: Number(p.peso_kg) });
    }
  }
  return por;
}

type PropsPesagens = {
  loteId: string;
  fazendaId: string;
  cabecas: number;
  pesagemInicialId?: string | null;
  /** muda quando o lote é gravado (recarrega a lista) */
  versao?: number;
  /** pode lançar e excluir pesagens parciais (no Cadastrar); na Consulta só mostra */
  editavel?: boolean;
  /** V266: mudou uma data (relê o lote) */
  aoMudarData?: (aviso: string) => void;
  /** V266: o total do lote é a segunda opção (o normal é pesar animal por animal) */
  soTotal?: boolean;
};

/** V212 · Peso Bruto do lote: Inicial, 1ª, 2ª... pesagem com data, total, médio e GMD médio. */
export function PesagensLote({ loteId, fazendaId, cabecas, pesagemInicialId, versao = 0, editavel, aoMudarData, soTotal }: PropsPesagens) {
  const [mudando, setMudando] = useState<PesoLote | null>(null); // V266: pesagem com a data em alteração
  const [dataNova, setDataNova] = useState('');
  const [lista, setLista] = useState<PesoLote[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nova, setNova] = useState(false);
  const [data, setData] = useState(hojeBR());
  const [total, setTotal] = useState('');
  const [medio, setMedio] = useState('');
  const [numPes, setNumPes] = useState('');
  const [pesagemId, setPesagemId] = useState<string | null>(null);
  const [cabNova, setCabNova] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);

  // V268: GMD pelos dias reais de cada animal (lote de confinamento com pesos individuais), por data da pesagem
  const [real, setReal] = useState<Record<string, { gmd: number; inicio: number; animais: number }>>({});

  const carregar = useCallback(() => {
    setErro(null);
    supabase.rpc('lote_gmd', { p_lote: loteId }).then(({ data: r }) =>
      setReal(Object.fromEntries(((r ?? []) as any[]).filter((x) => x.gmd != null).map((x) => [x.data, { gmd: Number(x.gmd), inicio: Number(x.gmd_inicio), animais: Number(x.animais) }]))),
    );
    lerPesosLote(loteId, pesagemInicialId)
      .then(setLista)
      .catch((e) => setErro(traduzirErro(e)));
  }, [loteId, pesagemInicialId]);
  useEffect(carregar, [carregar, versao]);

  const cab = cabNova ?? cabecas;

  async function puxar() {
    setErro(null);
    const n = Number(numPes);
    if (!n) return setErro('Informe o nº da pesagem.');
    try {
      const p = await buscarPesagem(fazendaId, n);
      if (!p) return setErro(`Pesagem nº ${n} não encontrada nesta fazenda.`);
      setPesagemId(p.id);
      setData(doBanco(p.data));
      setCabNova(p.cabecas || null);
      setTotal(numeroParaCampo(Math.round(p.total * 100) / 100));
      setMedio(p.medio != null ? numeroParaCampo(Math.round(p.medio * 100) / 100) : '');
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }

  async function gravar(confirmado?: boolean) {
    setErro(null);
    const t = lerNumero(total);
    const m = lerNumero(medio);
    if (!dataValida(data)) return setErro('Informe a data da pesagem.');
    if (t == null && m == null) return setErro('Informe o peso total ou o médio.');
    // V218: pesagem do lote na mesma data: pergunta antes (Não = volta para alterar a data)
    if (confirmado !== true) {
      const mesma = (lista ?? []).find((p) => p.data === paraBanco(data));
      if (mesma) return confirmarMesmaData(mesma, () => gravar(true), () => setErro('Altere a data da pesagem e grave de novo.'));
    }
    setSalvando(true);
    const { error } = await supabase.from('lote_pesos').insert({
      fazenda_id: fazendaId,
      lote_id: loteId,
      data: paraBanco(data),
      cabecas: cab || null,
      peso_total: t ?? (m != null && cab ? m * cab : null),
      peso_medio: m ?? (t != null && cab ? t / cab : null),
      pesagem_id: pesagemId,
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    setNova(false);
    setTotal('');
    setMedio('');
    setNumPes('');
    setPesagemId(null);
    setCabNova(null);
    carregar();
  }

  // V266: muda a data da pesagem do lote; os pesos dos animais daquele dia vão junto
  async function gravarData() {
    if (!mudando?.id) return;
    setErro(null);
    if (!dataValida(dataNova)) return setErro('Informe a data.');
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('lote_alterar_data_pesagem', { p: { id: mudando.id, data: paraBanco(dataNova) } });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    setMudando(null);
    carregar();
    const n = Number((r as any)?.pesos ?? 0);
    aoMudarData?.(`Data da pesagem alterada para ${dataNova}${n ? `, com os pesos de ${formatarNumero(n)} ${n === 1 ? 'animal' : 'animais'}` : ''}.`);
  }
  const abrirData = (p: PesoLote | null) =>
    editavel && p?.id
      ? () => {
          setErro(null);
          setMudando(p);
          setDataNova(doBanco(p.data));
        }
      : undefined;

  function excluir(p: PesoLote) {
    if (!p.id) return;
    Alert.alert('Excluir pesagem do lote', `Excluir a pesagem de ${doBanco(p.data)}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('lote_pesos').delete().eq('id', p.id!);
          if (error) setErro(traduzirErro(error));
          else carregar();
        },
      },
    ]);
  }

  if (lista === null) return erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} />;

  const inicial = lista.find((p) => p.inicial) ?? null;
  const parciais = lista.filter((p) => !p.inicial);
  // V219: a última pesagem (a mais recente; no mesmo dia, a última lançada)
  const ultima = parciais.length ? parciais[parciais.length - 1] : inicial;

  return (
    <View style={{ gap: 8 }}>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {ultima && ultima.total != null && (
        <View style={estilos.ultima}>
          <Text style={estilos.ultimaRot}>Peso total da última pesagem{ultima.inicial ? ' (inicial)' : ''}</Text>
          <Text style={estilos.ultimaVal}>{formatarNumero(ultima.total, 1)} kg</Text>
          <Text style={estilos.nota}>
            {doBanco(ultima.data)}
            {ultima.medio != null ? ` · médio ${formatarNumero(ultima.medio, 2)} kg` : ''}
            {ultima.cabecas ? ` · ${formatarNumero(ultima.cabecas)} cab.` : ''}
          </Text>
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={{ minWidth: 560 }}>
          <View style={[estilos.linha, estilos.cab]}>
            <Text style={[estilos.c1, estilos.cabT]}>Pesagem</Text>
            <Text style={[estilos.cData, estilos.cabT]}>Data</Text>
            <Text style={[estilos.cNum, estilos.cabT]}>Cab.</Text>
            <Text style={[estilos.cNum, estilos.cabT]}>Total kg</Text>
            <Text style={[estilos.cNum, estilos.cabT]}>Médio kg</Text>
            <Text style={[estilos.cNum, estilos.cabT]}>GMD kg/dia</Text>
          </View>
          <LinhaPeso rotulo="Inicial" p={inicial} aoData={abrirData(inicial)} />
          {parciais.map((p, i) => {
            const ant = i === 0 ? inicial : parciais[i - 1];
            return (
              <LinhaPeso
                key={p.id ?? p.pesagemId ?? i}
                rotulo={`${i + 1}ª${p.pesagemNumero ? ` (nº ${p.pesagemNumero})` : ''}`}
                p={p}
                g={real[p.data]?.gmd ?? gmd(ant?.medio, ant?.data, p.medio, p.data)}
                aoExcluir={editavel && p.id ? () => excluir(p) : undefined}
                aoData={abrirData(p)}
              />
            );
          })}
        </View>
      </ScrollView>
      {mudando ? (
        <View style={estilos.caixa}>
          <Text style={estilos.titulo}>Alterar a data da pesagem de {doBanco(mudando.data)}</Text>
          <CampoData rotulo="Data nova" valor={dataNova} aoMudar={setDataNova} />
          <View style={estilos.linhaCampos}>
            <View style={{ flex: 1 }}>
              <Botao titulo="Gravar a data" onPress={gravarData} carregando={salvando} />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Cancelar" tipo="secundario" onPress={() => setMudando(null)} />
            </View>
          </View>
        </View>
      ) : editavel && lista.some((p) => p.id) ? (
        <Text style={estilos.nota}>Toque na data sublinhada para alterar.</Text>
      ) : null}
      {parciais.length > 0 && inicial && (
        <Text style={estilos.nota}>
          GMD médio desde o início:{' '}
          <Text style={{ fontWeight: '700', color: cores.primariaEscura }}>
            {(() => {
              const u = parciais[parciais.length - 1];
              const g = real[u.data]?.inicio ?? gmd(inicial.medio, inicial.data, u.medio, u.data);
              return g == null ? VAZIO : `${formatarNumero(g, 3)} kg/dia`;
            })()}
          </Text>
        </Text>
      )}
      {parciais.some((p) => real[p.data]) && (
        <Text style={estilos.nota}>GMD calculado pelos dias de cada animal: soma dos kg ganhos ÷ soma dos dias desde a entrada ou a pesagem anterior dele. Só entram os animais pesados nas duas datas.</Text>
      )}
      {parciais.some((p) => !p.id) && <Text style={estilos.nota}>As pesagens de controle deste lote (Pecuário › Pesagem) entram aqui sozinhas.</Text>}

      {editavel &&
        (nova ? (
          <View style={estilos.caixa}>
            <Text style={estilos.titulo}>{parciais.length + 1}ª pesagem</Text>
            <View style={[estilos.linhaCampos, { alignItems: 'flex-end' }]}>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Nº da pesagem (se tiver)" value={numPes} onChangeText={(t) => setNumPes(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="Opcional" />
              </View>
              <View style={{ width: 120 }}>
                <Botao titulo="Buscar" tipo="secundario" onPress={puxar} />
              </View>
            </View>
            <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
            <View style={estilos.linhaCampos}>
              <View style={{ flex: 1 }}>
                <Campo
                  rotulo="Total kg"
                  value={total}
                  onChangeText={(t) => {
                    setTotal(t);
                    const n = lerNumero(t);
                    if (cab) setMedio(n != null ? numeroParaCampo(Math.round((n / cab) * 100) / 100) : '');
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Campo
                  rotulo={`Médio kg${cab ? ` (${formatarNumero(cab)} cab.)` : ''}`}
                  value={medio}
                  onChangeText={(t) => {
                    setMedio(t);
                    const n = lerNumero(t);
                    if (cab) setTotal(n != null ? numeroParaCampo(Math.round(n * cab * 100) / 100) : '');
                  }}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            <View style={estilos.linhaCampos}>
              <View style={{ flex: 1 }}>
                <Botao titulo="Gravar a pesagem" onPress={() => gravar()} carregando={salvando} />
              </View>
              <View style={{ flex: 1 }}>
                <Botao titulo="Cancelar" tipo="secundario" onPress={() => setNova(false)} />
              </View>
            </View>
          </View>
        ) : (
          <Botao titulo={soTotal ? '+ Lançar só o total do lote' : `+ Lançar a ${parciais.length + 1}ª pesagem (peso bruto do lote)`} tipo="secundario" onPress={() => setNova(true)} />
        ))}
    </View>
  );
}

function LinhaPeso({ rotulo, p, g, aoExcluir, aoData }: { rotulo: string; p: PesoLote | null; g?: number | null; aoExcluir?: () => void; aoData?: () => void }) {
  return (
    <View style={estilos.linha}>
      <Text style={[estilos.c1, { fontWeight: '700' }]} onPress={aoExcluir} suppressHighlighting>
        {rotulo}
        {aoExcluir ? <Text style={{ color: cores.erro }}>  ✕</Text> : null}
      </Text>
      <Text style={[estilos.cData, aoData && { color: cores.primaria, fontWeight: '700', textDecorationLine: 'underline' }]} onPress={aoData}>
        {p ? doBanco(p.data) : '--/--/----'}
      </Text>
      <Text style={estilos.cNum}>{p?.cabecas != null ? formatarNumero(p.cabecas) : VAZIO}</Text>
      <Text style={estilos.cNum}>{kg(p?.total)}</Text>
      <Text style={estilos.cNum}>{kg(p?.medio, 2)}</Text>
      <Text style={[estilos.cNum, g != null && { fontWeight: '700', color: g >= 0 ? cores.primariaEscura : cores.erro }]}>{g == null ? VAZIO : formatarNumero(g, 3)}</Text>
    </View>
  );
}

type AnimalPesos = { id: string; brinco: string | null; numero: number; sexo: string | null; pesos: { data: string; peso: number }[] };

/** V212 · Controle individual: Brinco, Peso inicial, 1ª a 5ª pesagem e GMD de cada animal do lote. */
export function PesosIndividuais({ loteId, desde, versao = 0 }: { loteId: string; desde?: string | null; versao?: number }) {
  const [lista, setLista] = useState<AnimalPesos[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const an = (await consulta<any[]>(supabase.from('animais').select('id, brinco, numero_interno, sexo').eq('lote_id', loteId).eq('situacao', 'ativo').order('numero_interno').limit(1000))).sort(compararBrinco);
      const por = await lerPesosAnimais(an.map((a) => a.id), desde);
      if (vivo) setLista(an.map((a) => ({ id: a.id, brinco: a.brinco, numero: a.numero_interno, sexo: a.sexo?.trim() || null, pesos: por[a.id] ?? [] })));
    })().catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [loteId, desde, versao]);

  if (erro) return <Aviso tipo="erro" texto={erro} />;
  if (lista === null) return <ActivityIndicator color={cores.primaria} />;
  if (lista.length === 0) return <Text style={estilos.nota}>Nenhum animal ativo no lote.</Text>;

  const COLS = 5;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View style={{ minWidth: 820 }}>
        <View style={[estilos.linha, estilos.cab]}>
          <Text style={[estilos.cBrinco, estilos.cabT]}>Brinco</Text>
          <Text style={[estilos.cPeso, estilos.cabT]}>Inicial</Text>
          {Array.from({ length: COLS }, (_, i) => (
            <Text key={i} style={[estilos.cPesoG, estilos.cabT]}>
              {i + 1}ª
            </Text>
          ))}
          <Text style={[estilos.cPeso, estilos.cabT]}>GMD</Text>
        </View>
        {lista.map((a, pos0) => {
          const ini = a.pesos[0];
          const parc = a.pesos.slice(1);
          const vistos = parc.slice(-COLS); // mais de 5: ficam as 5 últimas
          // V218: GMD de cada pesagem em relação à anterior (em números pequenos, ao lado do peso)
          const gmdDe = (k: number) => {
            const pos = a.pesos.length - vistos.length + k; // posição em a.pesos
            const ant = a.pesos[pos - 1];
            const at = a.pesos[pos];
            return ant && at ? gmd(ant.peso, ant.data, at.peso, at.data) : null;
          };
          const ult = a.pesos[a.pesos.length - 1];
          const g = a.pesos.length > 1 ? gmd(ini.peso, ini.data, ult.peso, ult.data) : null;
          const novoSexo = lista.some((x) => x.sexo !== lista[0].sexo) && (pos0 === 0 || lista[pos0 - 1].sexo !== a.sexo);
          return (
            <React.Fragment key={a.id}>
            {novoSexo && <Text style={[estilos.titulo, { paddingTop: 8 }]}>{a.sexo === 'M' ? 'Machos' : 'Fêmeas'} · {formatarNumero(lista.filter((x) => x.sexo === a.sexo).length)}</Text>}
            <View style={estilos.linha}>
              <Text style={[estilos.cBrinco, { fontWeight: '700' }]}>{a.brinco || `nº ${a.numero}`}</Text>
              <Text style={estilos.cPeso}>{ini ? formatarNumero(ini.peso, 0) : VAZIO}</Text>
              {Array.from({ length: COLS }, (_, i) => {
                const g1 = vistos[i] ? gmdDe(i) : null;
                return (
                  <Text key={i} style={estilos.cPesoG}>
                    {vistos[i] ? formatarNumero(vistos[i].peso, 0) : ''}
                    {g1 != null ? <Text style={[estilos.gmdMiudo, g1 < 0 && { color: cores.erro }]}>{` ${formatarNumero(g1, 2)}`}</Text> : null}
                  </Text>
                );
              })}
              <Text style={[estilos.cPeso, g != null && { fontWeight: '700', color: g >= 0 ? cores.primariaEscura : cores.erro }]}>{g == null ? VAZIO : formatarNumero(g, 3)}</Text>
            </View>
            </React.Fragment>
          );
        })}
        <Text style={[estilos.nota, { marginTop: 4 }]}>Ao lado de cada peso, em miúdo: o GMD (kg/dia) desde a pesagem anterior. Última coluna: GMD desde o inicial.</Text>
      </View>
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  linhaCampos: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  cab: { borderBottomWidth: 2 },
  cabT: { fontWeight: '700', color: cores.textoSuave },
  c1: { width: 120, fontSize: tam.pequeno + 1, color: cores.texto },
  cData: { width: 96, fontSize: tam.pequeno + 1, color: cores.texto },
  cNum: { width: 78, fontSize: tam.pequeno + 1, color: cores.texto, textAlign: 'right' },
  cBrinco: { width: 90, fontSize: tam.pequeno + 1, color: cores.texto },
  cPeso: { width: 72, fontSize: tam.pequeno + 1, color: cores.texto, textAlign: 'right' },
  cPesoG: { width: 108, fontSize: tam.pequeno + 1, color: cores.texto, textAlign: 'right' },
  gmdMiudo: { fontSize: tam.pequeno - 3, color: cores.primaria, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura },
  escolha: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  ultima: { backgroundColor: cores.sucessoFundo, borderRadius: tam.raio, padding: 10, gap: 2 },
  ultimaRot: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  ultimaVal: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
});
