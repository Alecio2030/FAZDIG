import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import CampoData from '../../componentes/CampoData';
import Busca from '../../componentes/Busca';
import Escolha from '../../componentes/Escolha';
import ListaMarcar from '../../componentes/ListaMarcar';
import TotaisTitulos from '../../componentes/TotaisTitulos';
import { useSessao } from '../../contexto/SessaoContext';
import { eDono } from '../../lib/acessos';
import { buscarAutorizacao, type Autorizacao } from '../../lib/autorizacao';
import { dataValida, hojeBanco, paraBanco } from '../../lib/datas';
import { formatarMoeda } from '../../lib/formatos';
import { perguntar } from '../../lib/perguntar';
import { somarDias } from '../../lib/reproducao';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { CAMPOS_TITULO, cabecalhoTitulo, saldoTitulo, type Titulo } from '../../lib/titulos';
import { TODAS, filtrarUnidade, nomeUnidade, opcoesFiltroUnidade } from '../../lib/unidades';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** V294 · Aba Autorizar (só no Contas a pagar): liga ou não a exigência e autoriza, vários de uma vez, o que pode ser pago. */
export default function AutorizarTitulos({ aoMudar }: { aoMudar?: () => void }) {
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva, fazendas } = useSessao();
  const dono = eDono(fazendaAtiva?.perfil);
  const [unidade, setUnidade] = useState<string[]>([TODAS]);
  const und = unidade[0];
  const [aut, setAut] = useState<Autorizacao | null>(null);
  const [abertos, setAbertos] = useState<Titulo[] | null>(null);
  const [ver, setVer] = useState<string[]>(['semana']);
  const [ate, setAte] = useState('');
  const [credor, setCredor] = useState('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const hoje = hojeBanco();

  const carregar = useCallback(async () => {
    try {
      const [a, ts] = await Promise.all([
        buscarAutorizacao(),
        consulta<Titulo[]>(filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', 'pagar').in('situacao', ['aberto', 'parcial']), und).order('data_vencimento').order('numero').limit(3000)),
      ]);
      setAut(a);
      setAbertos(ts);
      setMarcados([]);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [und]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  async function mudarExigencia(exige: boolean) {
    if (exige === aut?.exige) return;
    setErro(null);
    setAviso(null);
    const ok = await perguntar(
      exige ? 'Exigir autorização para pagar?' : 'Deixar de exigir autorização?',
      exige ? 'Quem não é Produtor nem Administrador só consegue pagar os títulos que forem autorizados aqui. Vale para todas as contas a pagar em aberto.' : 'O pagamento fica livre e depois vai para a aba Aprovar.',
      exige ? 'Exigir' : 'Deixar livre',
      'Voltar',
    );
    if (!ok) return;
    const { error } = await supabase.rpc('definir_exige_autorizacao', { p_exige: exige });
    if (error) return setErro(traduzirErro(error));
    await carregar();
    aoMudar?.();
  }

  async function gravar(retirar: boolean) {
    setErro(null);
    setAviso(null);
    if (!escolhidos.length) return setErro('Marque os títulos.');
    const n = escolhidos.length;
    const quantos = `${n} ${n === 1 ? 'título' : 'títulos'}`;
    if (!(await perguntar(retirar ? `Retirar a autorização de ${quantos}?` : `Autorizar o pagamento de ${quantos}?`, `Total: ${formatarMoeda(soma(escolhidos))}`, retirar ? 'Retirar' : 'Autorizar', 'Voltar'))) return;
    setSalvando(true);
    const { error } = await supabase.rpc(retirar ? 'retirar_autorizacao' : 'autorizar_titulos', { p_ids: escolhidos.map((t) => t.id) });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    setAviso(retirar ? `Autorização retirada de ${quantos}.` : `${quantos} ${n === 1 ? 'autorizado' : 'autorizados'} para pagamento: ${formatarMoeda(soma(escolhidos))}.`);
    await carregar();
  }

  const soma = (l: Titulo[]) => l.reduce((s, t) => s + saldoTitulo(t), 0);
  const falta = (abertos ?? []).filter((t) => !aut?.autorizados.has(t.id));
  const jaAut = (abertos ?? []).filter((t) => aut?.autorizados.has(t.id));
  const visiveis =
    ver[0] === 'autorizados'
      ? jaAut
      : ver[0] === 'vencidos'
        ? falta.filter((t) => t.data_vencimento < hoje)
        : ver[0] === 'mais'
          ? falta.filter((t) => (!dataValida(ate) || t.data_vencimento <= paraBanco(ate)!) && (!credor.trim() || semAcento(`${cabecalhoTitulo(t).titulo} ${t.descricao ?? ''}`).includes(semAcento(credor.trim()))))
          : falta.filter((t) => t.data_vencimento >= hoje && t.data_vencimento <= somarDias(hoje, 7));
  // só conta como marcado o que está na tela
  const escolhidos = visiveis.filter((t) => marcados.includes(t.id));
  const retirar = ver[0] === 'autorizados';
  const pedirFiltro = ver[0] === 'mais' && !dataValida(ate) && !credor.trim();

  if (!aut || !abertos)
    return erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />;

  return (
    <>
      {dono && (
        <View style={estilos.quadro}>
          <Escolha
            rotulo="Exigir autorização antes de pagar?"
            opcoes={[
              { valor: 'nao', rotulo: 'Não, pagamento livre' },
              { valor: 'sim', rotulo: 'Sim, só paga autorizado' },
            ]}
            valor={[aut.exige ? 'sim' : 'nao']}
            aoMudar={(v) => v[0] && mudarExigencia(v[0] === 'sim')}
          />
          <Text style={estilos.nota}>{aut.exige ? 'Produtor e Administrador pagam sem precisar de autorização. Os demais, só o que estiver autorizado.' : 'Quem tem acesso ao Financeiro paga e o pagamento vai para a aba Aprovar.'}</Text>
        </View>
      )}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {!aut.exige ? null : (
        <>
          <Escolha rotulo="De qual unidade" opcoes={opcoesFiltroUnidade(fazendas)} valor={unidade} aoMudar={setUnidade} />
          <Escolha
            rotulo="Mostrar"
            opcoes={[
              { valor: 'semana', rotulo: 'Hoje e mais 7 dias' },
              { valor: 'vencidos', rotulo: 'Vencidas' },
              { valor: 'mais', rotulo: 'Por vencimento ou credor' },
              { valor: 'autorizados', rotulo: `Já autorizadas (${jaAut.length})` },
            ]}
            valor={ver}
            aoMudar={(v) => {
              if (!v[0]) return;
              setVer(v);
              setMarcados([]);
            }}
          />
          {ver[0] === 'mais' && (
            <>
              <CampoData rotulo="Vencendo até" valor={ate} aoMudar={setAte} />
              <Busca valor={credor} aoMudar={setCredor} dica="Nome do credor" />
            </>
          )}
          {pedirFiltro ? (
            <Text style={estilos.dica}>Informe o vencimento, o credor ou os dois.</Text>
          ) : !visiveis.length ? (
            <Text style={estilos.dica}>{retirar ? 'Nenhum título autorizado em aberto.' : 'Nenhum título esperando autorização aqui.'}</Text>
          ) : (
            <>
              <TotaisTitulos
                linhas={[
                  { rotulo: retirar ? 'Autorizados' : 'Falta autorizar', valor: soma(visiveis), detalhe: `${visiveis.length} ${visiveis.length === 1 ? 'título' : 'títulos'}` },
                  ...(dono ? [{ rotulo: 'Marcados', valor: soma(escolhidos), detalhe: `${escolhidos.length} ${escolhidos.length === 1 ? 'título' : 'títulos'}`, forte: true }] : []),
                ]}
              />
              <ListaMarcar
                soVer={!dono}
                marcados={marcados}
                aoMarcar={setMarcados}
                aoAbrir={(id) => navegacao.navigate('TituloDetalhe', { id })}
                itens={visiveis.map((t) => ({ id: t.id, titulo: cabecalhoTitulo(t).titulo, linhas: [...cabecalhoTitulo(t).linhas, nomeUnidade(t.fazenda_id, fazendas)], valor: saldoTitulo(t) }))}
              />
              {dono && escolhidos.length > 0 && (
                <Botao titulo={`${retirar ? 'Retirar autorização' : 'Autorizar'} ${escolhidos.length} · ${formatarMoeda(soma(escolhidos))}`} tipo={retirar ? 'secundario' : 'primario'} onPress={() => gravar(retirar)} carregando={salvando} />
              )}
              {!retirar && <Text style={estilos.nota}>Se depois o valor aumentar ou o credor mudar, o título precisa de nova autorização.</Text>}
            </>
          )}
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  quadro: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
