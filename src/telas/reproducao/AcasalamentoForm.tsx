import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Alert } from '../../lib/alerta';
import Tela from '../../componentes/Tela';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import CampoAnimal from '../../componentes/CampoAnimal';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco } from '../../lib/datas';
import { formatarQtd } from '../../lib/formatos';
import { PROGRAMAS_DEP, type Caracteristica } from '../../lib/deps';
import {
  LIMITE_CONSANGUINIDADE, animaisGenitores, caracteristicasDep, conferirParentescos, ordenar, semenEmEstoque, textoDep,
  type Genitor, type Sugestao,
} from '../../lib/acasalamento';
import type { PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

type Partida = 'matriz' | 'touro' | 'semen';

/**
 * V253 – Reprodução › Acasalamento: pela MATRIZ (procura entre os touros do rebanho e o sêmen em estoque)
 * ou pelo TOURO / SÊMEN (procura entre as matrizes), pelas DEPs cadastradas de cada um.
 * A DEP esperada da cria = (DEP do pai + DEP da mãe) ÷ 2. O plano fica guardado e aparece no lançamento do serviço.
 */
export default function AcasalamentoForm() {
  const { params } = useRoute<RouteProp<PilhaParams, 'AcasalamentoForm'>>();
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');
  const abas = <AbasCadastro aba={aba} aoMudar={setAba} />;
  return <Tela>{abas}{aba === 'consultar' ? <Planejados /> : <Planejar />}</Tela>;
}

function Planejar() {
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id ?? null;
  const [partida, setPartida] = useState<Partida[]>(['matriz']);
  const [femeaId, setFemeaId] = useState<string | null>(null);
  const [touroId, setTouroId] = useState<string | null>(null);
  const [semenId, setSemenId] = useState<string[]>([]);
  const [programa, setPrograma] = useState<string[]>(['PMGZ']);
  const [modo, setModo] = useState<string[]>(['indice']);
  const [escolhidas, setEscolhidas] = useState<string[]>([]);
  const [caracts, setCaracts] = useState<Caracteristica[]>([]);
  const [machos, setMachos] = useState<Genitor[] | null>(null);
  const [femeas, setFemeas] = useState<Genitor[] | null>(null);
  const [semens, setSemens] = useState<Genitor[]>([]);
  const [incluirTouros, setIncluirTouros] = useState<string[]>(['touros', 'semen']);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [verTodos, setVerTodos] = useState(false);
  const [parentes, setParentes] = useState<Record<string, { perc: number; motivo: string } | null>>({});
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [planoAtual, setPlanoAtual] = useState<{ id: string; texto: string } | null>(null);
  const p = partida[0];

  // carrega uma vez os genitores da fazenda (com as DEPs)
  useEffect(() => {
    if (!fid) return;
    setCarregando(true);
    Promise.all([animaisGenitores(fid, 'M'), animaisGenitores(fid, 'F'), semenEmEstoque(fid)])
      .then(([m, f, s]) => {
        setMachos(m);
        setFemeas(f);
        setSemens(s);
      })
      .catch((e) => setErro(traduzirErro(e)))
      .finally(() => setCarregando(false));
  }, [fid]);

  useEffect(() => {
    caracteristicasDep(programa[0]).then(setCaracts).catch(() => setCaracts([]));
    setEscolhidas([]);
  }, [programa[0]]);

  // o genitor que fica fixo
  const fixo: Genitor | null = useMemo(() => {
    if (p === 'matriz') return femeas?.find((x) => x.id === femeaId) ?? null;
    if (p === 'touro') return machos?.find((x) => x.id === touroId) ?? null;
    return semens.find((x) => x.id === semenId[0]) ?? null;
  }, [p, femeaId, touroId, semenId, femeas, machos, semens]);

  // o programa do genitor escolhido vira o padrão
  useEffect(() => {
    if (fixo?.programa && fixo.programa !== programa[0]) setPrograma([fixo.programa]);
    setMarcados([]);
    setVerTodos(false);
  }, [fixo?.chave]);

  // plano já existente da matriz
  useEffect(() => {
    setPlanoAtual(null);
    if (p !== 'matriz' || !femeaId) return;
    supabase
      .from('acasalamentos')
      .select('id, data, criterio, touro:animais!acasalamentos_touro_id_fkey ( numero_interno, brinco, nome, registro ), semen:insumos ( nome, atributos )')
      .eq('femea_id', femeaId)
      .eq('situacao', 'planejado')
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const x: any = data?.[0];
        if (!x) return;
        const t = Array.isArray(x.touro) ? x.touro[0] : x.touro;
        const s = Array.isArray(x.semen) ? x.semen[0] : x.semen;
        setPlanoAtual({ id: x.id, texto: `${t ? t.registro || t.brinco || t.nome : s?.atributos?.touro ?? s?.nome} (planejado em ${doBanco(x.data)}${x.criterio ? `, por ${x.criterio}` : ''})` });
      });
  }, [p, femeaId, aviso]);

  const indice = caracts.find((c) => c.indice) ?? null;
  const criterio = modo[0] === 'indice' ? (indice ? [indice] : []) : caracts.filter((c) => escolhidas.includes(c.id));

  const candidatos: Genitor[] = useMemo(() => {
    if (p === 'matriz') return [...(incluirTouros.includes('touros') ? machos ?? [] : []), ...(incluirTouros.includes('semen') ? semens : [])];
    return femeas ?? [];
  }, [p, machos, femeas, semens, incluirTouros]);

  const ranking = useMemo(() => (fixo && criterio.length ? ordenar(fixo, candidatos, criterio) : []), [fixo, candidatos, criterio.map((c) => c.id).join()]);
  const mostrados = verTodos ? ranking : ranking.slice(0, 15);

  // parentesco dos mostrados
  useEffect(() => {
    if (!fixo || !mostrados.length) return setParentes({});
    const fem = p === 'matriz' ? [fixo.id] : mostrados.map((x) => x.outro.id);
    const mac = p === 'matriz' ? mostrados.map((x) => x.outro) : [fixo];
    conferirParentescos(fem, mac).then(setParentes).catch(() => setParentes({}));
  }, [fixo?.chave, mostrados.map((x) => x.outro.chave).join()]);

  const parenteDe = (x: Omit<Sugestao, 'parentesco'>) =>
    p === 'matriz' ? parentes[`${fixo!.id}|${x.outro.chave}`] ?? null : parentes[`${x.outro.id}|${fixo!.chave}`] ?? null;

  async function planejar() {
    setErro(null);
    setAviso(null);
    if (!fid || !fixo) return;
    const lista = ranking.filter((x) => marcados.includes(x.outro.chave));
    if (!lista.length) return setErro(p === 'matriz' ? 'Marque o touro ou o sêmen escolhido.' : 'Marque as matrizes.');
    if (p === 'matriz' && lista.length > 1) return setErro('Para uma matriz, marque um touro ou sêmen só.');
    const linhas = lista.map((x) => {
      const femea = p === 'matriz' ? fixo : x.outro;
      const macho = p === 'matriz' ? x.outro : fixo;
      const pr = parenteDe(x);
      return {
        fazenda_id: fid,
        femea_id: femea.id,
        touro_id: macho.tipo === 'animal' ? macho.id : null,
        semen_id: macho.tipo === 'semen' ? macho.id : null,
        programa: programa[0],
        criterio: criterio.map((c) => c.sigla).join(', '),
        deps_cria: Object.fromEntries(criterio.map((c) => [c.sigla, x.cria[c.id]])),
        parentesco: pr?.perc ?? null,
      };
    });
    const perto = lista.filter((x) => (parenteDe(x)?.perc ?? 0) > LIMITE_CONSANGUINIDADE);
    const gravar = async () => {
      setSalvando(true);
      // a matriz fica com um plano só: o novo substitui o anterior
      const fem = linhas.map((l) => l.femea_id);
      await supabase.from('acasalamentos').update({ situacao: 'cancelado' }).in('femea_id', fem).eq('situacao', 'planejado');
      const { error } = await supabase.from('acasalamentos').insert(linhas);
      setSalvando(false);
      if (error) return setErro(traduzirErro(error));
      setMarcados([]);
      setAviso(
        `${linhas.length === 1 ? 'Acasalamento planejado' : `${linhas.length} acasalamentos planejados`}. No lançamento do serviço (Reprodução › Cobertura / IA / TE), ao escolher a fêmea, o touro planejado aparece para usar.`,
      );
    };
    if (perto.length) {
      return Alert.alert('Parentesco próximo', `${perto.length} ${perto.length === 1 ? 'escolha tem' : 'escolhas têm'} consanguinidade acima de ${formatarQtd(LIMITE_CONSANGUINIDADE)}%. Planejar assim mesmo?`, [
        { text: 'Voltar', style: 'cancel' },
        { text: 'Planejar', style: 'destructive', onPress: gravar },
      ]);
    }
    gravar();
  }

  async function cancelarPlano() {
    if (!planoAtual) return;
    const { error } = await supabase.from('acasalamentos').update({ situacao: 'cancelado' }).eq('id', planoAtual.id);
    if (error) return setErro(traduzirErro(error));
    setAviso('Plano cancelado.');
  }

  if (carregando || !machos || !femeas) return <ActivityIndicator color={cores.primaria} style={{ marginTop: 30 }} />;

  return (
    <>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Escolha
        rotulo="Partir de"
        opcoes={[
          { valor: 'matriz', rotulo: 'Matriz' },
          { valor: 'touro', rotulo: 'Touro do rebanho' },
          { valor: 'semen', rotulo: 'Sêmen do estoque' },
        ]}
        valor={partida}
        aoMudar={(v) => v.length && setPartida(v as Partida[])}
      />
      {p === 'matriz' && <CampoAnimal rotulo="Matriz *" valorId={femeaId} aoMudar={setFemeaId} sexo="F" />}
      {p === 'touro' && <CampoAnimal rotulo="Touro *" valorId={touroId} aoMudar={setTouroId} sexo="M" />}
      {p === 'semen' &&
        (semens.length ? (
          <Escolha rotulo="Sêmen *" opcoes={semens.map((s) => ({ valor: s.id, rotulo: `${s.nome} · ${formatarQtd(s.saldo ?? 0)} pal.` }))} valor={semenId} aoMudar={setSemenId} />
        ) : (
          <Aviso tipo="info" texto="Nenhum sêmen com saldo nesta fazenda. O sêmen entra pelas Compras (categoria Sêmen) e as DEPs do touro ficam no Cadastro de insumos." />
        ))}
      {planoAtual && (
        <View style={estilos.plano}>
          <Text style={estilos.planoTexto}>Já planejado: {planoAtual.texto}</Text>
          <Text style={estilos.link} onPress={cancelarPlano}>
            Cancelar este plano
          </Text>
        </View>
      )}

      <Escolha rotulo="Programa das DEPs" opcoes={PROGRAMAS_DEP} valor={programa} aoMudar={(v) => v.length && setPrograma(v)} />
      <Escolha
        rotulo="Escolher pelo"
        opcoes={[
          { valor: 'indice', rotulo: indice ? `Índice (${indice.sigla})` : 'Índice do programa' },
          { valor: 'caracteristicas', rotulo: 'O que quero melhorar' },
        ]}
        valor={modo}
        aoMudar={(v) => v.length && setModo(v)}
      />
      {modo[0] === 'caracteristicas' && (
        <Escolha
          rotulo="Melhorar (marque uma ou mais)"
          opcoes={caracts.filter((c) => !c.indice).map((c) => ({ valor: c.id, rotulo: `${c.sigla}${c.menor_melhor ? ' ↓' : ''}` }))}
          valor={escolhidas}
          aoMudar={setEscolhidas}
          multiplo
        />
      )}
      {modo[0] === 'caracteristicas' && <Text style={estilos.nota}>↓ = quanto menor, melhor (peso ao nascer, gestação, idade ao 1º parto, consumo).</Text>}
      {p === 'matriz' && (
        <Escolha
          rotulo="Procurar entre"
          opcoes={[
            { valor: 'touros', rotulo: `Touros do rebanho (${machos.length})` },
            { valor: 'semen', rotulo: `Sêmen em estoque (${semens.length})` },
          ]}
          valor={incluirTouros}
          aoMudar={setIncluirTouros}
          multiplo
        />
      )}

      {fixo && (
        <>
          <Secao titulo={p === 'matriz' ? 'Melhores touros para esta matriz' : 'Melhores matrizes para este touro'} />
          {!Object.keys(fixo.deps).length && (
            <Aviso tipo="info" texto={`${fixo.nome} não tem DEPs cadastradas: a cria é estimada só pelas DEPs do outro genitor. Informe as DEPs no cadastro${fixo.tipo === 'semen' ? ' do sêmen (Cadastro de insumos)' : ' do animal'}.`} />
          )}
          {!criterio.length ? (
            <Text style={estilos.nota}>Marque o que quer melhorar.</Text>
          ) : !ranking.length ? (
            <Text style={estilos.nota}>Nenhum {p === 'matriz' ? 'touro ou sêmen' : 'matriz'} para comparar.</Text>
          ) : (
            <>
              <Text style={estilos.nota}>
                DEP esperada da cria = (pai + mãe) ÷ 2, no {programa[0]}. Em ordem do melhor para o pior; sem DEP cadastrada vai para o fim.
              </Text>
              {mostrados.map((x, i) => {
                const pr = parenteDe(x);
                const marcado = marcados.includes(x.outro.chave);
                return (
                  <Pressable
                    key={x.outro.chave}
                    onPress={() => setMarcados((m) => (p === 'matriz' ? (marcado ? [] : [x.outro.chave]) : marcado ? m.filter((k) => k !== x.outro.chave) : [...m, x.outro.chave]))}
                    style={[estilos.cartao, marcado && estilos.cartaoMarcado]}
                  >
                    <View style={estilos.linha}>
                      <Text style={estilos.pos}>{i + 1}º</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={estilos.nome}>
                          {marcado ? '☑ ' : '☐ '}
                          {x.outro.nome}
                        </Text>
                        {!!x.outro.detalhe && <Text style={estilos.nota}>{x.outro.detalhe}</Text>}
                        {x.outro.tipo === 'semen' && <Text style={estilos.nota}>Sêmen: {formatarQtd(x.outro.saldo ?? 0)} palhetas</Text>}
                      </View>
                    </View>
                    <View style={estilos.deps}>
                      {criterio.map((c) => (
                        <Text key={c.id} style={estilos.dep}>
                          {c.sigla} cria: <Text style={estilos.depValor}>{textoDep(x.cria[c.id])}</Text>
                        </Text>
                      ))}
                    </View>
                    {x.semDep && <Text style={estilos.semDep}>Sem DEP cadastrada no {programa[0]}</Text>}
                    {pr && (
                      <Text style={pr.perc > LIMITE_CONSANGUINIDADE ? estilos.parente : estilos.nota}>
                        Parentesco: {formatarQtd(pr.perc)}% ({pr.motivo})
                      </Text>
                    )}
                  </Pressable>
                );
              })}
              {!verTodos && ranking.length > 15 && <Botao titulo={`Ver os ${ranking.length}`} tipo="secundario" onPress={() => setVerTodos(true)} />}
              <Botao
                titulo={p === 'matriz' ? 'Planejar este acasalamento' : `Planejar para as marcadas (${marcados.length})`}
                onPress={planejar}
                carregando={salvando}
              />
            </>
          )}
        </>
      )}
    </>
  );
}

