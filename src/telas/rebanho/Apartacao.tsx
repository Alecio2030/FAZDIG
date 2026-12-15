import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoManga from '../../componentes/CampoManga';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, hojeBR, paraBanco } from '../../lib/datas';
import { formatarNumero } from '../../lib/formatos';
import { codigoDoLote } from '../../lib/lotes';
import { perguntar } from '../../lib/perguntar';
import { useSigla } from '../../lib/useSigla';
import { DIAS_ADAPTACAO, FASES_CONF, lerAnimaisConf, nomeAnimal, type AnimalConf, type FaseConf } from '../../lib/confinamento';
import { REGRAS_PADRAO, destinosComMenosTroca, foraDaRegra, formarLotes, formarPorCurrais, resumirGrupo, type CriterioRaca, type GrupoFormado, type Regras, type SemPar } from '../../lib/apartacao';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

type Lote = { id: string; numero: number; prefixo: string | null; conf_fase: FaseConf | null; manga: string | null };
type Grupo = GrupoFormado & { destino: string | null; fase: 'adaptacao' | 'fechado'; manga: string | null };
const MODOS = [
  { valor: 'currais', rotulo: 'Pelo nº de currais' },
  { valor: 'diferenca', rotulo: 'Pela diferença máxima' },
];
const RACAS: { valor: CriterioRaca; rotulo: string }[] = [
  { valor: 'grupo', rotulo: 'Grupo parecido' },
  { valor: 'igual', rotulo: 'Mesma raça' },
  { valor: 'tanto', rotulo: 'Tanto faz' },
];
const SIM_NAO = [
  { valor: 'nao', rotulo: 'Pode juntar' },
  { valor: 'sim', rotulo: 'Separar' },
];

