import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import SeletorLista from './SeletorLista';
import CampoData from './CampoData';
import Campo from './Campo';
import { aguardarPessoaNova } from '../lib/retorno';
import { itensCartoes, listarCartoes, vencimentoFatura, type Cartao } from '../lib/cartaoFornecedor';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';

type Props = {
  cartaoId: string | null;
  aoMudarCartao: (id: string | null) => void;
  /** data da compra (dd/mm/aaaa): o vencimento da fatura sai dela */
  dataCompra: string;
  /** vencimento da (1ª) fatura, dd/mm/aaaa */
  vencimento: string;
  aoMudarVencimento: (v: string) => void;
  /** parcelado no cartão (só na Compra); sem isso, uma parcela */
  parcelas?: string;
  aoMudarParcelas?: (v: string) => void;
  erroCartao?: string | null;
  erroVenc?: string | null;
};

/**
 * V273: pagamento com cartão de crédito. Pergunta qual cartão (fornecedor marcado "É cartão de crédito" em Pessoas)
 * e o vencimento da fatura, que vem sozinho quando o cartão tem os dias de fechamento e vencimento.
 */
export default function PagamentoCartao({ cartaoId, aoMudarCartao, dataCompra, vencimento, aoMudarVencimento, parcelas, aoMudarParcelas, erroCartao, erroVenc }: Props) {
  const navegacao = useNavigation<NavPilha>();
  const [cartoes, setCartoes] = useState<Cartao[]>([]);
  const carregar = useCallback(async () => {
    const cs = await listarCartoes();
    setCartoes(cs);
    return itensCartoes(cs);
  }, []);
  useEffect(() => {
    carregar().catch(() => undefined);
  }, [carregar]);
  const cartao = cartoes.find((c) => c.id === cartaoId);

  // troca de cartão ou de data: refaz o vencimento (quando o cartão tem os dias); na abertura de um lançamento gravado, mantém
  const primeira = useRef(true);
  useEffect(() => {
    if (!cartao) return;
    if (primeira.current && vencimento) {
      primeira.current = false;
      return;
    }
    primeira.current = false;
    const v = vencimentoFatura(dataCompra, cartao);
    if (v) aoMudarVencimento(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartao?.id, cartao?.fech, cartao?.venc, dataCompra]);

  function cadastrar() {
    aguardarPessoaNova((id) => {
      aoMudarCartao(id);
      carregar().catch(() => undefined);
    });
    navegacao.push('PessoaForm', { novo: { nome: '', tipo: 'fornecedor' }, cartao: true });
  }

  return (
    <View style={{ gap: 8 }}>
      <SeletorLista
        rotulo="Qual cartão *"
        valorId={cartaoId}
        aoMudar={aoMudarCartao}
        carregar={carregar}
        erro={erroCartao}
        dicaBusca="Nome do cartão"
        vazio='Nenhum cartão cadastrado. Toque em "Cadastrar um cartão" abaixo.'
      />
      <Text style={estilos.link} onPress={cadastrar}>
        + Cadastrar um cartão (fica em Pessoas, como fornecedor)
      </Text>
      {aoMudarParcelas && (
        <View style={{ width: 160 }}>
          <Campo rotulo="Parcelas no cartão" value={parcelas ?? '1'} onChangeText={(t) => aoMudarParcelas(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />
        </View>
      )}
      <CampoData rotulo={aoMudarParcelas && Number(parcelas) > 1 ? 'Vencimento da 1ª fatura *' : 'Vencimento da fatura *'} valor={vencimento} aoMudar={aoMudarVencimento} erro={erroVenc} />
      <Text style={estilos.nota}>
        {cartao && !cartao.venc
          ? 'Este cartão ainda não tem os dias de fechamento e vencimento: informe o vencimento. Completando o cadastro em Pessoas, o sistema calcula sozinho.'
          : 'O fornecedor da compra continua sendo quem vendeu; a conta a pagar fica no nome do cartão, no vencimento da fatura.'}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
