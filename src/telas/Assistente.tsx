import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Tela from '../componentes/Tela';
import Campo from '../componentes/Campo';
import Botao from '../componentes/Botao';
import Aviso from '../componentes/Aviso';
import Escolha from '../componentes/Escolha';
import Secao from '../componentes/Secao';
import PassoAPasso from '../componentes/PassoAPasso';
import { useSessao } from '../contexto/SessaoContext';
import { ADM, COM_VOZ, OPERACOES, acharOperacao, acharUnidade, fraseCompleta, nivelOp, unidadesDe, type OperacaoGuia, type Unidade } from '../lib/assistente';
import { anotarNaoAchou, contarUso, lerNaoAchadas, maisUsadas, type NaoAchada } from '../lib/assistente/uso';
import { eDono } from '../lib/acessos';
import { deixarFala, usoDaVoz } from '../lib/voz';
import type { NavPilha, PilhaParams } from '../navegacao/rotas';
import { formatarNumero } from '../lib/formatos';
import { cores, tam } from '../tema';

const ABAS: { aba: OperacaoGuia['aba']; titulo: string }[] = [
  { aba: 'mais', titulo: 'Compras, vendas, notas e estoque' },
  { aba: 'financeiro', titulo: 'Contas e banco' },
  { aba: 'pecuario', titulo: 'Gado' },
  { aba: 'agricola', titulo: 'Lavoura' },
  { aba: 'frota', titulo: 'Veículos e máquinas' },
];

/**
 * V302 – "O que você quer lançar?" (pedido do dono, dez/2026): para quem não sabe qual aba usar.
 * A pessoa escreve ou dita o que aconteceu; o sistema acha a operação e a fazenda e abre a tela certa.
 * Na dúvida, pergunta. A fazenda nunca é adivinhada. Aqui nada é gravado.
 */
