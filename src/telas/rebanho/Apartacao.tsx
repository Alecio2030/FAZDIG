import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoManga from '../../componentes/CampoManga';
import Escolha from '../../componentes/Escolha';
import FormacoesLote from '../../componentes/FormacoesLote';
import Secao from '../../componentes/Secao';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, hojeBR, paraBanco } from '../../lib/datas';
import { formatarNumero } from '../../lib/formatos';
import { codigoDoLote } from '../../lib/lotes';
import { perguntar } from '../../lib/perguntar';
import { useSigla } from '../../lib/useSigla';
import { DIAS_ADAPTACAO, FASES_CONF, lerAnimaisConf, nomeAnimal, textoMeses, type AnimalConf, type FaseConf } from '../../lib/confinamento';
import {
  ESCORES,
  REGRAS_PADRAO,
  chaveDaRaca,
  destinosComMenosTroca,
  filtrar,
  foraDaRegra,
  formarLotes,
  formarPorCurrais,
  formarUmLote,
  resumirGrupo,
  type Adaptacao,
  type CriterioRaca,
  type GrupoFormado,
  type Regras,
  type SemPar,
} from '../../lib/apartacao';
import { lerFormacoes, type Formacao } from '../../lib/formacoes';
import { cores, tam } from '../../tema';

type Lote = { id: string; numero: number; prefixo: string | null; conf_fase: FaseConf | null; manga_id: string | null; manga: string | null };
/** destino: '' = lote novo; id do lote; ou 'f:' + id de um lote em formação */
type Grupo = GrupoFormado & { destino: string; fase: 'adaptacao' | 'fechado'; dias: string; manga: string | null; marcado: boolean };
const MODOS = [
  { valor: 'um', rotulo: 'Um lote de cada vez' },
  { valor: 'diferenca', rotulo: 'Todos os lotes de uma vez' },
  { valor: 'currais', rotulo: 'Repartir pelo nº de currais' },
];
const EXPLICA: Record<string, string> = {
  um: 'O sistema separa o lote mais parelho até o número máximo. Você confere, confirma, e o próximo é feito com os que sobraram.',
  diferenca: 'Forma todos os lotes que cabem nas regras. Quem não combina com ninguém sobra, para outra rodada.',
  currais: 'Reparte todos os animais nos currais que você tem, do jeito mais parelho possível, mesmo passando das diferenças.',
};
const SEXOS = [
  { valor: 'separar', rotulo: 'Considerar: não misturar' },
  { valor: 'misturar', rotulo: 'Não considerar: pode misturar' },
  { valor: 'M', rotulo: 'Só machos' },
  { valor: 'F', rotulo: 'Só fêmeas' },
];
const IDADES = [
  { valor: 'sim', rotulo: 'Considerar' },
  { valor: 'nao', rotulo: 'Não considerar' },
];
const ADAPTACAO = [
  { valor: 'adaptado', rotulo: 'Adaptado' },
  { valor: 'adaptacao', rotulo: 'Em adaptação' },
  { valor: 'ambos', rotulo: 'Ambos' },
];
const RACAS: { valor: CriterioRaca; rotulo: string }[] = [
  { valor: 'tanto', rotulo: 'Podem ficar juntas' },
  { valor: 'grupo', rotulo: 'Só com raça parecida' },
  { valor: 'igual', rotulo: 'Cada raça num lote' },
];
const DONOS = [
  { valor: 'nao', rotulo: 'Pode juntar' },
  { valor: 'sim', rotulo: 'Separar por proprietário' },
];

