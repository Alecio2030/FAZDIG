import React, { useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NavPilha } from '../navegacao/rotas';
import { aguardarAreaNova } from '../lib/retorno';
import CampoBuscaRapida, { type ItemRapido } from './CampoBuscaRapida';
import { consulta, supabase } from '../lib/supabase';
import { formatarNumero } from '../lib/formatos';

type Props = {
  rotulo: string;
  fazendaId: string | null | undefined;
  valorId: string | null;
  aoMudar: (id: string | null) => void;
  erro?: string | null;
};

/**
 * V212 · Manga/Curral: digita o nome e aparecem as mangas da fazenda.
 * Se não existir, abre o cadastro da manga com o nome digitado e, ao gravar, volta já com ela escolhida.
 */
export default function CampoManga({ rotulo, fazendaId, valorId, aoMudar, erro }: Props) {
  const navegacao = useNavigation<NavPilha>();
  const buscar = useCallback(
    async (t: string): Promise<ItemRapido[]> => {
      if (!fazendaId) return [];
      let q = supabase.from('areas').select('id, nome, capim_cultura, capacidade_aguas, capacidade_seca').eq('fazenda_id', fazendaId).eq('tipo', 'manga').eq('ativa', true).order('nome').limit(100);
      if (t) q = q.ilike('nome', `%${t}%`);
      const d = await consulta<any[]>(q);
      return d.map((a) => ({
        id: a.id,
        titulo: a.nome,
        detalhe:
          [
            a.capim_cultura,
            a.capacidade_aguas != null || a.capacidade_seca != null
              ? `capacidade ${a.capacidade_aguas != null ? formatarNumero(a.capacidade_aguas, 2) : '–'} águas / ${a.capacidade_seca != null ? formatarNumero(a.capacidade_seca, 2) : '–'} seca (UA/ha)`
              : null,
          ]
            .filter(Boolean)
            .join(', ') || null,
      }));
    },
    [fazendaId],
  );
  const lerNome = useCallback(async (id: string) => (await supabase.from('areas').select('nome').eq('id', id).maybeSingle()).data?.nome ?? null, []);
  const pedirNovo = useCallback(
    (nome: string) => {
      aguardarAreaNova(aoMudar);
      navegacao.push('AreaForm', { tipo: 'manga', novo: { nome } });
    },
    [aoMudar, navegacao],
  );
  return (
    <CampoBuscaRapida
      rotulo={rotulo}
      valorId={valorId}
      aoMudar={aoMudar}
      buscar={buscar}
      lerNome={lerNome}
      aoPedirNovo={pedirNovo}
      rotuloNovo="nova manga"
      icone="leaf"
      placeholder="Digite o nome da manga ou curral"
      erro={erro}
    />
  );
}
