// V287 · Lotes "Em formação": propostos e guardados com o curral, à espera de efetivar. Os animais ficam separados.
import { consulta, supabase } from './supabase';

export type Formacao = {
  id: string;
  numero: number;
  data: string;
  fase: 'adaptacao' | 'fechado';
  dias: number | null;
  destino: string | null;
  mangaId: string | null;
  manga: string | null;
  /** ids dos animais separados */
  animais: string[];
};

export async function lerFormacoes(fazendaId: string): Promise<Formacao[]> {
  const d = await consulta<any[]>(
    supabase
      .from('lote_formacoes')
      .select('id, numero, data, fase, dias, destino_lote_id, manga_id, manga:areas ( nome ), itens:lote_formacao_animais ( animal_id )')
      .eq('fazenda_id', fazendaId)
      .eq('situacao', 'formacao')
      .eq('itens.ativo', true)
      .order('numero'),
  );
  return d.map((f) => ({
    id: f.id,
    numero: f.numero,
    data: f.data,
    fase: f.fase,
    dias: f.dias,
    destino: f.destino_lote_id,
    mangaId: f.manga_id,
    manga: (Array.isArray(f.manga) ? f.manga[0] : f.manga)?.nome ?? null,
    animais: (f.itens ?? []).map((i: any) => i.animal_id),
  }));
}
