import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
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
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../../lib/datas';
import { formatarNumero } from '../../lib/formatos';
import { codigoDoLote, diasEntre } from '../../lib/lotes';
import { useSigla } from '../../lib/useSigla';
import { DIAS_ADAPTACAO, lerAnimaisConf, nomeAnimal, textoFase, type AnimalConf, type FaseConf } from '../../lib/confinamento';
import { lerFormacoes, type Formacao } from '../../lib/formacoes';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

type LoteConf = { id: string; numero: number; prefixo: string | null; descricao: string | null; finalidade: string; conf_fase: FaseConf | null; conf_adaptacao_em: string | null; conf_adaptacao_dias: number | null; conf_fechado_em: string | null; manga: string | null };
const PARA = [
  { valor: 'lote', rotulo: 'Outro lote' },
  { valor: 'readaptar', rotulo: 'Readaptação' },
  { valor: 'hospital', rotulo: 'Hospital' },
  { valor: 'volta', rotulo: 'Alta: volta ao lote' },
];

/** V265 · Painel do confinamento: os currais de agora, mover animais pelo brinco, hospital e formação de lotes parelhos. */
export default function Confinamento() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'Confinamento'>>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const soVer = !!params?.soConsulta;
  const [lotes, setLotes] = useState<LoteConf[] | null>(null);
  const [animais, setAnimais] = useState<AnimalConf[]>([]);
  const [formacoes, setFormacoes] = useState<Formacao[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(params?.aviso ?? null);
  useEffect(() => {
    if (params?.aviso) setAviso(params.aviso);
  }, [params?.aviso]);
  const [busca, setBusca] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [mover, setMover] = useState(false);
  const [para, setPara] = useState<string[]>(['lote']);
  const [destino, setDestino] = useState<string | null>(null);
  const [dias, setDias] = useState(String(DIAS_ADAPTACAO));
  const [manga, setManga] = useState<string | null>(null);
  const [data, setData] = useState(hojeBR());
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    if (!fid) return;
    try {
      const [ls, an, fs] = await Promise.all([
        consulta<any[]>(
          supabase
            .from('lotes')
            .select('id, numero, prefixo, descricao, finalidade, conf_fase, conf_adaptacao_em, conf_adaptacao_dias, conf_fechado_em, manga:areas!lotes_manga_id_fkey ( nome )')
            .eq('fazenda_id', fid)
            .eq('situacao', 'ativo')
            .eq('finalidade', 'confinamento')
            .order('numero'),
        ),
        lerAnimaisConf(fid),
        lerFormacoes(fid),
      ]);
      setLotes(ls.map((l) => ({ ...l, manga: (Array.isArray(l.manga) ? l.manga[0] : l.manga)?.nome ?? null })));
      setAnimais(an);
      setFormacoes(fs);
      setMarcados((m) => m.filter((id) => an.some((a) => a.id === id)));
    } catch (e) {
      setErro(traduzirErro(e));
      setLotes((l) => l ?? []);
    }
  }, [fid]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const doLote = useMemo(() => {
    const m: Record<string, AnimalConf[]> = {};
    for (const a of animais) (m[a.lote] ??= []).push(a);
    return m;
  }, [animais]);
  const codigo = (l: { numero: number; prefixo: string | null } | null | undefined) => (l ? codigoDoLote(l, sigla) : '');
  const loteDe = (id: string) => lotes?.find((l) => l.id === id);

  // Brinco digitado (ou vários, separados por espaço ou vírgula): marca direto quem bate certinho
  const termo = busca.trim().toUpperCase();
  const achados = termo && !/[\s,;]/.test(termo) ? animais.filter((a) => (a.brinco ?? '').toUpperCase().includes(termo) || String(a.numero) === termo).slice(0, 12) : [];
  function marcarDigitados() {
    const lidos = busca.toUpperCase().split(/[\s,;]+/).filter(Boolean);
    if (!lidos.length) return;
    const ids: string[] = [];
    const nao: string[] = [];
    for (const b of lidos) {
      const a = animais.find((x) => (x.brinco ?? '').toUpperCase() === b);
      if (a) ids.push(a.id);
      else nao.push(b);
    }
    setMarcados((m) => [...new Set([...m, ...ids])]);
    setBusca('');
    setErro(nao.length ? `Não estão no confinamento: ${nao.join(', ')}.` : null);
  }
  const alternar = (id: string) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  async function gravar() {
    setErro(null);
    setAviso(null);
    if (!fid || !marcados.length) return setErro('Marque pelo menos um animal.');
    if (!dataValida(data)) return setErro('Informe a data.');
    const p = para[0];
    if (p === 'lote' && !destino) return setErro('Escolha o lote de destino.');
    const novo = p === 'readaptar' && !destino;
    if (novo && !(Number(dias) >= 1 && Number(dias) <= 90)) return setErro('Dias de adaptação: de 1 a 90.');
    setSalvando(true);
    try {
      const r = await consulta<any>(
        supabase.rpc('confinamento_transferir', {
          p: {
            fazenda: fid,
            animais: marcados,
            data: paraBanco(data),
            hospital: p === 'hospital',
            volta: p === 'volta',
            destino: p === 'lote' || p === 'readaptar' ? destino : null,
            novo: novo ? { fase: 'adaptacao', dias: Number(dias), descricao: 'Readaptação' } : null,
            manga: novo ? manga : null,
            motivo: p === 'readaptar' ? 'readaptacao' : 'troca',
            obs: obs.trim() || null,
          },
        }),
      );
      const n = `${formatarNumero(r.cabecas)} ${r.cabecas === 1 ? 'animal' : 'animais'}`;
      setAviso(
        p === 'volta'
          ? `Alta de ${n}: ${r.texto}.${r.sem_origem ? ` ${r.sem_origem} sem lote de antes: escolha o lote para eles.` : ''}`
          : `${n} para ${p === 'hospital' ? 'o Hospital' : `o lote ${codigo(r)}`}${r.novo ? ' (aberto agora)' : ''}.${r.tem_dieta ? '' : ` ${p === 'hospital' ? 'O Hospital' : 'Este lote'} ainda não tem dieta com trato automático.`}`,
      );
      setMarcados([]);
      setMover(false);
      setObs('');
      setDestino(null);
      setManga(null);
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(false);
    }
  }

  if (lotes === null)
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );

  const hospital = lotes.find((l) => l.conf_fase === 'hospital');
  const currais = lotes.filter((l) => l.conf_fase !== 'hospital');
  const noHospital = hospital ? doLote[hospital.id] ?? [] : [];
  const opcoesDestino = currais.filter((l) => l.conf_fase && (para[0] !== 'readaptar' || l.conf_fase === 'adaptacao'));

  const separados = new Set(formacoes.flatMap((f) => f.animais));
  const cartao = (l: LoteConf) => {
    const as = doLote[l.id] ?? [];
    const pesos = as.map((a) => a.peso).filter((p): p is number => p != null);
    const donos = new Map<string, number>();
    as.forEach((a) => donos.set(a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio', (donos.get(a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio') ?? 0) + 1));
    const m = as.filter((a) => a.sexo === 'M').length;
    const vencida = l.conf_fase === 'adaptacao' && !!l.conf_adaptacao_em && !!l.conf_adaptacao_dias && diasEntre(l.conf_adaptacao_em, hojeBanco()) >= l.conf_adaptacao_dias;
    return (
      <Pressable key={l.id} style={estilos.cartao} onPress={() => navegacao.navigate('LoteDetalhe', { id: l.id })} accessibilityRole="button">
        <View style={estilos.entre}>
          <Text style={estilos.codigo}>{codigo(l)}</Text>
          <Text style={estilos.cab}>{formatarNumero(as.length)} cab.</Text>
        </View>
        <Text style={[estilos.fase, vencida && { color: cores.erro }]}>{textoFase(l) ?? 'Informe se é Adaptação ou Fechado (toque e altere o lote)'}</Text>
        <Text style={estilos.nota}>{[l.manga, l.descricao, as.length ? [m ? `${m} M` : null, as.length - m ? `${as.length - m} F` : null].filter(Boolean).join(' e ') : 'vazio'].filter(Boolean).join(' · ')}</Text>
        {pesos.length > 0 && (
          <Text style={estilos.nota}>
            Peso médio {formatarNumero(pesos.reduce((s, p) => s + p, 0) / pesos.length, 1)} kg ({formatarNumero(Math.min(...pesos))} a {formatarNumero(Math.max(...pesos))})
          </Text>
        )}
        {as.some((a) => separados.has(a.id)) && <Text style={[estilos.nota, { color: cores.cafe, fontWeight: '700' }]}>{as.filter((a) => separados.has(a.id)).length} separados em lote em formação</Text>}
        {donos.size > 0 && <Text style={estilos.nota}>{[...donos].map(([n, q]) => `${n}: ${q}`).join(' · ')}</Text>}
      </Pressable>
    );
  };

  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      {!soVer && (
        <View style={{ gap: 10 }}>
          <Botao titulo="Formar lotes automaticamente" onPress={() => navegacao.navigate('Apartacao')} />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao titulo={mover ? 'Fechar' : 'Mover animais'} tipo="secundario" onPress={() => setMover(!mover)} />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Novo lote" tipo="secundario" onPress={() => navegacao.navigate('LoteForm', {})} />
            </View>
          </View>
        </View>
      )}

      {mover && (
        <View style={estilos.painel}>
          <Text style={estilos.rotulo}>Brinco</Text>
          <View style={estilos.linha}>
            <TextInput
              style={estilos.entrada}
              value={busca}
              onChangeText={setBusca}
              onSubmitEditing={marcarDigitados}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="Um ou vários: 1001 1002 1003"
              accessibilityLabel="Brincos para mover"
            />
            <View style={{ width: 110 }}>
              <Botao titulo="Marcar" tipo="secundario" onPress={marcarDigitados} />
            </View>
          </View>
          {achados.map((a) => (
            <Text key={a.id} style={estilos.achado} onPress={() => { alternar(a.id); setBusca(''); }}>
              {marcados.includes(a.id) ? '☑' : '☐'} {nomeAnimal(a)} · {a.sexo} · {a.peso != null ? `${formatarNumero(a.peso)} kg · ` : ''}lote {codigo(loteDe(a.lote))}
            </Text>
          ))}
          {marcados.length > 0 && (
            <View style={estilos.chips}>
              {marcados.map((id) => {
                const a = animais.find((x) => x.id === id);
                return a ? (
                  <Pressable key={id} style={estilos.chip} onPress={() => alternar(id)} accessibilityLabel={`Tirar ${nomeAnimal(a)}`}>
                    <Text style={estilos.chipTexto}>
                      {nomeAnimal(a)} <Text style={{ fontWeight: '400' }}>({codigo(loteDe(a.lote))})</Text> ✕
                    </Text>
                  </Pressable>
                ) : null;
              })}
            </View>
          )}
          <Escolha rotulo="Para" opcoes={PARA} valor={para} aoMudar={(v) => { setPara(v); setDestino(null); }} />
          {para[0] === 'volta' && <Text style={estilos.nota}>Cada um volta para o lote em que estava antes.</Text>}
          {(para[0] === 'lote' || para[0] === 'readaptar') && (
            <Escolha
              rotulo={para[0] === 'lote' ? 'Lote de destino' : 'Lote de adaptação'}
              opcoes={[...(para[0] === 'readaptar' ? [{ valor: '', rotulo: 'Abrir um lote novo' }] : []), ...opcoesDestino.map((l) => ({ valor: l.id, rotulo: `${codigo(l)}${l.manga ? ` · ${l.manga}` : ''}` }))]}
              valor={[destino ?? (para[0] === 'readaptar' ? '' : '-')]}
              aoMudar={(v) => setDestino(v[0] || null)}
            />
          )}
          {para[0] === 'lote' && opcoesDestino.length === 0 && <Text style={estilos.nota}>Nenhum lote com a fase informada. Abra um lote novo.</Text>}
          {para[0] === 'readaptar' && !destino && (
            <>
              <Campo rotulo="Dias de adaptação" value={dias} onChangeText={(t) => setDias(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
              <CampoManga rotulo="Manga/curral" fazendaId={fid} valorId={manga} aoMudar={setManga} />
            </>
          )}
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
          <Campo rotulo={para[0] === 'hospital' ? 'O que tem' : 'Observação'} value={obs} onChangeText={setObs} autoCapitalize="sentences" placeholder={para[0] === 'hospital' ? 'Ex.: acidose, casco, pneumonia' : 'Opcional'} />
          <Botao titulo={`Mover ${marcados.length ? formatarNumero(marcados.length) : ''} ${marcados.length === 1 ? 'animal' : 'animais'}`.replace('  ', ' ')} onPress={gravar} carregando={salvando} desabilitado={!marcados.length} />
        </View>
      )}

      <FormacoesLote
        fazendaId={fid}
        formacoes={formacoes}
        animais={animais}
        codigo={(id) => codigo(id ? loteDe(id) : null)}
        sigla={sigla}
        soVer={soVer}
        aoMudar={async (t) => {
          setErro(null);
          await carregar();
          if (t) setAviso(t);
        }}
      />

      {currais.length === 0 ? (
        <Text style={estilos.nota}>Nenhum lote de confinamento aberto nesta fazenda.</Text>
      ) : (
        <View style={estilos.grade}>{currais.map((l) => cartao(l))}</View>
      )}

      <Secao titulo={`Hospital${noHospital.length ? ` (${noHospital.length})` : ''}`} />
      {noHospital.length === 0 ? (
        <Text style={estilos.nota}>Nenhum animal no hospital.</Text>
      ) : (
        noHospital.map((a) => (
          <View key={a.id} style={estilos.doente}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={estilos.doenteNome}>
                {nomeAnimal(a)} · {a.sexo} {a.peso != null ? `· ${formatarNumero(a.peso)} kg` : ''}
              </Text>
              <Text style={estilos.nota}>
                {a.no_lote_desde ? `Desde ${doBanco(a.no_lote_desde)} (${diasEntre(a.no_lote_desde, hojeBanco())} dias)` : ''}
                {a.volta ? ` · veio do lote ${codigo(a.volta)}` : ''} · {a.dono ? a.dono_nome : 'Próprio'}
              </Text>
            </View>
            {!soVer && (
              <Text
                style={estilos.link}
                onPress={() => {
                  setMarcados((m) => [...new Set([...m, a.id])]);
                  setPara([a.volta ? 'volta' : 'lote']);
                  setDestino(null);
                  setMover(true);
                }}
              >
                Dar alta
              </Text>
            )}
          </View>
        ))
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  entre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cartao: { flexGrow: 1, flexBasis: 300, backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 3 },
  codigo: { fontSize: tam.subtitulo + 2, fontWeight: '800', color: cores.primariaEscura },
  cab: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.cafe },
  fase: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  rotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  painel: { gap: 12, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  entrada: { flex: 1, minWidth: 0, minHeight: tam.alturaToque, borderWidth: 1, borderColor: cores.borda, borderRadius: tam.raio, paddingHorizontal: 12, fontSize: tam.texto, color: cores.texto, backgroundColor: cores.cartao },
  achado: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: cores.borda },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: cores.sucessoFundo, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  chipTexto: { fontSize: tam.pequeno, fontWeight: '700', color: cores.primariaEscura },
  doente: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: cores.borda },
  doenteNome: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', padding: 8 },
});