/** V265 · Formação automática de lotes parelhos: o sistema propõe, a pessoa ajusta e só então grava (tudo de uma vez). */
export default function Apartacao() {
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const [lotes, setLotes] = useState<Lote[] | null>(null);
  const [animais, setAnimais] = useState<AnimalConf[]>([]);
  const [incluir, setIncluir] = useState<string[]>([]);
  const [modo, setModo] = useState<string[]>(['currais']);
  const [currais, setCurrais] = useState('');
  const [maximo, setMaximo] = useState(String(REGRAS_PADRAO.maximo));
  const [minimo, setMinimo] = useState(String(REGRAS_PADRAO.minimo));
  const [difPeso, setDifPeso] = useState(String(REGRAS_PADRAO.peso));
  const [difMeses, setDifMeses] = useState(String(REGRAS_PADRAO.meses));
  const [difEscore, setDifEscore] = useState(String(REGRAS_PADRAO.escore));
  const [raca, setRaca] = useState<string[]>([REGRAS_PADRAO.raca]);
  const [separar, setSeparar] = useState<string[]>(['nao']);
  const [regrasUsadas, setRegrasUsadas] = useState<Regras | null>(null);
  const [grupos, setGrupos] = useState<Grupo[] | null>(null);
  const [semPar, setSemPar] = useState<SemPar[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<{ id: string; de: string } | null>(null);
  const [data, setData] = useState(hojeBR());
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!fid || grupos) return;
      (async () => {
        try {
          const [ls, an] = await Promise.all([
            consulta<any[]>(
              supabase.from('lotes').select('id, numero, prefixo, conf_fase, manga:areas!lotes_manga_id_fkey ( nome )').eq('fazenda_id', fid).eq('situacao', 'ativo').eq('finalidade', 'confinamento').order('numero'),
            ),
            lerAnimaisConf(fid),
          ]);
          const l: Lote[] = ls.filter((x) => x.conf_fase !== 'hospital').map((x) => ({ ...x, manga: (Array.isArray(x.manga) ? x.manga[0] : x.manga)?.nome ?? null }));
          const com = l.filter((x) => an.some((a) => a.lote === x.id));
          setLotes(l);
          setAnimais(an);
          setIncluir((i) => (i.length ? i : com.map((x) => x.id)));
          setCurrais((c) => c || String(Math.max(1, com.length)));
        } catch (e) {
          setErro(traduzirErro(e));
          setLotes([]);
        }
      })();
    }, [fid, grupos]),
  );

  const codigo = (id: string | null) => {
    const l = lotes?.find((x) => x.id === id);
    return l ? codigoDoLote(l, sigla) : '';
  };
  const usados = useMemo(() => animais.filter((a) => incluir.includes(a.lote)), [animais, incluir]);
  const donoDe = useMemo(() => new Map(animais.map((a) => [a.id, a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio'] as [string, string])), [animais]);

  /** O lote novo nasce na fase da maioria dos animais dele. */
  const faseDe = (g: GrupoFormado): 'adaptacao' | 'fechado' => {
    const ad = g.animais.filter((a) => lotes?.find((l) => l.id === a.lote)?.conf_fase === 'adaptacao').length;
    return ad * 2 >= g.animais.length ? 'adaptacao' : 'fechado';
  };

  function sugerir() {
    setErro(null);
    const num = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : null);
    const r: Regras = { peso: num(difPeso), meses: num(difMeses), escore: num(difEscore), raca: raca[0] as CriterioRaca, separarDono: separar[0] === 'sim', maximo: Number(maximo) || 0, minimo: Number(minimo) || 1 };
    if (!usados.length) return setErro('Marque pelo menos um lote com animais.');
    if (r.maximo < 1) return setErro('Informe o máximo de cabeças por lote.');
    let res;
    if (modo[0] === 'currais') {
      const n = Number(currais);
      if (!n) return setErro('Informe quantos currais tem para estes animais.');
      const x = formarPorCurrais(usados, r, n);
      if ('erro' in x) return setErro(x.erro);
      res = x;
    } else res = formarLotes(usados, r);
    if (!res.grupos.length) return setErro('Com estas regras nenhum lote se forma. Aumente as diferenças aceitas ou use o modo pelo nº de currais.');
    const dest = destinosComMenosTroca(res.grupos, (lotes ?? []).filter((l) => incluir.includes(l.id) && l.conf_fase).map((l) => l.id));
    setRegrasUsadas(r);
    setGrupos(res.grupos.map((g) => ({ ...g, destino: dest[g.chave] ?? null, fase: faseDe(g), manga: null })));
    setSemPar(res.semPar);
    setAberto(null);
    setEscolhido(null);
  }

  const mudarGrupo = (chave: string, m: Partial<Grupo>) => setGrupos((gs) => (gs ?? []).map((g) => (g.chave === chave ? { ...g, ...m } : g)));

  /** Ajuste à mão: passa um animal para outro grupo (ou tira da formação). */
  function passar(id: string, para: string | null) {
    const gs = grupos ?? [];
    const a = gs.flatMap((g) => g.animais).find((x) => x.id === id) ?? semPar.find((s) => s.animal.id === id)?.animal;
    const alvo = gs.find((g) => g.chave === para);
    if (!a) return;
    if (alvo && a.sexo !== alvo.sexo) return setErro(`Este animal é ${a.sexo === 'M' ? 'macho' : 'fêmea'}: não vai para um lote de ${alvo.sexo === 'M' ? 'machos' : 'fêmeas'}.`);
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
    setEscolhido(null);
  }

  const mudam = (grupos ?? []).reduce((s, g) => s + g.animais.filter((a) => a.lote !== g.destino).length, 0);

  async function gravar() {
    setErro(null);
    if (!fid || !grupos) return;
    if (!dataValida(data)) return setErro('Informe a data.');
    const ds = grupos.map((g) => g.destino).filter(Boolean);
    if (new Set(ds).size !== ds.length) return setErro('Dois grupos estão indo para o mesmo lote. Mude o destino de um deles.');
    const fazer = grupos.filter((g) => !g.destino || g.manga || g.animais.some((a) => a.lote !== g.destino));
    if (!fazer.length) return setErro('Nada muda: todos já estão no lote sugerido.');
    const novos = grupos.filter((g) => !g.destino).length;
    if (!(await perguntar('Formar os lotes', `${formatarNumero(mudam)} ${mudam === 1 ? 'animal muda' : 'animais mudam'} de lote em ${data}${novos ? `, com ${novos} ${novos === 1 ? 'lote novo' : 'lotes novos'}` : ''}. Lote que ficar vazio é extinto sozinho. Confirma?`, 'Formar', 'Voltar'))) return;
    setSalvando(true);
    try {
      const r = await consulta<any>(
        supabase.rpc('confinamento_apartar', {
          p: {
            fazenda: fid,
            data: paraBanco(data),
            grupos: fazer.map((g) => ({ destino: g.destino, fase: g.destino ? null : g.fase, dias: !g.destino && g.fase === 'adaptacao' ? DIAS_ADAPTACAO : null, manga: g.manga, animais: g.animais.map((a) => a.id) })),
          },
        }),
      );
      const ls = (r.lotes ?? []) as any[];
      const sem = ls.filter((l) => !l.tem_dieta).map((l) => codigoDoLote(l, sigla));
      navegacao.popTo('Confinamento', { aviso: `${formatarNumero(r.movidos)} ${r.movidos === 1 ? 'animal mudou' : 'animais mudaram'} de lote. Lotes: ${ls.map((l) => `${codigoDoLote(l, sigla)}${l.novo ? ' (novo)' : ''} com ${l.cabecas}`).join(', ')}.${sem.length ? ` Sem dieta com trato automático: ${sem.join(', ')}.` : ''}` });
    } catch (e) {
      setErro(traduzirErro(e));
      setSalvando(false);
    }
  }

  if (lotes === null)
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );

  const faixa = (f: { min: number; max: number } | null, un: string) => (f ? (f.min === f.max ? `${formatarNumero(f.min)}${un}` : `${formatarNumero(f.min)} a ${formatarNumero(f.max)}${un}`) : '–');
  const nomeGrupo = (g: Grupo, i: number) => (g.destino ? codigo(g.destino) : `Lote novo ${(grupos ?? []).slice(0, i + 1).filter((x) => !x.destino).length}`);

  return (
    <Tela key={grupos ? 'sugestao' : 'regras'}>
      {erro && <Aviso tipo="erro" texto={erro} />}

      {!grupos ? (
        <>
          {lotes.length === 0 ? <Text style={estilos.nota}>Nenhum lote de confinamento aberto nesta fazenda.</Text> : null}
          <Escolha
            rotulo="Juntar e repartir os animais destes lotes"
            multiplo
            opcoes={lotes.map((l) => ({ valor: l.id, rotulo: `${codigo(l.id)} · ${animais.filter((a) => a.lote === l.id).length} cab.` }))}
            valor={incluir}
            aoMudar={setIncluir}
          />
          <Text style={estilos.forte}>{formatarNumero(usados.length)} animais. Quem está no Hospital não entra.</Text>
          <Escolha rotulo="Como formar" opcoes={MODOS} valor={modo} aoMudar={setModo} />
          <Text style={estilos.nota}>
            {modo[0] === 'currais'
              ? 'Reparte todos os animais nos currais que você tem, do jeito mais parelho possível. Bom para confinamento pequeno, com gado variado.'
              : 'Só junta quem está dentro das diferenças abaixo. Os que não combinam com ninguém ficam de fora, onde estão.'}
          </Text>
          <View style={estilos.linha}>
            {modo[0] === 'currais' ? (
              <View style={{ flex: 1 }}>
                <Campo rotulo="Quantos currais *" value={currais} onChangeText={(t) => setCurrais(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
              </View>
            ) : (
              <View style={{ flex: 1 }}>
                <Campo rotulo="Mínimo por lote" value={minimo} onChangeText={(t) => setMinimo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Campo rotulo="Máximo por lote" value={maximo} onChangeText={(t) => setMaximo(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" />
            </View>
          </View>
          <Secao titulo="Diferença aceita dentro do lote" />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Peso (kg)" value={difPeso} onChangeText={(t) => setDifPeso(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" placeholder="Tanto faz" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Idade (meses)" value={difMeses} onChangeText={(t) => setDifMeses(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="Tanto faz" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Escore" value={difEscore} onChangeText={(t) => setDifEscore(t.replace(/\D/g, '').slice(0, 1))} keyboardType="number-pad" placeholder="Tanto faz" />
            </View>
          </View>
          <Text style={estilos.nota}>Do menor ao maior do lote. Em branco = não considera. Machos e fêmeas nunca se misturam.</Text>
          <Escolha rotulo="Raça" opcoes={RACAS} valor={raca} aoMudar={setRaca} />
          {raca[0] === 'grupo' && <Text style={estilos.nota}>Grupos: zebuínos, europeus, leiteiros e cruzados.</Text>}
          <Escolha rotulo="Gado próprio e de parceiros" opcoes={SIM_NAO} valor={separar} aoMudar={setSeparar} />
          <Botao titulo="Sugerir os lotes" onPress={sugerir} />
        </>
      ) : (
        <>
          <Text style={estilos.forte}>
            {formatarNumero(grupos.length)} {grupos.length === 1 ? 'lote' : 'lotes'} · {formatarNumero(mudam)} {mudam === 1 ? 'animal muda' : 'animais mudam'} de lote
          </Text>
          <Text style={estilos.nota}>É uma sugestão: nada foi gravado ainda. Toque num lote para ver os animais e num animal para passá-lo a outro.</Text>
          {grupos.map((g, i) => {
            const fora = regrasUsadas ? foraDaRegra(g, regrasUsadas) : [];
            const entram = g.animais.filter((a) => a.lote !== g.destino).length;
            const emAdapt = g.destino && lotes.find((l) => l.id === g.destino)?.conf_fase === 'fechado' ? g.animais.filter((a) => lotes.find((l) => l.id === a.lote)?.conf_fase === 'adaptacao').length : 0;
            const donos = [...new Set(g.animais.map((a) => donoDe.get(a.id)))];
            return (
              <View key={g.chave} style={estilos.cartao}>
                <Pressable onPress={() => setAberto(aberto === g.chave ? null : g.chave)} accessibilityRole="button" accessibilityState={{ expanded: aberto === g.chave }} style={{ gap: 3 }}>
                  <View style={estilos.entre}>
                    <Text style={estilos.codigo}>{nomeGrupo(g, i)}</Text>
                    <Text style={estilos.cab}>
                      {formatarNumero(g.animais.length)} {g.sexo === 'M' ? (g.animais.length === 1 ? 'macho' : 'machos') : g.animais.length === 1 ? 'fêmea' : 'fêmeas'} {aberto === g.chave ? '▴' : '▾'}
                    </Text>
                  </View>
                  <Text style={estilos.texto}>
                    {faixa(g.peso, ' kg')}
                    {g.pesoMedio != null ? ` · médio ${formatarNumero(g.pesoMedio, 1)} kg` : ''}
                  </Text>
                  <Text style={estilos.nota}>
                    Idade {faixa(g.meses, ' meses')} · Escore {faixa(g.escore, '')} · {g.racas.join(', ')}
                  </Text>
                  {donos.length > 1 && <Text style={estilos.nota}>Donos: {donos.join(', ')}</Text>}
                  <Text style={[estilos.nota, { fontWeight: '700', color: g.cv == null ? cores.textoSuave : g.cv <= 10 ? cores.primaria : cores.cafe }]}>
                    {g.cv == null ? 'Um animal só' : `${g.cv <= 10 ? 'Bem parelho' : g.cv <= 15 ? 'Parelho razoável' : 'Pouco parelho'} no peso (variação de ${formatarNumero(g.cv, 1)}%)`}
                    {g.destino ? ` · ${entram ? `entram ${entram}` : 'ninguém entra'}` : ''}
                  </Text>
                  {fora.length > 0 && <Text style={[estilos.nota, { color: cores.cafe }]}>Passa do aceito em {fora.join('; ')}</Text>}
                  {emAdapt > 0 && <Text style={[estilos.nota, { color: cores.erro }]}>{emAdapt} ainda em adaptação {emAdapt === 1 ? 'iria' : 'iriam'} para um lote Fechado.</Text>}
                </Pressable>

                {aberto === g.chave && (
                  <View style={{ gap: 10 }}>
                    <Escolha
                      rotulo="Fica em"
                      opcoes={[{ valor: '', rotulo: 'Lote novo' }, ...lotes.filter((l) => l.conf_fase && (l.id === g.destino || !grupos.some((x) => x.destino === l.id))).map((l) => ({ valor: l.id, rotulo: codigo(l.id) + (l.manga ? ` · ${l.manga}` : '') }))]}
                      valor={[g.destino ?? '']}
                      aoMudar={(v) => mudarGrupo(g.chave, { destino: v[0] || null })}
                    />
                    {!g.destino && <Escolha rotulo="O lote novo é de" opcoes={FASES_CONF} valor={[g.fase]} aoMudar={(v) => mudarGrupo(g.chave, { fase: v[0] as 'adaptacao' | 'fechado' })} />}
                    <CampoManga rotulo={g.destino ? 'Mudar de manga/curral (opcional)' : 'Manga/curral'} fazendaId={fid} valorId={g.manga} aoMudar={(v) => mudarGrupo(g.chave, { manga: v })} />
                    {g.animais.map((a) => (
                      <View key={a.id}>
                        <Text style={estilos.animal} onPress={() => setEscolhido(escolhido?.id === a.id ? null : { id: a.id, de: g.chave })} accessibilityRole="button">
                          <Text style={{ fontWeight: '800' }}>{nomeAnimal(a)}</Text> · {a.peso != null ? `${formatarNumero(a.peso)} kg` : 'sem peso'} · {a.meses ?? '–'} m · esc. {a.escore ?? '–'} · {a.raca ?? 'sem raça'}
                          {a.lote !== g.destino ? <Text style={{ color: cores.cafe }}> · vem do {codigo(a.lote)}</Text> : null}
                        </Text>
                        {escolhido?.id === a.id && (
                          <Escolha
                            rotulo="Passar para"
                            opcoes={[...grupos.map((x, k) => ({ g: x, k })).filter(({ g: x }) => x.chave !== g.chave && x.sexo === g.sexo).map(({ g: x, k }) => ({ valor: x.chave, rotulo: nomeGrupo(x, k) })), { valor: '-', rotulo: 'Deixar onde está' }]}
                            valor={[]}
                            aoMudar={(v) => passar(a.id, v[0] === '-' ? null : v[0])}
                          />
                        )}
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}

          {semPar.length > 0 && (
            <>
              <Secao titulo={`Ficam onde estão (${semPar.length})`} />
              {semPar.map((s) => {
                const i = grupos.findIndex((g) => g.chave === s.perto?.chave);
                return (
                  <View key={s.animal.id} style={estilos.sobra}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={estilos.texto}>
                        {nomeAnimal(s.animal)} · {s.animal.sexo ?? '?'} · {s.animal.peso != null ? `${formatarNumero(s.animal.peso)} kg` : 'sem peso'} · {s.animal.meses ?? '–'} m · {codigo(s.animal.lote)}
                      </Text>
                      <Text style={estilos.nota}>
                        {s.falta === 'sem peso' ? 'Sem peso: pese antes, para o sistema poder escolher.' : s.falta ? 'Sem sexo informado.' : i >= 0 ? `Mais perto: ${nomeGrupo(grupos[i], i)}${s.perto!.motivo ? ` (${s.perto!.motivo})` : ''}` : 'Não combina com nenhum lote formado.'}
                      </Text>
                    </View>
                    {i >= 0 && (
                      <Text style={estilos.link} onPress={() => passar(s.animal.id, s.perto!.chave)}>
                        Pôr nele
                      </Text>
                    )}
                  </View>
                );
              })}
            </>
          )}

          <CampoData rotulo="Data da formação *" valor={data} aoMudar={setData} />
          <Botao titulo="Formar estes lotes" onPress={gravar} carregando={salvando} />
          <Botao titulo="Mudar as regras" tipo="secundario" onPress={() => setGrupos(null)} />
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
  animal: { fontSize: tam.pequeno + 1, color: cores.texto, paddingVertical: 10, borderTopWidth: 1, borderTopColor: cores.borda },
  sobra: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: cores.borda },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', padding: 8 },
});
