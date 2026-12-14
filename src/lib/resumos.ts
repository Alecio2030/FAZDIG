// V261: Dados Financeiros e Dados Econômicos da página de rosto (visão rápida, só para os Produtores).
import { consulta, supabase } from './supabase';

export type LinhaFinanceira = { ordem: number; linha: string; sinal: number; vencidos: number; ate7: number; ate30: number; total: number };
export type LinhaResultado = { inicio: string | null; ate: string; atividade: string; ordem: number; receitas: number; custos: number; resultado: number };

const num = (v: unknown) => Number(v ?? 0);

export async function lerDadosFinanceiros(): Promise<LinhaFinanceira[]> {
  const r = await consulta<any[]>(supabase.rpc('dados_financeiros'));
  return r.map((x) => ({ ...x, vencidos: num(x.vencidos), ate7: num(x.ate7), ate30: num(x.ate30), total: num(x.total) }));
}

export async function lerResultadoAberto(): Promise<LinhaResultado[]> {
  const r = await consulta<any[]>(supabase.rpc('resultado_periodo_aberto'));
  return r.map((x) => ({ ...x, receitas: num(x.receitas), custos: num(x.custos), resultado: num(x.resultado) }));
}

/** Os Dados Econômicos e Financeiros abrem para o Master do sistema, o Produtor Master e os Produtores. */
export async function vejoResumos(): Promise<boolean> {
  const { data } = await supabase.rpc('meu_papel_acesso');
  return data === 'sistema' || data === 'master' || data === 'produtor';
}
