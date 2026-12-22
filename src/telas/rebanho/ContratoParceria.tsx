import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { perguntar } from '../../lib/perguntar';
import { blocosContrato, preencherModelo } from '../../lib/contratoParceria';
import { SITUACAO_CONTRATO, abrirEnvio, imprimirContrato, lerContratos, lerDadosContrato, lerModelos, mensagemContrato, proximoNumero, quando, salvarContrato, textoConfirmacao, type Contrato, type DadosParceria, type ModeloContrato } from '../../lib/contratosDados';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

/** V288 · Contrato da parceria: preenche pelo modelo, guarda, imprime para assinar ou manda ao parceiro para confirmar. */
export default function ContratoParceria() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'ContratoParceria'>>();
  const [d, setD] = useState<DadosParceria | null>(null);
  const [modelos, setModelos] = useState<ModeloContrato[]>([]);
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [modelo, setModelo] = useState<string | null>(null);
  const [numero, setNumero] = useState('');
  const [texto, setTexto] = useState<string | null>(null); // não nulo = montando/alterando
  const [montando, setMontando] = useState(false);
  const [faltam, setFaltam] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [antigo, setAntigo] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(params.aviso ?? null);

  const carregar = useCallback(async () => {
    try {
      const [dados, ms, cs] = await Promise.all([lerDadosContrato(params.id), lerModelos(), lerContratos(params.id)]);
      setD(dados);
      setModelos(ms);
      setContratos(cs);
      setEmail((e) => e || dados.email || '');
      const doTipo = ms.filter((m) => m.modalidade === dados.modalidade);
      setModelo((m) => (m && ms.some((x) => x.id === m) ? m : doTipo[0]?.id ?? null));
      if (dados.contratoNumero) setNumero((n) => n || dados.contratoNumero!);
      else {
        const { data: p } = await supabase.from('parcerias').select('fazenda_id').eq('id', params.id).single();
        if (p) {
          const prox = await proximoNumero(p.fazenda_id);
          setNumero((n) => n || prox);
        }
      }
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [params.id]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  if (!d) return <Tela>{erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />}</Tela>;

  const atual = contratos.find((c) => c.situacao !== 'substituido') ?? null;
  const antigos = contratos.filter((c) => c.situacao === 'substituido');
  const telefoneOk = (d.celular ?? '').replace(/\D/g, '').length >= 8;
  const semTelefone = 'O parceiro está sem telefone no cadastro. Informe o celular dele primeiro: é o número que ele digita para abrir o contrato.';
  const abrirMontagem = montando || !atual;

  async function preencher() {
    setErro(null);
    const m = modelos.find((x) => x.id === modelo);
    if (!m) return setErro('Escolha o modelo do contrato.');
    if (!numero.trim()) return setErro('Informe o nº do contrato.');
    if (texto?.trim() && !(await perguntar('Preencher de novo', 'O texto que está na tela será trocado pelo do modelo. Continuar?', 'Trocar', 'Voltar'))) return;
    const r = preencherModelo(m.texto, { ...d!.campos, 'Nº DO CONTRATO': numero.trim() });
    setTexto(r.texto);
    setFaltam([...r.faltam, ...r.desconhecidos.map((x) => `[${x}] (campo que o sistema não conhece)`)]);
  }

  async function guardar() {
    setErro(null);
    setSalvando(true);
    try {
      const nova = !!atual && atual.situacao !== 'emitido';
      await salvarContrato({ parceria: params.id, numero, modelo, texto: texto ?? '', novaVersao: nova });
      await carregar();
      setTexto(null);
      setMontando(false);
      setFaltam([]);
      setAviso(`Contrato nº ${numero.trim()} guardado.${nova ? ' O link enviado antes deixou de valer: mande o novo ao parceiro.' : ''}`);
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(false);
    }
  }

  async function alterar() {
    if (!atual) return;
    setErro(null);
    setAviso(null);
    if (atual.situacao !== 'emitido' && !(await perguntar('Nova versão do contrato', `Este contrato já foi ${atual.situacao === 'confirmado' ? 'confirmado pelo' : 'enviado ao'} parceiro. A versão atual fica no histórico e a nova precisa ser enviada de novo. Continuar?`, 'Nova versão', 'Voltar'))) return;
    setNumero(atual.numero);
    setModelo(atual.modelo_id ?? modelo);
    setTexto(atual.texto);
    setMontando(true);
  }

  async function marcarEnvio(c: Contrato, para: string) {
    try {
      await consulta(supabase.rpc('contrato_enviar', { p_id: c.id, p_para: para }));
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }
  // O programa abre direto no toque (senão o navegador bloqueia); a marca de enviado vai em seguida
  function porEmail() {
    setErro(null);
    if (!atual || !d) return;
    if (!telefoneOk) return setErro(semTelefone);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErro('Informe o e-mail do parceiro.');
    abrirEnvio(`mailto:${encodeURIComponent(email.trim()).replace('%40', '@')}?subject=${encodeURIComponent(`Contrato de parceria nº ${atual.numero} - ${d.fazenda}`)}&body=${encodeURIComponent(mensagemContrato(d, atual).replace(/\n/g, '\r\n'))}`);
    setAviso('A mensagem foi aberta no seu programa de e-mail: confira e toque em Enviar lá. Se nada abriu, use "Copiar a mensagem".');
    return marcarEnvio(atual, email.trim());
  }
  function porWhatsApp() {
    setErro(null);
    if (!atual || !d) return;
    if (!telefoneOk) return setErro(semTelefone);
    const n = (d.celular ?? '').replace(/\D/g, '');
    abrirEnvio(`https://wa.me/${n.length >= 10 && n.length <= 11 ? `55${n}` : n}?text=${encodeURIComponent(mensagemContrato(d, atual))}`);
    return marcarEnvio(atual, `WhatsApp${d.celular ? ` ${d.celular}` : ''}`);
  }
  async function copiar() {
    setErro(null);
    if (!atual || !d) return;
    if (!telefoneOk) return setErro(semTelefone);
    await Clipboard.setStringAsync(mensagemContrato(d, atual));
    setAviso('Mensagem copiada: cole no e-mail ou na conversa com o parceiro.');
    await marcarEnvio(atual, 'mensagem copiada');
  }

  const doTipo = modelos.filter((m) => m.modalidade === d.modalidade);
  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Text style={estilos.titulo}>{d.parceiro}</Text>
      <Text style={estilos.nota}>
        Parceria nº {d.numero} · {d.modalidade === 'rendimento' ? 'Engorda' : 'Apascentamento'} · {d.fazenda}
      </Text>

      {abrirMontagem ? (
        <>
          <Campo rotulo="Nº do contrato *" value={numero} onChangeText={(t) => setNumero(t.slice(0, 30))} autoCapitalize="characters" />
          {doTipo.length ? (
            <Escolha rotulo="Modelo do contrato *" opcoes={doTipo.map((m) => ({ valor: m.id, rotulo: m.nome }))} valor={modelo ? [modelo] : []} aoMudar={(v) => setModelo(v[0] ?? null)} />
          ) : (
            <Text style={estilos.nota}>Ainda não há modelo para {d.modalidade === 'rendimento' ? 'Engorda' : 'Apascentamento'}.</Text>
          )}
          {d.situacao === 'aberta' && (
            <Text style={estilos.link} accessibilityRole="button" onPress={() => navegacao.navigate('AlterarCondicoes', { id: d.id })}>
              Completar ou alterar as condições da parceria
            </Text>
          )}
          <Text style={estilos.link} accessibilityRole="button" onPress={() => navegacao.navigate('ModelosContrato')}>
            Ver e alterar os modelos de contrato
          </Text>
          <Botao titulo={texto == null ? 'Preencher o contrato' : 'Preencher de novo pelo modelo'} tipo={texto == null ? 'primario' : 'secundario'} onPress={preencher} />
          {texto != null && (
            <>
              {faltam.length > 0 && <Aviso texto={`Faltam estes dados, que ficaram com uma linha para preencher: ${faltam.join(', ')}. Complete no texto, ou no cadastro e preencha de novo.`} />}
              <Text style={estilos.rotulo}>Texto do contrato (pode alterar)</Text>
              <TextInput style={estilos.texto} value={texto} onChangeText={setTexto} multiline textAlignVertical="top" accessibilityLabel="Texto do contrato" />
              <Botao titulo="Guardar o contrato" onPress={guardar} carregando={salvando} />
            </>
          )}
          {atual && (
            <Botao
              titulo="Voltar sem alterar"
              tipo="texto"
              onPress={() => {
                setMontando(false);
                setTexto(null);
                setFaltam([]);
                setErro(null);
              }}
            />
          )}
        </>
      ) : (
        <>
          <View style={[estilos.cartao, atual.situacao === 'confirmado' && { borderColor: cores.primaria, borderWidth: 2 }]}>
            <Text style={estilos.numero}>Contrato nº {atual.numero}</Text>
            <Text style={[estilos.situacao, atual.situacao === 'confirmado' && { color: cores.primaria }]}>{SITUACAO_CONTRATO[atual.situacao]}</Text>
            {atual.enviado_em && <Text style={estilos.nota}>Enviado em {quando(atual.enviado_em)}{atual.enviado_para ? ` para ${atual.enviado_para}` : ''}.</Text>}
            {atual.aberto_em && atual.situacao !== 'confirmado' && <Text style={estilos.nota}>Aberto pelo link em {quando(atual.aberto_em)}.</Text>}
            {textoConfirmacao(atual) && <Text style={estilos.nota}>{textoConfirmacao(atual)}</Text>}
          </View>
          <Botao titulo="Imprimir para assinar" onPress={() => imprimirContrato(atual)} />
          {atual.situacao !== 'confirmado' && (
            <>
              <Secao titulo="Enviar e pedir a confirmação" />
              <Campo rotulo="E-mail do parceiro" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
              <Botao titulo="Enviar por e-mail" onPress={porEmail} />
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <Botao titulo="WhatsApp" tipo="secundario" onPress={porWhatsApp} />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Copiar a mensagem" tipo="secundario" onPress={copiar} />
                </View>
              </View>
              {telefoneOk ? (
                <Text style={estilos.nota}>Para abrir, o parceiro digita o telefone do cadastro ({d.celular}). Depois lê o contrato e confirma com o nome e o CPF/CNPJ. A confirmação aparece aqui.</Text>
              ) : (
                <>
                  <Aviso tipo="erro" texto={semTelefone} />
                  <Botao titulo="Abrir o cadastro do parceiro" tipo="secundario" onPress={() => navegacao.navigate('PessoaForm', { id: d.pessoaId })} />
                </>
              )}
            </>
          )}
          <Secao titulo="Contrato" />
          <View style={estilos.cartao}>
            <TextoContrato texto={atual.texto} />
          </View>
          <Botao titulo={atual.situacao === 'emitido' ? 'Alterar o contrato' : 'Fazer nova versão'} tipo="secundario" onPress={alterar} />
        </>
      )}

      {antigos.length > 0 && (
        <>
          <Secao titulo={`Versões anteriores (${antigos.length})`} />
          {antigos.map((c) => (
            <View key={c.id} style={estilos.cartao}>
              <Text style={estilos.link} accessibilityRole="button" onPress={() => setAntigo(antigo === c.id ? null : c.id)}>
                Nº {c.numero}, de {quando(c.created_at)} {antigo === c.id ? '▴' : '▾'}
              </Text>
              {textoConfirmacao(c) && <Text style={estilos.nota}>{textoConfirmacao(c)}</Text>}
              {antigo === c.id && <TextoContrato texto={c.texto} />}
            </View>
          ))}
        </>
      )}
    </Tela>
  );
}

function TextoContrato({ texto }: { texto: string }) {
  return (
    <View style={{ gap: 4 }}>
      {blocosContrato(texto).map((b, i) =>
        b.tipo === 'tabela' ? (
          <View key={i}>
            {b.linhas.map((l, k) => (
              <View key={k} style={estilos.tr}>
                {l.map((c, j) => (
                  <Text key={j} style={[estilos.td, k === 0 && { fontWeight: '700' }]}>{c}</Text>
                ))}
              </View>
            ))}
          </View>
        ) : b.tipo === 'vazio' ? (
          <View key={i} style={{ height: 4 }} />
        ) : (
          <Text key={i} style={[estilos.corpo, b.tipo !== 'texto' && { fontWeight: '800' }]}>{b.texto}</Text>
        ),
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  titulo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  rotulo: { fontSize: tam.pequeno + 1, fontWeight: '600', color: cores.texto },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 8 },
  texto: { minHeight: 460, borderWidth: 1.5, borderColor: cores.borda, borderRadius: tam.raio, backgroundColor: cores.cartao, padding: 12, fontSize: tam.pequeno + 1, lineHeight: 21, color: cores.texto },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 4 },
  numero: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  situacao: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  linha: { flexDirection: 'row', gap: 10 },
  corpo: { fontSize: tam.pequeno + 1, lineHeight: 21, color: cores.texto },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: cores.borda, paddingVertical: 3, gap: 6 },
  td: { flex: 1, fontSize: tam.pequeno - 1, color: cores.texto },
});
