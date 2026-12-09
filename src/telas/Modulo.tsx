import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import Tela from '../componentes/Tela';
import ItemMenu from '../componentes/ItemMenu';
import CentrosDaAba from '../componentes/CentrosDaAba';
import { MODULOS, abrirFuncao, type ChaveModulo } from '../navegacao/modulos';
import { useSessao } from '../contexto/SessaoContext';
import { nivelOperacao } from '../lib/acessos';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';

/** Lista as funções de um módulo (abas Pecuário, Agrícola e Financeiro). */
export default function Modulo({ chave }: { chave: ChaveModulo }) {
  const navegacao = useNavigation<NavPilha>();
  const modulo = MODULOS[chave];
  const { modoAdm, fazendaAtiva } = useSessao();
  // V137: no Administrativo e no Particular saem as funções que só existem nas fazendas
  const fora = modoAdm ? FORA_ADM : fazendaAtiva?.tipo === 'particular' ? FORA_PARTICULAR : null;
  // V250: só as operações liberadas para a pessoa (Mais › Usuários e acessos)
  const funcoes = (fora ? modulo.funcoes.filter((f) => !fora.includes(f.chave)) : modulo.funcoes).filter((f) => nivelOperacao(fazendaAtiva, chave, f.chave) !== null);
  return (
    <Tela emAba>
      {/* V173: soma dos centros de custo (grau 3) da unidade em uso; tocando, abre os lançamentos */}
      <CentrosDaAba chave={chave} />
      <View style={estilos.lista}>
        {funcoes.map((f, i) => (
          <View key={f.chave} style={i > 0 && estilos.divisor}>
            <ItemMenu
              icone={f.icone}
              titulo={f.titulo}
              descricao={nivelOperacao(fazendaAtiva, chave, f.chave) === 'consulta' ? `Só consulta · ${f.descricao}` : f.descricao}
              onPress={() => abrirFuncao(navegacao, f, nivelOperacao(fazendaAtiva, chave, f.chave))}
            />
          </View>
        ))}
      </View>
    </Tela>
  );
}

export const FORA_ADM = ['vendas', 'notas', 'notas_recebidas'];
export const FORA_PARTICULAR = ['vendas', 'notas', 'notas_recebidas', 'imobilizado', 'plano', 'tipos', 'transferencias'];

export const estilos = StyleSheet.create({
  lista: { borderRadius: tam.raio, overflow: 'hidden', borderWidth: 1, borderColor: cores.borda },
  divisor: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cores.borda },
});
