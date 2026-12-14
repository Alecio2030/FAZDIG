// V260: período de apuração do resultado (encerra todo ano no dia e mês definidos com o Produtor Master).
import { consulta, supabase } from './supabase';

export type SituacaoPeriodo = 'encerrado' | 'a_encerrar' | 'aberto';
export type PeriodoApuracao = {
  inicio: string | null;
  fim: string;
  situacao: SituacaoPeriodo;
  receitas: number;
  custos: number;
  resultado: number;
  encerrado_em: string | null;
  encerrado_por: string | null;
};

export const ROTULO_SITUACAO: Record<SituacaoPeriodo, string> = {
  encerrado: 'Encerrado',
  a_encerrar: 'Terminou: falta encerrar',
  aberto: 'Em aberto',
};

/** Data do encerramento gravada no cadastro do Produtor (null = ainda não definida). */
export async function lerEncerramento(): Promise<string | null> {
  const r = await consulta<{ apuracao_encerramento: string | null }[]>(supabase.from('produtor').select('apuracao_encerramento').order('created_at').limit(1));
  return r[0]?.apuracao_encerramento ?? null;
}

export async function salvarEncerramento(dataBanco: string): Promise<void> {
  const { error } = await supabase.rpc('salvar_apuracao_encerramento', { p_data: dataBanco });
  if (error) throw error;
}

export async function listarPeriodos(): Promise<PeriodoApuracao[]> {
  const r = await consulta<any[]>(supabase.rpc('apuracao_periodos_lista'));
  return r.map((p) => ({ ...p, receitas: Number(p.receitas), custos: Number(p.custos), resultado: Number(p.resultado) }));
}

export async function encerrarPeriodo(fim: string): Promise<void> {
  const { error } = await supabase.rpc('encerrar_periodo', { p_fim: fim });
  if (error) throw error;
}

export async function reabrirPeriodo(fim: string): Promise<void> {
  const { error } = await supabase.rpc('reabrir_periodo', { p_fim: fim });
  if (error) throw error;
}

/** "30/06" a partir de "2027-06-30". */
export const diaMes = (dataBanco: string) => `${dataBanco.slice(8, 10)}/${dataBanco.slice(5, 7)}`;
