import React, { useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Campo from '../../componentes/Campo';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Interruptor from '../../componentes/Interruptor';
import Caixinha from '../../componentes/Caixinha';
import Secao from '../../componentes/Secao';
import AbasCadastro, { type Aba } from '../../componentes/AbasCadastro';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { ROTULO_PAPEL, SUGESTOES_PERFIL, agruparPorPessoa, eDono, nivelOperacao, papelDaPessoa, podeBloquear, podeMexer, situacaoTexto, tiposQueCadastra, type LinhaAcesso, type MapaAcessos, type Papel, type Pessoa } from '../../lib/acessos';
import AcessosOperacoes, { ABAS_ACESSO, abasMarcadas, marcouFinanceiro, soCampo } from '../../componentes/AcessosOperacoes';
import { Pressable } from 'react-native';
import ConsultaUsuarios from './ConsultaUsuarios';
import DefinirSenha from '../../componentes/DefinirSenha';
import CadastroSenhaMaster from '../../componentes/CadastroSenhaMaster';
import CampoData from '../../componentes/CampoData';
import { diaMes, lerEncerramento, salvarEncerramento } from '../../lib/apuracao';
import { dataValida, paraBanco } from '../../lib/datas';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

export default function UsuarioForm() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'UsuarioForm'>>();
  const emailEditado = params?.email;
  const { fazendaAtiva, recarregarAgendas } = useSessao();
  const souDono = eDono(fazendaAtiva?.perfil);
  const [aba, setAba] = useState<Aba>(params?.aba ?? 'cadastrar');

  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  // V250: tipo de acesso (Produtor, Administrador ou Usuário) e, para o usuário, o nome do perfil (livre) e as operações marcadas
  const [perfil, setPerfil] = useState<string[]>(['usuario']);
  const [cargo, setCargo] = useState('');
  const [acessos, setAcessos] = useState<MapaAcessos>({});
  const [fazendas, setFazendas] = useState<string[]>([]);
  const [opcoesFazenda, setOpcoesFazenda] = useState<{ valor: string; rotulo: string }[]>([]);
  const [liberado, setLiberado] = useState(true);
  // V127: caixinhas das agendas que a pessoa abre: 'produtor', 'admin', 'escritorio', 'todas' (todas as fazendas) ou 'sua' (só as fazendas dela).
  // Enquanto o produtor não mexe, seguem o perfil.
  const [agendas, setAgendas] = useState<string[]>([]);
  const [agendasMexidas, setAgendasMexidas] = useState(false);
  const [pessoa, setPessoa] = useState<Pessoa | null>(null);
  // V259: quem está usando (Master do sistema, Produtor Master, Produtor, Administrador) decide o que cadastra e em quem mexe
  const [papel, setPapel] = useState<Papel | null>(null);
  const adminSistema = papel === 'sistema';
  // V260: com o Produtor Master define-se o encerramento do período de apuração (repete todo ano)
  const [encerramento, setEncerramento] = useState<string | null>(null);
  const [dataEncerramento, setDataEncerramento] = useState('');

  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});

  useLayoutEffect(() => {
    navegacao.setOptions({ title: emailEditado ? 'Acesso' : 'Usuários e acessos' });
  }, [navegacao, emailEditado]);

  useEffect(() => {
    if (!souDono) return setCarregando(false);
    (async () => {
      try {
        const { data: meu } = await supabase.rpc('meu_papel_acesso');
        setPapel((meu as Papel) ?? (fazendaAtiva?.perfil === 'dono' ? 'produtor' : 'admin'));
        if (meu === 'sistema') setEncerramento(await lerEncerramento().catch(() => null));
        const fz = await consulta<any[]>(supabase.from('fazendas').select('id, nome').eq('ativa', true).neq('tipo', 'particular').order('nome'));
        setOpcoesFazenda(fz.map((f) => ({ valor: f.id, rotulo: f.nome })));
        if (!emailEditado) {
          if (fz.length === 1) setFazendas([fz[0].id]);
        } else {
          const linhas = await consulta<LinhaAcesso[]>(supabase.rpc('listar_acessos'));
          const p = agruparPorPessoa(linhas).find((x) => x.email === emailEditado.toLowerCase()) ?? null;
          setPessoa(p);
          if (p) {
            setNome(p.nome ?? '');
            setEmail(p.email);
            setPerfil([p.master ? 'master' : p.perfil === 'dono' || p.perfil === 'admin' ? p.perfil : 'usuario']);
            setCargo(p.cargo ?? '');
            // cadastro anterior à V250: marca as operações pela regra antiga (por aba)
            setAcessos(p.acessos ?? mapaDaRegraAntiga(p));
            setFazendas(p.fazendaIds);
            setLiberado(p.situacao !== 'bloqueado');
            const ag = await consulta<{ agenda: string; fazenda_id: string | null }[]>(supabase.rpc('agendas_do_participante', { p_email: p.email }));
            setAgendas(caixinhasDasAgendas(ag, p.fazendaIds, fz.map((f) => f.id)));
            setAgendasMexidas(true);
          }
        }
      } catch (e) {
        setErro(traduzirErro(e));
      }
      setCarregando(false);
    })();
  }, [emailEditado, souDono]);

  // Sugestão pelo perfil: gerente abre a agenda da fazenda dele; escritório, a do Escritório e as de todas as fazendas; funcionário, nenhuma.
  useEffect(() => {
    if (agendasMexidas) return;
    setAgendas(perfil[0] === 'usuario' ? ['sua'] : []);
  }, [perfil, agendasMexidas]);

  function marcarAgenda(chave: string, marcado: boolean) {
    setAgendasMexidas(true);
    setAgendas((l) => {
      let nova = marcado ? [...l.filter((x) => x !== chave), chave] : l.filter((x) => x !== chave);
      // "De todas as fazendas" e "Só da sua fazenda" não vão juntas
      if (marcado && chave === 'todas') nova = nova.filter((x) => x !== 'sua');
      if (marcado && chave === 'sua') nova = nova.filter((x) => x !== 'todas');
      return nova;
    });
  }
  function mudarPerfil(v: string[]) {
    setPerfil(v);
    // o Produtor é dono de todas as fazendas
    if (v[0] === 'dono' || v[0] === 'master') setFazendas(opcoesFazenda.map((f) => f.valor));
  }

  const nomesSuas = opcoesFazenda.filter((f) => fazendas.includes(f.valor)).map((f) => f.rotulo);

  const master = perfil[0] === 'master';
  const dono = perfil[0] === 'dono' || master;
  const admin = perfil[0] === 'admin' || dono;
  const fazendasSalvar = dono ? opcoesFazenda.map((f) => f.valor) : fazendas;

  async function salvar() {
    setErro(null);
    const e: Record<string, string> = {};
    const mail = email.trim().toLowerCase();
    if (!nome.trim()) e.nome = 'Informe o nome da pessoa.';
    if (!/^\S+@\S+\.\S+$/.test(mail)) e.email = 'E-mail inválido.';
    if (liberado && fazendasSalvar.length === 0) e.fazendas = 'Marque pelo menos uma fazenda.';
    if (!admin && !cargo.trim()) e.cargo = 'Informe o nome do perfil (ex.: Gerente, Capataz, Vaqueiro, Veterinário).';
    if (!admin && liberado && Object.keys(acessos).length === 0) e.acessos = 'Marque pelo menos uma operação (Consulta ou Abre).';
    setErros(e);
    if (dono && e.fazendas) return setErro('Cadastre primeiro uma fazenda (Cadastros › Fazendas): o Produtor fica dono de todas.');
    if (master && !encerramento && !dataValida(dataEncerramento)) e.encerramento = 'Informe a data do encerramento do período de apuração.';
    if (Object.keys(e).length) return setErro(e.acessos && Object.keys(e).length === 1 ? e.acessos : 'Confira os campos marcados em vermelho.');

    setSalvando(true);
    // agendas marcadas: as fixas (Produtor, Administrador, Escritório), todas as fazendas ou só as fazendas da pessoa
    const listaAgendas = dono || admin
      ? []
      : [
          ...agendas.filter((a) => ['produtor', 'admin', 'escritorio'].includes(a)).map((a) => ({ agenda: a })),
          ...(agendas.includes('todas') ? [{ agenda: 'todas_fazendas' }] : []),
          ...(agendas.includes('sua') ? fazendasSalvar.map((f) => ({ agenda: 'fazenda', fazenda_id: f })) : []),
        ];
    // V250: o tipo interno sai do que foi marcado: só App de Campo = entra direto nele; com operação de dinheiro = Escritório
    // (vê o Financeiro, o Administrativo e o Particular); o resto = Gerente. O nome que aparece é o do perfil informado.
    const fin = marcouFinanceiro(acessos);
    const interno = dono ? 'dono' : admin ? 'admin' : soCampo(acessos) ? 'vaqueiro' : fin ? 'escritorio' : 'gerente';
    const { data, error } = await supabase.rpc('salvar_acesso', {
      p_email: mail,
      p_nome: nome.trim(),
      p_perfil: interno,
      p_nivel: 'completo',
      p_fazendas: liberado ? fazendasSalvar : [],
      p_ativo: liberado,
      p_agendas: listaAgendas,
      p_financeiro: admin || fin,
      p_modulos: admin ? null : abasMarcadas(acessos).filter((a) => a !== 'financeiro'),
      p_cargo: admin ? null : cargo.trim(),
      p_acessos: admin ? null : acessos,
      p_master: master,
    });
    if (!error && master && dataValida(dataEncerramento) && paraBanco(dataEncerramento) !== encerramento) {
      try {
        await salvarEncerramento(paraBanco(dataEncerramento)!);
      } catch (x) {
        setSalvando(false);
        return setErro(`Acesso gravado, mas a data do encerramento não: ${traduzirErro(x)}`);
      }
    }
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    recarregarAgendas();

    const situacao = (data as { situacao: string })?.situacao;
    if (emailEditado) {
      navegacao.goBack();
      return;
    }
    const tipoDono = master ? 'Produtor Master' : 'Produtor';
    navegacao.replace('UsuarioForm', {
      aviso: dono
        ? situacao === 'liberado'
          ? `${nome.trim()} cadastrado como ${tipoDono} de todas as fazendas. Na próxima vez que entrar, já libera os demais usuários em Mais › Usuários e acessos.`
          : `${nome.trim()} cadastrado como ${tipoDono} com o e-mail ${mail}. Peça para ele entrar no app e tocar em "Criar conta" usando exatamente este e-mail. Depois ele mesmo libera os demais usuários em Mais › Usuários e acessos.`
        : situacao === 'liberado'
          ? `Acesso de ${nome.trim()} liberado. Na próxima vez que entrar no app, já vai ver as fazendas.`
          : `Acesso de ${nome.trim()} liberado para ${mail}. Peça para a pessoa entrar no app e tocar em "Criar conta" usando exatamente este e-mail. O acesso é liberado sozinho no primeiro login.`,
    });
  }

  function removerPendente() {
    Alert.alert('Cancelar liberação', `A pessoa ainda não criou a conta. Cancelar a liberação de ${email}?`, [
      { text: 'Voltar', style: 'cancel' },
      {
        text: 'Cancelar liberação',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('salvar_acesso', { p_email: email, p_nome: nome, p_perfil: perfil[0] === 'admin' ? 'admin' : 'gerente', p_nivel: 'completo', p_fazendas: [], p_ativo: false });
          if (error) setErro(traduzirErro(error));
          else navegacao.goBack();
        },
      },
    ]);
  }

  function excluir() {
    const quem = nome.trim() || email;
    Alert.alert(
      'Excluir acesso',
      `Excluir o acesso de ${quem}? A pessoa não entra mais no sistema e sai da lista de usuários. O que ela lançou continua guardado (e aparece na Auditoria com o nome dela). Se precisar, é só cadastrar o e-mail de novo.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            setSalvando(true);
            const { error } = await supabase.rpc('excluir_acesso', { p_email: email });
            setSalvando(false);
            if (error) setErro(traduzirErro(error));
            else navegacao.goBack();
          },
        },
      ],
    );
  }

  if (carregando) {
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );
  }

  if (!souDono) {
    return (
      <Tela>
        <Aviso tipo="info" texto="Só o dono ou o administrador libera e altera acessos. Se precisar de acesso a outra fazenda, fale com um deles." />
      </Tela>
    );
  }

  const abas = !emailEditado && <AbasCadastro aba={aba} aoMudar={setAba} />;

  if (!emailEditado && aba === 'consultar') {
    return (
      <Tela>
        {abas}
        <ConsultaUsuarios />
      </Tela>
    );
  }

  // V259: o próprio acesso não é alterado por aqui; quem está acima de você também não.
  const papelAlvo = pessoa ? papelDaPessoa(pessoa) : null;
  if (pessoa && (pessoa.souEu || !podeMexer(papel, papelAlvo))) {
    const quemMexe = papelAlvo === 'master' ? 'o Master do sistema' : papelAlvo === 'produtor' ? 'o Produtor Master' : 'o Produtor';
    return (
      <Tela>
        <Text style={estilos.nome}>{pessoa.nome ?? pessoa.email}</Text>
        <Text style={estilos.nota}>{pessoa.email}</Text>
        <Aviso
          tipo="info"
          texto={
            pessoa.souEu
              ? `Você (${ROTULO_PAPEL[papel ?? 'usuario']}), com acesso a: ${pessoa.fazendas.join(', ')}. O seu próprio acesso não é alterado por aqui.`
              : `${ROTULO_PAPEL[papelAlvo ?? 'usuario']}, com acesso a: ${pessoa.fazendas.join(', ') || 'nenhuma fazenda'}. Este acesso só é alterado por ${quemMexe}.`
          }
        />
        {pessoa.souEu && <DefinirSenha email={pessoa.email} eu />}
      </Tela>
    );
  }

  return (
    <Tela>
      {abas}
      {!emailEditado && <CadastroSenhaMaster />}
      {!emailEditado && <Secao titulo="Cadastrar usuário" />}
      {!emailEditado && params?.aviso && <Aviso tipo="sucesso" texto={params.aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {!emailEditado && !params?.aviso && adminSistema && (
        <Aviso
          tipo="info"
          texto='Para começar, cadastre o Produtor Master com o e-mail dele. Ele fica dono de todas as fazendas e, depois, ele mesmo cadastra os outros Produtores, os Administradores e os Usuários.'
        />
      )}
      {!emailEditado && !params?.aviso && !adminSistema && (
        <Aviso
          tipo="info"
          texto='Libere o acesso pelo e-mail da pessoa e marque as agendas que ela pode abrir. Ela entra no app, toca em "Criar conta" com esse mesmo e-mail, e o acesso aparece sozinho.'
        />
      )}
      {pessoa && <Text style={estilos.situacao}>{situacaoTexto(pessoa)}</Text>}

      <Campo rotulo="Nome *" value={nome} onChangeText={setNome} autoCapitalize="words" erro={erros.nome} />
      <Campo
        rotulo="E-mail *"
        value={email}
        onChangeText={setEmail}
        editable={!emailEditado}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        ajuda={emailEditado ? 'O e-mail identifica a pessoa e não muda.' : 'O mesmo e-mail que ela vai usar para criar a conta.'}
        erro={erros.email}
      />
      <Escolha
        rotulo="Tipo de acesso"
        opcoes={tiposQueCadastra(papel)}
        valor={perfil}
        aoMudar={mudarPerfil}
      />
      {master ? (
        <>
          <Text style={estilos.nota}>Produtor Master: o responsável pelo Grupo, um só. Dono de todas as fazendas, inclusive as cadastradas depois. Pode tudo: cadastra Produtores, Administradores e Usuários, e bloqueia ou exclui qualquer um deles.</Text>
          <Secao titulo="Período de apuração do resultado" />
          <Text style={estilos.nota}>
            {encerramento
              ? `Encerra todo ano em ${diaMes(encerramento)}. Para mudar, informe outra data.`
              : 'Nesta data encerra o período econômico (só as contas de resultado, grupos 3 e 4) e no dia seguinte abre o próximo. Repete todo ano.'}
          </Text>
          <CampoData rotulo={encerramento ? 'Encerramento do período' : 'Encerramento do período *'} valor={dataEncerramento} aoMudar={setDataEncerramento} erro={erros.encerramento} />
        </>
      ) : dono ? (
        <Text style={estilos.nota}>Produtor: dono de todas as fazendas, inclusive as cadastradas depois. Pode tudo: cadastra Produtores, Administradores e Usuários, e bloqueia ou exclui Administradores e Usuários.</Text>
      ) : admin ? (
        <Text style={estilos.nota}>Administrador: vê e faz tudo nas fazendas marcadas. Cadastra os Usuários e marca os acessos deles; não bloqueia nem exclui ninguém (isso é com o Produtor). Vê o Financeiro, a Auditoria e faz a cópia de segurança.</Text>
      ) : (
        <>
          <Campo rotulo="Nome do perfil *" value={cargo} onChangeText={setCargo} autoCapitalize="words" erro={erros.cargo} ajuda="Como a pessoa aparece no sistema: Gerente, Capataz, Vaqueiro, Veterinário..." />
          <View style={estilos.sugestoes}>
            {SUGESTOES_PERFIL.map((x) => (
              <Pressable key={x} onPress={() => setCargo(x)} style={({ pressed }) => [estilos.sugestao, cargo === x && estilos.sugestaoSel, pressed && { opacity: 0.6 }]}>
                <Text style={[estilos.sugestaoTexto, cargo === x && { color: '#FFFFFF' }]}>{x}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      {liberado && !dono && (
        <>
          <Escolha rotulo="Fazendas que pode ver *" multiplo opcoes={opcoesFazenda} valor={fazendas} aoMudar={setFazendas} erro={erros.fazendas} />
          <Text style={estilos.nota}>O Administrativo e o Particular dos sócios abrem sozinhos para o Administrador e para quem tiver operações do Financeiro, de Compras, Vendas ou Notas marcadas.</Text>
        </>
      )}

      {liberado && !admin && (
        <>
          {/* V127: caixinhas do que a pessoa pode abrir, marcadas pelo Produtor ou pelo Administrador */}
          <Secao titulo="Agendas" />
          <View style={estilos.caixas}>
            <Caixinha rotulo="Produtor" detalhe="A agenda do Produtor" marcado={agendas.includes('produtor')} aoMudar={(m) => marcarAgenda('produtor', m)} />
            <Caixinha rotulo="Administrador" detalhe="A agenda do administrador do sistema" marcado={agendas.includes('admin')} aoMudar={(m) => marcarAgenda('admin', m)} />
            <Caixinha rotulo="Escritório" detalhe="A agenda do Escritório" marcado={agendas.includes('escritorio')} aoMudar={(m) => marcarAgenda('escritorio', m)} />
            <Caixinha rotulo="De todas as fazendas" detalhe="As agendas de todas as fazendas, inclusive as cadastradas depois" marcado={agendas.includes('todas')} aoMudar={(m) => marcarAgenda('todas', m)} />
            <Caixinha
              rotulo="Só da sua fazenda"
              detalhe={nomesSuas.length ? `A agenda de: ${nomesSuas.join(', ')}` : 'Marque a fazenda dela acima'}
              marcado={agendas.includes('sua')}
              aoMudar={(m) => marcarAgenda('sua', m)}
            />
          </View>
          <Text style={estilos.nota}>
            {agendas.length
              ? 'Abre e anota nas agendas marcadas, e pode enviar tarefa para as outras.'
              : 'Sem agenda marcada: não participa das agendas (não abre nenhuma nem envia tarefa).'}
          </Text>

          {/* V250: cada operação de cada aba: Não abre, Consulta (só a aba Consultar) ou Abre (lança, altera e consulta) */}
          <Secao titulo="Sistema e App de Campo" />
          <AcessosOperacoes valor={acessos} aoMudar={setAcessos} />
          {erros.acessos && <Aviso tipo="erro" texto={erros.acessos} />}
          <Text style={estilos.nota}>
            Toque na aba para ver as operações. Não abre: some do menu. Consulta: abre só a aba Consultar. Abre: lança, altera e consulta.
            Quem tiver só o App de Campo entra direto nele (funciona sem sinal). Compras, Vendas, Notas e o Financeiro liberam também os saldos, o Administrativo e o Particular.
          </Text>
        </>
      )}

      {emailEditado && pessoa?.situacao !== 'convite' && podeBloquear(papel) && (
        <Interruptor
          rotulo="Acesso liberado"
          descricao={liberado ? 'Pode entrar nas fazendas marcadas.' : 'Bloqueado: não entra em nenhuma fazenda. O que ela lançou continua guardado.'}
          valor={liberado}
          aoMudar={setLiberado}
        />
      )}

      <Botao titulo={emailEditado ? 'Salvar alterações' : 'Liberar acesso'} onPress={salvar} carregando={salvando} />
      {pessoa?.situacao === 'convite' && !podeBloquear(papel) && <Botao titulo="Cancelar liberação" tipo="perigo" onPress={removerPendente} />}
      {pessoa && podeBloquear(papel) && <Botao titulo="Excluir acesso" tipo="perigo" onPress={excluir} carregando={salvando} />}
      {pessoa && pessoa.situacao !== 'convite' && <DefinirSenha email={pessoa.email} nome={pessoa.nome} />}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nome: { fontSize: tam.subtitulo, fontWeight: '700', color: cores.texto },
  situacao: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  sugestoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sugestao: { borderWidth: 1, borderColor: cores.borda, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  sugestaoSel: { backgroundColor: cores.primaria, borderColor: cores.primaria },
  sugestaoTexto: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  caixas: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 12, paddingVertical: 6 },
});

/** Do que está gravado no banco para as caixinhas. Linhas de fazenda iguais às fazendas da pessoa = "Só da sua fazenda"; todas = "De todas". */
function caixinhasDasAgendas(linhas: { agenda: string; fazenda_id: string | null }[], suas: string[], todasFazendas: string[]): string[] {
  const c = new Set<string>();
  for (const l of linhas) if (['produtor', 'admin', 'escritorio'].includes(l.agenda)) c.add(l.agenda);
  if (linhas.some((l) => l.agenda === 'todas_fazendas')) c.add('todas');
  const daFazenda = linhas.filter((l) => l.agenda === 'fazenda' && l.fazenda_id).map((l) => l.fazenda_id!);
  if (daFazenda.length && !c.has('todas')) {
    const soAsSuas = daFazenda.every((f) => suas.includes(f));
    c.add(soAsSuas ? 'sua' : daFazenda.length >= todasFazendas.length ? 'todas' : 'sua');
  }
  return [...c];
}

/** V250: cadastro antigo (por aba) convertido em operações marcadas, para o Produtor ajustar. */
function mapaDaRegraAntiga(p: Pessoa): MapaAcessos {
  const m: MapaAcessos = {};
  for (const a of ABAS_ACESSO) for (const o of a.ops) if (nivelOperacao(p, a.chave, o.chave)) m[`${a.chave}.${o.chave}`] = 'abre';
  return m;
}
