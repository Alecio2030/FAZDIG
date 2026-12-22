// V294 · Autorização do pagamento (antes de pagar). Opcional: o Produtor liga em Contas a pagar › Autorizar.
import { supabase, traduzirErro } from './supabase';

export type Autorizacao = { exige: boolean; autorizados: Set<string> };

/** Se o sistema exige autorização e quais títulos em aberto já estão autorizados. */
export async function buscarAutorizacao(): Promise<Autorizacao> {
  const { data, error } = await supabase.rpc('autorizacao_situacao');
  if (error) throw new Error(traduzirErro(error));
  const d = data as { exige: boolean; autorizados: { id: string }[] } | null;
  return { exige: !!d?.exige, autorizados: new Set((d?.autorizados ?? []).map((a) => a.id)) };
}

/** Só trava quem não é Produtor nem Administrador (quem autoriza pode pagar direto). */
export const faltaAutorizar = (a: Autorizacao | null, id: string, dono: boolean) => !!a?.exige && !dono && !a.autorizados.has(id);

export const AVISO_SEM_AUTORIZACAO = 'Este pagamento ainda não foi autorizado. O Produtor autoriza em Contas a pagar › Autorizar; depois disso o pagamento abre aqui.';
