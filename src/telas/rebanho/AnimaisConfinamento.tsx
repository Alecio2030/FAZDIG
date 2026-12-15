import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import { traduzirErro } from '../../lib/supabase';
import { arquivoEmBase64, deBase64 } from '../../lib/conciliacao';
import { escolherImagem } from '../../lib/fotos';
import { NO_NAVEGADOR, baixarArquivo } from '../../lib/web';
import { doBanco } from '../../lib/datas';
import { formatarNumero, lerNumero } from '../../lib/formatos';
import { mesesEntre } from '../../lib/rebanho';
import { COLUNAS_PLANILHA, MODELO_PLANILHA, lerPlanilhaGado, type Sexo } from '../../lib/planilhaGado';
import { acharBrincos, conferirLinhas, contar, juntarLinhas, lerFotoGado, linhaConf, type Conferida, type LinhaConf, type NoRebanho, type Padrao } from '../../lib/confinamento';
import { EscolherPesagem, buscarPesagem } from './PesosLote';
import { cores, tam } from '../../tema';

/** Máximo de animais por vez (os demais entram depois, no mesmo lote). */
const MAXIMO = 500;

export type PesagemLida = { id: string; numero: number; data: string; sexo: string | null; raca_id: string | null; ferro_id: string | null; nascimento_ref: string | null; origem_pessoa_id: string | null };
export type ResumoLista = { conferidas: Conferida[]; erros: number; novos: number; conferindo: boolean };

type Props = {
  fazendaId: string;
  /** lote já aberto (null = lote novo) */
  loteId: string | null;
  linhas: LinhaConf[];
  aoMudar: React.Dispatch<React.SetStateAction<LinhaConf[]>>;
  /** sexo e idade do lote, usados nas linhas em branco */
  padrao: Padrao;
  /** animais sem brinco que já estão no lote */
  semBrinco: { M: number; F: number };
  baseIso: string;
  /** data escrita na foto ou da pesagem */
  aoAcharData?: (iso: string) => void;
  aoPuxarPesagem?: (p: PesagemLida) => void;
  aoConferir?: (r: ResumoLista) => void;
  versao?: number;
};

