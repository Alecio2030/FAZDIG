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
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../../lib/datas';
import { agruparDigitacao, formatarMoeda, formatarNumero, formatarQtd, lerNumero } from '../../lib/formatos';
import { combustivelKm, partesBR } from '../../lib/frotaUso';
import { cores, tam } from '../../tema';

const n = (t: string) => lerNumero(t);

/**
 * V243: fechamento do USO particular (um uso por responsável; pode haver mais de um no dia para o mesmo veículo).
 * Média de consumo (km/L) × preço médio do litro no estoque → custo por km; km rodados; litros gastos; valor total.
 * Com valor por km informado, não calcula litros nem busca o preço do litro.
 * Cobrando: um título no Contas a receber para quem paga, a crédito da despesa de combustível do bem (não é receita).
 * Sem encerrar, o sistema fecha sozinho às 23:59 com a cobrança combinada na abertura.
 */
export default function FechamentoParticular({
  fazendaId,
  fechamentoId,
  nomeVeiculo,
  semFin,
  aoConcluir,
  aoVoltar,
}: {
  fazendaId: string;
  fechamentoId: string;
  nomeVeiculo: string;
  semFin: boolean;
  aoConcluir: (msg: string) => void;
  aoVoltar: () => void;
}) {
  const [saidas, setSaidas] = useState<any[] | null>(null);
  const [fech, setFech] = useState<any | null>(null);
  const [cobrar, setCobrar] = useState<string[]>(['nao']);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [forma, setForma] = useState<string[]>(['combustivel']);
  const [precoKm, setPrecoKm] = useState('');
  const [consumo, setConsumo] = useState('');
  const [precoLitro, setPrecoLitro] = useState('');
  const [fonte, setFonte] = useState<string | null>(null);
  const [receber, setReceber] = useState<string[]>(['prazo']);
  const [contaId, setContaId] = useState<string | null>(null);
  const [prazo, setPrazo] = useState('30');
  const [venc, setVenc] = useState('');
  const [obs, setObs] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [us, f] = await Promise.all([
          consulta<any[]>(
            supabase
              .from('frota_usos')
              .select('id, saida_seq, inicio_em, fim_em, leitura_inicio, leitura_fim, quantidade, motorista_nome, quem_usa, descricao')
              .eq('fechamento_id', fechamentoId)
              .order('saida_seq'),
          ),
          consulta<any>(supabase.from('frota_uso_fechamentos').select('*').eq('id', fechamentoId).single()),
        ]);
        setSaidas(us);
        setFech(f);
        setCobrar([f.cobrar ? 'sim' : 'nao']);
        setPessoaId(f.pessoa_id);
        setForma([f.cobranca === 'km' ? 'km' : 'combustivel']);
        if (f.preco_km != null) setPrecoKm(formatarNumero(Number(f.preco_km), 2));
        if (f.prazo_dias != null) setPrazo(String(f.prazo_dias));
        setReceber([f.avista ? 'avista' : 'prazo']);
        setContaId(f.conta_bancaria_id);
        if (f.vencimento && f.encerrado) setVenc(doBanco(f.vencimento));
        setObs(f.observacoes ?? '');
        // média de consumo e preço médio do litro no estoque (os do fechamento anterior, se já foi encerrado)
        const c = await combustivelKm(f.veiculo_id, fazendaId, f.data).catch(() => null);
        const cons = f.consumo_km_l != null ? Number(f.consumo_km_l) : c?.consumo_km_l ?? null;
        const pl = f.preco_litro != null ? Number(f.preco_litro) : c?.preco_litro ?? null;
        setConsumo(cons ? formatarNumero(cons, 2) : '');
        setPrecoLitro(pl ? formatarNumero(pl, 4) : '');
        setFonte(c?.fonte_preco === 'estoque' ? `custo médio do ${c.combustivel ?? 'combustível'} no estoque` : c?.fonte_preco ? 'média dos últimos abastecimentos' : null);
      } catch (e) {
        setErro(traduzirErro(e));
        setSaidas([]);
      }
    })();
  }, [fazendaId, fechamentoId]);

  const carregarBancos = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('contas_bancarias').select('id, nome, banco, fazenda_id').eq('ativa', true).order('nome'));
    return d.filter((c) => !c.fazenda_id || c.fazenda_id === fazendaId).map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.banco }));
  }, [fazendaId]);

  if (!saidas || !fech) return erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 24 }} />;

  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : Number(u.quantidade ?? 0));
  const kmTotal = Math.round(saidas.reduce((s, u) => s + kmDe(u), 0) * 10) / 10;
  const fora = saidas.filter((u) => !u.fim_em);
  const porKmInf = forma[0] === 'km';
  const cons = n(consumo);
  const pl = n(precoLitro);
  const custoKm = porKmInf ? n(precoKm) : cons && pl ? Math.round((pl / cons) * 10000) / 10000 : null;
  const litros = !porKmInf && cons ? Math.round((kmTotal / cons) * 100) / 100 : null;
  const valorTotal = custoKm != null ? Math.round(kmTotal * custoKm * 100) / 100 : null;
  const vai = cobrar[0] === 'sim';

  async function fechar() {
    setErro(null);
    if (fora.length) return setErro(`A Saída ${fora[0].saida_seq} ainda não retornou. Dê o retorno antes de encerrar o uso.`);
    if (porKmInf && !(n(precoKm)! > 0)) return setErro('Informe o valor por km rodado.');
    if (!porKmInf && (!(cons! > 0) || !(pl! > 0))) return setErro('Informe a média de consumo (km por litro) e o valor do litro.');
    if (vai) {
      if (!pessoaId) return setErro('Informe quem vai pagar.');
      if (receber[0] === 'avista' && !contaId) return setErro('Escolha o caixa ou o banco onde entrou o dinheiro.');
      if (receber[0] === 'prazo' && venc.trim() && !dataValida(venc)) return setErro('Confira o vencimento (ou deixe em branco para usar o prazo).');
    }
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('fechar_particular_uso', {
      p: {
        id: fechamentoId,
        cobrar: vai,
        pessoa_id: vai ? pessoaId : null,
        cobranca: forma[0],
        preco_km: porKmInf ? n(precoKm) : null,
        consumo_km_l: porKmInf ? null : cons,
        preco_litro: porKmInf ? null : pl,
        prazo_dias: Number(prazo || '30'),
        avista: vai && receber[0] === 'avista',
        conta_bancaria_id: vai && receber[0] === 'avista' ? contaId : null,
        vencimento: vai && receber[0] === 'prazo' && venc.trim() && dataValida(venc) ? paraBanco(venc) : null,
        observacoes: obs,
      },
    });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const x = r as { numero: number; saidas: number; km: number; litros: number | null; valor: number; cobrado: number; lancado: string | null; recebido: string | null };
    aoConcluir(
      `Uso nº ${x.numero} (${nomeVeiculo} · ${doBanco(fech.data)}) encerrado: ${x.saidas} saída(s), ${formatarQtd(Number(x.km), 1)} km` +
        (x.litros != null ? `, ${formatarQtd(Number(x.litros), 2)} L` : '') +
        `, valor ${formatarMoeda(Number(x.valor))}. ` +
        (x.lancado
          ? `${formatarMoeda(Number(x.cobrado))} ${x.recebido ? 'recebidos na hora' : 'no Contas a receber'}, a crédito da despesa de combustível.`
          : 'Sem cobrança: só registro.'),
    );
  }

  function reabrir() {
    Alert.alert('Reabrir o uso', `Reabrir o uso nº ${fech.numero}? O que ele lançou no Contas a receber sai junto; as saídas continuam.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Reabrir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('reabrir_particular_dia', { p_id: fech.id });
          if (error) return setErro(traduzirErro(error));
          aoConcluir(`Uso nº ${fech.numero} reaberto (${nomeVeiculo} · ${doBanco(fech.data)}).`);
        },
      },
    ]);
  }

  return (
    <>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Secao titulo={`Fechamento do uso nº ${fech.numero} · ${nomeVeiculo} · ${doBanco(fech.data)}`} />
      {fech.responsavel ? <Text style={estilos.nota}>Responsável: {fech.responsavel}</Text> : null}
      {fech.encerrado ? (
        <Text style={estilos.nota}>Uso encerrado{fech.automatico ? ' automaticamente às 23:59' : ''}. Encerrar de novo refaz o lançamento.</Text>
      ) : (
        <Text style={estilos.nota}>Uso aberto. Se não encerrar, o sistema encerra sozinho às 23:59 com a cobrança combinada na abertura.</Text>
      )}

      <TabelaSaidas saidas={saidas} />
      {fora.length > 0 && <Text style={estilos.alerta}>Ainda fora: Saída {fora.map((u) => u.saida_seq).join(', ')}. Dê o retorno para encerrar o uso.</Text>}

      <Secao titulo="Fechamento" />
      <Escolha
        rotulo="Cálculo"
        opcoes={[
          { valor: 'combustivel', rotulo: 'Combustível gasto' },
          { valor: 'km', rotulo: 'Valor por km rodado' },
        ]}
        valor={forma}
        aoMudar={(v) => v.length && setForma(v)}
      />
      {porKmInf ? (
        <>
          <Campo rotulo="Vr. por km rodado" value={precoKm} onChangeText={(t) => setPrecoKm(agruparDigitacao(t))} keyboardType="decimal-pad" />
          <View style={estilos.caixa}>
            <Par a="Km rodados" b={`${formatarQtd(kmTotal, 1)} km`} />
            <Par a="Vr. por km rodado" b={n(precoKm) != null ? formatarNumero(n(precoKm)!, 2) : '—'} />
            <Par a="Valor total" b={valorTotal != null ? formatarMoeda(valorTotal) : '—'} forte />
            <Text style={estilos.nota}>Com o valor por km informado, não calcula o combustível gasto nem busca o valor do litro.</Text>
          </View>
        </>
      ) : (
        <>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Média de consumo (km por litro)" value={consumo} onChangeText={(t) => setConsumo(agruparDigitacao(t))} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Vr. litro do combustível" value={precoLitro} onChangeText={(t) => setPrecoLitro(agruparDigitacao(t))} keyboardType="decimal-pad" />
            </View>
          </View>
          <Text style={estilos.nota}>
            Média pelos abastecimentos com hodômetro do veículo (12 meses){fonte ? `; valor do litro: ${fonte}` : ''}. Pode alterar.
          </Text>
          <View style={estilos.caixa}>
            <Par a="Média de consumo" b={cons ? `${formatarNumero(cons, 2)} km por litro` : '—'} />
            <Par a="Custo por km (vr. litro ÷ média)" b={custoKm != null ? formatarNumero(custoKm, 4) : '—'} />
            <Par a="Km rodados" b={`${formatarQtd(kmTotal, 1)} km`} />
            <Par a="Vr. litro combustível" b={pl ? formatarNumero(pl, 4) : '—'} />
            <Par a="Total de litros gastos" b={litros != null ? `${formatarQtd(litros, 2)} L` : '—'} />
            <Par a="Valor total" b={valorTotal != null ? formatarMoeda(valorTotal) : '—'} forte />
          </View>
        </>
      )}

      <Secao titulo="Cobrança" />
      <Escolha
        rotulo="Vai cobrar?"
        opcoes={[
          { valor: 'sim', rotulo: 'Sim (Contas a receber)' },
          { valor: 'nao', rotulo: 'Não (só registro)' },
        ]}
        valor={cobrar}
        aoMudar={(v) => v.length && setCobrar(v)}
      />
      {vai && (
        <>
          <CampoPessoaBusca rotulo="Quem vai pagar *" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" />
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
                <Campo rotulo="Prazo (dias)" value={prazo} onChangeText={(t) => setPrazo(t.replace(/\D/g, ''))} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1.3 }}>
                <CampoData rotulo="Vencimento (opcional)" valor={venc} aoMudar={setVenc} />
              </View>
            </View>
          )}
          <Text style={estilos.nota}>Vai ao Contas a receber a crédito da despesa de combustível do bem (ressarcimento, não é receita).</Text>
        </>
      )}
      <Campo rotulo="Observações do fechamento" value={obs} onChangeText={setObs} />
      <Botao titulo={fech.encerrado ? 'Encerrar de novo (refazer)' : `Encerrar o uso nº ${fech.numero}`} onPress={fechar} carregando={salvando} />
      {fech.encerrado && <Botao titulo="Reabrir o uso (desfazer o lançamento)" tipo="perigo" onPress={reabrir} />}
      <Botao titulo="Voltar" tipo="secundario" onPress={aoVoltar} />
    </>
  );
}

/** Saídas e retornos do uso, cada retorno com o mesmo nº da sua saída e os km rodados. */
export function TabelaSaidas({ saidas, atualId, aoTocar }: { saidas: any[]; atualId?: string | null; aoTocar?: (u: any) => void }) {
  if (!saidas.length) return null;
  const kmDe = (u: any) => (u.leitura_inicio != null && u.leitura_fim != null ? Number(u.leitura_fim) - Number(u.leitura_inicio) : u.quantidade != null ? Number(u.quantidade) : null);
  const leit = (v: any) => (v != null ? `${formatarQtd(Number(v), 0)} km` : '');
  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titTab}>SAÍDA</Text>
      {saidas.map((u) => {
        const i = partesBR(u.inicio_em);
        return (
          <Text key={`s${u.id}`} style={[estilos.lin, u.id === atualId && estilos.atual]} onPress={aoTocar ? () => aoTocar(u) : undefined}>
            {String(u.saida_seq ?? '').padStart(2, '0')}   {i.data}   {i.hora} h   {leit(u.leitura_inicio)}
            {u.motorista_nome || u.quem_usa ? `   ${u.motorista_nome ?? u.quem_usa}` : ''}
          </Text>
        );
      })}
      <Text style={[estilos.titTab, { marginTop: 6 }]}>RETORNO</Text>
      {saidas.map((u) => {
        const f = partesBR(u.fim_em);
        const km = kmDe(u);
        return (
          <Text key={`r${u.id}`} style={[estilos.lin, !u.fim_em && estilos.foraTxt, u.id === atualId && estilos.atual]} onPress={aoTocar ? () => aoTocar(u) : undefined}>
            {String(u.saida_seq ?? '').padStart(2, '0')}   {u.fim_em ? `${f.data}   ${f.hora} h   ${leit(u.leitura_fim)}   Km rod.: ${km != null ? formatarQtd(km, 1) : '—'} km` : 'FORA (toque para dar o retorno)'}
          </Text>
        );
      })}
    </View>
  );
}

function Par({ a, b, forte }: { a: string; b: string; forte?: boolean }) {
  return (
    <View style={estilos.par}>
      <Text style={[estilos.parA, forte && { fontWeight: '800', color: cores.texto }]}>{a}</Text>
      <Text style={[estilos.parB, forte && { fontWeight: '800' }]}>{b}</Text>
    </View>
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
  titTab: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.cafe },
  lin: { fontSize: tam.pequeno + 1, color: cores.texto, fontVariant: ['tabular-nums'] },
  foraTxt: { color: cores.erro, fontWeight: '700' },
  atual: { fontWeight: '800', color: cores.primaria },
});
