import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import Aviso from '../../componentes/Aviso';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero } from '../../lib/formatos';
import { MOTIVOS_TROCA, lerAnimaisConf, nomeAnimal, textoMeses, type AnimalConf } from '../../lib/confinamento';
import { ROTULO_MOV, type TipoMov } from '../../lib/movimentacoes';
import { cores, tam } from '../../tema';

const VAZIO = '–';

/** V265 · Cada animal do lote: dono, dias, peso, GMD e quanto já gastou (em todos os lotes por onde passou), com o total por dono. */
export function FichaAnimais({ fazendaId, loteId, versao = 0 }: { fazendaId: string; loteId: string; versao?: number }) {
  const [lista, setLista] = useState<AnimalConf[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    lerAnimaisConf(fazendaId, loteId, true)
      .then((l) => vivo && setLista(l))
      .catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [fazendaId, loteId, versao]);

  const donos = useMemo(() => {
    const m = new Map<string, { nome: string; cab: number; peso: number; pesados: number; dieta: number; med: number }>();
    for (const a of lista ?? []) {
      const k = a.dono ?? 'proprio';
      const d = m.get(k) ?? { nome: a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio', cab: 0, peso: 0, pesados: 0, dieta: 0, med: 0 };
      d.cab++;
      if (a.peso) {
        d.peso += a.peso;
        d.pesados++;
      }
      d.dieta += a.dieta ?? 0;
      d.med += a.medicamentos ?? 0;
      m.set(k, d);
    }
    return [...m.entries()].sort(([a], [b]) => Number(b === 'proprio') - Number(a === 'proprio') || a.localeCompare(b)).map(([, d]) => d);
  }, [lista]);

  if (erro) return <Aviso tipo="erro" texto={erro} />;
  if (!lista) return <ActivityIndicator color={cores.primaria} />;
  if (!lista.length) return <Text style={estilos.nota}>Nenhum animal no lote agora.</Text>;
  return (
    <View style={{ gap: 10 }}>
      {donos.map((d) => (
        <View key={d.nome} style={estilos.dono}>
          <Text style={estilos.donoNome}>
            {d.nome} · {formatarNumero(d.cab)} cab.
          </Text>
          <Text style={estilos.nota}>
            {d.pesados ? `Peso médio ${formatarNumero(d.peso / d.pesados, 1)} kg · ` : ''}Dieta {formatarMoeda(d.dieta)} · Remédios {formatarMoeda(d.med)} · Por cabeça {formatarMoeda((d.dieta + d.med) / d.cab)}
          </Text>
        </View>
      ))}
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={{ minWidth: 900 }}>
          <View style={[estilos.linha, { borderBottomWidth: 2 }]}>
            {['Brinco', 'Sexo', 'Raça', 'Meses', 'Escore', 'Dono', 'No lote desde', 'Dias conf.', 'Peso kg', 'GMD', 'Dieta', 'Remédios'].map((t, i) => (
              <Text key={t} style={[estilos[COLS[i]], estilos.cab]}>
                {t}
              </Text>
            ))}
          </View>
          {lista.map((a) => (
            <View key={a.id} style={estilos.linha}>
              <Text style={[estilos.m, { fontWeight: '700' }]}>{nomeAnimal(a)}</Text>
              <Text style={estilos.p}>{a.sexo ?? VAZIO}</Text>
              <Text style={estilos.g}>{a.raca ?? VAZIO}</Text>
              <Text style={estilos.p}>{textoMeses(a)}</Text>
              <Text style={estilos.p}>{a.escore ?? VAZIO}</Text>
              <Text style={estilos.g}>{a.dono ? a.dono_nome ?? 'Parceiro' : 'Próprio'}</Text>
              <Text style={estilos.m}>{doBanco(a.no_lote_desde) || VAZIO}</Text>
              <Text style={estilos.p}>
                {a.dias_conf ?? VAZIO}
                {a.hospital ? ' 🏥' : ''}
              </Text>
              <Text style={estilos.p}>{a.peso != null ? formatarNumero(a.peso, 1) : VAZIO}</Text>
              <Text style={[estilos.p, a.gmd != null && { fontWeight: '700', color: a.gmd >= 0 ? cores.primariaEscura : cores.erro }]}>{a.gmd != null ? formatarNumero(a.gmd, 3) : VAZIO}</Text>
              <Text style={estilos.p}>{formatarMoeda(a.dieta ?? 0)}</Text>
              <Text style={estilos.p}>{formatarMoeda(a.medicamentos ?? 0)}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      <Text style={estilos.nota}>Dieta: o trato de cada dia é repartido entre quem estava no lote, pelo peso de cada um. 🏥 = já passou pelo hospital. GMD desde a primeira pesagem no confinamento.</Text>
    </View>
  );
}

type Mov = { data: string; sentido: 'entrada' | 'saida'; cabecas: number; tipo: string; motivo: string | null; outro_lote: string | null; brincos: string | null; observacoes: string | null };
/** Quem entrou e quem saiu do lote, por data. */
export function EntradasSaidas({ loteId, versao = 0 }: { loteId: string; versao?: number }) {
  const [lista, setLista] = useState<Mov[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [todos, setTodos] = useState(false);
  useEffect(() => {
    let vivo = true;
    consulta<Mov[]>(supabase.rpc('lote_entradas_saidas', { p_lote: loteId }))
      .then((l) => vivo && setLista(l ?? []))
      .catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [loteId, versao]);
  if (erro) return <Aviso tipo="erro" texto={erro} />;
  if (!lista) return <ActivityIndicator color={cores.primaria} />;
  if (!lista.length) return <Text style={estilos.nota}>Nenhuma entrada ou saída depois da abertura do lote.</Text>;
  return (
    <View>
      {(todos ? lista : lista.slice(0, 10)).map((m, i) => (
        <View key={i} style={estilos.mov}>
          <Text style={[estilos.movTitulo, { color: m.sentido === 'entrada' ? cores.primaria : cores.cafe }]}>
            {doBanco(m.data)} · {m.sentido === 'entrada' ? 'Entrada' : 'Saída'} de {formatarNumero(m.cabecas)} cab.
            {m.outro_lote ? ` ${m.sentido === 'entrada' ? 'do' : 'para o'} lote ${m.outro_lote}` : m.tipo !== 'transferencia_lote' ? ` (${(ROTULO_MOV[m.tipo as TipoMov] ?? m.tipo).toLowerCase()})` : ''}
          </Text>
          <Text style={estilos.nota}>{[m.motivo ? MOTIVOS_TROCA[m.motivo] ?? m.motivo : null, m.brincos ? `brincos ${m.brincos}` : null, m.observacoes].filter(Boolean).join(' · ')}</Text>
        </View>
      ))}
      {!todos && lista.length > 10 && (
        <Text style={estilos.link} onPress={() => setTodos(true)}>
          Ver todas ({formatarNumero(lista.length)})
        </Text>
      )}
    </View>
  );
}

const COLS: ('p' | 'm' | 'g')[] = ['m', 'p', 'g', 'p', 'p', 'g', 'm', 'p', 'p', 'p', 'p', 'p'];
const base = { fontSize: tam.pequeno + 1, color: cores.texto };
const estilos = StyleSheet.create({
  dono: { backgroundColor: cores.sucessoFundo, borderRadius: tam.raio, padding: 10, gap: 2 },
  donoNome: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  linha: { flexDirection: 'row', gap: 6, alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  cab: { fontWeight: '700', color: cores.textoSuave },
  p: { ...base, width: 66 },
  m: { ...base, width: 96 },
  g: { ...base, width: 120 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600', paddingVertical: 8 },
  mov: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: cores.borda, gap: 2 },
  movTitulo: { fontSize: tam.pequeno + 1, fontWeight: '700' },
});
