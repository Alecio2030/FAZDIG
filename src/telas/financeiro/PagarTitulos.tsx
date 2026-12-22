import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Busca from '../../componentes/Busca';
import Botao from '../../componentes/Botao';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import Aviso from '../../componentes/Aviso';
import TotaisTitulos from '../../componentes/TotaisTitulos';
import TitulosAgrupados, { ResultadoBusca } from '../../componentes/TitulosAgrupados';
import { useSessao } from '../../contexto/SessaoContext';
import Escolha from '../../componentes/Escolha';
import { TODAS, filtrarUnidade, nomeUnidade, opcoesFiltroUnidade } from '../../lib/unidades';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { eDono } from '../../lib/acessos';
import { doBanco, hojeBanco } from '../../lib/datas';
import { formatarMoeda } from '../../lib/formatos';
import { somarDias } from '../../lib/reproducao';
import { limparBusca } from '../../lib/useBusca';
import { imprimirTitulos } from '../../lib/imprimir';
import { CAMPOS_TITULO, cabecalhoTitulo, saldoTitulo, textosTitulo, um, type TipoTitulo, type Titulo } from '../../lib/titulos';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

/** Aba Pagar: o que vence hoje e nos próximos 7 dias (V293; o resto por vencimento ou credor), a busca e, para o Master, os pagamentos a confirmar. Tocando, abre a baixa. */
export default function PagarTitulos({ tipo = 'pagar' }: { tipo?: TipoTitulo }) {
  const tx = textosTitulo(tipo);
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva, fazendas } = useSessao();
  const fid = fazendaAtiva?.id;
  const dono = eDono(fazendaAtiva?.perfil);
  // As contas são do Grupo: todas aparecem; o filtro por unidade é opcional.
  const [unidade, setUnidade] = useState<string[]>([TODAS]);
  const und = unidade[0];
  const [busca, setBusca] = useState('');
  const [achados, setAchados] = useState<Titulo[] | null>(null);
  const [abertos, setAbertos] = useState<Titulo[] | null>(null);
  const [pendentes, setPendentes] = useState<any[]>([]);
  const [ver, setVer] = useState<string[]>(['semana']);
  const [erro, setErro] = useState<string | null>(null);
  const termo = limparBusca(busca);
  const hoje = hojeBanco();

  useFocusEffect(
    useCallback(() => {
      if (!fid) return;
      (async () => {
        try {
          const [ts, ps] = await Promise.all([
            consulta<Titulo[]>(filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).in('situacao', ['aberto', 'parcial']), und).order('data_vencimento').order('numero').limit(3000)),
            consulta<any[]>(filtrarUnidade(supabase.from('baixas').select('id, data, valor_pago, fazenda_id, lancamento:lancamentos ( id, numero, tipo, descricao, pessoa:pessoas ( nome ) )'), und).eq('situacao', 'pendente').order('data')),
          ]);
          setAbertos(ts);
          setPendentes(ps.filter((b) => um(b.lancamento)?.tipo === tipo));
        } catch (e) {
          setErro(traduzirErro(e));
        }
      })();
    }, [fid, tipo, und]),
  );

  useEffect(() => {
    if (!fid || !termo) return setAchados(null);
    const t = setTimeout(async () => {
      try {
        const pessoas = await consulta<any[]>(supabase.from('pessoas').select('id').ilike('nome', `%${termo}%`).limit(30));
        const partes = [`descricao.ilike.*${termo}*`, `documento.ilike.*${termo}*`];
        if (/^\d+$/.test(termo)) partes.unshift(`numero.eq.${termo}`);
        if (pessoas.length) partes.push(`pessoa_id.in.(${pessoas.map((p) => p.id).join(',')})`);
        setAchados(await consulta<Titulo[]>(filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).or(partes.join(',')), und).order('data_vencimento', { ascending: false }).limit(500)));
      } catch (e) {
        setErro(traduzirErro(e));
      }
    }, 350);
    return () => clearTimeout(t);
  }, [fid, termo, tipo, und]);

  const linha = (t: Titulo) => (
    <Linha key={t.id} titulo={cabecalhoTitulo(t).titulo} linhas={[...cabecalhoTitulo(t).linhas, nomeUnidade(t.fazenda_id, fazendas)]} direita={formatarMoeda(t.situacao === 'pago' ? Number(t.valor) : saldoTitulo(t))} onPress={() => (tipo === 'pagar' && t.situacao !== 'pago' ? navegacao.navigate('PagamentoBanco', { id: t.id }) : navegacao.navigate('TituloBaixa', { id: t.id }))} />
  );
  const soma = (l: Titulo[]) => l.reduce((s, t) => s + saldoTitulo(t), 0);
  const grupo = (titulo: string, l: Titulo[], cor?: string) =>
    l.length > 0 && (
      <View style={{ gap: 6 }}>
        <View style={estilos.grupoTopo}>
          <Text style={[estilos.grupoTitulo, cor ? { color: cor } : null]}>{titulo}</Text>
          <Text style={[estilos.grupoTotal, cor ? { color: cor } : null]}>{formatarMoeda(soma(l))}</Text>
        </View>
        <Lista>{l.map(linha)}</Lista>
      </View>
    );



  const vencidos = (abertos ?? []).filter((t) => t.data_vencimento < hoje);
  const deHoje = (abertos ?? []).filter((t) => t.data_vencimento === hoje);
  const semana = (abertos ?? []).filter((t) => t.data_vencimento > hoje && t.data_vencimento <= somarDias(hoje, 7));

  return (
    <>
      <Escolha rotulo="De qual unidade" opcoes={opcoesFiltroUnidade(fazendas)} valor={unidade} aoMudar={setUnidade} />
      <Busca valor={busca} aoMudar={setBusca} dica={tipo === 'receber' ? 'Cliente, nº do título, descrição ou documento' : 'Fornecedor, nº do título, descrição ou documento'} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {termo ? (
        achados === null ? (
          <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
        ) : achados.length === 0 ? (
          <Text style={estilos.dica}>Nenhum título com "{termo}".</Text>
        ) : (
          <ResultadoBusca achados={achados} tipo={tipo} linha={linha} rotulo={busca.trim()} />
        )
      ) : abertos === null ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : (
        <>
          {pendentes.length > 0 && (
            <View style={estilos.pendentes}>
              <Text style={estilos.pendTitulo}>
                {dono
                  ? pendentes.length === 1
                    ? `1 ${tx.pagamento} aguardando a sua confirmação`
                    : `${pendentes.length} ${tx.pagamentos} aguardando a sua confirmação`
                  : pendentes.length === 1
                    ? `1 ${tx.pagamento} aguardando a confirmação do Master`
                    : `${pendentes.length} ${tx.pagamentos} aguardando a confirmação do Master`}
              </Text>
              <Lista>
                {pendentes.map((b) => {
                  const l = um(b.lancamento);
                  return <Linha key={b.id} titulo={um(l.pessoa)?.nome ?? l.descricao ?? 'Título'} linhas={[`Nº ${l.numero}${um(l.pessoa)?.nome && l.descricao ? ` · ${l.descricao}` : ''}`, `${tx.Pago} em ${doBanco(b.data)}`, nomeUnidade(b.fazenda_id, fazendas)]} direita={formatarMoeda(Number(b.valor_pago))} onPress={() => navegacao.navigate('TituloBaixa', { id: l.id })} />;
                })}
              </Lista>
            </View>
          )}
          <TotaisTitulos
            linhas={[
              { rotulo: 'Vencido', valor: soma(vencidos), detalhe: vencidos.length ? `${vencidos.length} ${vencidos.length === 1 ? 'título' : 'títulos'}` : undefined, alerta: true },
              { rotulo: 'Hoje e mais 7 dias', valor: soma([...deHoje, ...semana]), detalhe: `${deHoje.length + semana.length} ${deHoje.length + semana.length === 1 ? 'título' : 'títulos'}` },
              { rotulo: 'Total em aberto', valor: soma(abertos), forte: true },
            ]}
          />
          {abertos.length === 0 ? (
            <Text style={estilos.dica}>Nenhuma conta em aberto.</Text>
          ) : (
            <>
              {/* V293: abre só com o que vence hoje e nos próximos 7 dias; o resto, só pedindo */}
              <Escolha
                rotulo="Mostrar"
                opcoes={[
                  { valor: 'semana', rotulo: 'Hoje e mais 7 dias' },
                  ...(vencidos.length ? [{ valor: 'vencidos', rotulo: `Vencidas (${vencidos.length})` }] : []),
                  { valor: 'mais', rotulo: tipo === 'receber' ? 'Por vencimento ou cliente' : 'Por vencimento ou credor' },
                ]}
                valor={ver}
                aoMudar={(v) => v[0] && setVer(v)}
              />
              {ver[0] === 'semana' && (
                <>
                  {grupo('Vencem hoje', deHoje, cores.cafe)}
                  {grupo('Próximos 7 dias', semana)}
                  {!deHoje.length && !semana.length && <Text style={estilos.dica}>Nada vence hoje nem nos próximos 7 dias.</Text>}
                </>
              )}
              {ver[0] === 'vencidos' && (vencidos.length ? grupo('Vencidas', vencidos, cores.erro) : <Text style={estilos.dica}>Nenhuma conta vencida.</Text>)}
              {ver[0] === 'mais' && (
                <>
                  <TitulosAgrupados abertos={abertos} tipo={tipo} linha={linha} dias={30} />
                  <Botao titulo={`Imprimir tudo em aberto (${abertos.length})`} tipo="secundario" onPress={() => imprimirTitulos('Todas as contas em aberto', abertos, tipo)} />
                </>
              )}
            </>
          )}
          <Text style={estilos.nota}>
            {tipo === 'pagar'
              ? 'Toque no título para pagar: Pix, boleto, débito em conta ou cartão de crédito. No Pix e no boleto o sistema copia o código e abre o app do banco; no cartão, o título vai para a fatura. Depois, a baixa com o comprovante.'
              : `Toque no título para ${tx.pagar} (dar baixa).`}{' '}
            Para estornar um {tx.pagamento}, busque o título pelo número.
          </Text>
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  grupoTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  grupoTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  grupoTotal: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  pendentes: { backgroundColor: '#FFF6E0', borderRadius: tam.raio, borderWidth: 1, borderColor: '#E0A800', padding: 12, gap: 8 },
  pendTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
});
