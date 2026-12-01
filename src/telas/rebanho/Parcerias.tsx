import React, { useLayoutEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import MovimentacaoForm from './MovimentacaoForm';
import type { NavPilha } from '../../navegacao/rotas';

/**
 * V212 – Pecuário › Parcerias: Registrar (Entrada e Saída da parceria, que saíram de Movimentações) | Consultar.
 * O registro usa a mesma tela das movimentações, só com os tipos da parceria e o lote da parceria.
 */
export default function Parcerias() {
  const navegacao = useNavigation<NavPilha>();
  useLayoutEffect(() => {
    navegacao.setOptions({ title: 'Parcerias' });
  }, [navegacao]);
  return <MovimentacaoForm modoTela="parceria" />;
}
