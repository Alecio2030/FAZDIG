import React, { useEffect } from 'react';
import { useRoute } from '@react-navigation/native';
import AbasTela from './AbasTela';

export type Aba = 'cadastrar' | 'consultar';

/** A tela foi aberta só para consulta (V250: acesso "Consulta" na operação)? */
export function useSoConsulta(): boolean {
  let params: any;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    params = useRoute().params;
  } catch {
    params = undefined;
  }
  return !!params?.soConsulta;
}

/** Abas do padrão das telas: Cadastrar | Consultar. Com acesso só de consulta, fica só a aba Consultar. */
export default function AbasCadastro({ aba, aoMudar, rotuloCadastrar = 'Cadastrar' }: { aba: Aba; aoMudar: (a: Aba) => void; rotuloCadastrar?: string }) {
  const soConsulta = useSoConsulta();
  useEffect(() => {
    if (soConsulta && aba !== 'consultar') aoMudar('consultar');
  }, [soConsulta, aba]);
  return (
    <AbasTela
      opcoes={
        soConsulta
          ? [{ valor: 'consultar', rotulo: 'Consultar' }]
          : [
              { valor: 'cadastrar', rotulo: rotuloCadastrar },
              { valor: 'consultar', rotulo: 'Consultar' },
            ]
      }
      valor={[soConsulta ? 'consultar' : aba]}
      aoMudar={(v) => aoMudar(v[0] as Aba)}
    />
  );
}
