import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import Busca from '../../componentes/Busca';
import Botao from '../../componentes/Botao';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import Aviso from '../../componentes/Aviso';
import Secao from '../../componentes/Secao';
import TotaisTitulos from '../../componentes/TotaisTitulos';
import TitulosAgrupados, { ResultadoBusca } from '../../componentes/TitulosAgrupados';
import { useSessao } from '../../contexto/SessaoContext';
import Escolha from '../../componentes/Escolha';
import { TODAS, filtrarUnidade, nomeUnidade, opcoesFiltroUnidade } from '../../lib/unidades';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco, hojeBanco } from '../../lib/datas';
import { formatarMoeda } from '../../lib/formatos';
import { limparBusca } from '../../lib/useBusca';
import { imprimirTitulos } from '../../lib/imprimir';
import { CAMPOS_TITULO, ROTULO_BAIXA, filtrarAbertos, filtrarBancos, type FiltroAbertos, type FiltroBancos, limitesMes, cabecalhoTitulo, nomeMes, saldoTitulo, somarMeses, textosTitulo, um, type TipoTitulo, type Titulo } from '../../lib/titulos';
import { lerTitulosAbertos } from '../../lib/titulosDados';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { comSigla, lerNumeroCompra } from '../../lib/numeroCompra';
import { useUnidadeInicial } from '../../lib/useUnidadeInicial';

type Relacao = 'abertos' | 'pagos' | 'continuas' | 'saldos';

