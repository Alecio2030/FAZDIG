import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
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
import Busca from '../../componentes/Busca';
import CampoAnimal from '../../componentes/CampoAnimal';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import DepsAnimal from '../../componentes/DepsAnimal';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { lerNumero } from '../../lib/formatos';
import { DEPS_EMBRIAO, caracteristicasDep, gravarDepsDe, temDepPreenchida, validarDeps, type Caracteristica, type ValoresDep } from '../../lib/deps';
import { semenEmEstoque, textoDep, type Genitor } from '../../lib/acasalamento';
import type { PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const SEXOS = [
  { valor: '', rotulo: 'Não sexado' },
  { valor: 'F', rotulo: 'Fêmea' },
  { valor: 'M', rotulo: 'Macho' },
];
const QUALIDADES = [
  { valor: 'Grau 1', rotulo: 'Grau 1 (excelente)' },
  { valor: 'Grau 2', rotulo: 'Grau 2 (regular)' },
  { valor: 'Grau 3', rotulo: 'Grau 3 (pobre)' },
];
const SIT: Record<string, string> = { estoque: 'Em estoque', transferido: 'Transferido', descartado: 'Descartado', vendido: 'Vendido' };

/**
 * V253 – Reprodução › Embriões: estoque de embriões (da coleta, comprados ou de outra origem), cada um com o seu nº.
 * DEPs: as informadas (catálogo) ou, sem elas, a média das DEPs da doadora e do touro.
 * A saída é pela TE (Reprodução › Cobertura / IA / TE, escolhendo o embrião do estoque) ou pela baixa aqui.
 */
export default function EmbrioesForm() {
  const { params } = useRoute<RouteProp<PilhaParams, 'EmbrioesForm'>>();
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  return (
    <Tela>
      <AbasCadastro aba={aba} aoMudar={setAba} />
      {aba === 'consultar' ? <EstoqueEmbrioes /> : <Lancar coletaNumero={params?.coleta} />}
    </Tela>
  );
}

function Lancar({ coletaNumero }: { coletaNumero?: number }) {
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id ?? null;
  const [oque, setOque] = useState<string[]>(['entrada']);
  const [origem, setOrigem] = useState<string[]>([coletaNumero ? 'coleta' : 'coleta']);
  const [numColeta, setNumColeta] = useState(coletaNumero ? String(coletaNumero) : '');
  const [coleta, setColeta] = useState<any | null>(null);
  const [data, setData] = useState(hojeBR());
  const [qtd, setQtd] = useState('');
  const [tecnica, setTecnica] = useState<string[]>(['fiv']);
  const [doadoraFora, setDoadoraFora] = useState(false);
  const [doadoraId, setDoadoraId] = useState<string | null>(null);
  const [doadoraExt, setDoadoraExt] = useState('');
  const [touroDe, setTouroDe] = useState<string[]>(['semen']);
  const [touroId, setTouroId] = useState<string | null>(null);
  const [semenId, setSemenId] = useState<string[]>([]);
  const [touroExt, setTouroExt] = useState('');
  const [semens, setSemens] = useState<Genitor[]>([]);
  const [raca, setRaca] = useState('');
  const [sexo, setSexo] = useState<string[]>(['']);
  const [qualidade, setQualidade] = useState<string[]>([]);
  const [local, setLocal] = useState('');
  const [fornecedorId, setFornecedorId] = useState<string | null>(null);
  const [valor, setValor] = useState('');
  const [depPrograma, setDepPrograma] = useState<string | null>(null);
  const [depValores, setDepValores] = useState<ValoresDep>({});
  const [obs, setObs] = useState('');
  // baixa
  const [numBaixa, setNumBaixa] = useState('');
  const [motivo, setMotivo] = useState<string[]>(['descartado']);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    if (fid) semenEmEstoque(fid, true).then(setSemens).catch(() => setSemens([]));
  }, [fid]);

  // coleta da fazenda: traz a doadora, o touro, a técnica e quantos embriões ainda não foram para o estoque
  useEffect(() => {
    setColeta(null);
    const n = Number(numColeta);
    if (!fid || origem[0] !== 'coleta' || !n) return;
    (async () => {
      const { data: c } = await supabase.from('repro_eventos').select('id, numero, data, subtipo, animal_id, touro_id, touro_externo, semen_id, embrioes').eq('fazenda_id', fid).eq('tipo', 'coleta').eq('numero', n).maybeSingle();
      if (!c) return;
      const { count } = await supabase.from('embrioes').select('id', { count: 'exact', head: true }).eq('coleta_id', c.id);
      setColeta({ ...c, jaNoEstoque: count ?? 0 });
      setDoadoraFora(false);
      setDoadoraId(c.animal_id);
      setTecnica([c.subtipo === 'te' ? 'te' : 'fiv']);
      if (c.semen_id) {
        setTouroDe(['semen']);
        setSemenId([c.semen_id]);
      } else if (c.touro_id) {
        setTouroDe(['rebanho']);
        setTouroId(c.touro_id);
      } else if (c.touro_externo) {
        setTouroDe(['fora']);
        setTouroExt(c.touro_externo);
      }
      setData(doBanco(c.data));
      const resta = Math.max(0, Number(c.embrioes ?? 0) - (count ?? 0));
      setQtd(resta ? String(resta) : '');
    })();
  }, [fid, origem[0], numColeta]);

  function limpar() {
    setQtd('');
    setNumColeta('');
    setColeta(null);
    setDoadoraId(null);
    setDoadoraExt('');
    setTouroId(null);
    setSemenId([]);
    setTouroExt('');
    setRaca('');
    setSexo(['']);
    setQualidade([]);
    setLocal('');
    setFornecedorId(null);
    setValor('');
    setDepPrograma(null);
    setDepValores({});
    setObs('');
  }

  async function entrada() {
    setErro(null);
    setAviso(null);
    if (!fid) return;
    const n = Number(qtd);
    if (!dataValida(data)) return setErro('Informe a data.');
    if (!Number.isInteger(n) || n < 1 || n > 200) return setErro('Informe quantos embriões (1 a 200).');
    if (origem[0] === 'coleta' && !coleta) return setErro('Informe o nº da coleta (Reprodução › Coleta de oócitos).');
    if (!doadoraFora && !doadoraId && !(origem[0] === 'coleta' && coleta)) return setErro('Escolha a doadora (ou marque "De fora").');
    if (doadoraFora && !doadoraExt.trim()) return setErro('Informe a doadora (nome e registro).');
    const t = touroDe[0];
    if (t === 'rebanho' && !touroId) return setErro('Escolha o touro.');
    if (t === 'semen' && !semenId[0]) return setErro('Escolha o sêmen.');
    if (t === 'fora' && !touroExt.trim()) return setErro('Informe o touro (nome, registro e central).');
    const eD = validarDeps(depValores);
    if (eD) return setErro(`DEPs: ${eD}.`);
    const base = {
      fazenda_id: fid,
      data: paraBanco(data),
      origem: origem[0],
      coleta_id: origem[0] === 'coleta' ? coleta?.id ?? null : null,
      tecnica: tecnica[0],
      doadora_id: doadoraFora ? null : doadoraId,
      doadora_externa: doadoraFora ? doadoraExt.trim() : null,
      touro_id: t === 'rebanho' ? touroId : null,
      semen_id: t === 'semen' ? semenId[0] : null,
      touro_externo: t === 'fora' ? touroExt.trim() : null,
      raca: raca.trim() || null,
      sexo: sexo[0] || null,
      qualidade: qualidade[0] ?? null,
      local: local.trim() || null,
      fornecedor_id: origem[0] === 'compra' ? fornecedorId : null,
      valor: origem[0] === 'compra' ? lerNumero(valor) : null,
      dep_programa: temDepPreenchida(depValores) ? depPrograma : null,
      observacoes: obs.trim() || null,
    };
    setSalvando(true);
    const { data: g, error } = await supabase.from('embrioes').insert(Array.from({ length: n }, () => ({ ...base }))).select('id, numero');
    if (error) {
      setSalvando(false);
      return setErro(traduzirErro(error));
    }
    const ids = (g ?? []).map((x: any) => x.id);
    const nums = (g ?? []).map((x: any) => Number(x.numero)).sort((a, b) => a - b);
    let extra = '';
    if (temDepPreenchida(depValores)) {
      const e2 = await gravarDepsDe(DEPS_EMBRIAO, ids, depPrograma, depValores);
      if (e2) extra = ` ATENÇÃO: as DEPs não foram gravadas (${e2}).`;
    }
    setSalvando(false);
    setAviso(`${n === 1 ? `Embrião nº ${nums[0]}` : `${n} embriões, nº ${nums[0]} a ${nums[nums.length - 1]},`} no estoque.${extra}`);
    limpar();
  }

  async function baixa() {
    setErro(null);
    setAviso(null);
    const nums = numBaixa.split(/[^\d]+/).filter(Boolean).map(Number);
    if (!fid || !nums.length) return setErro('Informe o nº do embrião (vários: separe por vírgula).');
    const { data: e } = await supabase.from('embrioes').select('id, numero, situacao').eq('fazenda_id', fid).in('numero', nums);
    const achados = (e ?? []) as any[];
    const faltam = nums.filter((n) => !achados.some((x) => x.numero === n));
    if (faltam.length) return setErro(`Não há embrião nº ${faltam.join(', ')}.`);
    const fora = achados.filter((x) => x.situacao !== 'estoque');
    if (fora.length) return setErro(`O embrião nº ${fora.map((x) => x.numero).join(', ')} não está mais no estoque.`);
    Alert.alert('Baixa de embrião', `Dar baixa (${SIT[motivo[0]].toLowerCase()}) em ${nums.length === 1 ? `nº ${nums[0]}` : `${nums.length} embriões`}?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Dar baixa',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('embrioes').update({ situacao: motivo[0], data_saida: paraBanco(data) }).in('id', achados.map((x) => x.id));
          if (error) return setErro(traduzirErro(error));
          setAviso(`Baixa feita: ${nums.join(', ')}.`);
          setNumBaixa('');
        },
      },
    ]);
  }

  return (
    <>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Escolha
        rotulo="Lançamento"
        opcoes={[
          { valor: 'entrada', rotulo: 'Entrada no estoque' },
          { valor: 'baixa', rotulo: 'Baixa (descarte ou venda)' },
        ]}
        valor={oque}
        aoMudar={(v) => v.length && setOque(v)}
      />
      <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
      {oque[0] === 'baixa' ? (
        <>
          <Campo rotulo="Nº do embrião *" value={numBaixa} onChangeText={setNumBaixa} keyboardType="numbers-and-punctuation" placeholder="Ex.: 12 ou 12, 13, 14" />
          <Escolha
            rotulo="Motivo"
            opcoes={[
              { valor: 'descartado', rotulo: 'Descarte' },
              { valor: 'vendido', rotulo: 'Venda' },
            ]}
            valor={motivo}
            aoMudar={(v) => v.length && setMotivo(v)}
          />
          <Text style={estilos.nota}>A transferência para a receptora (TE) dá baixa sozinha: lance em Reprodução › Cobertura / IA / TE e escolha o embrião do estoque.</Text>
          <Botao titulo="Dar baixa" tipo="perigo" onPress={baixa} />
        </>
      ) : (
        <>
          <Escolha
            rotulo="Origem"
            opcoes={[
              { valor: 'coleta', rotulo: 'Coleta da fazenda' },
              { valor: 'compra', rotulo: 'Compra' },
              { valor: 'outro', rotulo: 'Outro' },
            ]}
            valor={origem}
            aoMudar={(v) => v.length && setOrigem(v)}
          />
          {origem[0] === 'coleta' && (
            <Campo
              rotulo="Nº da coleta *"
              value={numColeta}
              onChangeText={(t) => setNumColeta(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              ajuda={
                coleta
                  ? `Coleta de ${doBanco(coleta.data)}: ${coleta.embrioes ?? 0} embriões viáveis${coleta.jaNoEstoque ? `, ${coleta.jaNoEstoque} já no estoque` : ''}.`
                  : numColeta
                    ? 'Coleta não encontrada (é o nº do lançamento da Coleta de oócitos).'
                    : 'O nº do lançamento da Coleta de oócitos: traz a doadora, o touro e a quantidade.'
              }
            />
          )}
          <Campo rotulo="Quantidade de embriões *" value={qtd} onChangeText={(t) => setQtd(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" ajuda="Cada embrião ganha o seu número." />
          <Escolha rotulo="Técnica" opcoes={[{ valor: 'fiv', rotulo: 'FIV' }, { valor: 'te', rotulo: 'TE (in vivo)' }]} valor={tecnica} aoMudar={(v) => v.length && setTecnica(v)} />

          <Secao titulo="Doadora (mãe)" />
          <Escolha opcoes={[{ valor: 'rebanho', rotulo: 'Do rebanho' }, { valor: 'fora', rotulo: 'De fora' }]} valor={[doadoraFora ? 'fora' : 'rebanho']} aoMudar={(v) => setDoadoraFora(v[0] === 'fora')} />
          {doadoraFora ? (
            <Campo rotulo="Doadora (nome e registro) *" value={doadoraExt} onChangeText={setDoadoraExt} autoCapitalize="characters" />
          ) : (
            <CampoAnimal rotulo="Doadora *" valorId={doadoraId} aoMudar={setDoadoraId} sexo="F" />
          )}

          <Secao titulo="Touro (pai)" />
          <Escolha
            opcoes={[
              { valor: 'semen', rotulo: 'Sêmen do estoque' },
              { valor: 'rebanho', rotulo: 'Do rebanho' },
              { valor: 'fora', rotulo: 'De fora' },
            ]}
            valor={touroDe}
            aoMudar={(v) => v.length && setTouroDe(v)}
          />
          {touroDe[0] === 'semen' ? (
            semens.length ? (
              <Escolha rotulo="Sêmen *" opcoes={semens.map((s) => ({ valor: s.id, rotulo: s.nome }))} valor={semenId} aoMudar={setSemenId} />
            ) : (
              <Text style={estilos.nota}>Nenhum sêmen no Cadastro de insumos. Use "De fora".</Text>
            )
          ) : touroDe[0] === 'rebanho' ? (
            <CampoAnimal rotulo="Touro *" valorId={touroId} aoMudar={setTouroId} sexo="M" />
          ) : (
            <Campo rotulo="Touro (nome, registro e central) *" value={touroExt} onChangeText={setTouroExt} autoCapitalize="characters" />
          )}

          <Secao titulo="Dados do embrião" />
          <Campo rotulo="Raça" value={raca} onChangeText={setRaca} placeholder="Ex.: Nelore, Gir, Girolando 3/4" />
          <Escolha rotulo="Sexo" opcoes={SEXOS} valor={sexo} aoMudar={(v) => setSexo(v.length ? v : [''])} />
          <Escolha rotulo="Qualidade" opcoes={QUALIDADES} valor={qualidade} aoMudar={(v) => setQualidade(qualidade[0] === v[0] ? [] : v)} />
          <Campo rotulo="Onde está (botijão / caneca)" value={local} onChangeText={setLocal} placeholder="Ex.: Botijão 1, caneca 3" />
          {origem[0] === 'compra' && (
            <>
              <CampoPessoaBusca rotulo="Fornecedor" valorId={fornecedorId} aoMudar={setFornecedorId} tipoNovo="fornecedor" />
              <CampoMoeda rotulo="Valor por embrião" valor={valor} aoMudar={setValor} ajuda="Só registro. O pagamento é lançado em Mais › Compras (Despesa sem estoque) ou no Contas a pagar." />
            </>
          )}

          <Secao titulo="DEPs do embrião (opcional)" />
          <Text style={estilos.nota}>Em branco, o sistema usa a média das DEPs da doadora e do touro (as do cadastro deles). Informe só se o catálogo trouxer as DEPs do embrião.</Text>
          <DepsAnimal
            programa={depPrograma}
            aoMudarPrograma={setDepPrograma}
            sumario=""
            aoMudarSumario={() => undefined}
            valores={depValores}
            aoMudarValores={setDepValores}
            semSumario
            dica="Para informar as DEPs do catálogo, escolha o programa."
          />
          <Campo rotulo="Observações" value={obs} onChangeText={setObs} multiline />
          <Botao titulo="Pôr no estoque" onPress={entrada} carregando={salvando} />
        </>
      )}
    </>
  );
}

/** Consulta: embriões (em estoque, ou todos), com a DEP prevista pelo índice do programa. */
function EstoqueEmbrioes() {
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const [todos, setTodos] = useState<string[]>(['estoque']);
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<any[] | null>(null);
  const [previsto, setPrevisto] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!fid) return;
    setLista(null);
    let q = supabase
      .from('embrioes')
      .select('*, doadora:animais!embrioes_doadora_id_fkey ( id, numero_interno, brinco, nome, registro, dep_programa ), touro:animais!embrioes_touro_id_fkey ( id, numero_interno, brinco, nome, registro, dep_programa ), semen:insumos ( id, nome, atributos, dep_programa ), receptora:animais!embrioes_receptora_id_fkey ( numero_interno, brinco, nome, registro )')
      .eq('fazenda_id', fid)
      .order('numero', { ascending: false })
      .limit(1000);
    if (todos[0] === 'estoque') q = q.eq('situacao', 'estoque');
    consulta<any[]>(q).then(setLista).catch(() => setLista([]));
  }, [fid, todos[0]]);

  // índice previsto: informado no embrião ou média doadora + touro
  useEffect(() => {
    if (!lista?.length) return setPrevisto({});
    (async () => {
      const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
      const programas = [...new Set(lista.map((e) => e.dep_programa || um(e.doadora)?.dep_programa || um(e.touro)?.dep_programa || um(e.semen)?.dep_programa).filter(Boolean))] as string[];
      const indices: Record<string, Caracteristica> = {};
      for (const p of programas) {
        const c = (await caracteristicasDep(p).catch(() => [])).find((x) => x.indice);
        if (c) indices[p] = c;
      }
      const ids = Object.values(indices).map((c) => c.id);
      if (!ids.length) return setPrevisto({});
      const anim = [...new Set(lista.flatMap((e) => [um(e.doadora)?.id, um(e.touro)?.id]).filter(Boolean))] as string[];
      const sem = [...new Set(lista.map((e) => um(e.semen)?.id).filter(Boolean))] as string[];
      const [da, ds, de] = await Promise.all([
        anim.length ? consulta<any[]>(supabase.from('animal_deps').select('animal_id, caracteristica_id, dep').in('animal_id', anim).in('caracteristica_id', ids)) : Promise.resolve([]),
        sem.length ? consulta<any[]>(supabase.from('insumo_deps').select('insumo_id, caracteristica_id, dep').in('insumo_id', sem).in('caracteristica_id', ids)) : Promise.resolve([]),
        consulta<any[]>(supabase.from('embriao_deps').select('embriao_id, caracteristica_id, dep').in('embriao_id', lista.map((e) => e.id)).in('caracteristica_id', ids)),
      ]);
      const val = (arr: any[], k: string, id: string, c: string) => {
        const x = arr.find((y) => y[k] === id && y.caracteristica_id === c);
        return x?.dep != null ? Number(x.dep) : null;
      };
      const r: Record<string, string> = {};
      for (const e of lista) {
        const p = e.dep_programa || um(e.doadora)?.dep_programa || um(e.touro)?.dep_programa || um(e.semen)?.dep_programa;
        const c = p ? indices[p] : null;
        if (!c) continue;
        const proprio = val(de, 'embriao_id', e.id, c.id);
        if (proprio != null) {
          r[e.id] = `${c.sigla} ${textoDep(proprio)} (catálogo)`;
          continue;
        }
        const m = um(e.doadora) ? val(da, 'animal_id', um(e.doadora).id, c.id) : null;
        const pa = um(e.touro) ? val(da, 'animal_id', um(e.touro).id, c.id) : um(e.semen) ? val(ds, 'insumo_id', um(e.semen).id, c.id) : null;
        if (m != null || pa != null) r[e.id] = `${c.sigla} previsto ${textoDep(((m ?? 0) + (pa ?? 0)) / 2)}${m == null || pa == null ? ' (só um genitor com DEP)' : ''}`;
      }
      setPrevisto(r);
    })().catch(() => setPrevisto({}));
  }, [lista]);

  const nomeA = (a: any) => {
    const x = Array.isArray(a) ? a[0] : a;
    return x ? x.registro || x.brinco || `Nº ${x.numero_interno}` + (x.nome ? ` – ${x.nome}` : '') : null;
  };
  const filtrados = useMemo(() => {
    const t = busca.trim().toUpperCase();
    if (!lista) return [];
    if (!t) return lista;
    return lista.filter((e) => {
      const s = Array.isArray(e.semen) ? e.semen[0] : e.semen;
      return String(e.numero) === t || `${nomeA(e.doadora) ?? e.doadora_externa ?? ''} ${nomeA(e.touro) ?? s?.atributos?.touro ?? s?.nome ?? e.touro_externo ?? ''} ${e.raca ?? ''} ${e.local ?? ''}`.toUpperCase().includes(t);
    });
  }, [lista, busca]);

  return (
    <>
      <Escolha rotulo="Mostrar" opcoes={[{ valor: 'estoque', rotulo: 'Em estoque' }, { valor: 'todos', rotulo: 'Todos' }]} valor={todos} aoMudar={(v) => v.length && setTodos(v)} />
      <Busca valor={busca} aoMudar={setBusca} dica="Nº, doadora, touro, raça ou botijão" />
      {!lista ? (
        <ActivityIndicator color={cores.primaria} />
      ) : (
        <>
          <Text style={estilos.total}>
            {filtrados.length} {filtrados.length === 1 ? 'embrião' : 'embriões'}
            {todos[0] === 'estoque' ? ' em estoque' : ''}
          </Text>
          {filtrados.map((e) => {
            const s = Array.isArray(e.semen) ? e.semen[0] : e.semen;
            return (
              <View key={e.id} style={estilos.cartao}>
                <Text style={estilos.nome}>
                  Embrião nº {e.numero} · {(e.tecnica ?? '').toUpperCase()}
                  {e.sexo ? ` · ${e.sexo === 'F' ? 'fêmea' : 'macho'}` : ''}
                </Text>
                <Text style={estilos.linha}>
                  {nomeA(e.doadora) ?? e.doadora_externa ?? '—'} × {nomeA(e.touro) ?? (s ? s.atributos?.touro ?? s.nome : null) ?? e.touro_externo ?? '—'}
                </Text>
                <Text style={estilos.nota}>
                  {[doBanco(e.data), e.raca, e.qualidade, e.local, e.origem === 'compra' ? 'comprado' : e.origem === 'coleta' ? 'da coleta' : null].filter(Boolean).join(' · ')}
                </Text>
                {previsto[e.id] && <Text style={estilos.dep}>{previsto[e.id]}</Text>}
                {e.situacao !== 'estoque' && (
                  <Text style={estilos.nota}>
                    {SIT[e.situacao]}
                    {e.data_saida ? ` em ${doBanco(e.data_saida)}` : ''}
                    {e.receptora ? ` · receptora ${nomeA(e.receptora)}` : ''}
                  </Text>
                )}
              </View>
            );
          })}
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 20 },
  total: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 3 },
  nome: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  linha: { fontSize: tam.pequeno + 1, color: cores.texto },
  dep: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.primariaEscura },
});
