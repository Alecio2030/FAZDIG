import React from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import ItemMenu from '../../componentes/ItemMenu';
import { useSoConsulta } from '../../componentes/AbasCadastro';
import { estilos } from '../Modulo';
import type { NavPilha } from '../../navegacao/rotas';

/** V317: Financeiro › Financiamentos e empréstimos: um ícone para os contratos de banco e outro para os empréstimos particulares. */
export default function FinanciamentosMenu() {
  const navegacao = useNavigation<NavPilha>();
  const soConsulta = useSoConsulta();
  const abrir = (tipo: 'financiamento' | 'emprestimo') => navegacao.push('FinanciamentoForm', soConsulta ? { tipo, soConsulta } : { tipo });
  return (
    <Tela>
      <View style={estilos.lista}>
        <ItemMenu icone="business-outline" titulo="FINANCIAMENTOS" descricao="Contratos com banco: liberação, IOF, tabela de parcelas, juros e saldo devedor" onPress={() => abrir('financiamento')} />
        <View style={estilos.divisor}>
          <ItemMenu icone="people-outline" titulo="EMPRÉSTIMOS" descricao="Empréstimos particulares: credor, valor, vencimentos, juros, correção monetária e saldo devedor" onPress={() => abrir('emprestimo')} />
        </View>
      </View>
    </Tela>
  );
}
