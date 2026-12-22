import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../../lib/alerta';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Botao from '../../componentes/Botao';
import Aviso from '../../componentes/Aviso';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBanco, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../../lib/formatos';
import Campo from '../../componentes/Campo';
import Interruptor from '../../componentes/Interruptor';
import { codigoLote, identAnimal } from '../../lib/rebanho';
import DonosSanidade from '../../componentes/DonosSanidade';
import { conferirDonos, donoVazio, donosParaBanco, lerDonos, percCobrado, textoCobranca, type Cobranca, type DonoTratado } from '../../lib/sanidadeDonos';
import { useSigla } from '../../lib/useSigla';
import { ROTULO_SANIDADE, atrasada, somarDias } from '../../lib/sanidade';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const lista = (v: any) => (Array.isArray(v) ? v : v ? [v] : []);

/** Uma aplicação: diagnóstico, medicamentos com seus reforços (aplicar/desfazer) e excluir. */
export default function SanidadeDetalhe() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'SanidadeDetalhe'>>();
  const { fazendaAtiva } = useSessao();
  const { sigla } = useSigla(fazendaAtiva?.id);
  const [x, setX] = useState<any>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // V290: propriedade em alteração (nulo = só mostrando)
  const [donos, setDonos] = useState<DonoTratado[] | null>(null);
  const [venc, setVenc] = useState('');
  const [gravando, setGravando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [outraDose, setOutraDose] = useState<{ id: string; dose: string; baixar: boolean } | null>(null);

  const carregar = useCallback(() => {
    consulta<any>(
      supabase
        .from('sanidade')
        .select(
          '*, lote:lotes ( numero, descricao ), animal:animais ( id, numero_interno, brinco, nome ),' +
            ' donos:sanidade_donos ( id, pessoa_id, parceria_id, cabecas, modo, perc, pessoa:pessoas ( nome ), parceria:parcerias ( numero, perc_dieta_parceiro ) ),' +
            ' saidas:estoque_movimentos ( quantidade, valor_unitario, sanidade_reforco_id ), titulos:lancamentos ( id, numero, valor, situacao, data_vencimento, sanidade_dono_id ),' +
            ' itens:sanidade_itens ( id, ordem, dose, unidade, baixou, insumo:insumos ( nome ), reforcos:sanidade_reforcos ( id, ordem, dias, horas, data_prevista, dose, aplicado_em, baixou ) )',
        )
        .eq('id', params.id)
        .single(),
    )
      .then(setX)
      .catch((e) => setErro(traduzirErro(e)));
  }, [params.id]);

  useEffect(carregar, [carregar]);

  useLayoutEffect(() => {
    if (x) navegacao.setOptions({ title: ROTULO_SANIDADE[x.tipo] ?? 'Sanidade' });
  }, [navegacao, x]);

  const avisar = (c: Cobranca, antes = '') => setAviso(`${antes}${textoCobranca(c)}`.trim() || null);
  async function atualizarCusto() {
    setErro(null);
    setAviso(null);
    setGravando(true);
    const { data, error } = await supabase.rpc('sanidade_cobrar', { p_id: x.id });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    avisar(data as Cobranca, (data as any)?.sem_custo ? '' : 'Custo atualizado.');
    carregar();
  }
  async function abrirDonos() {
    setErro(null);
    setAviso(null);
    setVenc(doBanco(x.cobranca_vencimento ?? somarDias(x.data, 30)));
    const atuais = lista(x.donos) as any[];
    if (atuais.length)
      return setDonos(
        atuais.map((d) => {
          const perc = um(d.parceria)?.perc_dieta_parceiro;
          return { ...donoVazio(String(d.cabecas)), parceiro: !!d.pessoa_id, pessoa: d.pessoa_id, nome: um(d.pessoa)?.nome ?? null, parceria: d.parceria_id, parceriaNumero: um(d.parceria)?.numero ?? null,
            perc: perc != null ? Number(perc) : null, modo: d.modo === 'cobrar' ? (Number(d.perc) < 100 ? 'parte' : 'tudo') : d.modo };
        }),
      );
    try {
      const d = await lerDonos(x.fazenda_id, x.animal_id ? null : x.lote_id, x.animal_id);
      setDonos(d.length ? d : [donoVazio()]);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }
  async function gravarDonos() {
    if (!donos) return;
    setErro(null);
    const e = conferirDonos(donos, x.quantidade_animais);
    if (e) return setErro(e);
    const cobra = donos.some((d) => percCobrado(d) > 0);
    if (cobra && !dataValida(venc)) return setErro('Informe o vencimento da cobrança do parceiro.');
    setGravando(true);
    const { data, error } = await supabase.rpc('sanidade_definir_donos', { p: { id: x.id, donos: donosParaBanco(donos, x.quantidade_animais), vencimento: cobra ? paraBanco(venc) : null } });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    setDonos(null);
    avisar(data as Cobranca, 'Propriedade gravada.');
    carregar();
  }

  function tocarReforco(r: any, nome: string, unidade: string) {
    if (r.aplicado_em) {
      return Alert.alert(`${r.ordem}º reforço: ${nome}`, `Aplicado em ${doBanco(r.aplicado_em)}.`, [
        { text: 'Desfazer (voltar para a agenda)', style: 'destructive', onPress: async () => {
          const { error } = await supabase.rpc('desfazer_reforco', { p_id: r.id });
          if (error) setErro(traduzirErro(error));
          else carregar();
        } },
        { text: 'Voltar', style: 'cancel' },
      ]);
    }
    const marcar = async (baixar: boolean) => {
      const { data, error } = await supabase.rpc('aplicar_reforco', { p_id: r.id, p_data: hojeBanco(), p_baixar: baixar });
      if (error) return setErro(traduzirErro(error));
      avisar((data as any)?.cobranca ?? null, 'Reforço aplicado.');
      carregar();
    };
    Alert.alert(`${r.ordem}º reforço: ${nome}`, `Previsto para ${doBanco(r.data_prevista)}, dose de ${formatarNumero(r.dose, 2)} ${unidade} por cabeça.`, [
      { text: 'Aplicado hoje, dose prevista (baixar estoque)', onPress: () => marcar(true) },
      { text: 'Aplicado hoje com outra dose', onPress: () => setOutraDose({ id: r.id, dose: numeroParaCampo(Number(r.dose)), baixar: true }) },
      { text: 'Aplicado hoje (sem baixar estoque)', onPress: () => marcar(false) },
      { text: 'Voltar', style: 'cancel' },
    ]);
  }

  function excluir() {
    Alert.alert('Excluir aplicação', 'Excluir esta aplicação inteira, com os reforços? O que foi baixado do estoque volta para o estoque e a cobrança do parceiro é apagada.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          setExcluindo(true);
          const { error } = await supabase.rpc('excluir_sanidade', { p_id: x.id });
          setExcluindo(false);
          if (error) setErro(traduzirErro(error));
          else navegacao.goBack();
        },
      },
    ]);
  }

  if (!x) {
    return (
      <Tela rolar={false}>
        {erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />}
      </Tela>
    );
  }

  const l = um(x.lote);
  const a = um(x.animal);
  const itens = lista(x.itens).sort((p: any, q: any) => p.ordem - q.ordem);
  // V290: custo e propriedade
  const saidas = lista(x.saidas) as any[];
  const custoTotal = saidas.reduce((s, m) => s + Number(m.quantidade) * Number(m.valor_unitario ?? 0), 0);
  const semPreco = saidas.some((m) => !(Number(m.valor_unitario) > 0));
  const titulos = lista(x.titulos) as any[];
  const oDonos = lista(x.donos) as any[];
  const cabecalho: [string, string | null][] = [
    ['Data', doBanco(x.data)],
    ['Em quem', a ? `Animal ${identAnimal(a)}${a.nome ? ` ${a.nome}` : ''}` : l ? `Lote ${codigoLote(l.numero, sigla)}${l.descricao ? ` – ${l.descricao}` : ''}` : null],
    ['Cabeças tratadas', x.quantidade_animais ? formatarNumero(x.quantidade_animais) : null],
    ['Diagnóstico provável', x.diagnostico],
    ['Responsável', x.responsavel],
    ['Observações', x.observacoes],
  ];

  return (
    <Tela>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <View style={estilos.cartao}>
        {cabecalho
          .filter(([, v]) => v)
          .map(([r, v]) => (
            <View key={r} style={{ gap: 2 }}>
              <Text style={estilos.rotulo}>{r}</Text>
              <Text style={estilos.valor}>{v}</Text>
            </View>
          ))}
      </View>

      {donos ? (
        <>
          <DonosSanidade donos={donos} aoMudar={setDonos} cabecas={x.quantidade_animais} umAnimal={!!a} custo={semPreco ? null : custoTotal} vencimento={venc} aoMudarVencimento={setVenc} />
          <Botao titulo="Gravar a propriedade" onPress={gravarDonos} carregando={gravando} />
          <Botao titulo="Cancelar" tipo="texto" onPress={() => { setDonos(null); setErro(null); }} />
        </>
      ) : (
        <View style={estilos.cartao}>
          <Text style={estilos.tituloMed}>Propriedade e custo</Text>
          <Text style={estilos.texto}>
            {saidas.length ? `Custo dos remédios: ${formatarMoeda(custoTotal)}` : 'Sem baixa do estoque: não há custo.'}
            {semPreco && saidas.length ? ' (há remédio sem preço de compra)' : ''}
          </Text>
          {oDonos.length === 0 && <Text style={[estilos.texto, { color: cores.erro }]}>Falta informar de quem são os animais tratados.</Text>}
          {oDonos.map((d) => {
            const ts = titulos.filter((t) => t.sanidade_dono_id === d.id);
            return (
              <View key={d.id} style={{ gap: 2 }}>
                <Text style={estilos.valor}>
                  {d.pessoa_id ? um(d.pessoa)?.nome ?? 'Parceiro' : 'Próprio'} · {formatarNumero(d.cabecas)} cab.
                </Text>
                <Text style={estilos.suave}>
                  {d.modo === 'cobrar'
                    ? `Cobrado do parceiro: ${formatarNumero(Number(d.perc), 2).replace(/,00$/, '')}% do custo${ts.length ? '' : ' (pendente)'}`
                    : d.modo === 'acerto' ? `Entra no acerto final da parceria${um(d.parceria)?.numero ? ` nº ${um(d.parceria).numero}` : ''}` : d.pessoa_id ? 'Não cobrado: custo da fazenda' : 'Custo da fazenda'}
                </Text>
                {ts.map((t) => (
                  <Text key={t.id} style={estilos.titulo} accessibilityRole="button" onPress={() => navegacao.navigate('TituloDetalhe', { id: t.id })}>
                    Título nº {t.numero}: {formatarMoeda(Number(t.valor))}, vence {doBanco(t.data_vencimento)}{t.situacao === 'pago' ? ', recebido' : t.situacao === 'cancelado' ? ', cancelado' : ''}
                  </Text>
                ))}
              </View>
            );
          })}
          {(semPreco && saidas.length > 0) || oDonos.some((d) => d.modo === 'cobrar' && !titulos.some((t) => t.sanidade_dono_id === d.id)) ? (
            saidas.length > 0 && <Botao titulo="Atualizar o custo e a cobrança" tipo="secundario" onPress={atualizarCusto} carregando={gravando} />
          ) : null}
          <Botao titulo={oDonos.length ? 'Alterar a propriedade' : 'Informar a propriedade'} tipo={oDonos.length ? 'texto' : 'primario'} onPress={abrirDonos} />
        </View>
      )}

      {itens.map((it: any) => {
        const nome = um(it.insumo)?.nome ?? '';
        const reforcos = lista(it.reforcos).sort((p: any, q: any) => p.ordem - q.ordem);
        return (
          <View key={it.id} style={estilos.cartao}>
            <Text style={estilos.tituloMed}>
              {it.ordem}. {nome}
            </Text>
            <Text style={estilos.texto}>
              Dose de {formatarNumero(it.dose, 2)} {it.unidade ?? ''} por cabeça{it.baixou ? ', baixada do estoque' : ''}
            </Text>
            {reforcos.length === 0 ? (
              <Text style={estilos.suave}>Dose única.</Text>
            ) : (
              reforcos.map((r: any) => (
                <View key={r.id} style={estilos.reforco}>
                  <Pressable onPress={() => tocarReforco(r, nome, it.unidade ?? '')} style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
                  <Text style={estilos.reforcoTitulo}>
                    {r.ordem}º reforço: {doBanco(r.data_prevista)} ({r.horas ? `${r.horas} h` : `${r.dias} dias`}), {formatarNumero(r.dose, 2)} {it.unidade ?? ''}
                  </Text>
                  <Text style={[estilos.suave, !r.aplicado_em && atrasada(r.data_prevista) && { color: cores.erro, fontWeight: '700' }]}>
                    {r.aplicado_em ? `Aplicado em ${doBanco(r.aplicado_em)}${r.baixou ? ', baixado do estoque' : ''}` : atrasada(r.data_prevista) ? 'ATRASADO. Toque para marcar.' : 'A aplicar. Toque para marcar.'}
                  </Text>
                  </Pressable>
                  {outraDose && outraDose.id === r.id && (
                    <View style={{ gap: 8, marginTop: 6 }}>
                      <Campo
                        rotulo={`Dose aplicada por cabeça (${it.unidade ?? ''})`}
                        value={outraDose.dose}
                        onChangeText={(t) => setOutraDose((o) => (o ? { ...o, dose: t.replace(/[^\d.,]/g, '') } : o))}
                        keyboardType="decimal-pad"
                        ajuda="É esta dose que baixa do estoque."
                      />
                      <Interruptor rotulo="Baixar do estoque" valor={outraDose.baixar} aoMudar={(v) => setOutraDose((o) => (o ? { ...o, baixar: v } : o))} />
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Botao titulo="Cancelar" tipo="secundario" onPress={() => setOutraDose(null)} />
                        </View>
                        <View style={{ flex: 1.3 }}>
                          <Botao
                            titulo="Confirmar"
                            onPress={async () => {
                              if (!outraDose) return;
                              const d = lerNumero(outraDose.dose);
                              if (!d || d <= 0) return setErro('Dose inválida.');
                              const { error } = await supabase.rpc('aplicar_reforco', { p_id: r.id, p_data: hojeBanco(), p_baixar: outraDose.baixar, p_dose: d });
                              if (error) return setErro(traduzirErro(error));
                              setOutraDose(null);
                              carregar();
                            }}
                          />
                        </View>
                      </View>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        );
      })}

      {a && <Botao titulo="Abrir ficha do animal" tipo="secundario" onPress={() => navegacao.navigate('AnimalForm', { id: a.id })} />}
      <Botao titulo="Excluir aplicação" tipo="perigo" onPress={excluir} carregando={excluindo} />
      <Text style={estilos.suave}>Aplicação não se altera. Se algo saiu errado, exclua e lance de novo.</Text>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: tam.espaco, gap: 8 },
  rotulo: { fontSize: tam.pequeno, color: cores.textoSuave },
  valor: { fontSize: tam.texto, color: cores.texto, fontWeight: '600' },
  tituloMed: { fontSize: tam.subtitulo, fontWeight: '700', color: cores.primariaEscura },
  texto: { fontSize: tam.texto, color: cores.texto },
  titulo: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 6 },
  suave: { fontSize: tam.pequeno, color: cores.textoSuave },
  reforco: { backgroundColor: cores.fundo, borderRadius: tam.raio, padding: 10, gap: 2 },
  reforcoTitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.cafe },
});