/** Consulta do contas a pagar: pelo nº, fornecedor, descrição ou documento; ou as relações. Só mostra. */
export default function ConsultaTitulos({ tipo = 'pagar' }: { tipo?: TipoTitulo }) {
  const tx = textosTitulo(tipo);
  const RELACOES: { valor: Relacao; rotulo: string }[] = [
    { valor: 'abertos', rotulo: 'Contas em aberto' },
    { valor: 'pagos', rotulo: `${tx.Pagamentos} do mês` },
    { valor: 'continuas', rotulo: 'Contas contínuas (todo mês)' },
    { valor: 'saldos', rotulo: 'Saldo dos bancos e do caixa' },
  ];
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva, fazendas } = useSessao();
  const fid = fazendaAtiva?.id;
  // Contas a pagar e a receber são do Grupo: aparecem todas, com filtro opcional por unidade.
  const [unidade, setUnidade] = useState<string[]>([useUnidadeInicial()]);
  const und = unidade[0];
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<Titulo[] | null>(null);
  const [relacao, setRelacao] = useState<Relacao | null>(null);
  const [listaLida, setLista] = useState<any[] | null>(null);
  const [mes, setMes] = useState(limitesMes(hojeBanco()).inicio);
  const [erro, setErro] = useState<string | null>(null);
  // V178: totais vencidos e a vencer no alto; V232: contas em aberto por período, por fornecedor/cliente ou por tipo.
  const [todosAbertos, setAbertos] = useState<Titulo[] | null>(null);
  // V298: contas a pagar com os bancos, sem eles ou só eles (a busca por nome ou nº não filtra)
  const [bancos, setBancos] = useState<string[]>(['com']);
  const fb = (tipo === 'pagar' ? bancos[0] : 'com') as FiltroBancos;
  const sufixo = fb === 'com' ? '' : fb === 'sem' ? ' · sem os bancos' : ' · só os bancos';
  const termo = limparBusca(busca);
  // V315: com os títulos em aberto, sem eles ou só eles. Antes de escolher: na entrada, só os em aberto; na busca, todos
  const [sitSel, setSit] = useState<FiltroAbertos | null>(null);
  const sit: FiltroAbertos = sitSel ?? (termo ? 'com' : 'so');
  const comPagos = (sitSel ?? 'so') !== 'so';
  const abertos = useMemo(() => (todosAbertos ? filtrarAbertos(filtrarBancos(todosAbertos, fb), sitSel ?? 'so') : null), [todosAbertos, fb, sitSel]);
  const focado = useIsFocused(); // V306: refaz a busca ao voltar para a tela
  // V272: a partir de 2 letras aparecem os fornecedores (ou clientes) com títulos; escolhido um, só os títulos dele.
  const [pessoaSel, setPessoaSel] = useState<{ id: string; nome: string } | null>(null);
  const [sugestoes, setSugestoes] = useState<{ id: string; nome: string; detalhe: string | null }[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!fid) return;
      let vivo = true;
      (async () => {
        try {
          const l = await lerTitulosAbertos(tipo, und, comPagos);
          if (vivo) setAbertos(l);
        } catch (e) {
          if (vivo) setErro(traduzirErro(e));
        }
      })();
      return () => {
        vivo = false;
      };
    }, [fid, tipo, und, comPagos]),
  );

  useEffect(() => {
    if (!focado) return;
    if (!fid || !termo) return setAchados(null);
    const t = setTimeout(async () => {
      try {
        if (pessoaSel) {
          setAchados(await consulta<Titulo[]>(filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).eq('pessoa_id', pessoaSel.id), und).order('data_vencimento', { ascending: false }).limit(1000)));
          return;
        }
        const pessoas = await consulta<any[]>(supabase.from('pessoas').select('id').or(`nome.ilike.*${termo}*,nome_fantasia.ilike.*${termo}*`).limit(30));
        const partes = [`descricao.ilike.*${termo}*`, `documento.ilike.*${termo}*`];
        if (/^\d+$/.test(termo)) partes.unshift(`numero.eq.${termo}`);
        // V306: "FG 125" acha os títulos da compra 125
        const nc = lerNumeroCompra(termo);
        if (nc?.comLetras) {
          const c = await consulta<any[]>(supabase.from('compras').select('id').eq('numero', nc.numero).limit(1));
          if (c.length) partes.unshift(`compra_id.eq.${c[0].id}`);
        }
        if (pessoas.length) partes.push(`pessoa_id.in.(${pessoas.map((p) => p.id).join(',')})`);
        setAchados(await consulta<Titulo[]>(filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).or(partes.join(',')), und).order('data_vencimento', { ascending: false }).limit(500)));
      } catch (e) {
        setErro(traduzirErro(e));
      }
    }, 350);
    return () => clearTimeout(t);
  }, [fid, termo, tipo, und, pessoaSel, focado]);

  // V272: lista de fornecedores/clientes ao digitar as primeiras letras (só quem tem título deste tipo)
  useEffect(() => {
    if (!fid || pessoaSel || termo.length < 2 || /^\d+$/.test(termo)) return setSugestoes([]);
    const t = setTimeout(async () => {
      try {
        const ps = await consulta<any[]>(supabase.from('pessoas').select('id, nome, nome_fantasia, cpf_cnpj').or(`nome.ilike.*${termo}*,nome_fantasia.ilike.*${termo}*`).order('nome').limit(60));
        if (!ps.length) return setSugestoes([]);
        const ls = await consulta<any[]>(filtrarUnidade(supabase.from('lancamentos').select('pessoa_id, valor, valor_pago, situacao').eq('tipo', tipo).neq('situacao', 'cancelado').in('pessoa_id', ps.map((p) => p.id)), und).limit(5000));
        const resumo = new Map<string, { qt: number; aberto: number }>();
        for (const l of ls) {
          const r = resumo.get(l.pessoa_id) ?? { qt: 0, aberto: 0 };
          r.qt += 1;
          if (l.situacao === 'aberto' || l.situacao === 'parcial') r.aberto += Number(l.valor) - Number(l.valor_pago ?? 0);
          resumo.set(l.pessoa_id, r);
        }
        setSugestoes(
          ps
            .filter((p) => resumo.has(p.id))
            .slice(0, 10)
            .map((p) => {
              const r = resumo.get(p.id)!;
              return {
                id: p.id,
                nome: p.nome,
                detalhe: [p.nome_fantasia && p.nome_fantasia !== p.nome ? p.nome_fantasia : null, p.cpf_cnpj, `${r.qt} ${r.qt === 1 ? 'título' : 'títulos'}${r.aberto > 0 ? ` · em aberto ${formatarMoeda(r.aberto)}` : ''}`].filter(Boolean).join(' · '),
              };
            }),
        );
      } catch (e) {
        setErro(traduzirErro(e));
      }
    }, 250);
    return () => clearTimeout(t);
  }, [fid, termo, tipo, und, pessoaSel]);

  useFocusEffect(
    useCallback(() => {
      if (!fid || !relacao) return;
      setLista(null);
      (async () => {
        try {
          if (relacao === 'abertos') {
            setLista(await lerTitulosAbertos(tipo, und));
          } else if (relacao === 'pagos') {
            const { inicio, fim } = limitesMes(mes);
            const bs = await consulta<any[]>(
              filtrarUnidade(
                supabase
                  .from('baixas')
                  .select('id, data, valor_pago, situacao, fazenda_id, banco:contas_bancarias ( nome ), lancamento:lancamentos ( id, numero, tipo, descricao, financiamento_id, financiamento:financiamentos!lancamentos_financiamento_id_fkey ( tipo ), pessoa:pessoas ( nome, tipos ) )'),
                und,
              )
                .in('situacao', ['confirmada', 'pendente'])
                .gte('data', inicio)
                .lte('data', fim)
                .order('data'),
            );
            setLista(bs.filter((b) => um(b.lancamento)?.tipo === tipo));
          } else if (relacao === 'continuas') {
            setLista(await consulta<any[]>(filtrarUnidade(supabase.from('recorrencias').select('id, descricao, valor, dia_vencimento, inicio, fim, ativa, fazenda_id, pessoa:pessoas ( nome )').eq('tipo', tipo), und).order('ativa', { ascending: false }).order('descricao')));
          } else {
            setLista(await consulta<any[]>(supabase.rpc('saldo_contas', { p_fazenda: fid })));
          }
        } catch (e) {
          setErro(traduzirErro(e));
        }
      })();
    }, [fid, relacao, mes, tipo, und]),
  );

  const linhaTitulo = (t: Titulo) => (
    <Linha key={t.id} titulo={cabecalhoTitulo(t).titulo} linhas={[...cabecalhoTitulo(t).linhas, nomeUnidade(t.fazenda_id, fazendas)]} direita={formatarMoeda(t.situacao === 'parcial' ? saldoTitulo(t) : Number(t.valor))} onPress={() => navegacao.navigate('TituloDetalhe', { id: t.id })} />
  );

  function quadroTotais() {
    if (abertos === null) return <ActivityIndicator color={cores.primaria} style={{ marginTop: 8 }} />;
    const hoje = hojeBanco();
    const falta = abertos.filter((t) => t.situacao !== 'pago');
    const pago = abertos.filter((t) => t.situacao === 'pago').reduce((s, t) => s + Number(t.valor), 0);
    if (sit === 'sem') return <TotaisTitulos linhas={[{ rotulo: `Total já ${tx.pago}`, valor: pago, forte: true }]} />;
    const vencido = falta.filter((t) => t.data_vencimento < hoje).reduce((s, t) => s + saldoTitulo(t), 0);
    const aVencer = falta.filter((t) => t.data_vencimento >= hoje).reduce((s, t) => s + saldoTitulo(t), 0);
    return (
      <TotaisTitulos
        linhas={[
          { rotulo: 'Vencido', valor: vencido, alerta: true },
          { rotulo: 'A vencer', valor: aVencer },
          { rotulo: 'Total em aberto', valor: vencido + aVencer, forte: true },
          ...(sit === 'com' ? [{ rotulo: `Já ${tx.pago}`, valor: pago }] : []),
        ]}
      />
    );
  }



  const lista = useMemo(() => {
    if (!listaLida || fb === 'com') return listaLida;
    if (relacao === 'abertos') return filtrarBancos(listaLida, fb);
    if (relacao === 'pagos') return listaLida.filter((b) => filtrarBancos([um(b.lancamento) ?? {}], fb).length > 0);
    return listaLida;
  }, [listaLida, relacao, fb]);

  function corpo() {
    if (lista === null) return <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />;
    if (relacao === 'abertos') {
      if (!lista.length) return <Text style={estilos.dica}>Nenhuma conta em aberto.</Text>;
      const hoje = hojeBanco();
      const vencido = lista.filter((t) => t.data_vencimento < hoje).reduce((s, t) => s + saldoTitulo(t), 0);
      return (
        <>
          <View style={estilos.resumo}>
            <Text style={estilos.resumoTexto}>
              {lista.length} {lista.length === 1 ? 'título' : 'títulos'}
              {vencido > 0 ? ` · vencido ${formatarMoeda(vencido)}` : ''}
            </Text>
            <Text style={estilos.resumoValor}>{formatarMoeda(lista.reduce((s, t) => s + saldoTitulo(t), 0))}</Text>
          </View>
          <Lista>{lista.map(linhaTitulo)}</Lista>
          <Botao titulo="Imprimir esta relação" tipo="secundario" onPress={() => imprimirTitulos(`Contas em aberto${sufixo}`, lista, tipo)} />
        </>
      );
    }
    if (relacao === 'pagos') {
      const confirmado = lista.filter((b) => b.situacao === 'confirmada').reduce((s, b) => s + Number(b.valor_pago), 0);
      const pendente = lista.filter((b) => b.situacao === 'pendente').reduce((s, b) => s + Number(b.valor_pago), 0);
      return (
        <>
          <View style={estilos.mes}>
            <Pressable onPress={() => setMes((m) => somarMeses(m, -1))} hitSlop={12} accessibilityLabel="Mês anterior">
              <Ionicons name="chevron-back-circle" size={32} color={cores.primaria} />
            </Pressable>
            <Text style={estilos.mesTexto}>{nomeMes(mes)}</Text>
            <Pressable onPress={() => setMes((m) => somarMeses(m, 1))} hitSlop={12} accessibilityLabel="Mês seguinte">
              <Ionicons name="chevron-forward-circle" size={32} color={cores.primaria} />
            </Pressable>
          </View>
          <View style={estilos.resumo}>
            <Text style={estilos.resumoTexto}>
              {tx.Pago} no mês{pendente > 0 ? ` · mais ${formatarMoeda(pendente)} aguardando aprovação` : ''}
            </Text>
            <Text style={estilos.resumoValor}>{formatarMoeda(confirmado)}</Text>
          </View>
          {!lista.length ? (
            <Text style={estilos.dica}>Nenhum {tx.pagamento} neste mês.</Text>
          ) : (
            <Lista>
              {lista.map((b) => {
                const l = um(b.lancamento);
                return (
                  <Linha
                    key={b.id}
                    titulo={um(l.pessoa)?.nome ?? comSigla(l.descricao, { id: b.fazenda_id }) ?? 'Título'}
                    linhas={[`${doBanco(b.data)} · Nº ${l.numero}${um(l.pessoa)?.nome && l.descricao ? ` · ${comSigla(l.descricao, { id: b.fazenda_id })}` : ''}`, um(b.banco)?.nome, nomeUnidade(b.fazenda_id, fazendas), b.situacao === 'pendente' ? ROTULO_BAIXA.pendente : null]}
                    direita={formatarMoeda(Number(b.valor_pago))}
                    onPress={() => navegacao.navigate('TituloDetalhe', { id: l.id })}
                  />
                );
              })}
            </Lista>
          )}
        </>
      );
    }
    if (relacao === 'continuas') {
      if (!lista.length) return <Text style={estilos.dica}>Nenhuma conta contínua. Lance em Lançar › "Contínua (todo mês)".</Text>;
      return (
        <>
          <View style={estilos.resumo}>
            <Text style={estilos.resumoTexto}>Previsto por mês (contas ativas)</Text>
            <Text style={estilos.resumoValor}>{formatarMoeda(lista.filter((r) => r.ativa).reduce((s, r) => s + Number(r.valor), 0))}</Text>
          </View>
          <Lista>
            {lista.map((r) => (
              <Linha
                key={r.id}
                titulo={r.descricao}
                linhas={[um(r.pessoa)?.nome, nomeUnidade(r.fazenda_id, fazendas), `Todo dia ${r.dia_vencimento} · desde ${doBanco(r.inicio)}${r.fim ? ` · até ${doBanco(r.fim).slice(3)}` : ''}`, r.ativa ? null : 'Encerrada']}
                direita={formatarMoeda(Number(r.valor))}
                inativo={!r.ativa}
                onPress={() => {
                  setRelacao(null);
                  setBusca(r.descricao);
                }}
              />
            ))}
          </Lista>
          <Text style={estilos.nota}>Tocando, aparecem os títulos da conta. Para encerrar: Lançar › Alterar um título já lançado › abra o título do último mês.</Text>
        </>
      );
    }
    if (!lista.length) return <Text style={estilos.dica}>Nenhuma conta bancária ou caixa. Cadastre em Financeiro › Bancos e caixa.</Text>;
    return (
      <>
        <View style={estilos.resumo}>
          <Text style={estilos.resumoTexto}>Saldo total</Text>
          <Text style={estilos.resumoValor}>{formatarMoeda(lista.reduce((s, c) => s + Number(c.saldo), 0))}</Text>
        </View>
        <Lista>
          {lista.map((c) => (
            <Linha key={c.id} titulo={c.nome} linhas={[c.tipo === 'caixa' ? 'Caixa' : c.tipo === 'aplicacao' ? 'Aplicação' : 'Conta bancária']} direita={formatarMoeda(Number(c.saldo))} onPress={() => {}} />
          ))}
        </Lista>
        <Text style={estilos.nota}>Saldo inicial, mais os recebimentos e menos os pagamentos confirmados.</Text>
      </>
    );
  }

  return (
    <>
      <Escolha rotulo="De qual unidade" opcoes={opcoesFiltroUnidade(fazendas)} valor={unidade} aoMudar={setUnidade} />
      {tipo === 'pagar' && !termo && relacao !== 'continuas' && relacao !== 'saldos' && (
        <Escolha rotulo="Bancos" opcoes={[{ valor: 'com', rotulo: 'Com os bancos' }, { valor: 'sem', rotulo: 'Sem os bancos' }, { valor: 'so', rotulo: 'Só os bancos' }]} valor={bancos} aoMudar={setBancos} />
      )}
      {!relacao && (
        <Escolha
          rotulo="Com ou sem os títulos em aberto?"
          opcoes={[
            { valor: 'com', rotulo: `Com (em aberto e ${tx.pago}s)` },
            { valor: 'sem', rotulo: `Sem (só os ${tx.pago}s)` },
            { valor: 'so', rotulo: 'Só os em aberto' },
          ]}
          valor={[sit]}
          aoMudar={(v) => {
            const novo = v[0] as FiltroAbertos;
            // ao passar a incluir os pagos, espera a leitura (senão os totais piscam errados)
            if ((novo !== 'so') !== comPagos) setAbertos(null);
            setSit(novo);
          }}
        />
      )}
      <Busca valor={busca} aoMudar={(t) => { setBusca(t); setPessoaSel(null); if (t) setRelacao(null); }} dica={tipo === 'receber' ? 'Cliente, nº do título, descrição ou documento' : 'Fornecedor, nº do título, descrição ou documento'} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {pessoaSel ? (
        <Text style={estilos.link} onPress={() => { setPessoaSel(null); setBusca(''); }}>
          Limpar e procurar outro {tipo === 'receber' ? 'cliente' : 'fornecedor'}
        </Text>
      ) : sugestoes.length > 0 ? (
        <View style={{ gap: 4 }}>
          <Text style={estilos.nota}>{tipo === 'receber' ? 'Clientes' : 'Fornecedores'} com títulos — toque para ver só os dele:</Text>
          <Lista>
            {sugestoes.map((p) => (
              <Linha key={p.id} titulo={p.nome} linhas={[p.detalhe]} onPress={() => { setPessoaSel({ id: p.id, nome: p.nome }); setBusca(p.nome); setSugestoes([]); setAchados(null); }} />
            ))}
          </Lista>
        </View>
      ) : null}
      {termo ? (
        achados === null ? (
          <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
        ) : achados.length === 0 ? (
          <Text style={estilos.dica}>Nenhum título com "{termo}".</Text>
        ) : (
          <ResultadoBusca achados={achados} tipo={tipo} linha={linhaTitulo} rotulo={busca.trim()} porNota sit={sit} />
        )
      ) : relacao ? (
        <>
          <Secao titulo={RELACOES.find((r) => r.valor === relacao)!.rotulo} />
          {corpo()}
          <Botao titulo="Fechar a relação" tipo="secundario" onPress={() => setRelacao(null)} />
        </>
      ) : (
        <View style={{ gap: 10 }}>
          {quadroTotais()}
          <TitulosAgrupados abertos={abertos} tipo={tipo} linha={linhaTitulo} sufixo={sufixo} porNota sit={sit} />
          <Secao titulo="Outras relações" />
          {RELACOES.map((r) => (
            <Botao key={r.valor} titulo={r.rotulo} tipo="secundario" onPress={() => setRelacao(r.valor)} />
          ))}
        </View>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  resumo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12 },
  resumoTexto: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave, fontWeight: '600' },
  resumoValor: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  mes: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mesTexto: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.texto, textTransform: 'capitalize' },
});
