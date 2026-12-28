import { useRoute } from '@react-navigation/native';
import { TODAS } from './unidades';

/**
 * V312: filtro "De qual unidade" das telas do Grupo (Pagar, Aprovar, Autorizar, Consultar...). Abre em Todas, como sempre;
 * vindo do "O que você quer lançar?", abre na fazenda (ou no Administrativo) que a pessoa marcou lá.
 */
export function useUnidadeInicial(padrao: string = TODAS): string {
  const { params } = useRoute();
  return (params as { unidade?: string } | undefined)?.unidade ?? padrao;
}
