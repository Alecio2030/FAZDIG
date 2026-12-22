import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import { COND_VAZIA, CondicoesParceria, TopoParceria, obterCondicoes, type CondParceria } from '../../componentes/ParceriaCondicoes';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { doBanco } from '../../lib/datas';
import { formatarMoeda, numeroParaCampo } from '../../lib/formatos';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

const campo = (v: unknown) => (v == null ? '' : numeroParaCampo(Number(v)));

/** V289 · Completa ou altera as condições de uma parceria já lançada. */
export default function AlterarCondicoes() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'AlterarCondicoes'>>();
  const [p, setP] = useState<any | null>(null);
  const [cond, setCond] = useState<CondParceria>(COND_VAZIA);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const x = await consulta<any>(supabase.from('parcerias').select('*, pessoa:pessoas ( nome ), contratos:parceria_contratos ( situacao )').eq('id', params.id).single());
      const dias = x.data_prevista ? Math.round((Date.parse(x.data_prevista) - Date.parse(x.data_entrada)) / 86400000) : 0;
      setCond({
        ...COND_VAZIA,
        tipo: x.modalidade,
        dataFinal: x.data_prevista ? doBanco(x.data_prevista) : '',
        prazo: dias > 0 ? String(dias) : '',
        preco: x.preco_cab_mes == null ? '' : formatarMoeda(Number(x.preco_cab_mes)).replace(/^R\$\s*/, ''),
        percFaz: campo(x.perc_fazenda),
        percPar: campo(x.perc_parceiro),
        dietaFaz: campo(x.perc_dieta_fazenda),
        dietaPar: campo(x.perc_dieta_parceiro),
        custosPor: x.custos_pagos_por ?? '',
        temImposto: x.tem_imposto == null ? '' : x.tem_imposto ? 'sim' : 'nao',
        impostoPerc: campo(x.imposto_perc),
      });
      setP(x);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [params.id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  if (!p) return <Tela>{erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />}</Tela>;
  const data = doBanco(p.data_entrada);
  const peso = Number(p.peso_entrada_kg ?? 0);
  const temContrato = ((p.contratos ?? []) as any[]).some((c) => c.situacao !== 'substituido');

  async function gravar() {
    setErro(null);
    const c = obterCondicoes(cond, data, peso, true);
    if (c.erro || !c.dados) return setErro(c.erro ?? 'Confira as condições.');
    setSalvando(true);
    try {
      const r = await consulta<any>(
        supabase.rpc('parceria_alterar_condicoes', {
          p: { id: params.id, ...c.dados, perc_dieta_fazenda: c.dieta?.faz ?? null, perc_dieta_parceiro: c.dieta?.par ?? null, custos_pagos_por: c.extras?.custos_pagos_por || null, tem_imposto: c.extras?.tem_imposto ?? null, imposto_perc: c.extras?.imposto_perc ?? null },
        }),
      );
      navegacao.popTo('ParceriaDetalhe', {
        id: params.id,
        aviso: `Condições gravadas.${r.refez ? ` Contas a receber refeito: ${r.titulos} ${r.titulos === 1 ? 'título' : 'títulos'}, ${formatarMoeda(Number(r.total))} no total.` : ''}${temContrato ? ' O contrato guardado não muda sozinho: abra o contrato e preencha de novo pelo modelo.' : ''}`,
      });
    } catch (e) {
      setErro(traduzirErro(e));
      setSalvando(false);
    }
  }

  return (
    <Tela>
      <Text style={estilos.titulo}>{(Array.isArray(p.pessoa) ? p.pessoa[0] : p.pessoa)?.nome}</Text>
      <Text style={estilos.nota}>
        Parceria nº {p.numero} · {p.modalidade === 'apascentamento' ? 'Apascentamento' : 'Engorda'} · entrada em {data}
      </Text>
      {p.situacao !== 'aberta' ? (
        <Aviso texto="Esta parceria já foi encerrada: as condições não mudam mais." />
      ) : (
        <>
          <Text style={estilos.nota}>O que ainda não souber pode ficar em branco e ser completado depois.</Text>
          <TopoParceria cond={cond} aoMudar={setCond} data={data} semTipo />
          <CondicoesParceria cond={cond} aoMudar={setCond} data={data} cabecas={p.cabecas_entrada} pesoBruto={peso} />
          {p.modalidade === 'apascentamento' && <Text style={estilos.nota}>Mudando o preço ou a data, os meses em aberto são refeitos. Os que já têm recebimento ficam como estão.</Text>}
          {erro && <Aviso tipo="erro" texto={erro} />}
          <Botao titulo="Gravar as condições" onPress={gravar} carregando={salvando} />
        </>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  titulo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
