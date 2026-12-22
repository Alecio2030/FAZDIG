import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import Escolha from './Escolha';
import Secao from './Secao';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { doBanco } from '../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { somarCustos, type CustoLote } from '../lib/mapaTrato';
import { cores, tam } from '../tema';

type Modo = 'mes' | 'acerto' | 'custo';
type Parceiro = {
  pessoa: string; nome: string; parceria: string | null; parceria_numero: number | null; cabecas: number; dias: number; kg: number;
  valor: number; parte: number; modo: Modo; perc: number;
  titulos: { id: string; numero: number; valor: number; situacao: string; vencimento: string }[];
};
const ROTULO_MODO: Record<Modo, string> = { mes: 'Cobrado todo mês', acerto: 'Só no acerto final', custo: 'Não cobra (custo da fazenda)' };

/** V291 · Trato do dia: valor da dieta por kg, por boi e por curral, e o que cada parceiro deve no mês. */
export default function CustoTrato({ fazendaId, data, lotes }: { fazendaId: string; data: string; lotes: CustoLote[] }) {
  const [parceiros, setParceiros] = useState<Parceiro[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [modo, setModo] = useState<string[]>(['mes']);
  const [perc, setPerc] = useState('');
  const [gravando, setGravando] = useState(false);
  const { currais, total } = somarCustos(lotes);

  const carregar = useCallback(async () => {
    try {
      setParceiros(await consulta<Parceiro[]>(supabase.rpc('trato_mes_parceiros', { p_fazenda: fazendaId, p_data: data })));
    } catch (e) {
      setErro(traduzirErro(e));
      setParceiros([]);
    }
  }, [fazendaId, data]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  async function gravar(p: Parceiro) {
    setErro(null);
    const v = perc.trim() ? lerNumero(perc) : null;
    if (modo[0] === 'mes' && perc.trim() && (v == null || v <= 0 || v > 100)) return setErro('O percentual do parceiro fica entre 0 e 100.');
    setGravando(true);
    const { error } = await supabase.rpc('trato_definir_cobranca', { p: { fazenda: fazendaId, pessoa: p.pessoa, parceria: p.parceria, modo: modo[0], perc: modo[0] === 'mes' ? v : null } });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    setAberto(null);
    carregar();
  }

  return (
    <>
      <Secao titulo="Custo por curral no dia" />
      {currais.map((c) => (
        <View key={c.curral} style={estilos.cartao}>
          <Text style={estilos.titulo}>{c.curral}</Text>
          <Text style={estilos.nota}>
            {c.lotes.join(', ')} · {formatarNumero(c.cabecas)} cab. · {formatarNumero(c.kg, 1)} kg
          </Text>
          <Linha a="Valor da dieta por kg" b={c.porKg != null ? formatarMoeda(c.porKg) : 'sem preço'} />
          <Linha a="Por boi no dia" b={c.porBoi != null ? formatarMoeda(c.porBoi) : 'sem preço'} />
          <Linha a="Curral no dia" b={formatarMoeda(c.valor)} forte />
          <Text style={estilos.nota}>Custo baixado do estoque (preço médio): {formatarMoeda(c.custo)}</Text>
        </View>
      ))}
      <View style={[estilos.cartao, { backgroundColor: cores.sucessoFundo }]}>
        <Linha a="Total do dia" b={formatarMoeda(total.valor)} forte />
        <Text style={estilos.nota}>
          {formatarNumero(total.cabecas)} cab. · {formatarNumero(total.kg, 1)} kg
          {total.porBoi != null ? ` · média de ${formatarMoeda(total.porBoi)} por boi` : ''}
        </Text>
      </View>
      <Text style={estilos.nota}>O valor usa o preço da última compra de cada alimento, ou o preço por kg informado na dieta. O estoque baixa pelo preço médio.</Text>

      <Secao titulo={`Gado de parceiro em ${data.slice(5, 7)}/${data.slice(0, 4)}`} />
      {erro && <Aviso tipo="erro" texto={erro} />}
      {parceiros === null ? (
        <ActivityIndicator color={cores.primaria} />
      ) : !parceiros.length ? (
        <Text style={estilos.nota}>Nenhum gado de parceiro no trato deste mês. Todo o custo é da fazenda.</Text>
      ) : (
        parceiros.map((p) => {
          const chave = `${p.pessoa}|${p.parceria ?? ''}`;
          return (
            <View key={chave} style={estilos.cartao}>
              <Text style={estilos.titulo}>{p.nome}</Text>
              <Text style={estilos.nota}>
                {p.parceria_numero != null ? `Parceria nº ${p.parceria_numero} · ` : ''}
                {formatarNumero(p.cabecas)} cab. · {p.dias === 1 ? '1 dia' : `${p.dias} dias`} · {formatarNumero(p.kg, 1)} kg
              </Text>
              <Linha a="Trato do gado dele" b={formatarMoeda(p.valor)} />
              <Linha a={p.modo === 'mes' ? `A receber (${formatarNumero(p.perc, Number.isInteger(Number(p.perc)) ? 0 : 2)}%)` : ROTULO_MODO[p.modo]} b={p.modo === 'mes' ? formatarMoeda(p.parte) : ''} forte />
              {p.titulos.map((t) => (
                <Text key={t.id} style={estilos.nota}>
                  Título nº {t.numero}: {formatarMoeda(t.valor)}, {t.situacao === 'cancelado' ? 'cancelado' : `vence ${doBanco(t.vencimento)}`}
                </Text>
              ))}
              {aberto === chave ? (
                <>
                  <Escolha
                    rotulo="Como cobrar"
                    opcoes={[{ valor: 'mes', rotulo: 'Todo mês' }, ...(p.parceria ? [{ valor: 'acerto', rotulo: 'Só no acerto final' }] : []), { valor: 'custo', rotulo: 'Não cobrar' }]}
                    valor={modo}
                    aoMudar={(x) => x[0] && setModo(x)}
                  />
                  {modo[0] === 'mes' && <Campo rotulo="Parte do parceiro no custo (%)" value={perc} onChangeText={setPerc} keyboardType="decimal-pad" ajuda="Em branco: o % da parceria ou, sem ele, 100%." />}
                  <Text style={estilos.nota}>Vale para o mês atual inteiro e daí em diante.</Text>
                  <Botao titulo="Salvar a cobrança" onPress={() => gravar(p)} carregando={gravando} />
                  <Botao titulo="Voltar" tipo="secundario" onPress={() => setAberto(null)} />
                </>
              ) : (
                <Text
                  style={estilos.link}
                  accessibilityRole="button"
                  onPress={() => {
                    setModo([p.modo]);
                    setPerc(numeroParaCampo(Number(p.perc)));
                    setErro(null);
                    setAberto(chave);
                  }}
                >
                  Mudar a cobrança
                </Text>
              )}
            </View>
          );
        })
      )}
      {parceiros?.some((p) => p.modo === 'mes') ? (
        <Text style={estilos.nota}>O título do mês cresce sozinho a cada trato e vence no dia 10 do mês seguinte (dá para mudar no Contas a receber). O que foi cobrado aqui não entra de novo no acerto final.</Text>
      ) : null}
    </>
  );
}

function Linha({ a, b, forte }: { a: string; b: string; forte?: boolean }) {
  return (
    <View style={estilos.linha}>
      <Text style={[estilos.texto, { flex: 1 }, forte && { fontWeight: '800' }]}>{a}</Text>
      <Text style={[estilos.texto, { fontWeight: forte ? '800' : '600' }]}>{b}</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 6 },
  titulo: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.primariaEscura },
  linha: { flexDirection: 'row', gap: 10 },
  texto: { fontSize: tam.texto, color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 6 },
});
