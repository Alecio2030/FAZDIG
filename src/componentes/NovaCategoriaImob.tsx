import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from './Campo';
import Botao from './Botao';
import Interruptor from './Interruptor';
import ContaImobilizado from './ContaImobilizado';
import { supabase, traduzirErro } from '../lib/supabase';
import { lerNumero } from '../lib/formatos';
import { CATEGORIAS_IMOB, carregarCategoriasImob, valorCategoriaNova, type Metodo } from '../lib/imobilizado';
import { cores, tam } from '../tema';

type Props = { metodo: Metodo; aoCriar: (valor: string) => void; aoCancelar: () => void };

/**
 * V278: categoria nova do Imobilizado, cadastrada na hora (como a conta nova nas Compras).
 * Leva a vida útil e o residual usuais, se trabalha por hora e a conta do Ativo Imobilizado do balancete.
 */
export default function NovaCategoriaImob({ metodo, aoCriar, aoCancelar }: Props) {
  const [nome, setNome] = useState('');
  const [vida, setVida] = useState('');
  const [residual, setResidual] = useState('');
  const [porHora, setPorHora] = useState(false);
  const [contaId, setContaId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const exaustao = metodo === 'exaustao';

  async function gravar() {
    setErro(null);
    const n = nome.trim();
    if (!n) return setErro('Digite o nome da categoria (ex.: Ferramentas, Pivô de irrigação).');
    const igual = CATEGORIAS_IMOB.find((c) => c.rotulo.trim().toLowerCase() === n.toLowerCase());
    if (igual) {
      aoCriar(igual.valor);
      return;
    }
    const v = lerNumero(vida);
    if (!(v && v > 0)) return setErro(`Informe a vida útil usual (${exaustao ? 'safras' : 'anos'}).`);
    const r = residual.trim() ? lerNumero(residual) : null;
    if (r != null && (r < 0 || r >= 100)) return setErro('O residual vai de 0 a 99%.');
    setSalvando(true);
    let valor = valorCategoriaNova(n);
    if (CATEGORIAS_IMOB.some((c) => c.valor === valor)) valor = `${valor}_${Date.now().toString(36).slice(-4)}`;
    const { error } = await supabase.from('imobilizado_categorias').insert({
      valor,
      rotulo: n,
      metodo,
      vida: v,
      residual_perc: r,
      usa_hora: !exaustao && porHora,
      conta_plano_id: contaId,
    });
    if (error) {
      setSalvando(false);
      return setErro(traduzirErro(error));
    }
    await carregarCategoriasImob();
    setSalvando(false);
    aoCriar(valor);
  }

  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Nova categoria ({exaustao ? 'exaustão' : 'depreciação'})</Text>
      <Campo rotulo="Nome da categoria *" value={nome} onChangeText={setNome} autoCapitalize="sentences" placeholder="Ex.: Ferramentas, Pivô de irrigação, Painéis solares" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Campo rotulo={`Vida útil usual (${exaustao ? 'safras' : 'anos'}) *`} value={vida} onChangeText={setVida} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Residual usual (%)" value={residual} onChangeText={setResidual} keyboardType="decimal-pad" />
        </View>
      </View>
      {!exaustao && (
        <Interruptor
          rotulo="Trabalha por hora"
          descricao="Como trator, máquina e veículo: o bem pede consumo e manutenção por hora, e o custo por hora vai para as atividades."
          valor={porHora}
          aoMudar={setPorHora}
        />
      )}
      <Text style={estilos.nota}>Conta do Ativo Imobilizado onde os bens desta categoria aparecem no balancete (sem conta: Outros bens).</Text>
      <ContaImobilizado valor={contaId} aoMudar={(id) => setContaId(id)} />
      {erro && <Text style={estilos.erro}>{erro}</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Botao titulo="Cancelar" tipo="secundario" onPress={aoCancelar} />
        </View>
        <View style={{ flex: 1 }}>
          <Botao titulo="Cadastrar a categoria" onPress={gravar} carregando={salvando} />
        </View>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 8, padding: 10, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: '#F7FAF6' },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  erro: { fontSize: tam.pequeno, color: cores.erro, lineHeight: 19 },
});
