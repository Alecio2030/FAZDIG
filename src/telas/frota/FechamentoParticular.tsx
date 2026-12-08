import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoMoeda from '../../componentes/CampoMoeda';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, formatarQtd, lerNumero, moedaParaCampo } from '../../lib/formatos';
import { partesBR } from '../../lib/frotaUso';
import { cores, tam } from '../../tema';

/** Soma dias a uma data aaaa-mm-dd e devolve dd/mm/aaaa. */
function venceEm(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return doBanco(d.toISOString());
}

/**
 * V239: fechamento do dia do uso PARTICULAR de um veículo.
 * Soma as saídas do dia (km e valor do combustível por km). Se for cobrar: Contas a receber de quem paga,
 * a crédito da despesa de combustível do bem (ressarcimento, não receita). Sem cobrança: só registro.
 * Fechar de novo refaz; "Reabrir" desfaz o lançamento.
 */
export default function FechamentoParticular({
  fazendaId,
  veiculoId,
  nomeVeiculo,
  dia,
  semFin,
  aoConcluir,
  aoVoltar,
}: {
  fazendaId: string;
  veiculoId: string;
  nomeVeiculo: string;
  dia: string; // aaaa-mm-dd
  semFin: boolean;
  aoConcluir: (msg: string) => void;
  aoVoltar: () => void;
}) {
  const [saidas, setSaidas] = useState<any[] | null>(null);
  const [fech, setFech] = useState<any | null>(null);
  const [cobrar, setCobrar] = useState<string[]>(['nao']);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [valor, setValor] = useState('');
  const [receber, setReceber] = useState<string[]>(['prazo']);
  const [contaId, setContaId] = useState<string | null>(null);
  const [prazoDias, setPrazoDias] = useState('30');
  const [venc, setVenc] = useState(venceEm(dia, 30));
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [us, fs, ult] = await Promise.all([
          consulta<any[]>(
            supabase
              .from('frota_usos')
              .select('id, numero, inicio_em, fim_em, leitura_inicio, leitura_fim, quantidade, preco, valor, quem_usa, motorista_nome, descricao')
              .eq('fazenda_id', fazendaId)
              .eq('veiculo_id', veiculoId)
              .eq('tipo', 'particular')
              .gte('inicio_em', `${dia}T00:00:00-03:00`)
              .lte('inicio_em', `${dia}T23:59:59-03:00`)
              .order('inicio_em'),
          ),
          consulta<any[]>(supabase.from('frota_uso_fechamentos').select('*').eq('veiculo_id', veiculoId).eq('data', dia)),
          consulta<any[]>(supabase.from('frota_uso_fechamentos').select('cobrar, pessoa_id').eq('veiculo_id', veiculoId).neq('data', dia).order('data', { ascending: false }).limit(1)),
        ]);
        setSaidas(us);
        const f = fs[0] ?? null;
        setFech(f);
        const base = f ?? ult[0];
        if (base) {
          setCobrar([base.cobrar ? 'sim' : 'nao']);
          setPessoaId(base.pessoa_id ?? null);
        }
        if (f) {
          if (Number(f.valor) !== Number(f.valor_calculado)) setValor(moedaParaCampo(f.valor));
          setReceber([f.avista ? 'avista' : 'prazo']);
          setContaId(f.conta_bancaria_id);
          if (f.vencimento) {
            setVenc(doBanco(f.vencimento));
            setPrazoDias('');
          }
          setObs(f.observacoes ?? '');
        }
      } catch (e) {
        setErro(traduzirErro(e));
        setSaidas([]);
      }
    })();
  }, [fazendaId, veiculoId, dia]);

  useEffect(() => {
    const d = Number(prazoDias.replace(/\D/g, ''));
    if (prazoDias.trim() !== '' && d >= 0) setVenc(venceEm(dia, d));
  }, [prazoDias, dia]);

  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.filter((c) => !c.fazenda_id || c.fazenda_id === fazendaId).map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, [fazendaId]);

  if (!saidas) return <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />;

  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : Number(u.quantidade ?? 0));
  const kmTotal = saidas.reduce((s, u) => s + kmDe(u), 0);
  const valorCalc = Math.round(saidas.reduce((s, u) => s + Number(u.valor ?? 0), 0) * 100) / 100;
  const fora = saidas.filter((u) => !u.fim_em);
  const vai = cobrar[0] === 'sim';
  const valorFinal = lerNumero(valor) ?? valorCalc;

  async function fechar() {
    setErro(null);
    if (fora.length) return setErro(`A saída nº ${fora[0].numero} ainda não retornou. Dê o retorno antes de fechar o dia.`);
    if (vai && valorFinal > 0) {
      if (!pessoaId) return setErro('Informe quem vai pagar.');
      if (receber[0] === 'avista' && !contaId) return setErro('Escolha o caixa ou o banco onde entrou o dinheiro.');
      if (receber[0] === 'prazo' && !dataValida(venc)) return setErro('Informe o prazo (dias ou vencimento).');
    }
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('fechar_particular_dia', {
      p: {
        fazenda_id: fazendaId,
        veiculo_id: veiculoId,
        data: dia,
        cobrar: vai,
        pessoa_id: vai ? pessoaId : null,
        valor: vai && valor.trim() ? valorFinal : null,
        avista: receber[0] === 'avista',
        conta_bancaria_id: receber[0] === 'avista' ? contaId : null,
        vencimento: receber[0] === 'prazo' && dataValida(venc) ? paraBanco(venc) : null,
        observacoes: obs,
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const x = r as { numero: number; saidas: number; km: number; valor: number; lancado: string | null; recebido: string | null };
    aoConcluir(
      `Dia ${doBanco(dia)} de ${nomeVeiculo} fechado (fechamento nº ${x.numero}): ${x.saidas} saída(s), ${formatarQtd(Number(x.km), 1)} km, ${formatarMoeda(Number(x.valor))} de combustível. ` +
        (x.lancado
          ? x.recebido
            ? `Recebido na hora, a crédito da despesa de combustível.`
            : `Lançado no Contas a receber, a crédito da despesa de combustível.`
          : 'Sem cobrança: só registro.'),
    );
  }

  function reabrir() {
    Alert.alert('Reabrir o dia', `Desfazer o fechamento nº ${fech?.numero}? O que ele lançou no Contas a receber sai junto; as saídas continuam.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Reabrir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('reabrir_particular_dia', { p_id: fech.id });
          if (error) return setErro(traduzirErro(error));
          aoConcluir(`Fechamento nº ${fech.numero} desfeito: o dia ${doBanco(dia)} de ${nomeVeiculo} está aberto.`);
        },
      },
    ]);
  }

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Secao titulo={`Fechamento do dia · ${nomeVeiculo} · ${doBanco(dia)}`} />
      {fech && <Text style={estilos.nota}>Dia já fechado (fechamento nº {fech.numero}). Fechar de novo refaz o lançamento.</Text>}
      <View style={estilos.caixa}>
        {saidas.map((u) => {
          const i = partesBR(u.inicio_em);
          const f = partesBR(u.fim_em);
          return (
            <View key={u.id} style={estilos.par}>
              <Text style={estilos.parA}>
                Saída nº {u.numero} · {i.hora} → {u.fim_em ? f.hora : 'FORA'}
                {u.motorista_nome || u.quem_usa ? ` · ${u.motorista_nome ?? u.quem_usa}` : ''}
                {u.descricao ? ` · ${u.descricao}` : ''}
              </Text>
              <Text style={estilos.parB}>
                {formatarQtd(kmDe(u), 1)} km{Number(u.valor) > 0 ? ` · ${formatarMoeda(Number(u.valor))}` : ''}
              </Text>
            </View>
          );
        })}
        <View style={[estilos.par, { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 6 }]}>
          <Text style={[estilos.parA, { fontWeight: '800', color: cores.texto }]}>Total do dia ({saidas.length} saída{saidas.length === 1 ? '' : 's'})</Text>
          <Text style={[estilos.parB, { fontWeight: '800' }]}>
            {formatarQtd(kmTotal, 1)} km · {formatarMoeda(valorCalc)}
          </Text>
        </View>
        {saidas.some((u) => u.fim_em && !(Number(u.preco) > 0)) && <Text style={estilos.alerta}>Há saída sem combustível por km: abra a saída e informe o consumo ou o preço.</Text>}
      </View>
      {fora.length > 0 && <Text style={estilos.alerta}>Ainda fora: saída nº {fora.map((u) => u.numero).join(', ')}. Dê o retorno para fechar o dia.</Text>}

      <Escolha
        rotulo="Vai cobrar o combustível?"
        opcoes={[
          { valor: 'sim', rotulo: 'Sim (Contas a receber)' },
          { valor: 'nao', rotulo: 'Não (só registro)' },
        ]}
        valor={cobrar}
        aoMudar={(v) => v.length && setCobrar(v)}
      />
      {vai ? (
        <>
          <Text style={estilos.nota}>É ressarcimento: entra a crédito da despesa de combustível do bem, não como receita.</Text>
          <CampoPessoaBusca rotulo="Quem vai pagar *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" />
          <CampoMoeda rotulo={`Valor total (calculado ${formatarNumero(valorCalc, 2)}; pode alterar)`} valor={valor || moedaParaCampo(valorCalc)} aoMudar={setValor} />
          <Escolha
            rotulo="Recebimento"
            opcoes={[{ valor: 'prazo', rotulo: 'A receber' }, ...(semFin ? [] : [{ valor: 'avista', rotulo: 'Recebi na hora' }])]}
            valor={receber}
            aoMudar={(v) => v.length && setReceber(v)}
          />
          {receber[0] === 'avista' ? (
            <SeletorLista rotulo="Onde entrou o dinheiro *" valorId={contaId} aoMudar={setContaId} carregar={carregarBancos} />
          ) : (
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Prazo (dias)" value={prazoDias} onChangeText={(t) => setPrazoDias(t.replace(/\D/g, ''))} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1.3 }}>
                <CampoData rotulo="Vencimento *" valor={venc} aoMudar={(v) => (setVenc(v), setPrazoDias(''))} />
              </View>
            </View>
          )}
        </>
      ) : (
        <Text style={estilos.nota}>Sem cobrança: fica só o registro dos km e do valor do combustível do dia.</Text>
      )}
      <Campo rotulo="Observações do fechamento" value={obs} onChangeText={setObs} />
      <Botao titulo={fech ? 'Refazer o fechamento' : 'Fechar o dia'} onPress={fechar} carregando={salvando} />
      {fech && <Botao titulo="Reabrir o dia (desfazer)" tipo="perigo" onPress={reabrir} />}
      <Botao titulo="Voltar" tipo="secundario" onPress={aoVoltar} />
    </>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  alerta: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.erro },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 10, gap: 6 },
  par: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  parA: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  parB: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
});
