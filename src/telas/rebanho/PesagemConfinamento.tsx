import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import CampoData from '../../componentes/CampoData';
import Escolha from '../../componentes/Escolha';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarNumero, lerNumero, numeroParaCampo } from '../../lib/formatos';
import { gmd } from '../../lib/lotes';
import { perguntar } from '../../lib/perguntar';
import { compararBrinco } from '../../lib/rebanho';
import { nomeAnimal } from '../../lib/confinamento';
import { lerGadoPorFoto, lerGadoPorPlanilha } from '../../lib/leituraGado';
import type { OpcaoPlanilha } from '../../lib/planilhaGado';
import EscolherDaPlanilha from './EscolherDaPlanilha';
import { EscolherPesagem, buscarPesagem, lerPesosAnimais } from './PesosLote';
import { cores, tam } from '../../tema';

type Animal = { id: string; brinco: string | null; numero: number; sexo: string | null };
type Peso = { data: string; peso: number };
type Props = {
  fazendaId: string;
  loteId: string;
  /** data da 1ª pesagem (inicial) já lançada, ou null */
  inicialEm: string | null;
  /** data do lote (sugerida para a 1ª pesagem) */
  dataLote: string;
  aoGravar: (aviso: string) => void;
  aoFechar: () => void;
};
const chaveBrinco = (b: string) => b.trim().toUpperCase().replace(/^0+(?=.)/, '');

