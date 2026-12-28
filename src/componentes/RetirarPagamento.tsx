import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Aviso from './Aviso';
import Botao from './Botao';
import Linha from './Linha';
import Lista from './Lista';
import { useSessao } from '../contexto/SessaoContext';
import { doBanco } from '../lib/datas';
import { formatarMoeda } from '../lib/formatos';
import { comSigla } from '../lib/numeroCompra';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { ROTULO_BAIXA, textosTitulo, um, type TipoTitulo } from '../lib/titulos';
import { filtrarUnidade, nomeUnidade } from '../lib/unidades';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';

/** V316: pagou o título errado? Os últimos pagamentos lançados, para abrir e retirar. Só para o Produtor e o Administrador (o banco confere). */
export default function RetirarPagamento({ tipo, unidade }: { tipo: TipoTitulo; unidade: string }) {
  const tx = textosTitulo(tipo);
  const navegacao = useNavigation<NavPilha>();
  const { fazendas } = useSessao();
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<any[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!aberto) return;
      let vivo = true;
      setErro(null);
      (async () => {
        try {
          const l = await consulta<any[]>(
            filtrarUnidade(
              supabase.from('baixas').select('id, data, valor_pago, situacao, fazenda_id, banco:contas_bancarias ( nome ), lancamento:lancamentos!inner ( id, numero, tipo, descricao, pessoa:pessoas ( nome ) )').eq('lancamento.tipo', tipo).is('compensa_venda_id', null),
              unidade,
            ).in('situacao', ['confirmada', 'pendente']).order('created_at', { ascending: false }).limit(30),
          );
          if (vivo) setLista(l);
        } catch (e) {
          if (vivo) setErro(traduzirErro(e));
        }
      })();
      return () => {
        vivo = false;
      };
    }, [aberto, tipo, unidade]),
  );

  if (!aberto) return <Botao titulo={`${tx.Pago} errado? Retirar um ${tx.pagamento}`} tipo="secundario" onPress={() => setAberto(true)} />;
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura }}>Últimos {tx.pagamentos} lançados</Text>
      <Text style={{ fontSize: tam.pequeno, color: cores.textoSuave }}>Toque no que está errado para retirar. Se não estiver aqui, busque o título pelo número ou pelo nome e mostre os já {tx.pago}s.</Text>
      {erro ? (
        <Aviso tipo="erro" texto={erro} />
      ) : lista === null ? (
        <ActivityIndicator color={cores.primaria} />
      ) : lista.length === 0 ? (
        <Text style={{ fontSize: tam.pequeno + 1, color: cores.textoSuave }}>Nenhum {tx.pagamento} lançado.</Text>
      ) : (
        <Lista>
          {lista.map((b) => {
            const l = um(b.lancamento);
            const descricao = comSigla(l.descricao, { id: b.fazenda_id });
            return (
              <Linha
                key={b.id}
                titulo={um(l.pessoa)?.nome ?? descricao ?? 'Título'}
                linhas={[`Nº ${l.numero} · ${tx.pago} em ${doBanco(b.data)}${um(l.pessoa)?.nome && descricao ? ` · ${descricao}` : ''}`, um(b.banco)?.nome, nomeUnidade(b.fazenda_id, fazendas), b.situacao === 'pendente' ? ROTULO_BAIXA.pendente : null]}
                direita={formatarMoeda(Number(b.valor_pago))}
                onPress={() => navegacao.navigate('TituloBaixa', { id: l.id })}
              />
            );
          })}
        </Lista>
      )}
      <Botao titulo="Fechar" tipo="texto" onPress={() => setAberto(false)} />
    </View>
  );
}
