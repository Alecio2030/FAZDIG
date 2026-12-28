import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Campo from '../../componentes/Campo';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Secao from '../../componentes/Secao';
import PassoAPasso from '../../componentes/PassoAPasso';
import { OPERACOES_DO_CAMPO, acharNoCampo, type OperacaoCampo } from '../../lib/assistente';
import { lancar, type FotoLocal, type PacoteCampo } from '../../lib/campo';
import {
  CHAVE_TIPO, NOME_TIPO, corrigir, dividir, entenderFala, linhasDaFicha, montarRegistro, novaFicha, pedeAjuda, perguntaDividir, precisaFoto, proximaPergunta, responder,
  type Ficha, type TipoGuia,
} from '../../lib/guiaCampo';
import { calar, ler, ouvir, temLeitura, temMicrofone } from '../../lib/microfone';
import { FotosCampo, type InicialSanidade } from './CampoAnimais';
import { cores, tam } from '../../tema';

/** O que ainda falta terminar, por fazenda: sair da tela e voltar não perde o que foi falado. */
const guardadas: Record<string, { fichas: Ficha[]; fotos: Record<string, FotoLocal[]> }> = {};
export const quantasFalta = (fid: string | null) => (fid ? guardadas[fid]?.fichas.length ?? 0 : 0);

const GUIADAS: Record<string, TipoGuia> = { contagem: 'contagem', vistoria: 'vistoria', sanidade: 'sanidade', nascimento: 'nascimento', morte: 'morte', transferencia: 'transferencia', chuva: 'chuva', cio: 'cio', sumido: 'sumido' };
const CHAVE_LER = 'campo_guia_ler';

type Props = {
  pacote: PacoteCampo;
  pode: (chave: string) => boolean;
  abrir: (pagina: string, inicial?: InicialSanidade) => void;
  aoLancar: (texto: string, enviado: boolean) => void;
  aoErro: (m: string | null) => void;
};

/**
 * V305 – "O que você quer lançar?" no App de Campo (pedido do dono, dez/2026).
 * Quem sabe, conta o que viu ou fez, tudo de uma vez; quem não sabe, pergunta como faz ou toca na operação.
 * O sistema pergunta uma coisa de cada vez, por voz ou por toque, mostra tudo para conferir e só então lança.
 */
