import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarQtd } from '../../lib/formatos';
import { partesBR } from '../../lib/frotaUso';
import { cores, tam } from '../../tema';

/** Soma dias a uma data aaaa-mm-dd e devolve dd/mm/aaaa. */
function venceEm(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return doBanco(d.toISOString());
}

/**
 * V239/V240: encerramento do lançamento do dia do uso PARTICULAR de um veículo.
 * A cobrança vem de cada saída (quem paga, só o combustível ou valor por km, prazo). Aqui soma km e valores e lança:
 * um título no Contas a receber por pagador, a crédito da despesa de combustível do bem (ressarcimento, não receita).
 * Sem encerrar, o sistema fecha sozinho às 23:59. Encerrar de novo refaz; "Reabrir" desfaz o lançamento.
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
  const [receber, setReceber] = useState<string[]>(['prazo']);
  const [contaId, setContaId] = useState<string | null>(null);
  const [venc, setVenc] = useState('');
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [us, fs] = await Promise.all([
          consulta<any[]>(
            supabase
              .from('frota_usos')
              .select('id, numero, saida_seq, inicio_em, fim_em, leitura_inicio, leitura_fim, quantidade, preco, valor, ressarcir, cobranca, prazo_dias, quem_usa, motorista_nome, descricao, pessoa:pessoas!frota_usos_pessoa_id_fkey ( nome )')
              .eq('fazenda_id', fazendaId)
              .eq('veiculo_id', veiculoId)
              .eq('tipo', 'particular')
              .gte('inicio_em', `${dia}T00:00:00-03:00`)
              .lte('inicio_em', `${dia}T23:59:59-03:00`)
              .order('saida_seq'),
          ),
          consulta<any[]>(supabase.from('frota_uso_fechamentos').select('*').eq('veiculo_id', veiculoId).eq('data', dia)),
        ]);
        setSaidas(us);
        const f = fs[0] ?? null;
        setFech(f);
        if (f) {
          setReceber([f.avista ? 'avista' : 'prazo']);
          setContaId(f.conta_bancaria_id);
          if (f.vencimento) setVenc(doBanco(f.vencimento));
          setObs(f.observacoes ?? '');
        }
      } catch (e) {
        setErro(traduzirErro(e));
        setSaidas([]);
      }
    })();
  }, [fazendaId, veiculoId, dia]);

  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.filter((c) => !c.fazenda_id || c.fazenda_id === fazendaId).map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, [fazendaId]);

  if (!saidas) return <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />;

  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : Number(u.quantidade ?? 0));
  const kmTotal = saidas.reduce((s, u) => s + kmDe(u), 0);
  const valorCalc = Math.round(saidas.reduce((s, u) => s + Number(u.valor ?? 0), 0) * 100) / 100;
  const fora = saidas.filter((u) => !u.fim_em);
  // um título por pagador, pelo prazo das saídas (o maior)
  const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
  const pagadores: Record<string, { nome: string; valor: number; km: number; prazo: number }> = {};
  for (const u of saidas) {
    if (!u.ressarcir || !(Number(u.valor) > 0)) continue;
    const k = um(u.pessoa)?.nome ?? '—';
    const p = (pagadores[k] = pagadores[k] ?? { nome: k, valor: 0, km: 0, prazo: 0 });
    p.valor += Number(u.valor);
    p.km += kmDe(u);
    p.prazo = Math.max(p.prazo, Number(u.prazo_dias ?? 30));
  }
  const listaPag = Object.values(pagadores);
  const cobrado = Math.round(listaPag.reduce((s, p) => s + p.valor, 0) * 100) / 100;
  const vai = cobrado > 0;

  async function fechar() {
    setErro(null);
    if (fora.length) return setErro(`A Saída ${fora[0].saida_seq} ainda não retornou. Dê o retorno antes de encerrar o uso.`);
    if (vai) {
      if (receber[0] === 'avista' && !contaId) return setErro('Escolha o caixa ou o banco onde entrou o dinheiro.');
      if (receber[0] === 'prazo' && venc.trim() && !dataValida(venc)) return setErro('Confira o vencimento (ou deixe em branco para usar o prazo das saídas).');
    }
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('fechar_particular_dia', {
      p: {
        fazenda_id: fazendaId,
        veiculo_id: veiculoId,
        data: dia,
        avista: receber[0] === 'avista',
        conta_bancaria_id: receber[0] === 'avista' ? contaId : null,
        vencimento: receber[0] === 'prazo' && venc.trim() && dataValida(venc) ? paraBanco(venc) : null,
        observacoes: obs,
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const x = r as { numero: number; saidas: number; km: number; cobrado: number; titulos: number; lancado: string | null; recebido: string | null };
    aoConcluir(
      `Uso nº ${x.numero} (${nomeVeiculo} · ${doBanco(dia)}) encerrado: ${x.saidas} saída(s), ${formatarQtd(Number(x.km), 1)} km. ` +
        (x.lancado
          ? `${formatarMoeda(Number(x.cobrado))} ${x.recebido ? 'recebidos na hora' : `no Contas a receber (${x.titulos} título${x.titulos === 1 ? '' : 's'})`}, a crédito da despesa de combustível.`
          : 'Sem cobrança: só registro.'),
    );
  }

  function reabrir() {
    Alert.alert('Reabrir o uso', `Reabrir o uso nº ${fech?.numero}? O que ele lançou no Contas a receber sai junto; as saídas continuam.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Reabrir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('reabrir_particular_dia', { p_id: fech.id });
          if (error) return setErro(traduzirErro(error));
          aoConcluir(`Uso nº ${fech.numero} reaberto (${nomeVeiculo} · ${doBanco(dia)}).`);
        },
      },
    ]);
  }

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Secao titulo={`Uso nº ${fech?.numero ?? ''} · ${nomeVeiculo} · ${doBanco(dia)}`} />
      {fech?.encerrado ? (
        <Text style={estilos.nota}>
          Uso encerrado{fech.automatico ? ' automaticamente às 23:59' : ''}. Encerrar de novo refaz o lançamento; uma nova saída hoje reabre o uso.
        </Text>
      ) : (
        <Text style={estilos.nota}>Uso aberto: novas saídas hoje entram nele (Saída {saidas.length + 1}…). Se não encerrar, o sistema encerra sozinho às 23:59.</Text>
      )}
      <View style={estilos.caixa}>
        {saidas.map((u) => {
          const i = partesBR(u.inicio_em);
          const f = partesBR(u.fim_em);
          return (
            <View key={u.id} style={estilos.par}>
              <Text style={estilos.parA}>
                Saída {u.saida_seq} · {i.hora} → {u.fim_em ? `retorno ${f.hora}` : 'FORA'}
                {u.motorista_nome || u.quem_usa ? ` · ${u.motorista_nome ?? u.quem_usa}` : ''}
                {u.descricao ? ` · ${u.descricao}` : ''}
              </Text>
              <Text style={estilos.parB}>
                {formatarQtd(kmDe(u), 1)} km{Number(u.valor) > 0 ? ` · ${formatarMoeda(Number(u.valor))}${u.ressarcir ? (u.cobranca === 'km' ? ' (por km)' : ' (combustível)') : ' (não cobra)'}` : ''}
              </Text>
            </View>
          );
        })}
        <View style={[estilos.par, { borderTopWidth: 1, borderTopColor: cores.borda, paddingTop: 6 }]}>
          <Text style={[estilos.parA, { fontWeight: '800', color: cores.texto }]}>Total do uso ({saidas.length} saída{saidas.length === 1 ? '' : 's'})</Text>
          <Text style={[estilos.parB, { fontWeight: '800' }]}>
            {formatarQtd(kmTotal, 1)} km · {formatarMoeda(valorCalc)}
          </Text>
        </View>
        {saidas.some((u) => u.fim_em && u.ressarcir && !(Number(u.valor) > 0)) && <Text style={estilos.alerta}>Há saída cobrada sem valor: abra a saída e informe o consumo/preço ou o valor por km.</Text>}
      </View>
      {fora.length > 0 && <Text style={estilos.alerta}>Ainda fora: Saída {fora.map((u) => u.saida_seq).join(', ')}. Dê o retorno para encerrar o uso.</Text>}

      {vai ? (
        <>
          <Secao titulo="A receber (ressarcimento de combustível)" />
          {listaPag.map((p) => (
            <View key={p.nome} style={estilos.par}>
              <Text style={estilos.parA}>
                {p.nome} · {formatarQtd(p.km, 1)} km · prazo {p.prazo} dias
              </Text>
              <Text style={estilos.parB}>{formatarMoeda(p.valor)}</Text>
            </View>
          ))}
          <Text style={estilos.nota}>Um título por pagador, a crédito da despesa de combustível do bem (não é receita).</Text>
          <Escolha
            rotulo="Recebimento"
            opcoes={[{ valor: 'prazo', rotulo: 'A receber' }, ...(semFin ? [] : [{ valor: 'avista', rotulo: 'Recebi na hora' }])]}
            valor={receber}
            aoMudar={(v) => v.length && setReceber(v)}
          />
          {receber[0] === 'avista' ? (
            <SeletorLista rotulo="Onde entrou o dinheiro *" valorId={contaId} aoMudar={setContaId} carregar={carregarBancos} />
          ) : (
            <CampoData rotulo={`Vencimento (em branco = prazo das saídas, ${venceEm(dia, listaPag[0]?.prazo ?? 30)})`} valor={venc} aoMudar={setVenc} />
          )}
        </>
      ) : (
        <Text style={estilos.nota}>Nenhuma saída cobrada: fica só o registro dos km e do valor do combustível do dia.</Text>
      )}
      <Campo rotulo="Observações do fechamento" value={obs} onChangeText={setObs} />
      <Botao titulo={fech?.encerrado ? 'Encerrar de novo (refazer)' : `Encerrar o uso nº ${fech?.numero ?? ''}`} onPress={fechar} carregando={salvando} />
      {fech?.encerrado && <Botao titulo="Reabrir o uso (desfazer o lançamento)" tipo="perigo" onPress={reabrir} />}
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
