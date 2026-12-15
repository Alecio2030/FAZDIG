import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import Escolha from '../../componentes/Escolha';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, paraBanco } from '../../lib/datas';
import { formatarNumero } from '../../lib/formatos';
import { lerAnimaisConf, type AnimalConf } from '../../lib/confinamento';
import { cores, tam } from '../../tema';

/** V266 · Alterar a data em que os animais entraram no lote: todos os de uma data ou só alguns brincos. */
export default function DataEntradaLote({ fazendaId, loteId, dataLote, aoConcluir, aoFechar }: { fazendaId: string; loteId: string; dataLote: string; aoConcluir: (aviso: string) => void; aoFechar: () => void }) {
  const [lista, setLista] = useState<AnimalConf[] | null>(null);
  const [de, setDe] = useState<string | null>(null);
  const [brincos, setBrincos] = useState('');
  const [data, setData] = useState(doBanco(dataLote));
  const [pesos, setPesos] = useState<string[]>(['sim']);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    lerAnimaisConf(fazendaId, loteId)
      .then((l) => {
        if (!vivo) return;
        setLista(l);
        const datas = [...new Set(l.map((a) => a.no_lote_desde).filter(Boolean))];
        if (datas.length === 1) setDe(datas[0]);
      })
      .catch((e) => vivo && setErro(traduzirErro(e)));
    return () => {
      vivo = false;
    };
  }, [fazendaId, loteId]);

  const grupos = Object.entries((lista ?? []).reduce<Record<string, number>>((m, a) => (a.no_lote_desde ? { ...m, [a.no_lote_desde]: (m[a.no_lote_desde] ?? 0) + 1 } : m), {})).sort(([a], [b]) => a.localeCompare(b));

  async function gravar() {
    setErro(null);
    if (!de) return setErro('Escolha a data de entrada que vai mudar.');
    if (!dataValida(data)) return setErro('Informe a data nova.');
    const pedidos = [...new Set(brincos.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    const doDia = (lista ?? []).filter((a) => a.no_lote_desde === de);
    const escolhidos = pedidos.length ? doDia.filter((a) => a.brinco && pedidos.includes(a.brinco.trim().toUpperCase())) : doDia;
    const faltam = pedidos.filter((b) => !escolhidos.some((a) => a.brinco?.trim().toUpperCase() === b));
    if (faltam.length) return setErro(`Brincos que não entraram em ${doBanco(de)} neste lote: ${faltam.join(', ')}.`);
    if (paraBanco(data) === de) return setErro('A data nova é igual à atual.');
    setSalvando(true);
    try {
      const r = await consulta<any>(supabase.rpc('confinamento_alterar_entrada', { p: { lote: loteId, data: paraBanco(data), de, animais: escolhidos.map((a) => a.id), pesos: pesos[0] === 'sim' } }));
      aoConcluir(`Entrada de ${formatarNumero(r.cabecas)} ${r.cabecas === 1 ? 'animal alterada' : 'animais alterada'} para ${data}${r.pesos ? `, com ${formatarNumero(r.pesos)} ${r.pesos === 1 ? 'peso' : 'pesos'} daquele dia` : ''}.`);
    } catch (e) {
      setErro(traduzirErro(e));
      setSalvando(false);
    }
  }

  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Alterar a data de entrada no lote</Text>
      {!lista ? (
        !erro && <ActivityIndicator color={cores.primaria} />
      ) : (
        <>
          <Escolha rotulo="Entraram em" opcoes={grupos.map(([d, n]) => ({ valor: d, rotulo: `${doBanco(d)} · ${formatarNumero(n)} cab.` }))} valor={de ? [de] : []} aoMudar={(v) => setDe(v[0] ?? null)} />
          <Campo rotulo="Só estes brincos (opcional)" value={brincos} onChangeText={setBrincos} autoCapitalize="characters" placeholder="Em branco = todos desta data. Ex.: 222, 33, 34" />
          <CampoData rotulo="Data nova *" valor={data} aoMudar={setData} />
          <Escolha
            rotulo="Os pesos lançados naquele dia"
            opcoes={[
              { valor: 'sim', rotulo: 'Mudam junto' },
              { valor: 'nao', rotulo: 'Ficam como estão' },
            ]}
            valor={pesos}
            aoMudar={(v) => v[0] && setPesos(v)}
          />
        </>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo="Gravar a data" onPress={gravar} carregando={salvando} />
      <Botao titulo="Fechar" tipo="secundario" onPress={aoFechar} />
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
});
