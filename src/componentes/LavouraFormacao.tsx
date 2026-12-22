import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import CampoData from './CampoData';
import Escolha from './Escolha';
import SeletorLista, { type ItemLista } from './SeletorLista';
import { dataValida, hojeBanco, paraBanco } from '../lib/datas';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

type Lavoura = { id: string; nome: string; codigo_patrimonial: string | null; formacao_centro_id: string | null };
type Props = {
  fazendaId: string;
  /** centro da formação escolhido */
  valor: string | null;
  aoMudar: (centroId: string | null) => void;
  /** data da compra: vira o início da formação da lavoura nova */
  data: string;
  erro?: string | null;
};

/** V295 · Gasto com plantio de lavoura permanente: em qual lavoura em formação (Ativo) ele entra. Não achando, cadastra ali mesmo. */
export default function LavouraFormacao({ fazendaId, valor, aoMudar, data, erro }: Props) {
  const [lista, setLista] = useState<Lavoura[] | null>(null);
  const [nova, setNova] = useState(false);
  const [nome, setNome] = useState('');
  const [cultura, setCultura] = useState<string[]>(['cafe']);
  const [inicio, setInicio] = useState(data);
  const [areaId, setAreaId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const l = await consulta<Lavoura[]>(
        supabase.from('imobilizados').select('id, nome, codigo_patrimonial, formacao_centro_id').eq('fazenda_id', fazendaId).eq('situacao', 'formacao').eq('metodo', 'exaustao').order('nome'),
      );
      setLista(l.filter((x) => x.formacao_centro_id));
      if (!l.length) setNova(true);
    } catch (e) {
      setFalha(traduzirErro(e));
      setLista([]);
    }
  }, [fazendaId]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const carregarAreas = useCallback(async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('areas').select('id, nome').eq('fazenda_id', fazendaId).eq('tipo', 'talhao').eq('ativa', true).order('nome'));
    return d.map((a) => ({ id: a.id, titulo: a.nome }));
  }, [fazendaId]);

  async function cadastrar() {
    setFalha(null);
    if (!nome.trim()) return setFalha('Dê um nome à lavoura (ex.: Café Conilon – Baixada).');
    if (!dataValida(inicio) || paraBanco(inicio)! > hojeBanco()) return setFalha('Confira a data de início do plantio.');
    setSalvando(true);
    const { data: r, error } = await supabase.rpc('salvar_imobilizado', {
      p: { fazenda_id: fazendaId, nome: nome.trim(), metodo: 'exaustao', categoria: cultura[0], data_ativacao: paraBanco(inicio), situacao: 'formacao', formacao_valor_anterior: 0, area_id: areaId, rateio: [] },
    });
    setSalvando(false);
    if (error) return setFalha(traduzirErro(error));
    setNova(false);
    setNome('');
    setAreaId(null);
    await carregar();
    aoMudar((r as any).centro_id);
  }

  if (!lista) return <ActivityIndicator color={cores.primaria} />;
  return (
    <View style={{ gap: 10 }}>
      {lista.length > 0 && (
        <Escolha
          rotulo="Em qual lavoura entra este gasto *"
          opcoes={lista.map((l) => ({ valor: l.formacao_centro_id!, rotulo: `${l.codigo_patrimonial ? `${l.codigo_patrimonial} ` : ''}${l.nome}` }))}
          valor={valor ? [valor] : []}
          aoMudar={(v) => aoMudar(v[0] ?? null)}
        />
      )}
      {nova ? (
        <View style={estilos.caixa}>
          <Text style={estilos.titulo}>Lavoura nova (em formação)</Text>
          <Campo rotulo="Nome da lavoura *" value={nome} onChangeText={setNome} autoCapitalize="sentences" placeholder="Ex.: Café Conilon – Baixada" />
          <Escolha
            rotulo="Cultura"
            opcoes={[
              { valor: 'cafe', rotulo: 'Café' },
              { valor: 'perene', rotulo: 'Outra permanente' },
            ]}
            valor={cultura}
            aoMudar={(v) => v[0] && setCultura(v)}
          />
          <CampoData rotulo="Início do plantio *" valor={inicio} aoMudar={setInicio} />
          <SeletorLista rotulo="Talhão (se já estiver cadastrado)" valorId={areaId} aoMudar={setAreaId} carregar={carregarAreas} permitirLimpar vazio="Nenhum talhão nesta fazenda. Pode deixar em branco." />
          {falha && <Aviso tipo="erro" texto={falha} />}
          <Botao titulo="Cadastrar a lavoura" onPress={cadastrar} carregando={salvando} />
          {lista.length > 0 && <Botao titulo="Cancelar" tipo="texto" onPress={() => setNova(false)} />}
        </View>
      ) : (
        <Text style={estilos.link} onPress={() => setNova(true)}>
          + Outra lavoura nova
        </Text>
      )}
      {!nova && falha && <Aviso tipo="erro" texto={falha} />}
      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}
      <Text style={estilos.nota}>Vai para o Ativo (Imobilizado em Formação), não para o resultado. Quando a lavoura começar a produzir, conclua a formação em Mais › Imobilizado: o total acumulado passa para Lavouras Permanentes e começa a exaustão.</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  erro: { fontSize: tam.pequeno, color: cores.erro },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
