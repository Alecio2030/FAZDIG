import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import Secao from '../../componentes/Secao';
import { useSessao } from '../../contexto/SessaoContext';
import { supabase, traduzirErro } from '../../lib/supabase';
import { doBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero } from '../../lib/formatos';
import { codigoLote } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import { lerParcerias, type ResumoParceria } from '../../lib/parcerias';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { SITUACAO_CONTRATO } from '../../lib/contratosDados';
import FolhaAcerto from '../../componentes/FolhaAcerto';
import { calcularAcerto, type EntradaAcerto } from '../../lib/acertoEngorda';
import { cores, tam } from '../../tema';

/** V216: acerto final da engorda na folha didática (passos 1 a 5).
 * V208 – ficha da parceria: dados de entrada, condições e os itens (com o lote de cada um; sem lote, informa aqui). */
export default function ParceriaDetalhe() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'ParceriaDetalhe'>>();
  const { fazendaAtiva, fazendas } = useSessao();
  const nomeFaz = (id: string | null) => fazendas.find((f) => f.id === id)?.nome ?? 'outra fazenda';
  const fid = fazendaAtiva?.id;
  const { sigla } = useSigla(fid);
  const [p, setP] = useState<ResumoParceria | null>(null);
  const [abertas, setAbertas] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [lotes, setLotes] = useState<Record<string, string>>({});
  const [gravando, setGravando] = useState<string | null>(null);
  const [acertos, setAcertos] = useState<any[]>([]);

  useEffect(() => {
    if (params.aviso) setAviso(params.aviso);
  }, [params.aviso]);
  useLayoutEffect(() => {
    navegacao.setOptions({ title: p ? `Parceria nº ${p.numero}` : 'Parceria' });
  }, [navegacao, p]);

  const carregar = useCallback(async () => {
    if (!fid) return;
    try {
      const l = await lerParcerias(fid, { id: params.id });
      setP(l[0] ?? null);
      if (!l[0]) setErro('Parceria não encontrada nesta fazenda.');
      const { data: c } = await supabase.rpc('parceria_cab_em', { p_id: params.id, p_data: new Date().toISOString().slice(0, 10) });
      setAbertas(typeof c === 'number' ? c : null);
      // V213: acerto final da engorda
      const { data: af } = await supabase.from('parceria_acertos_finais').select('*').eq('parceria_id', params.id).order('data');
      setAcertos(af ?? []);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [fid, params.id]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  async function porNoLote(movId: string) {
    setErro(null);
    setAviso(null);
    const n = Number(lotes[movId] ?? '');
    if (!Number.isInteger(n) || n < 1) return setErro('Informe o nº do lote.');
    setGravando(movId);
    const { data: r, error } = await supabase.rpc('parceria_por_no_lote', { p_mov: movId, p_lote: n });
    setGravando(null);
    if (error) return setErro(traduzirErro(error));
    const x = r as { lote: number; novo: boolean; cabecas: number };
    setAviso(`${formatarNumero(x.cabecas)} ${x.cabecas === 1 ? 'animal foi' : 'animais foram'} para o lote ${codigoLote(x.lote, sigla)}${x.novo ? ' (lote cadastrado agora; manga e outros dados em Pecuário › Lotes)' : ''}.`);
    setLotes((l) => ({ ...l, [movId]: '' }));
    carregar();
  }

  if (!p) {
    return <Tela>{erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} />}</Tela>;
  }

  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <View style={estilos.cartao}>
        <Text style={estilos.rotulo}>Parceria nº {p.numero} · {p.situacao === 'aberta' ? 'aberta' : 'encerrada'}</Text>
        <Text style={estilos.titulo}>{p.parceiro}</Text>
        <Dado rotulo="Contrato" valor={`${p.contratoNumero ? `nº ${p.contratoNumero}: ` : ''}${p.contratoSituacao ? SITUACAO_CONTRATO[p.contratoSituacao] : 'ainda não feito'}`} />
        <Botao titulo={p.contratoSituacao ? 'Abrir o contrato' : 'Fazer o contrato'} tipo="secundario" onPress={() => navegacao.navigate('ContratoParceria', { id: p.id })} />
        <Dado rotulo="Data da entrada" valor={doBanco(p.dataEntrada)} />
        {/* V297: a parceria vai com o gado transferido; a fazenda de entrada fica só como informação */}
        {p.fazendaEntradaId ? <Dado rotulo="Entrou pela fazenda" valor={nomeFaz(p.fazendaEntradaId)} /> : null}
        {p.fazendaId !== fid ? <Dado rotulo="Aberta na fazenda" valor={`${nomeFaz(p.fazendaId)} (parte do gado veio para esta; o acerto é na fazenda da saída)`} /> : null}
        <Dado rotulo="Quantidade" valor={`${formatarNumero(p.cabecas)} cab.${abertas != null && p.situacao === 'aberta' ? ` · ${formatarNumero(abertas)} em aberto` : ''}`} />
        <Dado rotulo="Sexo" valor={p.sexos} />
        {/* V209: peso bruto e médio de entrada por sexo */}
        {p.pesoSexo.length ? (
          p.pesoSexo.map((l) => {
            const [sx, resto] = [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)];
            return <Dado key={sx} rotulo={`Peso de entrada · ${sx}`} valor={resto} />;
          })
        ) : (
          <Dado rotulo="Peso de entrada" valor={null} />
        )}
        {p.pesoSexo.length > 1 && p.pesoKg != null ? (
          <Dado rotulo="Peso de entrada · total" valor={`peso bruto ${formatarNumero(p.pesoKg, 1)} kg · média ${formatarNumero(p.pesoKg / Math.max(1, p.cabecas), 2)} kg`} />
        ) : null}
        <Dado rotulo="Idade na entrada" valor={p.idades} />
        <Dado rotulo="Raça" valor={p.racas} />
        <Dado rotulo="Ferro" valor={p.ferros} />
        <Dado rotulo="Condições" valor={p.condicoes} />
        {p.situacao === 'aberta' && <Botao titulo="Alterar as condições" tipo="secundario" onPress={() => navegacao.navigate('AlterarCondicoes', { id: p.id })} />}
        {p.dataSaida ? <Dado rotulo="Encerrada em" valor={doBanco(p.dataSaida)} /> : null}
        {acertos.map((a) => {
          // V216: acerto gravado pela folha nova (com o resultado de cada um): mostra a mesma folha do lançamento
          if (a.resultado_fazenda != null) {
            const num = (x: any) => Number(x ?? 0);
            const e: EntradaAcerto = {
              cabecas: num(a.cabecas),
              pesoBrutoInicial: num(a.peso_bruto_inicial),
              barrigaKgCab: num(a.barriga_kg_cab),
              percConversao: num(a.perc_conversao) || 50,
              pesoBrutoFinal: num(a.peso_bruto_final),
              pesoCarcaca: num(a.peso_carcaca),
              percLucroFazenda: num(a.perc_fazenda),
              percCustoFazenda: num(a.perc_dieta_fazenda),
              valorArroba: num(a.valor_arroba),
              custoDieta: num(a.custo_dieta),
              dietaPagaPor: a.dieta_paga_por === 'parceiro' ? 'parceiro' : 'fazenda',
              temImposto: num(a.imposto_total) > 0,
              impostoPerc: num(a.imposto_perc),
              impostoValor: num(a.imposto_total),
              impostoDivisao: a.imposto_divisao === 'resultado' ? 'resultado' : 'custo',
              quemRecebeVenda: a.quem_recebe_venda === 'fazenda' ? 'fazenda' : 'parceiro',
              impostoPagoPor: a.imposto_pago_por === 'fazenda' || a.imposto_pago_por === 'parceiro' ? a.imposto_pago_por : undefined,
              dias: num(a.dias) || undefined,
            };
            return (
              <View key={a.id} style={{ gap: 8, marginTop: 8 }}>
                <Text style={estilos.rotulo}>
                  Acerto final em {doBanco(a.data)} · {formatarNumero(a.cabecas)} cab.{a.vencimento ? ` · vencimento ${doBanco(a.vencimento)}` : ''}
                </Text>
                <FolhaAcerto
                  e={e}
                  r={calcularAcerto(e)}
                  parceiro={p.parceiro}
                  custoEstoque={a.dieta_custo_estoque != null ? Number(a.dieta_custo_estoque) : null}
                  receitaInsumos={a.receita_insumos != null ? Number(a.receita_insumos) : null}
                />
                {a.investimento_parceiro != null && <Dado rotulo="Investimento inicial declarado do parceiro" valor={formatarMoeda(Number(a.investimento_parceiro))} />}
              </View>
            );
          }
          const k = (x: any) => (x == null ? null : `${formatarNumero(Number(x), 2)} kg`);
          const r$ = (x: any) => (x == null ? null : formatarMoeda(Number(x)));
          return (
            <View key={a.id} style={{ gap: 2, marginTop: 8 }}>
              <Text style={estilos.rotulo}>Acerto final em {doBanco(a.data)} · {formatarNumero(a.cabecas)} cab.</Text>
              <Dado rotulo="Peso Bruto Total Inicial" valor={k(a.peso_bruto_inicial)} />
              <Dado rotulo="Total Desconto de Barriga" valor={k(a.barriga_total)} />
              <Dado rotulo="Peso Total Líquido Inicial" valor={k(a.peso_liquido_inicial)} />
              <Dado rotulo="Peso Bruto Total Final" valor={k(a.peso_bruto_final)} />
              <Dado rotulo="Peso Total de Carcaça" valor={k(a.peso_carcaca)} />
              <Dado rotulo="Rendimento de Carcaça" valor={k(a.rendimento_carcaca)} />
              <Dado rotulo={`Fazenda (${formatarNumero(Number(a.perc_fazenda ?? 0), 2)}%)`} valor={k(a.rendimento_fazenda)} />
              <Dado rotulo={`Parceiro (${formatarNumero(Number(a.perc_parceiro ?? 0), 2)}%)`} valor={k(a.rendimento_parceiro)} />
              <Dado rotulo="Capital Final do Parceiro" valor={k(a.capital_final_parceiro)} />
              <Dado rotulo="Valor da Arroba" valor={r$(a.valor_arroba)} />
              <Dado rotulo="Valor do Kg de Carcaça" valor={r$(a.valor_kg_carcaca)} />
              <Dado rotulo="Total Apurado" valor={r$(a.total_apurado)} />
              <Dado rotulo="Custo da Dieta · Fazenda / Parceiro" valor={`${r$(a.dieta_fazenda) ?? '–'} / ${r$(a.dieta_parceiro) ?? '–'}`} />
              <Dado rotulo="Impostos · Fazenda / Parceiro" valor={`${r$(a.imposto_fazenda) ?? '–'} / ${r$(a.imposto_parceiro) ?? '–'}`} />
              <Dado rotulo="Valor Líquido Total" valor={r$(a.valor_liquido)} />
              {a.investimento_parceiro != null && <Dado rotulo="Investimento Inicial Declarado" valor={r$(a.investimento_parceiro)} />}
              <Dado rotulo="A Receber · Fazenda" valor={r$(a.receber_fazenda)} />
              <Dado rotulo="A Receber · Parceiro" valor={r$(a.receber_parceiro)} />
            </View>
          );
        })}
        {p.vendaNumero ? <Dado rotulo="Veio da venda" valor={`nº ${p.vendaNumero} (o gado vendido ficou na fazenda)`} /> : null}
      </View>

      <Secao titulo={p.itens.length > 1 ? `Itens da entrada (${p.itens.length})` : 'Entrada'} />
      {p.itens.map((it, k) => (
        <View key={it.movId} style={estilos.cartao}>
          <Text style={estilos.item}>
            {p.itens.length > 1 ? `Item ${k + 1} · ` : ''}
            {formatarNumero(it.cabecas)} cab. · {it.lote ? `lote ${codigoLote(it.lote, sigla)}` : 'sem lote'}
          </Text>
          {it.sexos ? <Text style={estilos.nota}>{it.sexos}{it.idades ? ` · ${it.idades}` : ''}</Text> : null}
          {it.racas || it.ferros ? <Text style={estilos.nota}>{[it.racas && `Raça: ${it.racas}`, it.ferros && `Ferro: ${it.ferros}`].filter(Boolean).join(' · ')}</Text> : null}
          {it.pesoSexo.map((l) => (
            <Text key={l} style={estilos.nota}>Entrada · {l}</Text>
          ))}
          {it.semLote > 0 && (
            <>
              <Text style={[estilos.nota, { color: cores.erro, fontWeight: '700' }]}>
                {formatarNumero(it.semLote)} {it.semLote === 1 ? 'animal sem lote' : 'animais sem lote'}: informe o lote (para a saída da parceria eles precisam estar num lote).
              </Text>
              <View style={estilos.linha}>
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Lote nº" value={lotes[it.movId] ?? ''} onChangeText={(t) => setLotes((l) => ({ ...l, [it.movId]: t.replace(/\D/g, '').slice(0, 6) }))} keyboardType="number-pad" />
                </View>
                <View style={{ width: 150, paddingTop: 26 }}>
                  <Botao titulo="Pôr no lote" onPress={() => porNoLote(it.movId)} carregando={gravando === it.movId} />
                </View>
              </View>
              <Text style={estilos.nota}>Lote que não existe é cadastrado agora, com o sexo, a raça, o ferro e a idade dos animais.</Text>
            </>
          )}
        </View>
      ))}
      <Text style={estilos.nota} onPress={() => navegacao.navigate('Parcerias', { saida: true })}>
        A saída da parceria (com o acerto) é registrada em Pecuário › Parcerias › Saída, escolhendo o lote. <Text style={{ color: cores.primaria, fontWeight: '700' }}>Registrar a saída</Text>
      </Text>
    </Tela>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  return (
    <View style={estilos.dado}>
      <Text style={estilos.dadoRotulo}>{rotulo}</Text>
      <Text style={estilos.dadoValor}>{valor || '—'}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: tam.espaco, gap: 6 },
  rotulo: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  titulo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  item: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  dado: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  dadoRotulo: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  dadoValor: { flex: 2, fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600', textAlign: 'right' },
});