/** V265/V287 · Formação automática de lotes: o sistema propõe, a pessoa confere, informa o curral e grava Em formação ou Efetivado. */
export default function Apartacao() {
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const [lotes, setLotes] = useState<Lote[] | null>(null);
  const [animais, setAnimais] = useState<AnimalConf[]>([]);
  const [formacoes, setFormacoes] = useState<Formacao[]>([]);
  /** null = ainda não escolheu: todos os lotes com animais */
  const [incluir, setIncluir] = useState<string[] | null>(null);
  const [modo, setModo] = useState<string[]>(['um']);
  const [currais, setCurrais] = useState('');
  const [maximo, setMaximo] = useState('');
  const [minimo, setMinimo] = useState(String(REGRAS_PADRAO.minimo));
  const [sexo, setSexo] = useState<string[]>(['separar']);
  const [idade, setIdade] = useState<string[]>(['sim']);
  const [difPeso, setDifPeso] = useState(String(REGRAS_PADRAO.peso));
  const [difMeses, setDifMeses] = useState(String(REGRAS_PADRAO.meses));
  const [escores, setEscores] = useState<string[]>(ESCORES.map(String));
  const [adaptacao, setAdaptacao] = useState<string[]>(['ambos']);
  const [racasFora, setRacasFora] = useState<string[]>([]);
  const [raca, setRaca] = useState<string[]>([REGRAS_PADRAO.raca]);
  const [separar, setSeparar] = useState<string[]>(['nao']);
  const [regrasUsadas, setRegrasUsadas] = useState<Regras | null>(null);
  const [grupos, setGrupos] = useState<Grupo[] | null>(null);
  const [semPar, setSemPar] = useState<SemPar[]>([]);
  const [verSobras, setVerSobras] = useState(false);
  const [desmarcados, setDesmarcados] = useState<string[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [data, setData] = useState(hojeBR());
  const [salvando, setSalvando] = useState<'formacao' | 'efetivado' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!fid) return;
    try {
      const [ls, an, fs] = await Promise.all([
        consulta<any[]>(
          supabase.from('lotes').select('id, numero, prefixo, conf_fase, manga_id, manga:areas!lotes_manga_id_fkey ( nome )').eq('fazenda_id', fid).eq('situacao', 'ativo').eq('finalidade', 'confinamento').order('numero'),
        ),
        lerAnimaisConf(fid),
        lerFormacoes(fid),
      ]);
      const l: Lote[] = ls.filter((x) => x.conf_fase !== 'hospital').map((x) => ({ ...x, manga: (Array.isArray(x.manga) ? x.manga[0] : x.manga)?.nome ?? null }));
      const com = l.filter((x) => an.some((a) => a.lote === x.id)).map((x) => x.id);
      setLotes(l);
      setAnimais(an);
      setFormacoes(fs);
      setIncluir((i) => i ?? com);
      setCurrais((c) => c || String(Math.max(1, com.length)));
    } catch (e) {
      setErro(traduzirErro(e));
      setLotes((l) => l ?? []);
    }
  }, [fid]);
  useFocusEffect(
    useCallback(() => {
      if (!grupos) carregar();
    }, [carregar, grupos]),
  );

  const loteDe = (id: string | null) => lotes?.find((x) => x.id === id);
  const codigo = (id: string | null) => {
    const l = loteDe(id);
    return l ? codigoDoLote(l, sigla) : '';
  };
  const separados = useMemo(() => new Set(formacoes.flatMap((f) => f.animais)), [formacoes]);
  const usados = useMemo(() => animais.filter((a) => (incluir ?? []).includes(a.lote) && !separados.has(a.id)), [animais, incluir, separados]);
  const donoDe = useMemo(() => new Map(animais.map((a) => [a.id, a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio'] as [string, string])), [animais]);
  /** As raças que há nestes animais; escritas de jeitos diferentes, contam como uma só (vale a escrita mais usada). */
  const racasDaqui = useMemo(() => {
    const m = new Map<string, { n: number; nomes: Map<string, number> }>();
    for (const a of usados) {
      const k = chaveDaRaca(a.raca);
      const x = m.get(k) ?? { n: 0, nomes: new Map<string, number>() };
      x.n++;
      const nome = a.raca?.trim() || 'Sem raça informada';
      x.nomes.set(nome, (x.nomes.get(nome) ?? 0) + 1);
      m.set(k, x);
    }
    return [...m].map(([k, x]) => ({ valor: k, rotulo: `${[...x.nomes].sort((a, b) => b[1] - a[1])[0][0]} (${x.n})`, n: x.n })).sort((a, b) => b.n - a.n);
  }, [usados]);
  const porEscore = (e: number) => usados.filter((a) => a.escore === e).length;
  const selecao = useMemo(
    () =>
      filtrar(
        usados,
        { sexo: sexo[0] === 'M' || sexo[0] === 'F' ? sexo[0] : null, escores: escores.map(Number), racasFora, adaptacao: adaptacao[0] as Adaptacao },
        (a) => lotes?.find((l) => l.id === a.lote)?.conf_fase,
      ),
    [usados, sexo, escores, racasFora, adaptacao, lotes],
  );
  const textoFora = Object.entries(selecao.fora).map(([m, n]) => `${formatarNumero(n)} ${m}`).join(', ');

  /** O lote novo nasce na fase da maioria dos animais dele. */
  const faseDe = (g: GrupoFormado): 'adaptacao' | 'fechado' => {
    const ad = g.animais.filter((a) => loteDe(a.lote)?.conf_fase === 'adaptacao').length;
    return ad * 2 >= g.animais.length ? 'adaptacao' : 'fechado';
  };

  function sugerir() {
    setErro(null);
    setAviso(null);
    const num = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : null);
    const r: Regras = {
      peso: num(difPeso),
      meses: idade[0] === 'sim' ? num(difMeses) : null,
      escore: null,
      raca: raca[0] as CriterioRaca,
      separarDono: separar[0] === 'sim',
      misturarSexo: sexo[0] === 'misturar',
      maximo: Number(maximo) || 0,
      minimo: Number(minimo) || 1,
    };
    if (!usados.length) return setErro('Marque pelo menos um lote com animais livres.');
    if (r.maximo < 1) return setErro('Informe a quantidade máxima de animais por lote.');
    if (idade[0] === 'sim' && r.meses == null) return setErro('Informe a diferença de idade aceita, ou marque para não considerar a idade.');
    if (!escores.length) return setErro('Marque pelo menos um escore.');
    if (!selecao.usar.length) return setErro(`Nenhum animal atende às marcações (${textoFora}).`);
    let res;
    if (modo[0] === 'currais') {
      const n = Number(currais);
      if (!n) return setErro('Informe quantos currais tem para estes animais.');
      const x = formarPorCurrais(selecao.usar, r, n);
      if ('erro' in x) return setErro(x.erro);
      res = x;
    } else res = modo[0] === 'um' ? formarUmLote(selecao.usar, r) : formarLotes(selecao.usar, r);
    if (!res.grupos.length) return setErro('Com estas regras nenhum lote se forma. Aumente as diferenças aceitas ou diminua o mínimo por lote.');
    // Só reaproveita um lote aberto quando ninguém fica para trás nele (no modo por currais, o de onde vem a maior parte)
    const grupoDe = new Map(res.grupos.flatMap((g) => g.animais.map((a) => [a.id, g.chave] as [string, string])));
    const servem = (lotes ?? []).filter((l) => {
      if (!l.conf_fase || !(incluir ?? []).includes(l.id)) return false;
      if (modo[0] === 'currais') return true;
      const gs = new Set(animais.filter((a) => a.lote === l.id).map((a) => grupoDe.get(a.id)));
      return gs.size === 1 && !gs.has(undefined);
    });
    const dest = destinosComMenosTroca(res.grupos, servem.map((l) => l.id));
    setRegrasUsadas(r);
    setGrupos(res.grupos.map((g) => ({ ...g, destino: dest[g.chave] ?? '', fase: faseDe(g), dias: String(DIAS_ADAPTACAO), manga: null, marcado: true })));
    setSemPar(res.semPar);
    setVerSobras(false);
    setDesmarcados([]);
    setAberto(modo[0] === 'um' ? 'g1' : null);
    setEscolhido(null);
  }

  const mudarGrupo = (chave: string, m: Partial<Grupo>) => {
    setErro(null);
    setGrupos((gs) => (gs ?? []).map((g) => (g.chave === chave ? { ...g, ...m } : g)));
  };
  const vao = (g: Grupo) => g.animais.filter((a) => !desmarcados.includes(a.id));

  /** Ajuste à mão: passa um animal para outro grupo (ou tira da formação). */
  function passar(id: string, para: string | null) {
    const gs = grupos ?? [];
    const a = gs.flatMap((g) => g.animais).find((x) => x.id === id) ?? semPar.find((s) => s.animal.id === id)?.animal;
    const alvo = gs.find((g) => g.chave === para);
    if (!a) return;
    if (alvo && !regrasUsadas?.misturarSexo && alvo.sexo !== 'X' && a.sexo !== alvo.sexo) return setErro(`Este animal é ${a.sexo === 'M' ? 'macho' : 'fêmea'}: não vai para um lote de ${alvo.sexo === 'M' ? 'machos' : 'fêmeas'}.`);
    setErro(null);
    setGrupos(
      gs
        .map((g) => {
          const lista = g.animais.filter((x) => x.id !== id);
          if (g.chave === para) lista.push(a);
          return lista.length === g.animais.length && g.chave !== para ? g : { ...g, ...resumirGrupo(g.chave, lista) };
        })
        .filter((g) => g.animais.length > 0),
    );
    setSemPar((s) => [...s.filter((x) => x.animal.id !== id), ...(para ? [] : [{ animal: a, falta: null, perto: null }])]);
    setDesmarcados((d) => d.filter((x) => x !== id));
    setEscolhido(null);
  }

  const nomeGrupo = (g: Grupo, i: number) =>
    g.destino.startsWith('f:') ? `Em formação nº ${formacoes.find((f) => `f:${f.id}` === g.destino)?.numero ?? ''}` : g.destino ? codigo(g.destino) : `Lote novo ${(grupos ?? []).slice(0, i + 1).filter((x) => !x.destino).length}`;
  const temCurral = (g: Grupo) => !!g.manga || (g.destino.startsWith('f:') ? !!formacoes.find((f) => `f:${f.id}` === g.destino)?.mangaId : !!loteDe(g.destino)?.manga_id);

  async function gravar(como: 'formacao' | 'efetivado') {
    setErro(null);
    if (!fid || !grupos) return;
    if (!dataValida(data)) return setErro('Informe a data.');
    const fazer = grupos.filter((g) => g.marcado && vao(g).length > 0);
    if (!fazer.length) return setErro('Marque pelo menos um lote com animais.');
    const falta = fazer.find((g) => !temCurral(g));
    if (falta) {
      setAberto(falta.chave);
      return setErro(`Informe o curral de: ${fazer.filter((g) => !temCurral(g)).map((g) => nomeGrupo(g, grupos.indexOf(g))).join(', ')}.`);
    }
    const semDias = fazer.find((g) => !g.destino && g.fase === 'adaptacao' && !(Number(g.dias) >= 1 && Number(g.dias) <= 90));
    if (semDias) {
      setAberto(semDias.chave);
      return setErro('Dias de adaptação: de 1 a 90.');
    }
    const ds = fazer.map((g) => g.destino).filter(Boolean);
    if (new Set(ds).size !== ds.length) return setErro('Dois lotes propostos estão indo para o mesmo destino. Mude um deles.');
    const completa = fazer.find((g) => g.destino.startsWith('f:'));
    if (como === 'efetivado' && completa) return setErro(`Este grupo completa o lote ${nomeGrupo(completa, grupos.indexOf(completa))}: guarde em formação e depois efetive o lote inteiro.`);
    if (como === 'efetivado' && !fazer.some((g) => !g.destino || g.manga || vao(g).some((a) => a.lote !== g.destino))) return setErro('Nada muda: todos já estão no lote proposto.');
    const n = fazer.reduce((s, g) => s + vao(g).length, 0);
    const quantos = `${formatarNumero(fazer.length)} ${fazer.length === 1 ? 'lote' : 'lotes'} com ${formatarNumero(n)} ${n === 1 ? 'animal' : 'animais'}`;
    const ok =
      como === 'formacao'
        ? await perguntar('Guardar em formação', `${quantos}. Os animais ficam separados, sem mudar de curral, até você efetivar. Confirma?`, 'Guardar', 'Voltar')
        : await perguntar('Efetivar agora', `${quantos}. Os animais mudam de lote em ${data}. Lote que ficar vazio é extinto sozinho. Confirma?`, 'Efetivar', 'Voltar');
    if (!ok) return;
    setSalvando(como);
    try {
      const base = (g: Grupo) => ({ destino: g.destino && !g.destino.startsWith('f:') ? g.destino : null, fase: g.fase, dias: !g.destino && g.fase === 'adaptacao' ? Number(g.dias) : null, manga: g.manga, animais: vao(g).map((a) => a.id) });
      let texto: string;
      if (como === 'formacao') {
        const r = await consulta<any>(
          supabase.rpc('confinamento_formacao_salvar', { p: { fazenda: fid, data: paraBanco(data), grupos: fazer.map((g) => ({ ...base(g), formacao: g.destino.startsWith('f:') ? g.destino.slice(2) : null, criterios: regrasUsadas })) } }),
        );
        texto = `Em formação: ${(r.formacoes as any[]).map((f) => `nº ${f.numero} com ${formatarNumero(f.cabecas)}`).join(', ')}.`;
      } else {
        const r = await consulta<any>(supabase.rpc('confinamento_apartar', { p: { fazenda: fid, data: paraBanco(data), grupos: fazer.map(base) } }));
        const ls = (r.lotes ?? []) as any[];
        const sem = ls.filter((l) => !l.tem_dieta).map((l) => codigoDoLote(l, sigla));
        texto = `Efetivado: ${ls.map((l) => `${codigoDoLote(l, sigla)} com ${formatarNumero(l.cabecas)}`).join(', ')}.${sem.length ? ` Sem dieta com trato automático: ${sem.join(', ')}.` : ''}`;
        // o lote já formado sai da lista: os próximos são só com os que sobraram
        const feitos = ls.map((l) => l.id);
        setIncluir((i) => (i ?? []).filter((x) => !feitos.includes(x)));
      }
      const sobram = usados.length - n;
      await carregar();
      setAviso(`${texto} ${sobram > 0 ? `${sobram === 1 ? 'Sobrou 1 animal' : `Sobraram ${formatarNumero(sobram)} animais`} para os próximos lotes.` : 'Não sobrou nenhum animal.'}`);
      setGrupos(null);
      setData(hojeBR());
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(null);
    }
  }

  if (lotes === null)
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );

  const faixa = (f: { min: number; max: number } | null, un: string) => (f ? (f.min === f.max ? `${formatarNumero(f.min)}${un}` : `${formatarNumero(f.min)} a ${formatarNumero(f.max)}${un}`) : '–');
  const marcadosAgora = (grupos ?? []).filter((g) => g.marcado);

  return (
    <Tela key={grupos ? 'sugestao' : 'regras'}>
      {aviso && !grupos && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && !grupos && <Aviso tipo="erro" texto={erro} />}

      {!grupos ? (
        <>
          <FormacoesLote
            fazendaId={fid}
            formacoes={formacoes}
            animais={animais}
            codigo={codigo}
            sigla={sigla}
            aoMudar={async (t) => {
              setErro(null);
              await carregar();
              if (t) setAviso(t);
            }}
          />
          {lotes.length === 0 ? <Text style={estilos.nota}>Nenhum lote de confinamento aberto nesta fazenda.</Text> : null}
          <Escolha
            rotulo="Usar os animais destes lotes"
            multiplo
            opcoes={lotes
              .map((l) => ({ l, n: animais.filter((a) => a.lote === l.id && !separados.has(a.id)).length }))
              .filter(({ n }) => n > 0)
              .map(({ l, n }) => ({ valor: l.id, rotulo: `${codigo(l.id)} · ${n} cab.${l.conf_fase === 'adaptacao' ? ' · adaptação' : ''}` }))}
            valor={incluir ?? []}
            aoMudar={setIncluir}
          />
          <Text style={estilos.nota}>Quem está no Hospital ou separado em outro lote em formação não entra.</Text>

          <Escolha rotulo="Como formar" opcoes={MODOS} valor={modo} aoMudar={setModo} />
          <Text style={estilos.nota}>{EXPLICA[modo[0]]}</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Máximo de animais por lote *" value={maximo} onChangeText={(t) => setMaximo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
            </View>
            {modo[0] === 'currais' && (
              <View style={{ flex: 1 }}>
                <Campo rotulo="Quantos currais *" value={currais} onChangeText={(t) => setCurrais(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
              </View>
            )}
            {modo[0] === 'diferenca' && (
              <View style={{ flex: 1 }}>
                <Campo rotulo="Mínimo por lote" value={minimo} onChangeText={(t) => setMinimo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
              </View>
            )}
          </View>

          <Secao titulo="O que pode ficar junto" />
          <Escolha rotulo="Sexo" opcoes={SEXOS} valor={sexo} aoMudar={setSexo} />
          <Escolha rotulo="Idade" opcoes={IDADES} valor={idade} aoMudar={setIdade} />
          <View style={estilos.linha}>
            {idade[0] === 'sim' && (
              <View style={{ flex: 1 }}>
                <Campo rotulo="Diferença de idade (meses)" value={difMeses} onChangeText={(t) => setDifMeses(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Campo rotulo="Diferença de peso (kg)" value={difPeso} onChangeText={(t) => setDifPeso(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" placeholder="Não considera" />
            </View>
          </View>
          <Text style={estilos.nota}>Diferença entre o menor e o maior do lote. Peso em branco = não considera.</Text>
          <Escolha rotulo="Escores que podem ficar juntos" multiplo opcoes={ESCORES.map((e) => ({ valor: String(e), rotulo: `${e} (${porEscore(e)})` }))} valor={escores} aoMudar={setEscores} />
          <Escolha rotulo="Adaptação" opcoes={ADAPTACAO} valor={adaptacao} aoMudar={setAdaptacao} />
          <Escolha
            rotulo="Raças que podem entrar"
            multiplo
            opcoes={racasDaqui}
            valor={racasDaqui.map((x) => x.valor).filter((v) => !racasFora.includes(v))}
            aoMudar={(v) => setRacasFora([...racasFora.filter((x) => !racasDaqui.some((y) => y.valor === x)), ...racasDaqui.map((x) => x.valor).filter((x) => !v.includes(x))])}
          />
          {racasDaqui.length > 1 && (
            <View style={estilos.linha}>
              <Text style={estilos.link} accessibilityRole="button" onPress={() => setRacasFora([])}>
                Marcar todas
              </Text>
              <Text style={estilos.link} accessibilityRole="button" onPress={() => setRacasFora(racasDaqui.map((x) => x.valor))}>
                Desmarcar todas
              </Text>
            </View>
          )}
          <Escolha rotulo="As raças marcadas" opcoes={RACAS} valor={raca} aoMudar={setRaca} />
          {racasDaqui.some((x) => /bufal/i.test(x.rotulo.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) && <Text style={estilos.nota}>Búfalo nunca vai junto com boi.</Text>}
          <Escolha rotulo="Proprietário" opcoes={DONOS} valor={separar} aoMudar={setSeparar} />

          <Text style={estilos.forte}>
            {formatarNumero(selecao.usar.length)} de {formatarNumero(usados.length)} animais podem entrar.
          </Text>
          {textoFora ? <Text style={estilos.nota}>Ficam para depois: {textoFora}.</Text> : null}
          <Botao titulo={modo[0] === 'um' ? 'Sugerir o lote' : 'Sugerir os lotes'} onPress={sugerir} />
        </>
      ) : (
        <>
          <Text style={estilos.forte}>
            {formatarNumero(marcadosAgora.length)} {marcadosAgora.length === 1 ? 'lote marcado' : 'lotes marcados'} · {formatarNumero(marcadosAgora.reduce((s, g) => s + vao(g).length, 0))} animais
          </Text>
          <Text style={estilos.nota}>Nada foi gravado ainda. Desmarque o que não quer, informe o curral de cada lote e confirme no fim da página.</Text>
          {grupos.map((g, i) => {
            const lista = vao(g);
            const v = resumirGrupo(g.chave, lista);
            const fora = regrasUsadas ? foraDaRegra(v, regrasUsadas) : [];
            const destFase = g.destino.startsWith('f:') ? formacoes.find((f) => `f:${f.id}` === g.destino)?.fase : g.destino ? loteDe(g.destino)?.conf_fase : g.fase;
            const emAdapt = destFase === 'fechado' ? lista.filter((a) => loteDe(a.lote)?.conf_fase === 'adaptacao').length : 0;
            const donos = [...new Set(lista.map((a) => donoDe.get(a.id)))];
            const m = lista.filter((a) => a.sexo === 'M').length;
            const passaMax = regrasUsadas && lista.length > regrasUsadas.maximo;
            // quem já está no lote de destino e não faz parte deste grupo nem sai por outro
            const saem = new Set(marcadosAgora.flatMap(vao).map((a) => a.id));
            const continuam = g.destino && !g.destino.startsWith('f:') ? animais.filter((a) => a.lote === g.destino && !saem.has(a.id)).length : 0;
            const noCurral = g.manga ? lotes.filter((l) => l.manga_id === g.manga && l.id !== g.destino && animais.some((a) => a.lote === l.id && !saem.has(a.id))) : [];
            return (
              <View key={g.chave} style={[estilos.cartao, !g.marcado && { opacity: 0.6 }]}>
                <View style={estilos.entre}>
                  <Pressable onPress={() => mudarGrupo(g.chave, { marcado: !g.marcado })} accessibilityRole="checkbox" accessibilityState={{ checked: g.marcado }} accessibilityLabel={`Fazer ${nomeGrupo(g, i)}`} style={estilos.caixa}>
                    <Text style={estilos.marca}>{g.marcado ? '☑' : '☐'}</Text>
                  </Pressable>
                  <Pressable onPress={() => setAberto(aberto === g.chave ? null : g.chave)} accessibilityRole="button" accessibilityState={{ expanded: aberto === g.chave }} style={{ flex: 1, gap: 3 }}>
                    <View style={estilos.entre}>
                      <Text style={estilos.codigo}>{nomeGrupo(g, i)}</Text>
                      <Text style={estilos.cab}>
                        {[m ? `${formatarNumero(m)} ${m === 1 ? 'macho' : 'machos'}` : null, lista.length - m ? `${formatarNumero(lista.length - m)} ${lista.length - m === 1 ? 'fêmea' : 'fêmeas'}` : null].filter(Boolean).join(' e ') || 'vazio'} {aberto === g.chave ? '▴' : '▾'}
                      </Text>
                    </View>
                    <Text style={estilos.texto}>
                      {faixa(v.peso, ' kg')}
                      {v.pesoMedio != null ? ` · médio ${formatarNumero(v.pesoMedio, 1)} kg` : ''}
                    </Text>
                    <Text style={estilos.nota}>
                      Idade {faixa(v.meses, ' meses')} · Escore {faixa(v.escore, '')} · {v.racas.join(', ')}
                    </Text>
                    {donos.length > 0 && (donos.length > 1 || regrasUsadas?.separarDono) && <Text style={estilos.nota}>{donos.length > 1 ? 'Proprietários' : 'Proprietário'}: {donos.join(', ')}</Text>}
                    {v.cv != null && <Text style={[estilos.nota, { fontWeight: '700', color: v.cv <= 10 ? cores.primaria : cores.cafe }]}>{`${v.cv <= 10 ? 'Bem parelho' : v.cv <= 15 ? 'Parelho razoável' : 'Pouco parelho'} no peso (variação de ${formatarNumero(v.cv, 1)}%)`}</Text>}
                    {fora.length > 0 && <Text style={[estilos.nota, { color: cores.cafe }]}>Passa do aceito em {fora.join('; ')}</Text>}
                    {passaMax && <Text style={[estilos.nota, { color: cores.cafe }]}>Passa do máximo de {regrasUsadas!.maximo} animais.</Text>}
                    {emAdapt > 0 && <Text style={[estilos.nota, { color: cores.erro }]}>{emAdapt} ainda em adaptação {emAdapt === 1 ? 'iria' : 'iriam'} para um lote Fechado.</Text>}
                    {continuam > 0 && <Text style={[estilos.nota, { color: cores.cafe }]}>{`Mais ${continuam} que já ${continuam === 1 ? 'está' : 'estão'} no lote ${codigo(g.destino)} ${continuam === 1 ? 'continua' : 'continuam'} nele.`}</Text>}
                  </Pressable>
                </View>

                {g.marcado && <CampoManga rotulo={temCurral(g) && !g.manga ? `Curral (fica em ${g.destino.startsWith('f:') ? formacoes.find((f) => `f:${f.id}` === g.destino)?.manga : loteDe(g.destino)?.manga})` : 'Curral *'} fazendaId={fid} valorId={g.manga} aoMudar={(x) => mudarGrupo(g.chave, { manga: x })} />}
                {g.marcado && noCurral.length > 0 && <Text style={[estilos.nota, { color: cores.cafe }]}>Neste curral já está o lote {noCurral.map((l) => codigo(l.id)).join(', ')}.</Text>}

                {aberto === g.chave && (
                  <View style={{ gap: 10 }}>
                    <Escolha
                      rotulo="Fica em"
                      opcoes={[
                        { valor: '', rotulo: 'Lote novo' },
                        ...formacoes.map((f) => ({ valor: `f:${f.id}`, rotulo: `Completar em formação nº ${f.numero}` })),
                        ...lotes.filter((l) => l.conf_fase).map((l) => ({ valor: l.id, rotulo: codigo(l.id) + (l.manga ? ` · ${l.manga}` : '') })),
                      ].filter((o) => !o.valor || o.valor === g.destino || !grupos.some((x) => x.destino === o.valor))}
                      valor={[g.destino]}
                      aoMudar={(x) => mudarGrupo(g.chave, { destino: x[0] })}
                    />
                    {!g.destino && <Escolha rotulo="O lote novo é de" opcoes={FASES_CONF} valor={[g.fase]} aoMudar={(x) => mudarGrupo(g.chave, { fase: x[0] as 'adaptacao' | 'fechado' })} />}
                    {!g.destino && g.fase === 'adaptacao' && <Campo rotulo="Dias de adaptação" value={g.dias} onChangeText={(t) => mudarGrupo(g.chave, { dias: t.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" />}
                    <Text style={estilos.nota}>Desmarque o animal que não quer neste lote.{grupos.length > 1 ? ' Toque nos dados dele para passá-lo a outro.' : ''}</Text>
                    {g.animais.map((a) => {
                      const dentro = !desmarcados.includes(a.id);
                      return (
                        <View key={a.id}>
                          <View style={estilos.linhaAnimal}>
                            <Pressable onPress={() => setDesmarcados((d) => (dentro ? [...d, a.id] : d.filter((x) => x !== a.id)))} accessibilityRole="checkbox" accessibilityState={{ checked: dentro }} accessibilityLabel={`Animal ${nomeAnimal(a)}`} style={estilos.caixa}>
                              <Text style={estilos.marca}>{dentro ? '☑' : '☐'}</Text>
                            </Pressable>
                            <Text style={[estilos.animal, !dentro && { color: cores.textoSuave, textDecorationLine: 'line-through' }]} onPress={grupos.length > 1 ? () => setEscolhido(escolhido === a.id ? null : a.id) : undefined}>
                              <Text style={{ fontWeight: '800' }}>{nomeAnimal(a)}</Text> · {a.sexo} · {a.peso != null ? `${formatarNumero(a.peso)} kg` : 'sem peso'} · {textoMeses(a)} m · esc. {a.escore ?? '–'} · {a.raca ?? 'sem raça'}
                              {a.lote !== g.destino ? <Text style={{ color: cores.cafe }}> · está no {codigo(a.lote)}</Text> : null}
                            </Text>
                          </View>
                          {escolhido === a.id && (
                            <Escolha
                              rotulo="Passar para"
                              opcoes={[
                                ...grupos.map((x, k) => ({ x, k })).filter(({ x }) => x.chave !== g.chave && (regrasUsadas?.misturarSexo || x.sexo === 'X' || x.sexo === a.sexo)).map(({ x, k }) => ({ valor: x.chave, rotulo: nomeGrupo(x, k) })),
                                { valor: '-', rotulo: 'Deixar onde está' },
                              ]}
                              valor={[]}
                              aoMudar={(x) => passar(a.id, x[0] === '-' ? null : x[0])}
                            />
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}

          {semPar.length > 0 && (
            <>
              <Text style={estilos.link} accessibilityRole="button" onPress={() => setVerSobras(!verSobras)}>
                {`Sobram ${formatarNumero(semPar.length)} para os próximos lotes ${verSobras ? '▴' : '▾'}`}
              </Text>
              {verSobras &&
                semPar.map((s) => {
                  const i = grupos.findIndex((g) => g.chave === s.perto?.chave);
                  return (
                    <View key={s.animal.id} style={estilos.sobra}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={estilos.texto}>
                          {nomeAnimal(s.animal)} · {s.animal.sexo ?? '?'} · {s.animal.peso != null ? `${formatarNumero(s.animal.peso)} kg` : 'sem peso'} · {textoMeses(s.animal)} m · {codigo(s.animal.lote)}
                        </Text>
                        <Text style={estilos.nota}>
                          {s.falta === 'sem peso' ? 'Sem peso: pese antes, para o sistema poder escolher.' : s.falta ? 'Sem sexo informado.' : i >= 0 ? `Mais perto: ${nomeGrupo(grupos[i], i)}${s.perto!.motivo ? ` (${s.perto!.motivo})` : ''}` : 'Fica para outro lote.'}
                        </Text>
                      </View>
                      {i >= 0 && (
                        <Text style={estilos.link} accessibilityRole="button" onPress={() => passar(s.animal.id, s.perto!.chave)}>
                          Pôr nele
                        </Text>
                      )}
                    </View>
                  );
                })}
            </>
          )}

          <Secao titulo="Confirmar" />
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
          {erro && <Aviso tipo="erro" texto={erro} />}
          <Botao titulo="Guardar em formação" onPress={() => gravar('formacao')} carregando={salvando === 'formacao'} desabilitado={!!salvando} />
          <Text style={estilos.nota}>Em formação: os animais ficam separados e só mudam de lote quando você efetivar.</Text>
          <Botao titulo="Efetivar agora" onPress={() => gravar('efetivado')} carregando={salvando === 'efetivado'} desabilitado={!!salvando} />
          <Botao titulo="Mudar as regras" tipo="secundario" onPress={() => { setErro(null); setGrupos(null); }} desabilitado={!!salvando} />
        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10 },
  entre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  forte: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  texto: { fontSize: tam.pequeno + 2, color: cores.texto, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 10 },
  codigo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  cab: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  animal: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto, paddingVertical: 10 },
  linhaAnimal: { flexDirection: 'row', alignItems: 'center', gap: 4, borderTopWidth: 1, borderTopColor: cores.borda },
  caixa: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  marca: { fontSize: tam.subtitulo + 4, color: cores.primaria },
  sobra: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: cores.borda },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', padding: 8 },
});
