import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Tela from '../componentes/Tela';
import Aviso from '../componentes/Aviso';
import TabelaResumo from '../componentes/TabelaResumo';
import { lerDadosFinanceiros, type LinhaFinanceira } from '../lib/resumos';
import { traduzirErro } from '../lib/supabase';
import { hojeExtenso } from '../lib/datas';
import { cores, tam } from '../tema';

/** V261: Dados Financeiros (página de rosto, só para os Produtores). Visão rápida; os detalhes continuam no Financeiro. */
export default function DadosFinanceiros() {
  const [linhas, setLinhas] = useState<LinhaFinanceira[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setLinhas(await lerDadosFinanceiros());
    } catch (e) {
      setErro(traduzirErro(e));
      setLinhas([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  return (
    <Tela
      atualizando={atualizando}
      aoAtualizar={async () => {
        setAtualizando(true);
        await carregar();
        setAtualizando(false);
      }}
    >
      <Text style={estilos.data}>{hojeExtenso()}</Text>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {linhas === null ? (
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 30 }} />
      ) : linhas.length > 0 ? (
        <>
          <TabelaResumo
            colunas={['Vencidos', 'Até 7 dias', 'Até 30 dias', 'Total']}
            linhas={linhas.map((l) => ({
              chave: String(l.ordem),
              rotulo: l.linha,
              negativa: l.sinal < 0,
              total: l.sinal === 0,
              valores: [l.ordem <= 2 ? null : l.vencidos, l.ate7, l.ate30, l.total],
            }))}
          />
          <Text style={estilos.nota}>
            Até 30 dias inclui os 7 primeiros (o saldo em 30 dias é o que se espera ter daqui a 30 dias). Os vencidos ficam à parte e entram só no Total. Financiamentos: parcelas que vencem em até 12 meses. Outros créditos e débitos: contas do Particular dos sócios e adiantamentos (a fornecedores e de clientes). Os detalhes estão no Financeiro.
          </Text>
        </>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  data: { fontSize: tam.pequeno + 1, color: cores.textoSuave, textAlign: 'center' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