export default function GuiaCampo({ pacote, pode, abrir, aoLancar, aoErro }: Props) {
  const fid = pacote.fazenda.id;
  const [fichas, setFichasEstado] = useState<Ficha[]>(guardadas[fid]?.fichas ?? []);
  const [fotos, setFotosEstado] = useState<Record<string, FotoLocal[]>>(guardadas[fid]?.fotos ?? {});
  const [texto, setTexto] = useState('');
  const [ajuda, setAjuda] = useState<OperacaoCampo[] | null>(null);
  const [recado, setRecado] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const [mais, setMais] = useState(false); // contar mais uma coisa, com outras já prontas
  const [lendo, setLendo] = useState(false);
  const [salvando, setSalvando] = useState(false);

  function guardar(f: Ficha[], ft = fotos) {
    guardadas[fid] = { fichas: f, fotos: ft };
    setFichasEstado(f);
    setFotosEstado(ft);
  }
  useEffect(() => {
    AsyncStorage.getItem(CHAVE_LER).then((v) => setLendo(v === 'sim')).catch(() => undefined);
    return calar;
  }, []);

  const pendente = fichas.find((f) => proximaPergunta(f, pacote) || perguntaDividir(f)) ?? null;
  const pergunta = useMemo(() => (pendente ? perguntaDividir(pendente) ?? proximaPergunta(pendente, pacote) : null), [pendente, pacote]);
  const comecando = !fichas.length || mais;
  const chavePergunta = pendente && pergunta ? `${pendente.chave}.${pergunta.campo}.${pergunta.texto}` : '';
  useEffect(() => {
    if (lendo && pergunta && !comecando) ler([pergunta.texto, pergunta.opcoes.length && pergunta.opcoes.length <= 4 ? pergunta.opcoes.map((o) => o.rotulo).join(', ') : ''].join(' '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chavePergunta, lendo, comecando]);

  function entender(frase: string) {
    const t = frase.trim();
    aoErro(null);
    setRecado(null);
    setAjuda(null);
    if (t.length < 3) return setRecado('Fale ou escreva o que aconteceu.');
    if (!pedeAjuda(t)) {
      const l = entenderFala(t, pacote);
      const boas = l.filter((f) => pode(CHAVE_TIPO(f.tipo)));
      const sem = [...new Set(l.filter((f) => !boas.includes(f)).map((f) => NOME_TIPO[f.tipo]))];
      if (sem.length) setRecado(`${sem.join(', ')}: não está liberado para você. Fale com o gerente.`);
      if (boas.length) {
        guardar([...fichas, ...boas]);
        setTexto('');
        setMais(false);
        return;
      }
      if (sem.length) return;
    }
    // não contou um fato: quer saber como faz (ou falou de algo que não é do campo)
    const r = acharNoCampo(t, pode);
    const ops = r.ops.length ? r.ops : /\b(?:gados?|bois?|vacas?|cabe[cç]as?)\b/i.test(t) && !r.semAcesso && pode('contagem') ? OPERACOES_DO_CAMPO.filter((o) => o.chave === 'contagem') : [];
    if (ops.length) return setAjuda(ops);
    if (r.semAcesso) return setRecado(`${r.semAcesso.titulo}: não está liberado para você. Fale com o gerente.`);
    if (r.noSistema) return setRecado(`${r.noSistema.titulo}: não é lançado no App de Campo. Avise o gerente ou o escritório.`);
    setRecado('Não entendi. Fale de outro jeito, por exemplo: "contei 30 bois na manga tal", "morreu um boi", "a cerca quebrou". Ou toque na operação abaixo.');
  }
  function comecar(o: OperacaoCampo) {
    setAjuda(null);
    setRecado(null);
    aoErro(null);
    const tipo = GUIADAS[o.chave];
    if (!tipo) return abrir(o.pagina);
    guardar([...fichas, novaFicha(tipo)]);
    setMais(false);
    setTexto('');
  }
  const trocar = (nova: Ficha) => guardar(fichas.map((f) => (f.chave === nova.chave ? nova : f)));
  function tirar(chave: string) {
    const ft = { ...fotos };
    delete ft[chave];
    guardar(fichas.filter((f) => f.chave !== chave), ft);
    setMais(false);
  }

  async function lancarTudo() {
    aoErro(null);
    const prontas = fichas.filter((f) => !comRemedio(f));
    // confere todas antes de lançar a primeira
    const regs = [];
    for (const f of prontas) {
      const r = montarRegistro(f, pacote);
      if ('erro' in r) {
        aoErro(`${NOME_TIPO[f.tipo]}: ${r.erro}`);
        return trocar(corrigir(f, r.campo));
      }
      if (precisaFoto(f) && !fotos[f.chave]?.length) return aoErro('Tire ao menos uma foto do animal morto: é o comprovante da morte.');
      regs.push({ f, registro: r.registro });
    }
    setSalvando(true);
    let restam = fichas;
    let enviados = true;
    const feitos: string[] = [];
    try {
      for (const { f, registro } of regs) {
        const r = await lancar(registro, fotos[f.chave] ?? []);
        enviados = enviados && r.enviado;
        restam = restam.filter((x) => x.chave !== f.chave);
        guardar(restam);
        const lt = f.tipo === 'contagem' ? pacote.lotes.find((l) => l.id === f.v.lote) : null;
        const n = Number(registro.dados.contadas);
        feitos.push(registro.resumo + (lt ? (n === lt.cabecas ? ' (confere com o sistema)' : ` (o sistema tem ${lt.cabecas})`) : ''));
      }
    } catch (e: any) {
      setSalvando(false);
      return aoErro(`Não consegui guardar: ${String(e?.message ?? e)}. O que falta continua aqui.`);
    }
    setSalvando(false);
    aoLancar(`${feitos.length === 1 ? 'Lançado' : `${feitos.length} lançamentos`}: ${feitos.join('; ')}.`, enviados);
  }

  // ---------------------------------------------------------------- começo: contar ou perguntar
  if (comecando) {
    const lista = OPERACOES_DO_CAMPO.filter((o) => pode(o.chave));
    const grade = todas ? lista : lista.filter((o) => GUIADAS[o.chave]);
    return (
      <>
        <Falar key={mais ? 'mais' : 'inicio'} rotulo="Conte o que você viu ou fez" valor={texto} aoMudar={setTexto} aoTerminar={entender} grande
          exemplo={'Ex.: "contei 30 bois na manga 4, falta sal no cocho, a água está boa, tem uma vaca mancando". Não sabe? Pergunte: "como eu lanço um nascimento?"'} />
        <Botao titulo="Continuar" onPress={() => entender(texto)} desabilitado={!texto.trim()} />
        {recado && <Aviso tipo="info" texto={recado} />}
        {ajuda?.map((o) => (
          <View key={o.id} style={estilos.cartao}>
            <Text style={estilos.titulo}>{o.titulo}</Text>
            {GUIADAS[o.chave] ? <Text style={estilos.nota}>Eu vou perguntando e você responde, falando ou tocando.</Text> : <PassoAPasso passos={o.passos} cuidado={o.cuidado} />}
            <Botao titulo={GUIADAS[o.chave] ? 'Fazer agora' : 'Abrir'} onPress={() => comecar(o)} />
          </View>
        ))}
        {mais && <Text style={estilos.link} onPress={() => setMais(false)} accessibilityRole="button">Voltar para o que já contei</Text>}
        <Secao titulo={todas ? 'Todas as operações' : 'Ou toque no que quer lançar'} />
        <View style={estilos.grade}>
          {grade.map((o) => (
            <Pressable key={o.id} onPress={() => comecar(o)} accessibilityRole="button" style={({ pressed }) => [estilos.bloco, pressed && { opacity: 0.75 }]}>
              <Text style={estilos.blocoTexto}>{o.titulo}</Text>
            </Pressable>
          ))}
        </View>
        <Botao titulo={todas ? 'Ver menos' : 'Ver todas as operações'} tipo="secundario" onPress={() => setTodas(!todas)} />
        <LerEmVoz ligado={lendo} aoMudar={mudarLeitura} />
      </>
    );
  }

  function mudarLeitura() {
    const v = !lendo;
    setLendo(v);
    if (v) ler('Vou ler as perguntas para você.');
    else calar();
    AsyncStorage.setItem(CHAVE_LER, v ? 'sim' : 'nao').catch(() => undefined);
  }

  // ---------------------------------------------------------------- uma pergunta de cada vez
  if (pendente && pergunta) {
    const i = fichas.indexOf(pendente);
    return (
      <>
        <View style={estilos.linhaTopo}>
          <Text style={estilos.passo}>{NOME_TIPO[pendente.tipo]}{fichas.length > 1 ? ` · ${i + 1} de ${fichas.length}` : ''}</Text>
          <Text style={estilos.link} onPress={() => tirar(pendente.chave)} accessibilityRole="button">Tirar este</Text>
        </View>
        {!!pendente.dito && <Text style={estilos.nota}>Você disse: “{pendente.dito}”</Text>}
        {recado && <Aviso tipo="info" texto={recado} />}
        <Perguntar key={chavePergunta} pergunta={pergunta} lendo={lendo} aoResponder={(resp) => {
          aoErro(null);
          setRecado(null);
          const r = pergunta.campo === 'dividir' ? dividir(pendente, resp.valor ?? resp.texto ?? '') : responder(pendente, pergunta, resp, pacote);
          if ('erro' in r) return r.erro;
          trocar(r.ficha);
          return null;
        }} />
        <LerEmVoz ligado={lendo} aoMudar={mudarLeitura} />
      </>
    );
  }

  // ---------------------------------------------------------------- conferir tudo
  const paraLancar = fichas.filter((f) => !comRemedio(f)).length;
  return (
    <>
      <Text style={estilos.pergunta}>Confira antes de lançar</Text>
      {recado && <Aviso tipo="info" texto={recado} />}
      {fichas.map((f) => (
        <View key={f.chave} style={estilos.cartao}>
          <View style={estilos.linhaTopo}>
            <Text style={estilos.titulo}>{comRemedio(f) ? 'Remédio ou vacina' : NOME_TIPO[f.tipo]}</Text>
            <Text style={estilos.link} onPress={() => tirar(f.chave)} accessibilityRole="button">Tirar</Text>
          </View>
          {linhasDaFicha(f, pacote).map((l, k) => (
            <Pressable key={k} onPress={() => trocar(corrigir(f, l.campo))} accessibilityRole="button" accessibilityLabel={`Mudar ${l.rotulo}: ${l.valor}`} style={estilos.par}>
              <Text style={estilos.parRotulo}>{l.rotulo}</Text>
              <Text style={[estilos.parValor, l.valor.startsWith('Ruim') && { color: cores.erro }]}>{l.valor}</Text>
              <Ionicons name="pencil" size={16} color={cores.primaria} />
            </Pressable>
          ))}
          {comRemedio(f) ? (
            <>
              <Text style={estilos.nota}>Falta escolher o remédio e conferir a dose.</Text>
              <Botao titulo="Escolher o remédio" onPress={() => {
                const lt = pacote.lotes.find((l) => l.id === f.v.lote);
                const inicial: InicialSanidade = { animalId: f.v.animal, loteId: f.v.lote, quantidade: f.v.qtd ?? (f.v.tipoMed && lt ? lt.cabecas : 1), diag: f.v.diag ?? '', tipo: f.v.tipoMed };
                tirar(f.chave);
                abrir('sanidade', inicial);
              }} />
            </>
          ) : (
            <FotosCampo fotos={fotos[f.chave] ?? []} aoMudar={(x) => guardar(fichas, { ...fotos, [f.chave]: x })} aoErro={(m) => aoErro(m)} rotulo={precisaFoto(f) ? 'Foto do animal *' : 'Foto (se quiser)'} />
          )}
        </View>
      ))}
      <Text style={estilos.nota}>Algo errado? Toque na linha para mudar.</Text>
      {paraLancar > 0 && <Botao titulo={paraLancar === 1 ? 'Está certo, lançar' : `Está certo, lançar os ${paraLancar}`} onPress={lancarTudo} carregando={salvando} />}
      <Botao titulo="Contar mais uma coisa" tipo="secundario" onPress={() => setMais(true)} />
    </>
  );
}
/** aplicou remédio ou vacina: o produto e a dose se escolhem na tela da Sanidade */
const comRemedio = (f: Ficha) => f.tipo === 'sanidade' && f.v.aplicou === 'sim';

function LerEmVoz({ ligado, aoMudar }: { ligado: boolean; aoMudar: () => void }) {
  if (!temLeitura) return null;
  return (
    <Text style={estilos.link} onPress={aoMudar} accessibilityRole="button">
      {ligado ? '🔊 Lendo as perguntas em voz alta · desligar' : '🔈 Ler as perguntas em voz alta para mim'}
    </Text>
  );
}

function Perguntar({ pergunta, aoResponder }: { pergunta: NonNullable<ReturnType<typeof proximaPergunta>>; lendo: boolean; aoResponder: (r: { valor?: string; texto?: string }) => string | null }) {
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const enviar = (r: { valor?: string; texto?: string }) => setErro(aoResponder(r));
  return (
    <View style={estilos.cartao}>
      <Text style={estilos.pergunta} accessibilityRole="header">{pergunta.texto}</Text>
      {!!pergunta.ajuda && <Text style={estilos.nota}>{pergunta.ajuda}</Text>}
      {pergunta.opcoes.length > 0 && (
        <View style={estilos.grade}>
          {pergunta.opcoes.map((o) => (
            <Pressable key={o.valor} onPress={() => enviar({ valor: o.valor })} accessibilityRole="button" style={({ pressed }) => [estilos.resposta, o.valor === '__nao' && { borderColor: cores.borda }, pressed && { opacity: 0.75 }]}>
              <Text style={[estilos.respostaTexto, o.valor === '__nao' && { color: cores.textoSuave }]}>{o.rotulo}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Falar rotulo={pergunta.opcoes.length ? 'Ou responda falando' : 'Fale ou digite'} valor={texto} aoMudar={(t) => { setTexto(t); setErro(null); }} aoTerminar={(t) => enviar({ texto: t })} numero={pergunta.aberto === 'numero'} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {!!texto.trim() && <Botao titulo="Responder" onPress={() => enviar({ texto })} />}
    </View>
  );
}

/** Campo com o botão do microfone. Onde o navegador não ouve, fica o microfone do teclado. */
function Falar({ rotulo, valor, aoMudar, aoTerminar, exemplo, grande, numero }: { rotulo: string; valor: string; aoMudar: (t: string) => void; aoTerminar: (t: string) => void; exemplo?: string; grande?: boolean; numero?: boolean }) {
  const [ouvindo, setOuvindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const parar = useRef<(() => void) | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      parar.current?.();
    };
  }, []);
  function tocar() {
    if (ouvindo) return parar.current?.();
    setErro(null);
    setOuvindo(true);
    const antes = grande && valor.trim() ? `${valor.trim()}. ` : '';
    parar.current = ouvir(
      (t, final) => {
        if (!vivo.current) return;
        aoMudar(antes + t);
        if (final && !grande) aoTerminar(t); // a resposta segue sozinha; no começo a pessoa lê e toca em Continuar
      },
      (e) => {
        if (!vivo.current) return;
        setOuvindo(false);
        if (e) setErro(e);
      },
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {temMicrofone && (
        <Pressable onPress={tocar} accessibilityRole="button" accessibilityLabel={ouvindo ? 'Parar de ouvir' : 'Falar'} style={({ pressed }) => [estilos.mic, grande && { minHeight: 76 }, ouvindo && { backgroundColor: cores.erro }, pressed && { opacity: 0.8 }]}>
          <Ionicons name={ouvindo ? 'stop' : 'mic'} size={grande ? 34 : 24} color="#FFFFFF" />
          <Text style={[estilos.micTexto, grande && { fontSize: tam.subtitulo }]}>{ouvindo ? 'Ouvindo… toque para parar' : grande && valor.trim() ? 'Falar mais' : 'Toque e fale'}</Text>
        </Pressable>
      )}
      <Campo rotulo={rotulo} value={valor} onChangeText={aoMudar} multiline={grande} keyboardType={numero && temMicrofone ? 'number-pad' : 'default'} onSubmitEditing={grande ? undefined : () => valor.trim() && aoTerminar(valor)}
        erro={erro} ajuda={exemplo ?? (temMicrofone ? undefined : 'Para falar, toque no microfone do teclado.')} style={grande ? { minHeight: 96, paddingTop: 12, paddingBottom: 12, fontSize: tam.subtitulo, textAlignVertical: 'top' } : { fontSize: tam.subtitulo }} />
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.borda, padding: 14, gap: 12 },
  titulo: { fontSize: tam.subtitulo, fontWeight: '900', color: cores.primariaEscura, flex: 1 },
  pergunta: { fontSize: 24, lineHeight: 31, fontWeight: '900', color: cores.primariaEscura },
  passo: { flex: 1, fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave, lineHeight: 21 },
  link: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, paddingVertical: 8 },
  linhaTopo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bloco: { flexGrow: 1, flexBasis: 140, minHeight: 60, justifyContent: 'center', alignItems: 'center', backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.primaria, padding: 10 },
  blocoTexto: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, textAlign: 'center' },
  resposta: { flexGrow: 1, minWidth: 92, minHeight: 56, justifyContent: 'center', alignItems: 'center', borderRadius: tam.raio, borderWidth: 2, borderColor: cores.primaria, paddingHorizontal: 14, paddingVertical: 8 },
  respostaTexto: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.primaria, textAlign: 'center' },
  par: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, borderTopWidth: 1, borderTopColor: cores.borda },
  parRotulo: { width: 120, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  parValor: { flex: 1, fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  mic: { flexDirection: 'row', gap: 10, minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: tam.raio, backgroundColor: cores.cafe, paddingHorizontal: 14 },
  micTexto: { fontSize: tam.texto, fontWeight: '800', color: '#FFFFFF' },
});