/** Consulta: os acasalamentos planejados (ainda não feitos). */
function Planejados() {
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const [femeaId, setFemeaId] = useState<string | null>(null);
  const [lista, setLista] = useState<any[] | null>(null);
  useEffect(() => {
    if (!fid) return;
    let q = supabase
      .from('acasalamentos')
      .select('id, data, situacao, programa, criterio, deps_cria, parentesco, femea:animais!acasalamentos_femea_id_fkey ( numero_interno, brinco, nome, registro ), touro:animais!acasalamentos_touro_id_fkey ( numero_interno, brinco, nome, registro ), semen:insumos ( nome, atributos )')
      .eq('fazenda_id', fid)
      .order('data', { ascending: false })
      .limit(200);
    q = femeaId ? q.eq('femea_id', femeaId) : q.eq('situacao', 'planejado');
    consulta<any[]>(q).then(setLista).catch(() => setLista([]));
  }, [fid, femeaId]);
  const nome = (a: any) => {
    const x = Array.isArray(a) ? a[0] : a;
    return x ? x.registro || x.brinco || (x.numero_interno != null ? `Nº ${x.numero_interno}` : '') + (x.nome ? ` – ${x.nome}` : '') : '';
  };
  const SIT: Record<string, string> = { planejado: 'Planejado', feito: 'Feito', cancelado: 'Cancelado' };
  return (
    <>
      <CampoAnimal rotulo="Matriz (em branco = todos os planejados)" valorId={femeaId} aoMudar={setFemeaId} sexo="F" />
      {!lista ? (
        <ActivityIndicator color={cores.primaria} />
      ) : !lista.length ? (
        <Text style={estilos.nota}>Nenhum acasalamento {femeaId ? 'para esta matriz' : 'planejado'}.</Text>
      ) : (
        lista.map((x) => {
          const s = Array.isArray(x.semen) ? x.semen[0] : x.semen;
          return (
            <View key={x.id} style={estilos.cartao}>
              <Text style={estilos.nome}>
                {nome(x.femea)} × {x.touro ? nome(x.touro) : `${s?.atributos?.touro ?? s?.nome ?? ''} (sêmen)`}
              </Text>
              <Text style={estilos.nota}>
                {doBanco(x.data)} · {SIT[x.situacao]} · {x.programa}
                {x.criterio ? ` · por ${x.criterio}` : ''}
              </Text>
              {x.deps_cria && (
                <Text style={estilos.dep}>
                  Cria: {Object.entries(x.deps_cria as Record<string, number | null>).map(([k, v]) => `${k} ${textoDep(v)}`).join(' · ')}
                </Text>
              )}
              {x.parentesco != null && <Text style={Number(x.parentesco) > LIMITE_CONSANGUINIDADE ? estilos.parente : estilos.nota}>Parentesco: {formatarQtd(Number(x.parentesco))}%</Text>}
            </View>
          );
        })
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 20 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  plano: { borderWidth: 1.5, borderColor: cores.cafe, borderRadius: tam.raio, padding: 10, gap: 4 },
  planoTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.cafe },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 4 },
  cartaoMarcado: { borderColor: cores.primaria, borderWidth: 2, backgroundColor: '#F1F8F1' },
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  pos: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura, minWidth: 34 },
  nome: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  deps: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  dep: { fontSize: tam.pequeno + 1, color: cores.texto },
  depValor: { fontWeight: '800', color: cores.primariaEscura },
  semDep: { fontSize: tam.pequeno, color: cores.cafe, fontWeight: '700' },
  parente: { fontSize: tam.pequeno + 1, color: '#C62828', fontWeight: '800' },
});
