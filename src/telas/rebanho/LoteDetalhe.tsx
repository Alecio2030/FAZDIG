import React, { useCallback, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import Secao from '../../componentes/Secao';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero } from '../../lib/formatos';
import { idadeRotulo } from '../../lib/rebanho';
import { useSigla } from '../../lib/useSigla';
import { codigoDoLote, textoFinalidade, textoOrigem } from '../../lib/lotes';
import { textoFase } from '../../lib/confinamento';
import { EntradasSaidas, FichaAnimais } from './FichaConfinamento';
import { PesagensLote, PesosIndividuais } from './PesosLote';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const VAZIO = '–';

/** V212 · Um lote na Consulta: só mostra os dados (na ordem do cadastro). Não inclui nem altera nada. */
export default function LoteDetalhe() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'LoteDetalhe'>>();
  const { fazendaAtiva } = useSessao();
  const { sigla } = useSigla(fazendaAtiva?.id);
  const [l, setL] = useState<any>(null);
  const [cabecas, setCabecas] = useState(0);
  const [formacao, setFormacao] = useState<{ origem: string; cab: number }[]>([]);
  const [operacoes, setOperacoes] = useState<string[]>([]);
  const [porSexo, setPorSexo] = useState({ M: 0, F: 0 }); // V265: lote com machos e fêmeas
  const [versao, setVersao] = useState(0);
  const [idades, setIdades] = useState<string | null>(null); // V266: idade dos animais, quando o lote não tem uma só
  // V221: dieta do lote e o que já foi servido
  const [trato, setTrato] = useState<any>(null);
  const [erro, setErro] = useState<string | null>(null);

  useLayoutEffect(() => {
    navegacao.setOptions({ title: l ? codigoDoLote(l, sigla) : 'Lote' });
  }, [navegacao, l, sigla]);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const x = await consulta<any>(
            supabase
              .from('lotes')
              .select(
                '*, manga:areas!lotes_manga_id_fkey ( nome ), dono:pessoas!lotes_pessoa_terceiro_id_fkey ( nome ),' +
                  ' raca:racas!lotes_raca_id_fkey ( nome ), ferro:ferros!lotes_ferro_id_fkey ( descricao ), fazenda:fazendas ( nome )',
              )
              .eq('id', params.id)
              .single(),
          );
          const pesagem = x.pesagem_inicial_id ? (await supabase.from('pesagens').select('numero').eq('id', x.pesagem_inicial_id).maybeSingle()).data : null;
          setL({ ...x, manga: um(x.manga), dono: um(x.dono), raca: um(x.raca), ferro: um(x.ferro), fazenda: um(x.fazenda), pesagem });
          const { count } = await supabase.from('animais').select('id', { count: 'exact', head: true }).eq('lote_id', params.id).eq('situacao', 'ativo');
          setCabecas(count ?? 0);
          if (!x.sexo) {
            const { count: machos } = await supabase.from('animais').select('id', { count: 'exact', head: true }).eq('lote_id', params.id).eq('situacao', 'ativo').eq('sexo', 'M');
            setPorSexo({ M: machos ?? 0, F: (count ?? 0) - (machos ?? 0) });
          }
          if (!x.nascimento_ref && count) {
            const an = await consulta<any[]>(supabase.from('animais').select('data_nascimento, nascimento_aproximado').eq('lote_id', params.id).eq('situacao', 'ativo').not('data_nascimento', 'is', null).order('data_nascimento', { ascending: false }).limit(1000));
            const r = [...new Set(an.map((a) => idadeRotulo(a.data_nascimento, a.nascimento_aproximado)).filter(Boolean))];
            setIdades(!r.length ? null : r.length === 1 ? r[0]! : `de ${r[0]} a ${r[r.length - 1]}`);
          } else setIdades(null);
          supabase.rpc('resumo_trato_lote', { p_lote: params.id }).then(({ data: rt }) => setTrato(rt ?? null));
          // De onde vieram os animais (lote formado de outros lotes)
          if (x.origem === 'outros_lotes') {
            const movs = await consulta<any[]>(
              supabase
                .from('movimentacoes')
                .select('id, lote_origem:lotes!movimentacoes_lote_origem_id_fkey ( numero, prefixo, descricao ), movimentacao_itens ( id )')
                .eq('lote_destino_id', params.id)
                .eq('tipo', 'transferencia_lote')
                .like('observacoes', 'Formação do lote%'),
            );
            setFormacao(
              movs.map((m) => {
                const lo = um(m.lote_origem);
                return { origem: lo ? codigoDoLote(lo, sigla) + (lo.descricao ? ` – ${lo.descricao}` : '') : 'Rebanho individual (sem lote)', cab: (m.movimentacao_itens ?? []).length };
              }),
            );
          } else setFormacao([]);
          // V212: as operações atreladas ao lote (cada uma fica na sua aba)
          const ops: string[] = [];
          const par = await consulta<any[]>(
            supabase.from('movimentacoes').select('parceria:parcerias!movimentacoes_parceria_id_fkey ( numero )').eq('lote_destino_id', params.id).eq('tipo', 'entrada_parceria').not('parceria_id', 'is', null),
          );
          const nPar = [...new Set(par.map((m) => um(m.parceria)?.numero).filter(Boolean))];
          if (nPar.length) ops.push(`Parceria nº ${nPar.join(', ')} (Pecuário › Parcerias)`);
          const comp = await consulta<any[]>(supabase.from('movimentacoes').select('data').eq('lote_destino_id', params.id).eq('tipo', 'compra'));
          if (comp.length) ops.push(`${comp.length === 1 ? 'Compra' : `${comp.length} compras`} em ${[...new Set(comp.map((c) => doBanco(c.data)))].join(', ')} (Pecuário › Movimentações)`);
          setOperacoes(ops);
          setVersao((v) => v + 1);
        } catch (e) {
          setErro(traduzirErro(e));
        }
      })();
    }, [params.id, sigla]),
  );

  if (erro) {
    return (
      <Tela>
        <Aviso tipo="erro" texto={erro} />
      </Tela>
    );
  }
  if (!l) {
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );
  }

  const extinto = l.situacao === 'encerrado';

  return (
    <Tela>
      <View style={estilos.cartao}>
        <View style={estilos.topo}>
          <View>
            <Text style={estilos.rotulo}>Número</Text>
            <Text style={estilos.codigo}>{codigoDoLote(l, sigla)}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={estilos.rotulo}>Data</Text>
            <Text style={estilos.data}>{doBanco(l.data_abertura)}</Text>
          </View>
        </View>
        <Text style={estilos.saldo}>
          Saldo: {formatarNumero(cabecas)} {cabecas === 1 ? 'animal ativo' : 'animais ativos'}
          {extinto ? '  ·  lote extinto' : ''}
        </Text>
      </View>

      <Dado rotulo="Manga/Curral" valor={l.manga?.nome} />
      <Dado rotulo={l.origem === 'parceria' ? 'Parceiro' : 'Fazenda'} valor={l.origem === 'parceria' || l.proprietario === 'terceiro' ? l.dono?.nome : l.fazenda?.nome} />
      <Dado rotulo="Origem" valor={textoOrigem(l.origem, l.origem_outra)} />
      {formacao.map((f, i) => (
        <Dado key={i} rotulo={i === 0 ? 'Veio de' : ''} valor={`${f.origem}: ${formatarNumero(f.cab)} cab.`} />
      ))}
      {operacoes.map((o, i) => (
        <Dado key={`op${i}`} rotulo={i === 0 ? 'Atrelado a' : ''} valor={o} />
      ))}
      <Dado rotulo="Finalidade" valor={textoFinalidade(l.finalidade, l.finalidade_outra)} />
      {textoFase(l) && (
        <>
          <Dado rotulo="Confinamento" valor={textoFase(l)} />
          {l.conf_adaptacao_em && <Dado rotulo="Adaptação desde" valor={`${doBanco(l.conf_adaptacao_em)}${l.conf_adaptacao_dias ? ` (${l.conf_adaptacao_dias} dias previstos)` : ''}`} />}
          {l.conf_fechado_em && <Dado rotulo="Fechado em" valor={doBanco(l.conf_fechado_em)} />}
        </>
      )}
      <Dado rotulo="Pesagem" valor={l.pesagem?.numero ? `nº ${l.pesagem.numero}` : null} />

      <Secao titulo="Animais do lote" />
      <Dado rotulo="Controle individual" valor={l.controle_individual ? 'Sim' : 'Não'} />
      <Dado rotulo="Quantidade" valor={`${formatarNumero(cabecas)} cab.`} />
      <Dado rotulo="Sexo" valor={l.sexo === 'M' ? 'Machos' : l.sexo === 'F' ? 'Fêmeas' : `${formatarNumero(porSexo.M)} ${porSexo.M === 1 ? 'macho' : 'machos'} e ${formatarNumero(porSexo.F)} ${porSexo.F === 1 ? 'fêmea' : 'fêmeas'}`} />
      <Dado rotulo="Idade" valor={idadeRotulo(l.nascimento_ref, l.nascimento_aproximado) ?? idades} />
      <Dado rotulo="Raça" valor={l.raca?.nome} />
      <Dado rotulo="Ferro" valor={l.ferro_por_animal ? 'Por animal' : l.ferro?.descricao} />
      <Dado rotulo="Escore" valor={l.ecc != null ? String(l.ecc) : null} />

      <Secao titulo="Peso Bruto" />
      {fazendaAtiva?.id && <PesagensLote loteId={l.id} fazendaId={fazendaAtiva.id} cabecas={cabecas} pesagemInicialId={l.pesagem_inicial_id} versao={versao} />}

      {/* V221: dieta e trato servido */}
      <Secao titulo="Dieta" />
      {trato?.dieta_numero ? (
        <>
          <Dado rotulo="Dieta nº" valor={String(trato.dieta_numero)} />
          {trato.peso_medio_hoje != null && <Dado rotulo="Peso médio de hoje (para o trato)" valor={`${formatarNumero(Number(trato.peso_medio_hoje), 1)} kg`} />}
          <Dado rotulo="Servido hoje" valor={`${formatarNumero(Number(trato.kg_hoje ?? 0), 1)} kg`} />
          <Dado
            rotulo={`Servido até hoje${trato.de ? ` (desde ${doBanco(trato.de)}, ${formatarNumero(trato.dias)} dias)` : ''}`}
            valor={`${formatarNumero(Number(trato.kg_servido ?? 0), 1)} kg · ${formatarMoeda(Number(trato.valor_custo ?? 0))}`}
          />
          {Math.abs(Number(trato.valor_cobrado ?? 0) - Number(trato.valor_custo ?? 0)) > 0.005 && (
            <Dado rotulo="Pelo preço da dieta (cobrança)" valor={formatarMoeda(Number(trato.valor_cobrado))} />
          )}
          <Botao titulo="Ver a dieta" tipo="secundario" onPress={() => navegacao.push('DietaForm', { id: trato.dieta_id })} />
        </>
      ) : (
        <Dado rotulo="Dieta" valor={trato?.kg_servido ? `Sem dieta vigente · servido até hoje ${formatarNumero(Number(trato.kg_servido), 1)} kg` : 'Sem dieta com trato automático'} />
      )}

      {l.controle_individual && (
        <>
          <Secao titulo="Pesagens individuais" />
          <PesosIndividuais loteId={l.id} desde={l.data_abertura} versao={versao} />
        </>
      )}

      {(l.descricao || l.observacoes) && (
        <>
          <Secao titulo="Outros" />
          <Dado rotulo="Descrição" valor={l.descricao} />
          <Dado rotulo="Observações" valor={l.observacoes} />
        </>
      )}

      {l.finalidade === 'confinamento' && fazendaAtiva?.id && (
        <>
          <Secao titulo="Por animal e por dono" />
          <FichaAnimais fazendaId={fazendaAtiva.id} loteId={l.id} versao={versao} />
          <Secao titulo="Entradas e saídas do lote" />
          <EntradasSaidas loteId={l.id} versao={versao} />
        </>
      )}

      <Secao titulo="Extinção" />
      <Dado rotulo="Data" valor={extinto && l.data_extincao ? doBanco(l.data_extincao) : null} />
      <Dado rotulo="Motivo" valor={extinto ? `${l.motivo_extincao ?? VAZIO}${l.extincao_automatica ? ' (baixa automática)' : ''}` : 'Lote ativo'} />

      {cabecas > 0 && <Botao titulo="Ver os animais do lote" tipo="secundario" onPress={() => navegacao.navigate('Animais', { loteId: l.id })} />}
      <Botao titulo="✏️  Alterar, pesar, transferir ou extinguir este lote" tipo="secundario" onPress={() => navegacao.push('LoteForm', { id: l.id })} />
    </Tela>
  );
}

function Dado({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  return (
    <View style={estilos.dado}>
      <Text style={estilos.dadoRotulo}>{rotulo}</Text>
      <Text style={estilos.dadoValor}>{valor || VAZIO}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: tam.espaco, gap: 8 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  rotulo: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  codigo: { fontSize: 30, fontWeight: '800', color: cores.primariaEscura, letterSpacing: 1 },
  data: { fontSize: tam.subtitulo, fontWeight: '700', color: cores.texto, marginTop: 6 },
  saldo: { fontSize: tam.subtitulo, fontWeight: '700', color: cores.cafe },
  dado: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
  dadoRotulo: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave },
  dadoValor: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600', textAlign: 'right' },
});