/** V265 · Animais do lote de confinamento por foto, pesagem, Excel ou digitados: tudo cai na mesma lista para conferir. */
export default function AnimaisConfinamento({ fazendaId, loteId, linhas, aoMudar, padrao, semBrinco, baseIso, aoAcharData, aoPuxarPesagem, aoConferir, versao = 0 }: Props) {
  const [abrir, setAbrir] = useState<'foto' | 'pesagem' | 'excel' | 'digitar' | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [qtd, setQtd] = useState('');
  const [achados, setAchados] = useState<Record<string, NoRebanho>>({});
  const [procurados, setProcurados] = useState('');
  const atual = useRef(linhas); // a foto demora a ler: junta com a lista como ela estiver na volta
  atual.current = linhas;

  // Procura no rebanho os brincos da lista (espera parar de digitar).
  const chave = useMemo(() => [fazendaId, versao, ...new Set(linhas.map((l) => l.brinco).filter(Boolean))].join('|'), [linhas, fazendaId, versao]);
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(() => {
      acharBrincos(fazendaId, linhas.map((l) => l.brinco))
        .then((r) => {
          if (!vivo) return;
          setAchados(r);
          setProcurados(chave);
        })
        .catch((e) => vivo && setErro(traduzirErro(e)));
    }, 500);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  const conferidas = useMemo(
    () => conferirLinhas(linhas, achados, loteId, semBrinco, padrao, baseIso),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, achados, loteId, semBrinco.M, semBrinco.F, padrao.sexo, padrao.nascIso, baseIso],
  );
  const conferindo = procurados !== chave;
  const erros = contar(conferidas, 'erro');
  const novos = contar(conferidas, 'novo');
  useEffect(() => {
    aoConferir?.({ conferidas, erros, novos, conferindo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conferidas, conferindo]);

  function receber(lidos: LinhaConf[], de: string, extra?: string) {
    const r = juntarLinhas(atual.current, lidos);
    if (r.linhas.length > MAXIMO) return setErro(`Até ${MAXIMO} animais por vez: a lista ficaria com ${formatarNumero(r.linhas.length)}. Grave estes e inclua os demais depois, no mesmo lote.`);
    aoMudar(r.linhas);
    setAbrir(null);
    setAviso(
      `${de}: ${formatarNumero(r.novas)} ${r.novas === 1 ? 'animal' : 'animais'} na lista${r.completadas ? `, ${formatarNumero(r.completadas)} que já ${r.completadas === 1 ? 'estava' : 'estavam'} nela ${r.completadas === 1 ? 'foi completado' : 'foram completados'}` : ''}. Confira abaixo.${extra ? ` ${extra}` : ''}`,
    );
  }

  async function porFoto(modo: 'camera' | 'galeria' | 'pdf') {
    setErro(null);
    setAviso(null);
    try {
      let base64: string;
      let formato: string;
      if (modo === 'pdf') {
        const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
        if (r.canceled || !r.assets?.[0]) return;
        base64 = await arquivoEmBase64(r.assets[0].uri);
        formato = 'application/pdf';
      } else {
        const r = await escolherImagem(modo === 'camera', { quality: 0.8, ladoWeb: 2400 });
        if ('negado' in r) return setErro('Sem permissão para a câmera/fotos. Libere nos Ajustes do celular.');
        if (!r.foto) return;
        base64 = r.foto.base64;
        formato = r.foto.mimeType;
      }
      setLendo('Lendo a foto… (pode levar até 1 minuto numa lista grande)');
      const r = await lerFotoGado(base64, formato);
      if ('erro' in r) return setErro(r.erro);
      if (r.data && r.data <= baseIso) aoAcharData?.(r.data);
      receber(r.animais.map(linhaConf), 'Foto lida', r.avisos.length ? `Em dúvida: ${r.avisos.join('; ')}.` : undefined);
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setLendo(null);
    }
  }

  async function porPlanilha() {
    setErro(null);
    setAviso(null);
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets?.[0]) return;
      setLendo('Lendo a planilha…');
      const lida = lerPlanilhaGado(r.assets[0].name ?? '', deBase64(await arquivoEmBase64(r.assets[0].uri)));
      if ('erro' in lida) return setErro(lida.erro);
      receber(lida.animais.map(linhaConf), 'Planilha lida');
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setLendo(null);
    }
  }

  async function porPesagem(numero: number) {
    setErro(null);
    setAviso(null);
    setLendo('Buscando a pesagem…');
    try {
      const p = await buscarPesagem(fazendaId, numero);
      if (!p) return setErro(`Pesagem nº ${numero} não encontrada nesta fazenda.`);
      if (!p.porCabeca.length) return setErro(`A pesagem nº ${numero} não tem animais.`);
      const sx = (p.sexo?.trim() || null) as Sexo | null;
      const meses = p.nascimento_ref ? Math.max(0, mesesEntre(p.nascimento_ref, baseIso)) : null;
      aoPuxarPesagem?.(p);
      aoAcharData?.(p.data);
      const semB = p.porCabeca.filter((x: any) => !x.brinco).length;
      receber(
        p.porCabeca.map((x: any) => linhaConf({ brinco: x.brinco, peso: x.peso || null, sexo: sx, meses: p.nascimento_aproximado ? meses : null, nasc: p.nascimento_aproximado ? null : p.nascimento_ref })),
        `Pesagem nº ${p.numero} de ${doBanco(p.data)}`,
        semB ? `${formatarNumero(semB)} sem brinco na pesagem${p.porCabeca.length > semB ? '' : ' (pesada em grupo: o peso é o médio)'}.` : undefined,
      );
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setLendo(null);
    }
  }

  function emBranco(sexo: Sexo | null) {
    const n = Math.max(1, Number(qtd) || 1);
    if (linhas.length + n > MAXIMO) return setErro(`Até ${MAXIMO} animais por vez.`);
    setErro(null);
    aoMudar((ant) => [...ant, ...Array.from({ length: n }, () => linhaConf({ sexo }))]);
    setQtd('');
  }

  const mudar = useCallback((ch: string, m: Partial<LinhaConf>) => aoMudar((ant) => ant.map((l) => (l.chave === ch ? { ...l, ...m } : l))), [aoMudar]);
  const tirar = useCallback((ch: string) => aoMudar((ant) => ant.filter((l) => l.chave !== ch)), [aoMudar]);

  const pesos = linhas.map((l) => lerNumero(l.peso)).filter((p): p is number => p != null && p > 0);
  const soma = pesos.reduce((s, p) => s + p, 0);
  // sexo de cada animal: o da linha, o do rebanho (brinco já cadastrado) ou o do lote
  const sexos = linhas.map((l) => l.sexo ?? achados[l.brinco]?.sexo ?? padrao.sexo);
  const machos = sexos.filter((s) => s === 'M').length;
  const femeas = sexos.filter((s) => s === 'F').length;

  const opcao = (v: NonNullable<typeof abrir>, icone: keyof typeof Ionicons.glyphMap, titulo: string) => (
    <Pressable key={v} style={[estilos.opcao, abrir === v && estilos.opcaoAberta]} onPress={() => setAbrir(abrir === v ? null : v)} accessibilityRole="button" accessibilityState={{ expanded: abrir === v }}>
      <Ionicons name={icone} size={24} color={abrir === v ? '#FFFFFF' : cores.primaria} />
      <Text style={[estilos.opcaoTexto, abrir === v && { color: '#FFFFFF' }]}>{titulo}</Text>
    </Pressable>
  );

  return (
    <View style={{ gap: 10 }}>
      <Text style={estilos.rotulo}>Buscar brinco, sexo, idade e peso por</Text>
      <View style={estilos.opcoes}>
        {opcao('foto', 'camera-outline', 'Foto')}
        {opcao('pesagem', 'scale-outline', 'Pesagem')}
        {opcao('excel', 'grid-outline', 'Excel')}
        {opcao('digitar', 'create-outline', 'Digitar')}
      </View>

      {abrir === 'foto' && (
        <View style={estilos.caixa}>
          <Text style={estilos.nota}>Fotografe a relação escrita (romaneio, caderno, ficha) ou o brinco com o visor da balança. Pode tirar várias: cada foto soma na lista. O sistema só lê o que está escrito; não calcula peso nem idade pela imagem do animal.</Text>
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
        </View>
      )}
      {abrir === 'pesagem' && <EscolherPesagem fazendaId={fazendaId} aoEscolher={porPesagem} carregando={!!lendo} versao={versao} />}
      {abrir === 'excel' && (
        <View style={estilos.caixa}>
          <Text style={estilos.nota}>Planilha .xlsx ou .csv com os nomes das colunas na primeira linha: {COLUNAS_PLANILHA}. A ordem das colunas não importa.</Text>
          <Botao titulo="Escolher a planilha" onPress={porPlanilha} />
          {NO_NAVEGADOR && (
            <Text style={estilos.link} onPress={() => baixarArquivo('modelo-animais-do-lote.csv', MODELO_PLANILHA, 'text/csv')}>
              Baixar a planilha modelo
            </Text>
          )}
        </View>
      )}
      {abrir === 'digitar' && (
        <View style={estilos.caixa}>
          <Campo rotulo="Quantos animais" value={qtd} onChangeText={(t) => setQtd(t.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" placeholder="1" ajuda="Abre uma linha para cada um. O brinco e o peso podem ficar em branco." />
          <View style={estilos.linha}>
            {padrao.sexo !== 'F' && (
              <View style={{ flex: 1 }}>
                <Botao titulo="+ Machos" tipo="secundario" onPress={() => emBranco('M')} />
              </View>
            )}
            {padrao.sexo !== 'M' && (
              <View style={{ flex: 1 }}>
                <Botao titulo="+ Fêmeas" tipo="secundario" onPress={() => emBranco('F')} />
              </View>
            )}
          </View>
        </View>
      )}

      {lendo && (
        <View style={[estilos.linha, { alignItems: 'center' }]}>
          <ActivityIndicator color={cores.primaria} />
          <Text style={[estilos.nota, { flex: 1 }]}>{lendo}</Text>
        </View>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="info" texto={aviso} />}

      {linhas.length > 0 && (
        <View style={{ gap: 6 }}>
          <View style={[estilos.linhaGrade, estilos.cabecalho]}>
            <Text style={[estilos.ord, estilos.cab]}>Ord.</Text>
            <Text style={[estilos.brinco, estilos.cab]}>Brinco</Text>
            <Text style={[estilos.sexo, estilos.cab]}>Sexo</Text>
            <Text style={[estilos.idade, estilos.cab]}>Meses</Text>
            <Text style={[estilos.peso, estilos.cab]}>Peso kg</Text>
            <View style={{ width: 24 }} />
          </View>
          {linhas.map((l, i) => (
            <Linha
              key={l.chave}
              ord={i + 1}
              linha={l}
              destino={conferidas[i]?.destino}
              texto={conferidas[i]?.texto}
              sexoVisto={achados[l.brinco]?.sexo ?? padrao.sexo}
              mesesVisto={l.nasc ? Math.max(0, mesesEntre(l.nasc, baseIso)) : null}
              mudar={mudar}
              tirar={tirar}
            />
          ))}
          <View style={estilos.total}>
            <Text style={estilos.totalTexto}>
              {formatarNumero(linhas.length)} {linhas.length === 1 ? 'animal' : 'animais'}
              {machos ? ` · ${formatarNumero(machos)} ${machos === 1 ? 'macho' : 'machos'}` : ''}
              {femeas ? ` · ${formatarNumero(femeas)} ${femeas === 1 ? 'fêmea' : 'fêmeas'}` : ''}
            </Text>
            {pesos.length > 0 && (
              <Text style={estilos.nota}>
                {formatarNumero(pesos.length)} com peso · total {formatarNumero(soma, 1)} kg · médio {formatarNumero(soma / pesos.length, 2)} kg
              </Text>
            )}
            <Text style={estilos.nota}>
              {conferindo
                ? 'Procurando os brincos no rebanho…'
                : [
                    [novos, 'novo', 'novos'],
                    [contar(conferidas, 'vem'), 'vem de outro lote', 'vêm de outros lotes'],
                    [contar(conferidas, 'ja'), 'já está no lote', 'já estão no lote'],
                    [contar(conferidas, 'identifica'), 'recebe os dados (estava sem brinco)', 'recebem os dados (estavam sem brinco)'],
                  ]
                    .filter(([n]) => n)
                    .map(([n, um, varios]) => `${formatarNumero(n as number)} ${n === 1 ? um : varios}`)
                    .join(' · ')}
            </Text>
            {erros > 0 && !conferindo && (
              <Text style={[estilos.nota, { color: cores.erro, fontWeight: '700' }]}>
                {formatarNumero(erros)} {erros === 1 ? 'linha' : 'linhas'} para corrigir (em vermelho)
              </Text>
            )}
          </View>
          <Text style={estilos.link} onPress={() => { aoMudar([]); setAviso(null); }}>
            Limpar a lista
          </Text>
        </View>
      )}
    </View>
  );
}

const Linha = memo(function Linha({
  ord,
  linha: l,
  destino,
  texto,
  sexoVisto,
  mesesVisto,
  mudar,
  tirar,
}: {
  ord: number;
  linha: LinhaConf;
  destino?: Conferida['destino'];
  texto?: string;
  sexoVisto: Sexo | null;
  mesesVisto: number | null;
  mudar: (ch: string, m: Partial<LinhaConf>) => void;
  tirar: (ch: string) => void;
}) {
  const sx = l.sexo ?? sexoVisto;
  return (
    <View style={{ gap: 2 }}>
      <View style={estilos.linhaGrade}>
        <Text style={[estilos.ord, estilos.ordTexto]}>{ord}</Text>
        <TextInput
          style={[estilos.entrada, estilos.brinco, destino === 'erro' && { borderColor: cores.erro }]}
          value={l.brinco}
          onChangeText={(t) => mudar(l.chave, { brinco: t.toUpperCase().trimStart() })}
          onBlur={() => l.brinco !== l.brinco.trim() && mudar(l.chave, { brinco: l.brinco.trim() })}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="Brinco"
          accessibilityLabel={`Brinco da linha ${ord}`}
        />
        <Pressable
          style={[estilos.entrada, estilos.sexo, { justifyContent: 'center' }]}
          onPress={() => mudar(l.chave, { sexo: sx === 'M' ? 'F' : 'M' })}
          accessibilityRole="button"
          accessibilityLabel={`Sexo da linha ${ord}: ${sx === 'M' ? 'macho' : sx === 'F' ? 'fêmea' : 'não informado'}. Toque para trocar`}
        >
          <Text style={[estilos.sexoTexto, !l.sexo && { color: cores.textoSuave }]}>{sx ?? '?'}</Text>
        </Pressable>
        <TextInput
          style={[estilos.entrada, estilos.idade]}
          value={l.meses || (mesesVisto != null ? String(mesesVisto) : '')}
          onChangeText={(t) => mudar(l.chave, { meses: t.replace(/\D/g, '').slice(0, 3), nasc: null })}
          keyboardType="number-pad"
          placeholder="–"
          accessibilityLabel={`Idade em meses da linha ${ord}`}
        />
        <TextInput
          style={[estilos.entrada, estilos.peso]}
          value={l.peso}
          onChangeText={(t) => mudar(l.chave, { peso: t.replace(/[^\d,.]/g, '') })}
          keyboardType="decimal-pad"
          placeholder="kg"
          accessibilityLabel={`Peso da linha ${ord}`}
        />
        <Pressable onPress={() => tirar(l.chave)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Tirar a linha ${ord}`}>
          <Ionicons name="close-circle" size={24} color={cores.textoSuave} />
        </Pressable>
      </View>
      {texto && destino !== 'novo' ? <Text style={[estilos.dica, { color: destino === 'erro' ? cores.erro : destino === 'vem' ? cores.cafe : cores.primaria }]}>{texto}</Text> : null}
    </View>
  );
});

const estilos = StyleSheet.create({
  rotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  opcoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  opcao: { flexGrow: 1, flexBasis: 76, minHeight: 62, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.primaria, backgroundColor: cores.cartao, alignItems: 'center', justifyContent: 'center', gap: 2, padding: 6 },
  opcaoAberta: { backgroundColor: cores.primaria },
  opcaoTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria },
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  linha: { flexDirection: 'row', gap: 10 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600', paddingVertical: 4 },
  linhaGrade: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  cabecalho: { paddingBottom: 2, borderBottomWidth: 1, borderBottomColor: cores.borda },
  cab: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  ord: { width: 30 },
  ordTexto: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  brinco: { flex: 1, minWidth: 60 },
  sexo: { width: 44 },
  sexoTexto: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura, textAlign: 'center' },
  idade: { width: 54 },
  peso: { width: 76 },
  entrada: { minHeight: 44, borderWidth: 1, borderColor: cores.borda, borderRadius: tam.raio, backgroundColor: cores.cartao, paddingHorizontal: 6, fontSize: tam.pequeno + 1, color: cores.texto },
  dica: { fontSize: tam.pequeno, marginLeft: 36 },
  total: { backgroundColor: cores.sucessoFundo, borderRadius: tam.raio, padding: 10, gap: 2 },
  totalTexto: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
});
