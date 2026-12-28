import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Botao from './Botao';
import Busca from './Busca';
import CampoData from './CampoData';
import Escolha from './Escolha';
import Lista from './Lista';
import NotasFornecedor from './NotasFornecedor';
import Secao from './Secao';
import TotaisTitulos from './TotaisTitulos';
import { dataValida, doBanco, hojeBR, hojeBanco, paraBanco } from '../lib/datas';
import { formatarMoeda } from '../lib/formatos';
import { somarDias } from '../lib/reproducao';
import { limparBusca } from '../lib/useBusca';
import { filtrarAbertos, origemTitulo, saldoTitulo, um, type FiltroAbertos, type TipoTitulo, type Titulo } from '../lib/titulos';
import { imprimirNotas, imprimirTitulos } from '../lib/imprimir';
import { montarNotas } from '../lib/notasTitulos';
import { lerTitulosDasNotas } from '../lib/titulosDados';
import { traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

type Modo = 'periodo' | 'pessoa' | 'tipo';
type Grupo = { chave: string; nome: string; detalhe: string; titulos: Titulo[]; total: number; vencido: number; pago: number };

/**
 * V232: as contas em aberto do Contas a pagar / a receber vistas de três jeitos:
 *  - por período (vencimentos de... até..., abre no dia de hoje),
 *  - por fornecedor (ou cliente): todos com o total em aberto, o maior primeiro; tocando, abre os títulos dele,
 *  - por tipo: pela natureza da despesa (ou receita), com a origem (compra, financiamento...) em cada título.
 */
export default function TitulosAgrupados({ abertos, tipo, linha, dias = 0, sufixo = '', porNota, sit = 'so' }: { /** V315: com os títulos em aberto, sem eles ou só eles */ sit?: FiltroAbertos; /** V307 (consulta): dentro do fornecedor, por nota e parcelas */ porNota?: boolean; abertos: Titulo[] | null; tipo: TipoTitulo; linha: (t: Titulo) => React.ReactNode; /** V293: o período abre de hoje até tantos dias */ dias?: number; /** V298: filtro usado, para o título da impressão */ sufixo?: string }) {
  const ateInicial = doBanco(somarDias(hojeBanco(), dias));
  const receber = tipo === 'receber';
  const [modo, setModo] = useState<string[]>(['periodo']);
  const [de, setDe] = useState(hojeBR());
  const [ate, setAte] = useState(ateInicial);
  const [filtro, setFiltro] = useState('');
  // V234: período (vencimento) também na visão por fornecedor/cliente e por tipo; em branco = todos
  const [gDe, setGDe] = useState('');
  const [gAte, setGAte] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const hoje = hojeBanco();
  const m = modo[0] as Modo;
  // V315: título pago entra pelo valor; em aberto, pelo que falta
  const valor = (t: Titulo) => (t.situacao === 'pago' ? Number(t.valor) : saldoTitulo(t));
  const soma = (l: Titulo[]) => l.reduce((s, t) => s + valor(t), 0);
  const pagas = receber ? 'recebidas' : 'pagas';
  const quais = sit === 'so' ? 'em aberto' : sit === 'sem' ? pagas : `em aberto e ${pagas}`;

  const grupos = useMemo<Grupo[]>(() => {
    if (!abertos || m === 'periodo') return [];
    const i = dataValida(gDe) ? paraBanco(gDe)! : null;
    const f = dataValida(gAte) ? paraBanco(gAte)! : null;
    const mapa = new Map<string, Grupo>();
    for (const t of abertos) {
      if ((i && t.data_vencimento < i) || (f && t.data_vencimento > f)) continue;
      const nome =
        m === 'pessoa' ? (um(t.pessoa)?.nome as string | undefined) ?? (receber ? 'Sem cliente informado' : 'Sem fornecedor informado') : (um(t.conta)?.nome as string | undefined) ?? 'Sem tipo';
      const chave = m === 'pessoa' ? t.pessoa_id ?? '-' : nome;
      const g = mapa.get(chave) ?? { chave, nome, detalhe: '', titulos: [], total: 0, vencido: 0, pago: 0 };
      g.titulos.push(t);
      g.total += valor(t);
      if (t.situacao === 'pago') g.pago += Number(t.valor);
      else if (t.data_vencimento < hoje) g.vencido += saldoTitulo(t);
      mapa.set(chave, g);
    }
    const lst = [...mapa.values()];
    for (const g of lst) {
      g.titulos.sort((a, b) => (a.data_vencimento < b.data_vencimento ? -1 : a.data_vencimento > b.data_vencimento ? 1 : a.numero - b.numero));
      const origens = [...new Set(g.titulos.map(origemTitulo))];
      g.detalhe = `${g.titulos.length} ${g.titulos.length === 1 ? 'título' : 'títulos'}${m === 'pessoa' ? ` · ${origens.join(', ')}` : ''}`;
    }
    return lst.sort((a, b) => b.total - a.total);
  }, [abertos, m, receber, hoje, gDe, gAte]);

  const termo = limparBusca(filtro).toLowerCase();
  const visiveis = termo ? grupos.filter((g) => g.nome.toLowerCase().includes(termo)) : grupos;
  const textoPeriodo = () =>
    `${receber ? 'Contas a receber' : 'Contas a pagar'} ${quais}${gDe || gAte ? ` · vencimento ${gDe ? `de ${gDe} ` : ''}${gAte ? `até ${gAte}` : ''}` : ''}`;

  function periodo() {
    const ok = dataValida(de) && dataValida(ate);
    const i = ok ? paraBanco(de)! : '';
    const f = ok ? paraBanco(ate)! : '';
    const invertido = ok && i > f;
    const lst = ok && !invertido && abertos ? abertos.filter((t) => t.data_vencimento >= i && t.data_vencimento <= f) : [];
    const titulo = !ok ? 'Contas que vencem no período' : i === f ? (i === hoje ? 'Contas que vencem hoje' : `Contas que vencem em ${de}`) : `Contas que vencem de ${de} a ${ate}`;
    return (
      <>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <CampoData rotulo="De" valor={de} aoMudar={setDe} />
          </View>
          <View style={{ flex: 1 }}>
            <CampoData rotulo="Até" valor={ate} aoMudar={setAte} />
          </View>
        </View>
        {(de !== hojeBR() || ate !== ateInicial) && (
          <Botao
            titulo={dias ? `Voltar para os próximos ${dias} dias` : 'Voltar para hoje'}
            tipo="secundario"
            onPress={() => {
              setDe(hojeBR());
              setAte(ateInicial);
            }}
          />
        )}
        {invertido ? (
          <Text style={estilos.dica}>A data final é anterior à inicial.</Text>
        ) : !ok ? null : (
          <>
            <View style={estilos.resumo}>
              <Text style={estilos.resumoTexto}>
                {titulo} · {lst.length} {lst.length === 1 ? 'título' : 'títulos'}
              </Text>
              <Text style={estilos.resumoValor}>{formatarMoeda(soma(lst))}</Text>
            </View>
            {lst.length === 0 ? (
              <Text style={estilos.dica}>Nenhuma conta {quais.replace(' e ', ' ou ').replace(/s$/, '')} com vencimento {i === f ? 'nesta data' : 'neste período'}.</Text>
            ) : (
              <>
                <Lista>{lst.map(linha)}</Lista>
                <Botao titulo="Imprimir esta relação" tipo="secundario" onPress={() => imprimirTitulos(`${titulo}${sufixo}`, lst, tipo)} />
              </>
            )}
          </>
        )}
      </>
    );
  }

  function agrupado() {
    const filtroPeriodo = (
      <>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <CampoData rotulo="Vencimento de" valor={gDe} aoMudar={setGDe} />
          </View>
          <View style={{ flex: 1 }}>
            <CampoData rotulo="Até" valor={gAte} aoMudar={setGAte} />
          </View>
        </View>
        {gDe || gAte ? (
          <Text
            style={estilos.link}
            onPress={() => {
              setGDe('');
              setGAte('');
            }}
          >
            Limpar o período (ver todos os vencimentos)
          </Text>
        ) : (
          <Text style={estilos.nota}>Sem datas: todos os vencimentos.</Text>
        )}
      </>
    );
    if (!grupos.length)
      return (
        <>
          {filtroPeriodo}
          <Text style={estilos.dica}>Nenhuma conta {quais.replace(' e ', ' ou ').replace(/s$/, '')}{gDe || gAte ? ' neste período' : ''}.</Text>
        </>
      );
    return (
      <>
        {filtroPeriodo}
        <Busca valor={filtro} aoMudar={setFiltro} dica={m === 'pessoa' ? (receber ? 'Nome do cliente' : 'Nome do fornecedor') : receber ? 'Tipo de receita' : 'Tipo de despesa'} />
        {visiveis.length === 0 && <Text style={estilos.dica}>Nenhum com "{filtro.trim()}".</Text>}
        {visiveis.map((g) => {
          const ab = aberto === g.chave || visiveis.length === 1;
          return (
            <View key={g.chave} style={estilos.grupo}>
              <Pressable onPress={() => setAberto(ab ? null : g.chave)} style={({ pressed }) => [estilos.grupoTopo, pressed && { opacity: 0.7 }]} accessibilityRole="button">
                <Ionicons name={ab ? 'chevron-down' : 'chevron-forward'} size={18} color={cores.primaria} />
                <View style={{ flex: 1 }}>
                  <Text style={estilos.grupoNome}>{g.nome}</Text>
                  <Text style={estilos.grupoDetalhe}>
                    {g.detalhe}
                    {g.vencido > 0 ? ` · vencido ${formatarMoeda(g.vencido)}` : ''}
                  </Text>
                </View>
                <Text style={[estilos.grupoTotal, g.vencido > 0 && { color: cores.erro }]}>{formatarMoeda(g.total)}</Text>
              </Pressable>
              {ab && (
                <>
                  {/* V233: no início da relação, o total dos títulos dele: vencidos, a vencer e total */}
                  <TotaisTitulos
                    destaque
                    linhas={[
                      ...(sit === 'sem' ? [] : [{ rotulo: 'Vencidos', valor: g.vencido, alerta: true }, { rotulo: 'A vencer', valor: g.total - g.vencido - g.pago }]),
                      ...(sit === 'com' ? [{ rotulo: receber ? 'Já recebidos' : 'Já pagos', valor: g.pago }] : []),
                      { rotulo: `Total (${g.titulos.length})`, valor: g.total, forte: true },
                    ]}
                  />
                  {porNota && m === 'pessoa' ? (
                    <NotasFornecedor titulos={g.titulos} tipo={tipo} de={dataValida(gDe) ? paraBanco(gDe) : null} ate={dataValida(gAte) ? paraBanco(gAte) : null} semNome sit={sit} subtitulo={textoPeriodo()} />
                  ) : (
                    <>
                      <Lista>{g.titulos.map(linha)}</Lista>
                      <Botao titulo={`Imprimir: ${g.nome}`} tipo="secundario" onPress={() => imprimirTitulos(g.nome, g.titulos, tipo, textoPeriodo())} />
                    </>
                  )}
                </>
              )}
            </View>
          );
        })}
        <View style={estilos.resumo}>
          <Text style={estilos.resumoTexto}>
            {visiveis.length} {m === 'pessoa' ? (receber ? (visiveis.length === 1 ? 'cliente' : 'clientes') : visiveis.length === 1 ? 'fornecedor' : 'fornecedores') : visiveis.length === 1 ? 'tipo' : 'tipos'}
          </Text>
          <Text style={estilos.resumoValor}>{formatarMoeda(visiveis.reduce((s, g) => s + g.total, 0))}</Text>
        </View>
        <Botao
          titulo={`Imprimir todos (${m === 'pessoa' ? (receber ? 'por cliente' : 'por fornecedor') : 'por tipo'})`}
          tipo="secundario"
          onPress={async () => {
            if (porNota && m === 'pessoa') {
              setErro(null);
              try {
                const ts = visiveis.flatMap((g) => g.titulos);
                const todos = await lerTitulosDasNotas(tipo, ts);
                imprimirNotas(montarNotas(todos, new Set(ts.map((t) => t.id)), tipo, hoje, dataValida(gDe) ? paraBanco(gDe) : null, dataValida(gAte) ? paraBanco(gAte) : null, sit), tipo, `${textoPeriodo()}${sufixo}`);
              } catch (e) {
                setErro(traduzirErro(e));
              }
              return;
            }
            imprimirTitulos(
              `Contas ${quais} ${m === 'pessoa' ? (receber ? 'por cliente' : 'por fornecedor') : 'por tipo'}${sufixo}`,
              visiveis.flatMap((g) => g.titulos),
              tipo,
              textoPeriodo(),
            );
          }}
        />
        {erro && <Text style={[estilos.dica, { color: cores.erro }]}>{erro}</Text>}
      </>
    );
  }

  return (
    <View style={{ gap: 8 }}>
      <Secao titulo={`Contas ${quais}`} />
      <Escolha
        rotulo="Ver"
        opcoes={[
          { valor: 'periodo', rotulo: 'Por vencimento' },
          { valor: 'pessoa', rotulo: receber ? 'Por cliente' : 'Por fornecedor' },
          { valor: 'tipo', rotulo: 'Por tipo' },
        ]}
        valor={modo}
        aoMudar={(v) => {
          if (!v.length) return;
          setModo(v);
          setAberto(null);
          setFiltro('');
        }}
      />
      {abertos === null ? <ActivityIndicator color={cores.primaria} style={{ marginTop: 8 }} /> : m === 'periodo' ? periodo() : agrupado()}
    </View>
  );
}

const estilos = StyleSheet.create({
  cabecalho: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura, borderBottomWidth: 2, borderBottomColor: cores.primaria, paddingBottom: 6 },
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  resumo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12 },
  resumoTexto: { flex: 1, fontSize: tam.pequeno + 1, color: cores.textoSuave, fontWeight: '600' },
  resumoValor: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  grupo: { gap: 6 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  grupoTopo: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10 },
  grupoNome: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  grupoDetalhe: { fontSize: tam.pequeno, color: cores.textoSuave },
  grupoTotal: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
});