/** V266 · Pesagem do lote animal por animal: buscar pesagem, Excel, foto ou digitar um a um. Os animais já vêm na lista, por sexo e brinco. */
export default function PesagemConfinamento({ fazendaId, loteId, inicialEm, dataLote, aoGravar, aoFechar }: Props) {
  const [qual, setQual] = useState<'inicial' | 'nova'>(inicialEm ? 'nova' : 'inicial');
  const [data, setData] = useState(inicialEm ? hojeBR() : doBanco(dataLote));
  const [animais, setAnimais] = useState<Animal[] | null>(null);
  const [antes, setAntes] = useState<Record<string, Peso[]>>({});
  const [pesos, setPesos] = useState<Record<string, string>>({});
  const [abrir, setAbrir] = useState<'foto' | 'pesagem' | 'excel' | null>(null);
  const [pesagemId, setPesagemId] = useState<string | null>(null);
  const [opcoes, setOpcoes] = useState<OpcaoPlanilha[] | null>(null); // V267
  const [lendo, setLendo] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const l = await consulta<any[]>(supabase.from('animais').select('id, brinco, numero_interno, sexo').eq('lote_id', loteId).eq('situacao', 'ativo').limit(1000));
      const lista = l.map((a) => ({ id: a.id, brinco: a.brinco, numero: a.numero_interno, sexo: a.sexo?.trim() || null })).sort(compararBrinco);
      const ps = await lerPesosAnimais(lista.map((a) => a.id));
      if (!vivo) return;
      setAntes(ps);
      setAnimais(lista);
    })().catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [loteId]);

  // Corrigir a 1ª pesagem: traz os pesos que já estão nela.
  const escolherQual = useCallback(
    (v: 'inicial' | 'nova') => {
      setQual(v);
      setErro(null);
      const d = v === 'inicial' ? inicialEm ?? dataLote : null;
      setData(d ? doBanco(d) : hojeBR());
      setPesos(
        v === 'inicial' && inicialEm
          ? Object.fromEntries(Object.entries(antes).map(([id, l]) => [id, l.find((p) => p.data === inicialEm)?.peso]).filter(([, p]) => p != null).map(([id, p]) => [id, numeroParaCampo(p as number)]))
          : {},
      );
      setPesagemId(null);
      setAviso(null);
    },
    [antes, inicialEm, dataLote],
  );

  const iso = paraBanco(data);
  const lancados = useMemo(() => Object.entries(pesos).filter(([, p]) => p.trim()), [pesos]);
  const numeros = lancados.map(([, p]) => lerNumero(p)).filter((n): n is number => n != null && n > 0);
  const soma = numeros.reduce((s, n) => s + n, 0);
  const mudar = useCallback((id: string, v: string) => setPesos((a) => ({ ...a, [id]: v.replace(/[^\d,.]/g, '') })), []);

  function receber(lidos: { brinco: string; peso: number | null }[], de: string, extra?: string) {
    if (!animais) return;
    const por = new Map<string, Animal | null>();
    for (const a of animais) if (a.brinco) por.set(chaveBrinco(a.brinco), por.has(chaveBrinco(a.brinco)) ? null : a);
    const exato = new Map(animais.filter((a) => a.brinco).map((a) => [a.brinco!.trim().toUpperCase(), a] as [string, Animal]));
    const novo: Record<string, string> = {};
    const fora: string[] = [];
    let semBrinco = 0;
    for (const x of lidos) {
      if (x.peso == null || x.peso <= 0) continue;
      if (!x.brinco) {
        semBrinco++;
        continue;
      }
      const a = exato.get(x.brinco.trim().toUpperCase()) ?? por.get(chaveBrinco(x.brinco));
      if (a) novo[a.id] = numeroParaCampo(Math.round(x.peso * 100) / 100);
      else fora.push(x.brinco);
    }
    const n = Object.keys(novo).length;
    if (!n) return setErro(`${de}: nenhum brinco com peso deste lote foi encontrado.${semBrinco ? ' Os pesos vieram sem brinco; para uma pesagem em grupo, lance só o total do lote.' : ''}`);
    setPesos((a) => ({ ...a, ...novo }));
    setAbrir(null);
    setAviso(
      [
        `${de}: ${formatarNumero(n)} ${n === 1 ? 'peso lançado' : 'pesos lançados'} pelo brinco. Confira abaixo.`,
        fora.length ? `Não estão neste lote (ficam de fora): ${fora.join(', ')}.` : null,
        semBrinco ? `${formatarNumero(semBrinco)} sem brinco ${semBrinco === 1 ? 'ficou' : 'ficaram'} de fora.` : null,
        extra ?? null,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  async function ler(f: () => Promise<void>) {
    setOpcoes(null);
    setErro(null);
    setAviso(null);
    try {
      await f();
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setLendo(null);
    }
  }
  const porFoto = (modo: 'camera' | 'galeria' | 'pdf') =>
    ler(async () => {
      const r = await lerGadoPorFoto(modo, setLendo);
      if (!r) return;
      if ('erro' in r) return setErro(r.erro);
      if (r.data && qual === 'nova' && r.data <= paraBanco(hojeBR())!) setData(doBanco(r.data));
      receber(r.animais, 'Foto lida', r.avisos.length ? `Em dúvida: ${r.avisos.join('; ')}.` : undefined);
    });
  const porPlanilha = () =>
    ler(async () => {
      const r = await lerGadoPorPlanilha(setLendo);
      if (!r) return;
      if ('erro' in r) return setErro(r.erro);
      const comPeso = r.opcoes.filter((o) => o.comPeso);
      if (!comPeso.length) return setErro('Não achei os pesos na planilha. O título da coluna deve ser "Peso" ou a data da pesagem.');
      if (comPeso.length > 1) setOpcoes(comPeso);
      else usarLista(comPeso[0]);
    });
  function usarLista(o: OpcaoPlanilha) {
    setOpcoes(null);
    if (o.data && o.data <= paraBanco(hojeBR())!) setData(doBanco(o.data));
    receber(o.animais, `Planilha lida (${o.rotulo})`);
  }
  const porPesagem = (n: number) =>
    ler(async () => {
      setLendo('Buscando a pesagem…');
      const p = await buscarPesagem(fazendaId, n);
      if (!p) return setErro(`Pesagem nº ${n} não encontrada nesta fazenda.`);
      if (!p.porBrinco.length) return setErro(`A pesagem nº ${n} foi feita em grupo, sem brinco. Lance só o total do lote.`);
      setData(doBanco(p.data));
      setPesagemId(p.id);
      receber(p.porBrinco, `Pesagem nº ${p.numero} de ${doBanco(p.data)}`);
    });

  async function gravar() {
    setErro(null);
    if (!dataValida(data) || !iso) return setErro('Informe a data da pesagem.');
    const invalido = (animais ?? []).find((a) => pesos[a.id]?.trim() && !((lerNumero(pesos[a.id]) ?? 0) > 0 && (lerNumero(pesos[a.id]) ?? 0) <= 2000));
    if (invalido) return setErro(`Peso inválido no animal ${nomeAnimal(invalido)}.`);
    if (!numeros.length) return setErro('Informe o peso de pelo menos um animal.');
    // V267: todos iguais à pesagem anterior: quase sempre é a coluna ou a aba errada
    const iguais = lancados.filter(([id, p]) => lerNumero(p) === (antes[id] ?? []).filter((x) => x.data < iso).pop()?.peso).length;
    if (lancados.length >= 3 && iguais > lancados.length / 2) {
      const ok = await perguntar('Pesos repetidos', `${formatarNumero(iguais)} de ${formatarNumero(lancados.length)} pesos são iguais aos da pesagem anterior. Confira se a aba ou a coluna é a certa.`, 'Gravar assim mesmo', 'Conferir');
      if (!ok) return;
    }
    setSalvando(true);
    try {
      const r = await consulta<any>(
        supabase.rpc('confinamento_pesar', {
          p: { lote: loteId, data: iso, inicial: qual === 'inicial', pesagem: pesagemId, animais: lancados.map(([id, p]) => ({ id, peso: lerNumero(p) })) },
        }),
      );
      aoGravar(
        `Pesagem de ${data} gravada: ${formatarNumero(r.pesados)} de ${formatarNumero(r.cabecas)} pesados, médio ${formatarNumero(Number(r.medio), 2)} kg.` +
          (r.pesados < r.cabecas ? ' Para completar os que faltam, lance de novo com a mesma data.' : ''),
      );
    } catch (e) {
      setErro(traduzirErro(e));
      setSalvando(false);
    }
  }

  const opcao = (v: 'foto' | 'pesagem' | 'excel', icone: keyof typeof Ionicons.glyphMap, titulo: string) => (
    <Pressable style={[estilos.opcao, abrir === v && estilos.opcaoAberta]} onPress={() => setAbrir(abrir === v ? null : v)} accessibilityRole="button" accessibilityState={{ expanded: abrir === v }}>
      <Ionicons name={icone} size={22} color={abrir === v ? '#FFFFFF' : cores.primaria} />
      <Text style={[estilos.opcaoTexto, abrir === v && { color: '#FFFFFF' }]}>{titulo}</Text>
    </Pressable>
  );

  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Pesagem animal por animal</Text>
      {inicialEm && (
        <Escolha
          rotulo="Qual pesagem"
          opcoes={[
            { valor: 'nova', rotulo: 'Nova pesagem' },
            { valor: 'inicial', rotulo: 'Corrigir a inicial' },
          ]}
          valor={[qual]}
          aoMudar={(v) => v[0] && v[0] !== qual && escolherQual(v[0] as 'inicial' | 'nova')}
        />
      )}
      {!inicialEm && <Text style={estilos.nota}>Esta é a primeira pesagem do lote (peso inicial).</Text>}
      <CampoData rotulo="Data da pesagem *" valor={data} aoMudar={setData} />
      <Text style={estilos.rotulo}>Buscar os pesos por</Text>
      <View style={estilos.opcoes}>
        {opcao('pesagem', 'scale-outline', 'Pesagem')}
        {opcao('excel', 'grid-outline', 'Excel')}
        {opcao('foto', 'camera-outline', 'Foto')}
      </View>
      {abrir === 'pesagem' && <EscolherPesagem fazendaId={fazendaId} aoEscolher={porPesagem} carregando={!!lendo} />}
      {abrir === 'excel' && (
        <View style={{ gap: 8 }}>
          <Text style={estilos.nota}>Planilha .xlsx ou .csv com as colunas Brinco e Peso. O título do peso pode ser a data da pesagem (ex.: 30/10/2026). Havendo mais de uma aba ou coluna de peso, o sistema pergunta qual usar.</Text>
          <Botao titulo="Escolher a planilha" onPress={porPlanilha} />
        </View>
      )}
      {abrir === 'foto' && (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Botao titulo="Tirar foto" onPress={() => porFoto('camera')} />
          </View>
          <View style={{ flex: 1 }}>
            <Botao titulo="Galeria" tipo="secundario" onPress={() => porFoto('galeria')} />
          </View>
          <View style={{ flex: 1 }}>
            <Botao titulo="PDF" tipo="secundario" onPress={() => porFoto('pdf')} />
          </View>
        </View>
      )}
      {lendo && (
        <View style={[estilos.linha, { alignItems: 'center' }]}>
          <ActivityIndicator color={cores.primaria} />
          <Text style={[estilos.nota, { flex: 1 }]}>{lendo}</Text>
        </View>
      )}
      {opcoes && <EscolherDaPlanilha opcoes={opcoes} aoEscolher={usarLista} aoCancelar={() => setOpcoes(null)} />}
      {aviso && <Aviso tipo="info" texto={aviso} />}

      <Text style={estilos.rotulo}>Ou digite um a um</Text>
      {!animais ? (
        <ActivityIndicator color={cores.primaria} />
      ) : (
        <View>
          <View style={[estilos.grade, { borderBottomWidth: 2 }]}>
            <Text style={[estilos.brinco, estilos.cab]}>Brinco</Text>
            <Text style={[estilos.anterior, estilos.cab]}>Anterior</Text>
            <Text style={[estilos.peso, estilos.cab]}>Peso kg</Text>
            <Text style={[estilos.gmd, estilos.cab]}>GMD</Text>
          </View>
          {animais.map((a, i) => {
            const ult = iso ? (antes[a.id] ?? []).filter((p) => p.data < iso).pop() ?? null : null;
            return (
              <React.Fragment key={a.id}>
                {(i === 0 || animais[i - 1].sexo !== a.sexo) && <Text style={estilos.grupo}>{a.sexo === 'M' ? 'Machos' : a.sexo === 'F' ? 'Fêmeas' : 'Sem sexo'} · {formatarNumero(animais.filter((x) => x.sexo === a.sexo).length)}</Text>}
                <LinhaPesar animal={a} valor={pesos[a.id] ?? ''} ultPeso={ult?.peso ?? null} ultData={ult?.data ?? null} iso={iso} mudar={mudar} />
              </React.Fragment>
            );
          })}
        </View>
      )}
      <View style={estilos.total}>
        <Text style={estilos.totalTexto}>
          {formatarNumero(numeros.length)} de {formatarNumero(animais?.length ?? 0)} com peso
        </Text>
        {numeros.length > 0 && (
          <Text style={estilos.nota}>
            Total {formatarNumero(soma, 1)} kg · médio {formatarNumero(soma / numeros.length, 2)} kg
          </Text>
        )}
      </View>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo="Gravar a pesagem" onPress={gravar} carregando={salvando} />
      <Botao titulo="Fechar sem gravar" tipo="secundario" onPress={aoFechar} />
    </View>
  );
}

const LinhaPesar = memo(function LinhaPesar({ animal: a, valor, ultPeso, ultData, iso, mudar }: { animal: Animal; valor: string; ultPeso: number | null; ultData: string | null; iso: string | null; mudar: (id: string, v: string) => void }) {
  const n = lerNumero(valor);
  const g = n != null && n > 0 && ultPeso != null && ultData && iso ? gmd(ultPeso, ultData, n, iso) : null;
  return (
    <View style={estilos.grade}>
      <Text style={[estilos.brinco, estilos.brincoTexto]}>{nomeAnimal(a)}</Text>
      <Text style={[estilos.anterior, estilos.nota]}>{ultPeso != null ? formatarNumero(ultPeso, 1) : '–'}</Text>
      <TextInput style={[estilos.entrada, estilos.peso]} value={valor} onChangeText={(t) => mudar(a.id, t)} keyboardType="decimal-pad" placeholder="kg" accessibilityLabel={`Peso do animal ${nomeAnimal(a)}`} />
      <Text style={[estilos.gmd, estilos.gmdTexto, g != null && g < 0 && { color: cores.erro }]}>{g != null ? formatarNumero(g, 3) : ''}</Text>
    </View>
  );
});

const estilos = StyleSheet.create({
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  rotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  linha: { flexDirection: 'row', gap: 10 },
  opcoes: { flexDirection: 'row', gap: 8 },
  opcao: { flex: 1, minHeight: 58, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.primaria, backgroundColor: cores.cartao, alignItems: 'center', justifyContent: 'center', gap: 2, padding: 6 },
  opcaoAberta: { backgroundColor: cores.primaria },
  opcaoTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  grade: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: cores.borda },
  grupo: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.cafe, paddingTop: 10, paddingBottom: 4 },
  cab: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  brinco: { flex: 1, minWidth: 60 },
  brincoTexto: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  anterior: { width: 64, textAlign: 'right' },
  peso: { width: 88 },
  gmd: { width: 56, textAlign: 'right' },
  gmdTexto: { fontSize: tam.pequeno, fontWeight: '700', color: cores.primaria },
  entrada: { minHeight: 44, borderWidth: 1, borderColor: cores.borda, borderRadius: tam.raio, backgroundColor: cores.cartao, paddingHorizontal: 8, fontSize: tam.texto, color: cores.texto },
  total: { backgroundColor: cores.sucessoFundo, borderRadius: tam.raio, padding: 10, gap: 2 },
  totalTexto: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
});
