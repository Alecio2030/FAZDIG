import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Secao from '../../componentes/Secao';
import Botao from '../../componentes/Botao';
import CampoData from '../../componentes/CampoData';
import { Alert } from '../../lib/alerta';
import { supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../../lib/datas';
import { formatarMoeda } from '../../lib/formatos';
import { ROTULO_SITUACAO, diaMes, encerrarPeriodo, lerEncerramento, listarPeriodos, reabrirPeriodo, salvarEncerramento, type PeriodoApuracao } from '../../lib/apuracao';
import type { Papel } from '../../lib/acessos';
import { cores, tam } from '../../tema';

/**
 * V260: Financeiro › Períodos de apuração.
 * O período encerra todo ano no dia e mês definidos com o Produtor Master. Encerrar guarda o resultado das contas 3 e 4
 * e trava o que tem data até o fim do período; só o Produtor Master encerra, reabre e muda a data.
 */
export default function PeriodosApuracao() {
  const [papel, setPapel] = useState<Papel | null>(null);
  const [encerramento, setEncerramento] = useState<string | null>(null);
  const [novaData, setNovaData] = useState('');
  const [periodos, setPeriodos] = useState<PeriodoApuracao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const { data: meu } = await supabase.rpc('meu_papel_acesso');
      setPapel((meu as Papel) ?? null);
      const enc = await lerEncerramento();
      setEncerramento(enc);
      setNovaData(enc ? doBanco(enc) : '');
      setPeriodos(enc ? await listarPeriodos() : []);
    } catch (e) {
      setErro(traduzirErro(e));
      setPeriodos([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const podeMexer = papel === 'sistema' || papel === 'master';

  async function gravarData() {
    setErro(null);
    setAviso(null);
    if (!dataValida(novaData)) return setErro('Informe a data do encerramento (dd/mm/aaaa).');
    setOcupado(true);
    try {
      await salvarEncerramento(paraBanco(novaData)!);
      setAviso(`Período de apuração definido: encerra todo ano em ${novaData.slice(0, 5)}.`);
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    }
    setOcupado(false);
  }

  function encerrar(p: PeriodoApuracao) {
    Alert.alert(
      'Encerrar o período',
      `Encerrar o período ${textoPeriodo(p)}?\n\nO resultado (${formatarMoeda(p.resultado)}) fica guardado e tudo o que tem data até ${doBanco(p.fim)} fica travado: não pode ser lançado, alterado nem excluído. Antes, confira se as notas e despesas do período já foram lançadas. Se for preciso, você pode reabrir depois.`,
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Encerrar',
          onPress: async () => {
            setOcupado(true);
            try {
              await encerrarPeriodo(p.fim);
              setAviso(`Período ${textoPeriodo(p)} encerrado. O período seguinte já está em aberto.`);
              await carregar();
            } catch (e) {
              setErro(traduzirErro(e));
            }
            setOcupado(false);
          },
        },
      ],
    );
  }

  function reabrir(p: PeriodoApuracao) {
    Alert.alert('Reabrir o período', `Reabrir o período ${textoPeriodo(p)}? Os lançamentos até ${doBanco(p.fim)} voltam a poder ser alterados, e o resultado volta a ser calculado. A reabertura fica registrada.`, [
      { text: 'Voltar', style: 'cancel' },
      {
        text: 'Reabrir',
        style: 'destructive',
        onPress: async () => {
          setOcupado(true);
          try {
            await reabrirPeriodo(p.fim);
            setAviso(`Período ${textoPeriodo(p)} reaberto.`);
            await carregar();
          } catch (e) {
            setErro(traduzirErro(e));
          }
          setOcupado(false);
        },
      },
    ]);
  }

  if (periodos === null) {
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );
  }

  const ultimoEncerrado = [...periodos].reverse().find((p) => p.situacao === 'encerrado');
  const proximoEncerrar = periodos.find((p) => p.situacao === 'a_encerrar');

  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}

      <Secao titulo="Encerramento do período" />
      <Text style={estilos.nota}>
        O resultado (receitas e custos, contas 3 e 4) é apurado por período. No dia informado o período termina e, no dia seguinte, começa o próximo; isso se repete todo ano. Contas a pagar e a receber, bancos, estoques, rebanho e bens continuam normalmente.
      </Text>
      {encerramento ? (
        <Text style={estilos.destaque}>Encerra todo ano em {diaMes(encerramento)}.</Text>
      ) : (
        <Aviso tipo="info" texto={podeMexer ? 'Informe a data do encerramento do período de apuração.' : 'O Produtor Master ainda não definiu o período de apuração.'} />
      )}
      {podeMexer && (
        <>
          <CampoData rotulo={encerramento ? 'Mudar a data do encerramento' : 'Encerramento do período *'} valor={novaData} aoMudar={setNovaData} />
          {(!encerramento || paraBanco(novaData) !== encerramento) && <Botao titulo="Gravar a data" onPress={gravarData} carregando={ocupado} />}
        </>
      )}

      {periodos.length > 0 && <Secao titulo="Períodos" />}
      {periodos.map((p) => (
        <View key={p.fim} style={[estilos.cartao, p.situacao === 'a_encerrar' && { borderColor: cores.erro }]}>
          <View style={estilos.linha}>
            <Text style={estilos.titulo}>{textoPeriodo(p)}</Text>
            <Text style={[estilos.situacao, p.situacao === 'a_encerrar' && { color: cores.erro }, p.situacao === 'aberto' && { color: cores.primaria }]}>{ROTULO_SITUACAO[p.situacao]}</Text>
          </View>
          <Valor rotulo="Receitas" valor={p.receitas} />
          <Valor rotulo="(–) Custos e despesas" valor={p.custos} />
          <Valor rotulo="(=) Resultado" valor={p.resultado} forte />
          {p.situacao === 'encerrado' && p.encerrado_em && (
            <Text style={estilos.nota}>
              Encerrado em {doBanco(p.encerrado_em.slice(0, 10))}
              {p.encerrado_por ? ` por ${p.encerrado_por}` : ''}. Valores guardados no encerramento.
            </Text>
          )}
          {p.situacao !== 'encerrado' && <Text style={estilos.nota}>{p.situacao === 'aberto' ? 'Até hoje; muda a cada lançamento.' : 'Valores de agora; ficam guardados ao encerrar.'}</Text>}
          {podeMexer && proximoEncerrar?.fim === p.fim && <Botao titulo="Encerrar este período" onPress={() => encerrar(p)} carregando={ocupado} />}
          {podeMexer && ultimoEncerrado?.fim === p.fim && <Botao titulo="Reabrir" tipo="texto" onPress={() => reabrir(p)} carregando={ocupado} />}
        </View>
      ))}
      {!podeMexer && periodos.length > 0 && <Text style={estilos.nota}>Só o Produtor Master encerra, reabre e muda a data do período.</Text>}
    </Tela>
  );
}

function textoPeriodo(p: PeriodoApuracao) {
  return `${p.inicio ? doBanco(p.inicio) : 'início'} a ${doBanco(p.fim)}`;
}

function Valor({ rotulo, valor, forte }: { rotulo: string; valor: number; forte?: boolean }) {
  return (
    <View style={estilos.linha}>
      <Text style={[estilos.rotulo, forte && { fontWeight: '700', color: cores.texto }]}>{rotulo}</Text>
      <Text style={[estilos.valor, forte && { fontWeight: '700' }, forte && valor < 0 && { color: cores.erro }]}>{formatarMoeda(valor)}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
  destaque: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 4 },
  linha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  titulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto, flexShrink: 1 },
  situacao: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  rotulo: { fontSize: tam.texto, color: cores.textoSuave },
  valor: { fontSize: tam.texto, color: cores.texto },
});
