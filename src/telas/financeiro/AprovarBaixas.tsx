import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Escolha from '../../componentes/Escolha';
import ListaMarcar from '../../componentes/ListaMarcar';
import TotaisTitulos from '../../componentes/TotaisTitulos';
import { useSessao } from '../../contexto/SessaoContext';
import { eDono } from '../../lib/acessos';
import { doBanco } from '../../lib/datas';
import { formatarMoeda } from '../../lib/formatos';
import { perguntar } from '../../lib/perguntar';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { textosTitulo, um, type TipoTitulo } from '../../lib/titulos';
import { TODAS, filtrarUnidade, nomeUnidade, opcoesFiltroUnidade } from '../../lib/unidades';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { comSigla } from '../../lib/numeroCompra';
import { useUnidadeInicial } from '../../lib/useUnidadeInicial';

/** V294 · Aba Aprovar: o que já foi pago (ou recebido) e espera a aprovação do Produtor; marca vários e aprova de uma vez. */
export default function AprovarBaixas({ tipo, aoMudar }: { tipo: TipoTitulo; aoMudar?: () => void }) {
  const tx = textosTitulo(tipo);
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva, fazendas } = useSessao();
  const dono = eDono(fazendaAtiva?.perfil);
  const [unidade, setUnidade] = useState<string[]>([useUnidadeInicial()]);
  const und = unidade[0];
  const [lista, setLista] = useState<any[] | null>(null);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const bs = await consulta<any[]>(
        filtrarUnidade(supabase.from('baixas').select('id, data, valor_pago, juros, multa, desconto, fazenda_id, arquivo_comprovante, banco:contas_bancarias ( nome ), lancamento:lancamentos ( id, numero, tipo, descricao, pessoa:pessoas ( nome ) )'), und).eq('situacao', 'pendente').order('data').limit(1000),
      );
      const l = bs.filter((b) => um(b.lancamento)?.tipo === tipo);
      setLista(l);
      setMarcados((m) => m.filter((id) => l.some((b) => b.id === id)));
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [tipo, und]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const soma = (l: any[]) => l.reduce((s, b) => s + Number(b.valor_pago), 0);
  const escolhidos = (lista ?? []).filter((b) => marcados.includes(b.id));
  const nome = (n: number) => `${n} ${n === 1 ? tx.pagamento : tx.pagamentos}`;

  async function aprovar() {
    setErro(null);
    setAviso(null);
    if (!escolhidos.length) return setErro(`Marque os ${tx.pagamentos} que você aprova.`);
    if (!(await perguntar(`Aprovar ${nome(escolhidos.length)}?`, `Total: ${formatarMoeda(soma(escolhidos))}\nO saldo da conta do banco é atualizado.`, 'Aprovar', 'Voltar'))) return;
    setSalvando(true);
    const { data, error } = await supabase.rpc('aprovar_baixas', { p_ids: escolhidos.map((b) => b.id) });
    setSalvando(false);
    if (error) return setErro(traduzirErro(error));
    const r = data as { baixas: number; total: number };
    setMarcados([]);
    setAviso(`${nome(r.baixas)} ${r.baixas === 1 ? 'aprovado' : 'aprovados'}: ${formatarMoeda(Number(r.total))}.`);
    await carregar();
    aoMudar?.();
  }

  const botao = dono && escolhidos.length > 0 && <Botao titulo={`Aprovar ${escolhidos.length} · ${formatarMoeda(soma(escolhidos))}`} onPress={aprovar} carregando={salvando} />;

  return (
    <>
      <Escolha rotulo="De qual unidade" opcoes={opcoesFiltroUnidade(fazendas)} valor={unidade} aoMudar={setUnidade} />
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {lista === null ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : !lista.length ? (
        <Text style={estilos.dica}>Nenhum {tx.pagamento} aguardando aprovação.</Text>
      ) : (
        <>
          <TotaisTitulos
            linhas={[
              { rotulo: 'Aguardando aprovação', valor: soma(lista), detalhe: nome(lista.length) },
              ...(dono ? [{ rotulo: 'Marcados', valor: soma(escolhidos), detalhe: nome(escolhidos.length), forte: true }] : []),
            ]}
          />
          <Text style={estilos.nota}>
            {dono ? `Marque os que você aprova e toque em Aprovar. Em "Abrir" você vê o comprovante e pode rejeitar.` : `Só o Produtor ou o Administrador aprovam. Enquanto isso, o saldo do banco não muda.`}
          </Text>
          {lista.length > 8 && botao}
          <ListaMarcar
            soVer={!dono}
            marcados={marcados}
            aoMarcar={setMarcados}
            aoAbrir={(id) => navegacao.navigate('TituloBaixa', { id: um(lista.find((b) => b.id === id)?.lancamento).id })}
            itens={lista.map((b) => {
              const l = um(b.lancamento);
              const p = um(l.pessoa)?.nome;
              return {
                id: b.id,
                titulo: p ?? comSigla(l.descricao, { id: b.fazenda_id }) ?? 'Título',
                linhas: [
                  `Nº ${l.numero}${p && l.descricao ? ` · ${comSigla(l.descricao, { id: b.fazenda_id })}` : ''}`,
                  `${tx.Pago} em ${doBanco(b.data)}${um(b.banco)?.nome ? ` · ${um(b.banco).nome}` : ''}`,
                  nomeUnidade(b.fazenda_id, fazendas),
                ],
                selo: b.arquivo_comprovante ? 'Com comprovante' : undefined,
                valor: Number(b.valor_pago),
              };
            })}
          />
          {botao}
        </>
      )}
    </>
  );
}

const estilos = StyleSheet.create({
  dica: { fontSize: tam.texto, color: cores.textoSuave, textAlign: 'center', lineHeight: 24, marginTop: 8 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
