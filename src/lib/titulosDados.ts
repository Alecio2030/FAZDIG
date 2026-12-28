// Leitura das contas em aberto. O servidor entrega no máximo 1.000 linhas por vez: lê em partes, senão os totais saem a menor (V298).
import { consulta, supabase } from './supabase';
import { filtrarUnidade } from './unidades';
import { CAMPOS_TITULO, type TipoTitulo, type Titulo } from './titulos';
import type { TituloNota } from './notasTitulos';

export async function lerTitulosAbertos(tipo: TipoTitulo, unidade: string, /** V315 */ comPagos = false): Promise<Titulo[]> {
  const todos: Titulo[] = [];
  for (let de = 0; ; de += 1000) {
    const l = await consulta<Titulo[]>(
      filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).in('situacao', comPagos ? ['aberto', 'parcial', 'pago'] : ['aberto', 'parcial']), unidade)
        .order('data_vencimento').order('numero').order('id').range(de, de + 999),
    );
    todos.push(...l);
    if (l.length < 1000) return todos;
  }
}

const CAMPOS_NOTA = `${CAMPOS_TITULO}, created_at, data_pagamento, compra:compras ( numero, numero_documento, data, valor_total, fazenda_id, pessoa_id, fornecedor:pessoas!pessoa_id ( nome ) ), venda:vendas ( numero, numero_documento, data, valor_total )`;
const partes = <T,>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

/** V307: todas as parcelas (pagas e em aberto) dos fornecedores/clientes destes títulos, com os dados da compra ou da venda. */
export async function lerTitulosDasNotas(tipo: TipoTitulo, titulos: Titulo[]): Promise<TituloNota[]> {
  const todos: TituloNota[] = [];
  const ler = async (campo: 'pessoa_id' | 'id', ids: string[]) => {
    for (const grupo of partes(ids, 60))
      for (let de = 0; ; de += 1000) {
        const l = await consulta<TituloNota[]>(
          supabase.from('lancamentos').select(CAMPOS_NOTA).eq('tipo', tipo).neq('situacao', 'cancelado').in(campo, grupo).order('data_vencimento').order('id').range(de, de + 999),
        );
        todos.push(...l);
        if (l.length < 1000) break;
      }
  };
  await ler('pessoa_id', [...new Set(titulos.map((t) => t.pessoa_id).filter(Boolean) as string[])]);
  await ler('id', titulos.filter((t) => !t.pessoa_id).map((t) => t.id));
  // pagamento em parte ou ainda sem aprovação: a data está na baixa
  const semData = todos.filter((t) => t.situacao === 'parcial' || (t.situacao === 'pago' && !t.data_pagamento));
  for (const grupo of partes(semData, 60)) {
    const bs = await consulta<any[]>(supabase.from('baixas').select('lancamento_id, data, situacao').in('lancamento_id', grupo.map((t) => t.id)).in('situacao', ['confirmada', 'pendente']));
    for (const t of grupo) t.baixas = bs.filter((b) => b.lancamento_id === t.id);
  }
  return todos;
}
