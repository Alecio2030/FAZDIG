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

// ---------- V262: estoques e rebanho ----------
export type EstoqueCafe = { especie: string; sacas: number; preco: number | null; fonte: string | null; data: string | null };
export type EstoqueInsumo = { categoria: string; nome: string; quantidade: number; unidade: string };
export type ResumoEstoques = {
  cafe: EstoqueCafe[];
  producao: { cultura: string; sacas: number }[];
  insumos: EstoqueInsumo[];
  /** cabeças por chave de sexo e faixa (M0, M13, M25, M37, F0, F3, F9, F13, F25, F37) */
  rebanho: Record<string, number>;
  em_terceiros: number;
  cotacao: { preco: number; fonte: string; data: string; tipo: string } | null;
};

export async function lerEstoques(): Promise<ResumoEstoques> {
  const { data, error } = await supabase.rpc('resumo_estoques');
  if (error) throw error;
  const d = (data ?? {}) as any;
  return {
    cafe: (d.cafe ?? []).map((c: any) => ({ ...c, sacas: num(c.sacas), preco: c.preco == null ? null : num(c.preco) })),
    producao: (d.producao ?? []).map((c: any) => ({ ...c, sacas: num(c.sacas) })),
    insumos: (d.insumos ?? []).map((c: any) => ({ ...c, quantidade: num(c.quantidade) })),
    rebanho: d.rebanho ?? {},
    em_terceiros: num(d.em_terceiros),
    cotacao: d.cotacao ? { ...d.cotacao, preco: num(d.cotacao.preco) } : null,
  };
}

/** Linhas do rebanho por faixa (fêmeas de 0 a 12 meses somam as faixas 0-2, 3-8 e 9-12). */
export function linhasRebanho(r: Record<string, number>) {
  const g = (k: string) => Number(r[k] ?? 0);
  const faixas = [
    { rotulo: '0 a 12 meses', m: g('M0'), f: g('F0') + g('F3') + g('F9') },
    { rotulo: '13 a 24 meses', m: g('M13'), f: g('F13') },
    { rotulo: '25 a 36 meses', m: g('M25'), f: g('F25') },
    { rotulo: '+ 36 meses', m: g('M37'), f: g('F37') },
  ];
  return { faixas, machos: faixas.reduce((s, x) => s + x.m, 0), femeas: faixas.reduce((s, x) => s + x.f, 0) };
}

export const ROTULO_CATEGORIA: Record<string, string> = {
  combustivel: 'Combustíveis', defensivo: 'Defensivos', fertilizante: 'Fertilizantes', adubo: 'Adubos', corretivo: 'Corretivos',
  medicamento: 'Medicamentos', vacina: 'Vacinas', racao: 'Rações', sal_mineral: 'Sal mineral', nucleo_mineral: 'Núcleo mineral',
  volumoso: 'Volumosos', semente: 'Sementes', semen: 'Sêmen', embriao: 'Embriões', peca: 'Peças', outro: 'Outros', outros: 'Outros',
};
