import React from 'react';
import Campo from './Campo';
import { mascaraMoeda, mascaraUnitario } from '../lib/formatos';

type Props = {
  rotulo: string;
  valor: string;
  aoMudar: (t: string) => void;
  erro?: string | null;
  ajuda?: string;
  placeholder?: string;
  negativo?: boolean;
  /** V280: preço unitário com mais de 2 casas (digita com vírgula); sem isso, dinheiro com 2 casas */
  casas?: number;
};

/** Campo de dinheiro: sempre no formato 1.234,56 (duas casas depois da vírgula, ponto a cada 3 casas). */
export default function CampoMoeda({ rotulo, valor, aoMudar, erro, ajuda, placeholder = '0,00', negativo, casas }: Props) {
  const livre = casas != null && casas > 2;
  return (
    <Campo
      rotulo={rotulo}
      value={valor}
      onChangeText={(t) => aoMudar(livre ? mascaraUnitario(t, casas) : mascaraMoeda(t, negativo))}
      keyboardType={livre ? 'decimal-pad' : negativo ? 'numbers-and-punctuation' : 'number-pad'}
      placeholder={placeholder}
      erro={erro}
      ajuda={ajuda}
      style={{ textAlign: 'right' }}
    />
  );
}
