import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Tela from '../componentes/Tela';
import Aviso from '../componentes/Aviso';
import Secao from '../componentes/Secao';
import TabelaResumo from '../componentes/TabelaResumo';
import { lerResultadoAberto, type LinhaResultado } from '../lib/resumos';
import { traduzirErro } from '../lib/supabase';
import { doBanco } from '../lib/datas';
import { cores, tam } from '../tema';

/**
 * V261: Dados Econômicos (página de rosto, só para os Produtores). Começa pelo resultado do período em aberto;
 * estoques, rebanho e o mercado (cotações, índices e relações de troca) entram nas próximas versões.
 */
export default function DadosEconomicos() {
  const [linhas, setLinhas] = useState<LinhaResultado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setLinhas(await lerResultadoAberto());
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

  const ini = linhas?.[0]?.inicio;
  const col = (a: string) => linhas?.find((l) => l.atividade === a);
  const ordem = ['Pecuária', 'Agrícola', 'Outras', 'Total'];

  return (
    <Tela
      atualizando={atualizando}
      aoAtualizar={async () => {
        setAtualizando(true);
        await carregar();
        setAtualizando(false);
      }}
    >
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Secao titulo="Resultado" />
      {linhas === null ? (
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 30 }} />
      ) : linhas.length > 0 ? (
        <>
          <TabelaResumo
            colunas={ordem}
            linhas={[
              { chave: 'r', rotulo: 'Receita total', valores: ordem.map((a) => col(a)?.receitas ?? 0) },
              { chave: 'c', rotulo: 'Custos e despesas', negativa: true, valores: ordem.map((a) => col(a)?.custos ?? 0) },
              { chave: 'x', rotulo: 'Resultado', total: true, valores: ordem.map((a) => col(a)?.resultado ?? 0) },
            ]}
          />
          <Text style={estilos.nota}>
            Período em aberto: {ini ? `de ${doBanco(ini)} até hoje` : 'desde o início do sistema'}. Outras: despesas operacionais, financeiras e outras das fazendas e o Administrativo. Os detalhes estão em Financeiro › Resultado da atividade.
          </Text>
        </>
      ) : null}
      <Aviso tipo="info" texto="Em preparação: estoques (café, soja, insumos), rebanho por faixa de idade, preços (Conab e Cooabriel), índices do Banco Central, dólar e relações de troca." />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