export default function Assistente() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'Assistente'>>();
  const { fazendas, fazendaAtiva, modoAdm, trocarFazenda, entrarAdm } = useSessao();
  const [texto, setTexto] = useState('');
  const [frase, setFrase] = useState(''); // o que está sendo respondido
  const [escolhida, setEscolhida] = useState<OperacaoGuia | null>(null);
  const [onde, setOnde] = useState<string | null>(null);
  const [verTodasUnid, setVerTodasUnid] = useState(false);
  const [indice, setIndice] = useState(false);
  const [usadas, setUsadas] = useState<string[]>([]);
  const [naoAchadas, setNaoAchadas] = useState<NaoAchada[] | null>(null);
  const [usoVoz, setUsoVoz] = useState<string | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dono = fazendas.some((f) => eDono(f.perfil));

  const unidades = useMemo(() => unidadesDe(fazendas), [fazendas]);
  const pode = (op: OperacaoGuia) => unidades.some((u) => nivelOp(op, u) !== null);
  // aberto de dentro de uma fazenda, vale a fazenda em uso (e ela aparece escrita); pela página de rosto, pergunta
  const emUso = params?.dentro ? (modoAdm ? ADM : fazendaAtiva?.id ?? null) : null;

  useEffect(() => {
    maisUsadas().then(setUsadas);
    return () => {
      if (espera.current) clearTimeout(espera.current);
    };
  }, []);

  const daFrase = useMemo(() => acharUnidade(frase, unidades), [frase, unidades]);
  const achado = useMemo(() => (frase.trim() ? acharOperacao(daFrase.resto, pode, daFrase.destino) : null), [daFrase, frase]); // eslint-disable-line react-hooks/exhaustive-deps
  const op = escolhida ?? (achado?.tipo === 'uma' ? achado.op : null);
  // na transferência, a fazenda dita pode ser a de destino: pergunta sempre de qual vai sair
  const transfere = op?.rota === 'TransferenciaForm';
  const faz = transfere ? { ...daFrase, certa: null, provaveis: [] as Unidade[] } : daFrase;

  function procurar(t: string) {
    if (espera.current) clearTimeout(espera.current);
    setFrase(t);
    setEscolhida(null);
    setOnde(null);
    setVerTodasUnid(false);
    setIndice(false);
  }
  function digitar(t: string) {
    setTexto(t);
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => procurar(t), 500); // espera a pessoa (ou o ditado) terminar
  }
  function escolher(o: OperacaoGuia) {
    setEscolhida(o);
    setIndice(false);
    setVerTodasUnid(false);
  }
  function naoEIsso() {
    anotarNaoAchou(frase);
    setEscolhida(null);
    setIndice(true);
  }
  function limpar() {
    setTexto('');
    procurar('');
  }

  // ---------- onde lançar ----------
  const servem = op ? unidades.filter((u) => nivelOp(op, u) !== null) : [];
  const serve = (id?: string | null) => servem.find((u) => u.id === id) ?? null;
  const citadaNaoServe = op && !op.semFazenda && faz.certa && !serve(faz.certa.id) ? faz.certa : null;
  const unidade: Unidade | null = serve(onde) ?? serve(faz.certa?.id) ?? (faz.certa || faz.provaveis.length ? null : serve(emUso)) ?? (servem.length === 1 && !citadaNaoServe ? servem[0] : null) ?? (op?.semFazenda ? serve(emUso) ?? serve(fazendaAtiva?.id) ?? servem[0] ?? null : null);
  const provaveis = faz.provaveis.filter((u) => serve(u.id));
  const opcoesOnde = provaveis.length && !verTodasUnid ? provaveis : servem;
  const mostrarOnde = servem.length > 1 && !op?.semFazenda && (!unidade || verTodasUnid);

  // V304: compra, despesa e abastecimento abrem já preenchidos pela frase (em teste: Produtor e Administrador)
  const tela = op ? COM_VOZ[op.id] : undefined;
  const preenche = !!tela && !!unidade && nivelOp(op!, unidade) === 'abre' && eDono(unidade.acesso.perfil) && fraseCompleta(frase);

  function abrir(comFala = false) {
    if (!op || !unidade) return;
    if (comFala && tela) deixarFala(tela, unidade.id, frase.trim());
    contarUso(op.id);
    if (unidade.id === ADM) entrarAdm();
    else trocarFazenda(unidade.id);
    const consulta = nivelOp(op, unidade) === 'consulta';
    const p = {
      ...(op.params ?? {}),
      ...(op.rota === 'EstoqueInsumos' && unidade.id !== ADM ? { fazendaId: unidade.id } : {}),
      // V312: a fazenda marcada aqui vale também no filtro das telas do Grupo (Pagar, Receber, Aprovar...)
      ...(op.semFazenda ? {} : { unidade: unidade.id }),
      ...(op.passos.length ? { guia: op.id } : {}),
      ...(consulta ? { aba: 'consultar', soConsulta: true } : {}),
    };
    (navegacao.push as (rota: string, params?: object) => void)(op.rota, p);
  }

  const botoes = usadas.map((id) => OPERACOES.find((o) => o.id === id)).filter((o): o is OperacaoGuia => !!o && pode(o)).slice(0, 8);

  return (
    <Tela>
      <Campo
        rotulo="Escreva ou fale o que aconteceu"
        value={texto}
        onChangeText={digitar}
        onSubmitEditing={() => {
          procurar(texto);
          const f = acharUnidade(texto, unidades);
          if (texto.trim() && acharOperacao(f.resto, pode, f.destino).tipo === 'nada') anotarNaoAchou(texto);
        }}
        returnKeyType="search"
        autoFocus
        placeholder="Ex.: comprei adubo para a fazenda..."
        ajuda="Para falar, toque no microfone do teclado. Diga também a fazenda ou se é do Administrativo."
        style={{ fontSize: tam.subtitulo, minHeight: 58 }}
      />
      {!!texto && <Text style={estilos.link} onPress={limpar} accessibilityRole="button">Limpar e começar de novo</Text>}

      {/* ---------- dúvida: uma pergunta simples ---------- */}
      {!op && !indice && achado?.tipo === 'pergunta' && (
        <View style={estilos.cartao}>
          <Text style={estilos.pergunta}>{achado.pergunta}</Text>
          {achado.opcoes.map((o) => (
            <Opcao key={o.texto} titulo={o.texto} detalhe={o.texto === o.op.titulo ? undefined : o.op.titulo} aoTocar={() => escolher(o.op)} />
          ))}
          <Text style={estilos.link} onPress={naoEIsso} accessibilityRole="button">Não é nenhuma destas</Text>
        </View>
      )}
      {!op && !indice && achado?.tipo === 'nada' && (
        <>
          <Aviso tipo="info" texto="Não entendi. Escreva de outro jeito (ex.: comprei, vendi, paguei, nasceu, abasteci) ou escolha na lista abaixo." />
          <Botao titulo="Ver a lista de operações" tipo="secundario" onPress={naoEIsso} />
        </>
      )}

      {/* ---------- a operação ---------- */}
      {op && (
        <View style={estilos.cartao}>
          <Text style={estilos.titulo}>{op.titulo}</Text>
          <Text style={estilos.nota}>{op.resultado}</Text>
          {!servem.length ? (
            <Aviso tipo="erro" texto="Você não tem acesso a esta operação. Peça ao Produtor para liberar em Usuários e acessos." />
          ) : (
            <>
              {citadaNaoServe && !onde && <Aviso tipo="info" texto={`${citadaNaoServe.nome}: esta operação não é lançada aí, ou você não tem acesso. Escolha onde lançar.`} />}
              {op.semFazenda && <Text style={estilos.nota}>{op.escolheNaTela ? 'A fazenda se escolhe na própria tela.' : 'Vale para todo o Grupo: não precisa escolher a fazenda aqui.'}</Text>}
              {unidade && !mostrarOnde && !op.semFazenda && (
                <View style={estilos.onde}>
                  <Ionicons name="location" size={22} color={cores.cafe} />
                  <Text style={estilos.ondeTexto}>{transfere ? `Sai de: ${unidade.nome}` : unidade.nome}</Text>
                  {servem.length > 1 && <Text style={estilos.trocar} onPress={() => setVerTodasUnid(true)} accessibilityRole="button">Trocar</Text>}
                </View>
              )}
              {mostrarOnde && (
                <>
                  <Escolha rotulo={provaveis.length && !verTodasUnid ? (provaveis.length > 1 ? 'Qual delas?' : 'É esta?') : transfere ? 'De qual fazenda vai sair? *' : 'Onde vai lançar? *'} opcoes={opcoesOnde.map((u) => ({ valor: u.id, rotulo: u.nome }))} valor={unidade ? [unidade.id] : []} aoMudar={(v) => { setOnde(v[0]); setVerTodasUnid(false); }} />
                  {provaveis.length > 0 && !verTodasUnid && <Text style={estilos.link} onPress={() => setVerTodasUnid(true)} accessibilityRole="button">Outra fazenda</Text>}
                </>
              )}
              {preenche && <Botao titulo="Abrir já preenchido" onPress={() => abrir(true)} />}
              <Botao tipo={preenche ? 'secundario' : 'primario'} titulo={preenche ? 'Abrir em branco' : !unidade ? transfere ? 'Escolha de onde vai sair' : 'Escolha onde vai lançar' : nivelOp(op, unidade) === 'consulta' ? 'Abrir (só consulta)' : 'Abrir'} onPress={() => abrir()} desabilitado={!unidade} />
            </>
          )}
          {op.passos.length > 0 && (
            <>
              <Secao titulo="Como fazer" />
              <PassoAPasso passos={op.passos} cuidado={op.cuidado} />
            </>
          )}
          <Text style={estilos.link} onPress={naoEIsso} accessibilityRole="button">Não é isso</Text>
        </View>
      )}

      {/* ---------- começo: as mais usadas e o manual por operação ---------- */}
      {!op && !frase.trim() && botoes.length > 0 && (
        <>
          <Secao titulo="Mais usadas" />
          <View style={estilos.grade}>
            {botoes.map((o) => (
              <Pressable key={o.id} onPress={() => escolher(o)} accessibilityRole="button" style={({ pressed }) => [estilos.bloco, pressed && { opacity: 0.75 }]}>
                <Text style={estilos.blocoTexto}>{o.titulo}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {!op && (indice || !frase.trim()) && (
        <>
          {!indice && <Botao titulo="Ver todas as operações (manual)" tipo="secundario" onPress={() => setIndice(true)} />}
          {indice &&
            ABAS.map((a) => {
              const l = OPERACOES.filter((o) => o.aba === a.aba && pode(o));
              return l.length ? (
                <View key={a.aba} style={estilos.cartao}>
                  <Text style={estilos.pergunta}>{a.titulo}</Text>
                  {l.map((o) => (
                    <Opcao key={o.id} titulo={o.titulo} aoTocar={() => escolher(o)} />
                  ))}
                </View>
              ) : null;
            })}
        </>
      )}
      {dono && !op && !frase.trim() && (
        <>
          <Text
            style={estilos.link}
            accessibilityRole="button"
            onPress={() => (naoAchadas ? setNaoAchadas(null) : lerNaoAchadas().then(setNaoAchadas).catch(() => setNaoAchadas([])))}
          >
            {naoAchadas ? 'Fechar o que não foi achado' : 'O que as pessoas procuraram e não acharam'}
          </Text>
          <Text
            style={estilos.link}
            accessibilityRole="button"
            onPress={() =>
              usoVoz
                ? setUsoVoz(null)
                : usoDaVoz()
                    .then((u) => setUsoVoz(u.vezes ? `Neste mês: ${u.vezes} ${u.vezes === 1 ? 'vez' : 'vezes'}, cerca de US$ ${formatarNumero((u.entrada + 5 * u.saida) / 1e6, 3)} de IA. A conta certa é a da Anthropic.` : 'Neste mês a voz com IA ainda não foi usada.'))
                    .catch(() => setUsoVoz('Não foi possível ler o uso agora.'))
            }
          >
            {usoVoz ? 'Fechar o uso da voz' : 'Uso e custo da voz com IA neste mês'}
          </Text>
          {usoVoz && <Text style={estilos.nota}>{usoVoz}</Text>}
          {naoAchadas && (
            <View style={estilos.cartao}>
              {naoAchadas.length === 0 ? (
                <Text style={estilos.nota}>Nada nos últimos 90 dias.</Text>
              ) : (
                naoAchadas.map((n) => (
                  <Text key={n.pergunta} style={estilos.nota}>
                    “{n.pergunta}”{n.vezes > 1 ? ` (${n.vezes} vezes)` : ''}
                  </Text>
                ))
              )}
            </View>
          )}
        </>
      )}
    </Tela>
  );
}

function Opcao({ titulo, detalhe, aoTocar }: { titulo: string; detalhe?: string; aoTocar: () => void }) {
  return (
    <Pressable onPress={aoTocar} accessibilityRole="button" style={({ pressed }) => [estilos.opcao, pressed && { backgroundColor: cores.fundo }]}>
      <View style={{ flex: 1 }}>
        <Text style={estilos.opcaoTexto}>{titulo}</Text>
        {!!detalhe && <Text style={estilos.nota}>{detalhe}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={cores.textoSuave} />
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 14, gap: 10 },
  titulo: { fontSize: tam.subtitulo + 1, fontWeight: '900', color: cores.primariaEscura },
  pergunta: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave, lineHeight: 21 },
  link: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, paddingVertical: 8 },
  onde: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FBF3EA', borderRadius: tam.raio, paddingHorizontal: 12, minHeight: tam.alturaToque },
  ondeTexto: { flex: 1, fontSize: tam.texto + 1, fontWeight: '900', color: cores.cafe },
  trocar: { fontSize: tam.pequeno + 2, fontWeight: '700', color: cores.primaria, paddingVertical: 12, paddingLeft: 8 },
  opcao: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: tam.alturaToque, borderTopWidth: 1, borderTopColor: cores.borda, paddingVertical: 8 },
  opcaoTexto: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bloco: { flexGrow: 1, flexBasis: 150, minHeight: 60, justifyContent: 'center', alignItems: 'center', backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1.5, borderColor: cores.primaria, padding: 10 },
  blocoTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria, textAlign: 'center' },
});
