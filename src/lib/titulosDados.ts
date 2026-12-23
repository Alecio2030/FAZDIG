// Leitura das contas em aberto. O servidor entrega no máximo 1.000 linhas por vez: lê em partes, senão os totais saem a menor (V298).
import { consulta, supabase } from './supabase';
import { filtrarUnidade } from './unidades';
import { CAMPOS_TITULO, type TipoTitulo, type Titulo } from './titulos';

export async function lerTitulosAbertos(tipo: TipoTitulo, unidade: string): Promise<Titulo[]> {
  const todos: Titulo[] = [];
  for (let de = 0; ; de += 1000) {
    const l = await consulta<Titulo[]>(
      filtrarUnidade(supabase.from('lancamentos').select(CAMPOS_TITULO).eq('tipo', tipo).in('situacao', ['aberto', 'parcial']), unidade)
        .order('data_vencimento').order('numero').order('id').range(de, de + 999),
    );
    todos.push(...l);
    if (l.length < 1000) return todos;
  }
}