/**
 * V235: resultado da busca (fornecedor/cliente, nº, descrição ou documento) com o período de vencimento
 * (em branco = todos) e, no início, a soma: vencidos, a vencer, total em aberto e o que já foi pago.
 */
export function ResultadoBusca({ achados, tipo, linha, rotulo, porNota, sit = 'com' }: { /** V315 */ sit?: FiltroAbertos; /** V307 (consulta): por fornecedor/cliente, nota e parcelas */ porNota?: boolean; achados: Titulo[]; tipo: TipoTitulo; linha: (t: Titulo) => React.ReactNode; rotulo?: string }) {
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const hoje = hojeBanco();
  const i = dataValida(de) ? paraBanco(de)! : null;
  const f = dataValida(ate) ? paraBanco(ate)! : null;
  const lst = filtrarAbertos(achados, sit)
    .filter((t) => !(i && t.data_vencimento < i) && !(f && t.data_vencimento > f))
    .sort((a, b) => (a.data_vencimento < b.data_vencimento ? -1 : a.data_vencimento > b.data_vencimento ? 1 : a.numero - b.numero));
  const quais = sit === 'so' ? ' em aberto' : sit === 'sem' ? (tipo === 'receber' ? ' recebidas' : ' pagas') : '';
  const abertos = lst.filter((t) => t.situacao === 'aberto' || t.situacao === 'parcial');
  const vencido = abertos.filter((t) => t.data_vencimento < hoje).reduce((s, t) => s + saldoTitulo(t), 0);
  const total = abertos.reduce((s, t) => s + saldoTitulo(t), 0);
  const pago = lst.reduce((s, t) => s + Number(t.valor_pago ?? 0), 0);
  // um fornecedor só: o nome vai uma vez, no alto de tudo
  const unico = porNota && lst.length > 0 && lst.every((t) => t.pessoa_id && t.pessoa_id === lst[0].pessoa_id) ? (um(lst[0].pessoa)?.nome as string | undefined) : undefined;
  return (
    <View style={{ gap: 8 }}>
      {unico ? <Text style={estilos.cabecalho}>{unico}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Vencimento de" valor={de} aoMudar={setDe} />
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Até" valor={ate} aoMudar={setAte} />
        </View>
      </View>
      {de || ate ? (
        <Text
          style={estilos.link}
          onPress={() => {
            setDe('');
            setAte('');
          }}
        >
          Limpar o período (ver todos os vencimentos)
        </Text>
      ) : (
        <Text style={estilos.nota}>Sem datas: todos os vencimentos.</Text>
      )}
      {sit !== 'sem' && <TotaisTitulos
        destaque
        linhas={[
          { rotulo: 'Vencidos', valor: vencido, alerta: true },
          { rotulo: 'A vencer', valor: total - vencido },
          { rotulo: `Total em aberto (${abertos.length})`, valor: total, forte: true },
        ]}
      />}
      {pago > 0 && (
        <Text style={estilos.nota}>
          Já {tipo === 'receber' ? 'recebido' : 'pago'} nestes títulos: {formatarMoeda(pago)}
        </Text>
      )}
      {lst.length === 0 ? (
        <Text style={estilos.dica}>Nenhum título{sit === 'so' ? ' em aberto' : sit === 'sem' ? (tipo === 'receber' ? ' recebido' : ' pago') : ''}{de || ate ? ' neste período' : ''}.</Text>
      ) : porNota ? (
        <NotasFornecedor
          titulos={lst}
          tipo={tipo}
          de={i}
          ate={f}
          semNome={!!unico}
          sit={sit}
          subtitulo={`${tipo === 'receber' ? 'Contas a receber' : 'Contas a pagar'}${quais}${de || ate ? ` · vencimento ${de ? `de ${de} ` : ''}${ate ? `até ${ate}` : ''}` : ''}`}
        />
      ) : (
        <>
          <Lista>{lst.map(linha)}</Lista>
          <Botao
            titulo="Imprimir esta relação"
            tipo="secundario"
            onPress={() =>
              imprimirTitulos(
                rotulo ? `Títulos: ${rotulo}` : 'Títulos',
                lst,
                tipo,
                `${tipo === 'receber' ? 'Contas a receber' : 'Contas a pagar'}${quais}${de || ate ? ` · vencimento ${de ? `de ${de} ` : ''}${ate ? `até ${ate}` : ''}` : ''}`,
              )
            }
          />
        </>
      )}
    </View>
  );
}
