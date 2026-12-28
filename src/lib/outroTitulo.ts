import { CommonActions } from '@react-navigation/native';
import type { NavPilha } from '../navegacao/rotas';
import type { TipoTitulo } from './titulos';

/** V314: depois de pagar, volta para a aba Pagar/Receber de onde a pessoa veio (com a busca e a fazenda que ela tinha escolhido) ou abre essa aba. */
export function irParaOutroTitulo(navegacao: NavPilha, tipo: TipoTitulo) {
  const rotas = (navegacao.getState()?.routes ?? []) as { key: string; name: string; params?: any }[];
  let i = rotas.length - 1;
  while (i >= 0 && !(rotas[i].name === 'TituloForm' && rotas[i].params?.numero == null && (rotas[i].params?.tipo ?? 'pagar') === tipo)) i--;
  if (i >= 0 && i < rotas.length - 1) {
    navegacao.dispatch({ ...CommonActions.setParams({ irParaPagar: Date.now() }), source: rotas[i].key });
    navegacao.pop(rotas.length - 1 - i);
  } else navegacao.push('TituloForm', { tipo, aba: 'pagar' });
}
