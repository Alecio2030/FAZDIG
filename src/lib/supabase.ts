import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { SUPABASE_URL, SUPABASE_CHAVE } from '../config';
import { CLIENTE_APP, comAlertaDuplicado } from './duplicado';
import { fetchComSenhaMaster } from './senhaMaster';

export const supabase = createClient(SUPABASE_URL, SUPABASE_CHAVE, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  // V270: pede a Senha Master quando o banco exige
  // V299: e pergunta quando o lançamento parece repetido
  global: { fetch: comAlertaDuplicado(fetchComSenhaMaster), headers: { 'X-Client-Info': CLIENTE_APP } },
});

// Renova o login só com o app aberto na tela.
AppState.addEventListener('change', (estado) => {
  if (estado === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

// Traduz as mensagens de erro do Supabase para português claro.
/** Nomes das tabelas do banco como aparecem para quem usa (mensagens de "está sendo usado em ..."). */
const NOMES_TABELAS: Record<string, string> = {
  compras: 'compras', compra_itens: 'compras', compra_rateios: 'rateio de compras', vendas: 'vendas', venda_itens: 'vendas', venda_rateios: 'rateio de vendas',
  lancamentos: 'contas a pagar/receber', lancamento_rateios: 'rateio de contas a pagar/receber', baixas: 'pagamentos/recebimentos',
  financiamentos: 'financiamentos', financiamento_parcelas: 'financiamentos', estoque_movimentos: 'movimentos de estoque',
  imobilizados: 'imobilizado', imobilizado_rateios: 'rateio do imobilizado', animais: 'animais', lotes: 'lotes',
  movimentacoes: 'movimentações do rebanho', movimentacao_itens: 'movimentações do rebanho', pesagens: 'pesagens', pesagem_itens: 'pesagens',
  sanidade: 'sanidade', sanidade_itens: 'sanidade', reproducao: 'reprodução', repro_eventos: 'reprodução', dietas: 'dietas', dieta_itens: 'dietas',
  safras: 'safras', safra_talhoes: 'safras', atividades_agricolas: 'atividades', atividade_areas: 'atividades', atividade_insumos: 'atividades',
  atividade_operadores: 'atividades (pessoas)', colheitas: 'colheitas', pc_lotes: 'colheitas', pc_colhedores: 'colheitas (colhedores)',
  colheita_vales: 'vales da colheita', colheita_fechamento_itens: 'fechamentos da colheita', cafe_secagens: 'secagens', cafe_pilagens: 'pilagens',
  cafe_lotes: 'armazém de café', cafe_movimentos: 'armazém de café', cafe_contratos: 'contratos de café', adubacao_planos: 'planos de adubação',
  adubacao_parcelas: 'planos de adubação', monitoramentos: 'monitoramentos', frota_veiculos: 'frota', frota_abastecimentos: 'abastecimentos',
  frota_manutencoes: 'manutenções', frota_fretes: 'fretes', centros_custo: 'centros de custo', contas_bancarias: 'contas bancárias',
  fazendas: 'fazendas', produtor: 'cadastro do produtor', ferros: 'ferros', recorrencias: 'contas contínuas', tipos_lancamento: 'tipos de despesa e receita',
  plano_contas: 'plano de contas', pc_locais: 'locais de secagem/armazém',
};

/** V279: regras do banco (check constraints) com a explicação para quem está lançando. */
const REGRAS_BANCO: Record<string, string> = {
  mov_tem_lote: 'Informe o lote (de origem ou de destino) desta movimentação.',
  movimentacoes_tipo_check: 'Tipo de movimentação não aceito pelo banco. Avise o suporte.',
  lancamentos_valor_check: 'O valor do título precisa ser maior que zero.',
  baixas_valor_principal_check: 'O valor pago precisa ser maior que zero.',
  compras_desconto_check: 'O desconto não pode ser negativo.',
  compras_outras_despesas_check: 'Outras despesas não pode ser negativo.',
  pessoas_cartao_dias: 'Os dias de fechamento e de vencimento do cartão vão de 1 a 31.',
  imobilizados_residual_perc_check: 'O residual vai de 0 a 99%.',
  imobilizados_vida_util_check: 'Informe a vida útil do bem (maior que zero).',
  imobilizados_valor_aquisicao_check: 'Informe o valor do bem (maior que zero).',
};

export function traduzirErro(erro: unknown): string {
  const msg =
    typeof erro === 'string'
      ? erro
      : erro && typeof erro === 'object' && 'message' in erro
        ? String((erro as { message: unknown }).message)
        : '';
  const m = msg.toLowerCase();

  // V306: a tela pediu um registro que já foi excluído (ex.: compra aberta por uma lista antiga)
  if (m.includes('cannot coerce the result to a single json object') || m.includes('multiple (or no) rows returned'))
    return 'Este registro não existe mais: ele já foi excluído. Volte e faça a busca de novo.';
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('email not confirmed'))
    return 'Este e-mail ainda não foi confirmado. Abra o e-mail de confirmação e toque no link, depois tente entrar de novo.';
  if (m.includes('user already registered') || m.includes('already been registered'))
    return 'Já existe uma conta com este e-mail. Volte e use "Entrar".';
  if (m.includes('password should be at least') || m.includes('weak password'))
    return 'A senha precisa ter pelo menos 6 caracteres.';
  if (m.includes('unable to validate email') || m.includes('invalid email') || (m.includes('email address') && m.includes('invalid')))
    return 'E-mail inválido. Confira se digitou certo.';
  if (m.includes('not authorized') && m.includes('email'))
    return 'O envio de e-mail ainda não está liberado para este endereço. Falta configurar o envio de e-mails no Supabase (veja o LEIA-ME, V106).';
  if (m.includes('error sending') && m.includes('email'))
    return 'Não foi possível enviar o e-mail agora. Confira a configuração de envio de e-mails no Supabase (LEIA-ME, V106) e tente de novo.';
  if (m.includes('token has expired') || m.includes('otp_expired') || m.includes('invalid otp') || (m.includes('token') && m.includes('invalid')))
    return 'Código incorreto ou vencido. Confira os números ou peça um código novo.';
  if (m.includes('for security purposes') && m.includes('seconds'))
    return 'Você acabou de pedir um código. Aguarde 1 minuto e peça de novo.';
  if (m.includes('should be different from the old password')) return 'A senha nova é igual à anterior. Escolha outra.';
  if (m.includes('rate limit') || m.includes('too many requests'))
    return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.';
  if (m.includes('network request failed') || m.includes('fetch failed') || m.includes('failed to fetch'))
    return 'Sem conexão com a internet. Confira o sinal e tente de novo.';
  // V214: o app novo procura no banco algo que ainda não existe (falta rodar o arquivo de banco da versão)
  const falta =
    /could not find the '([^']+)' column of '([^']+)'/i.exec(msg) ??
    /could not find the function (?:public\.)?([a-z0-9_]+)/i.exec(msg) ??
    /could not find the table '(?:public\.)?([^']+)'/i.exec(msg) ??
    /column "?([a-z0-9_]+)"? (?:of relation "?[a-z0-9_]+"? )?does not exist/i.exec(msg) ??
    /relation "?(?:public\.)?([a-z0-9_]+)"? does not exist/i.exec(msg) ??
    /function (?:public\.)?([a-z0-9_]+)\(.*\) does not exist/i.exec(msg);
  if (falta)
    return `O banco de dados ainda não foi atualizado para esta versão do app (falta "${falta[1]}"${falta[2] ? ` em "${falta[2]}"` : ''}). Rode no Supabase › SQL Editor o arquivo de banco desta versão (veja o LEIA-ME) e tente de novo.`;
  if (m.includes('violates foreign key constraint')) {
    // V149: diz ONDE está sendo usado (a última tabela citada na mensagem do banco)
    const tabs = [...msg.matchAll(/on table "([^"]+)"/g)].map((x) => x[1]);
    const onde = tabs.length > 1 ? NOMES_TABELAS[tabs[tabs.length - 1]] ?? tabs[tabs.length - 1].replace(/_/g, ' ') : null;
    return `Este cadastro já está sendo usado${onde ? ` em ${onde}` : ' em outros registros'} e não pode ser excluído. Exclua ou corrija esses lançamentos antes; se não for mais usar, marque como inativo.`;
  }
  if (m.includes('duplicate key value') || m.includes('unique constraint'))
    return 'Já existe um cadastro com esse nome.';
  if (m.includes('jwt expired')) return 'Sua sessão expirou. Saia e entre de novo.';
  if (m.includes('row-level security') || m.includes('permission denied'))
    return 'Você não tem permissão para fazer isso nesta fazenda.';
  // V279: as demais mensagens do banco (vêm em inglês) em português
  const tabela = (t?: string) => (t ? NOMES_TABELAS[t] ?? t.replace(/_/g, ' ') : null);
  const regra = /violates check constraint "([^"]+)"/i.exec(msg);
  if (regra) {
    const rel = /for relation "([^"]+)"/i.exec(msg)?.[1];
    if (REGRAS_BANCO[regra[1]]) return REGRAS_BANCO[regra[1]];
    return `O banco recusou o lançamento: um dos dados não passou na conferência (regra "${regra[1]}"${rel ? ` em ${tabela(rel)}` : ''}). Confira os campos e tente de novo; se continuar, avise o suporte com esta mensagem.`;
  }
  const nulo = /null value in column "([^"]+)"(?: of relation "([^"]+)")? violates not-null constraint/i.exec(msg);
  if (nulo) return `Falta informar um dado obrigatório ("${nulo[1].replace(/_/g, ' ')}"${nulo[2] ? ` em ${tabela(nulo[2])}` : ''}). Preencha e tente de novo.`;
  if (m.includes('value too long')) return 'Um dos textos está maior que o permitido. Encurte e tente de novo.';
  if (m.includes('invalid input syntax') || m.includes('invalid input value')) return 'Um valor está em formato inválido (número, data ou código). Confira os campos e tente de novo.';
  if (m.includes('numeric field overflow') || m.includes('out of range')) return 'Um valor ficou grande demais para o campo. Confira os números (vírgula e pontos) e tente de novo.';
  if (m.includes('division by zero')) return 'Divisão por zero no cálculo: confira quantidades, pesos e valores.';
  if (m.includes('statement timeout') || m.includes('canceling statement'))
    return 'O banco demorou demais para responder e a consulta foi cancelada. Tente de novo; se continuar, avise o suporte (pode ser preciso deixar esta consulta mais rápida).';
  if (m.includes('more than one relationship') || m.includes('could not embed'))
    return 'Erro interno na consulta (duas ligações entre as mesmas tabelas). Avise o suporte com esta mensagem.';
  if (m.includes('deadlock') || m.includes('could not serialize') || m.includes('lock timeout'))
    return 'Outro lançamento estava gravando ao mesmo tempo. Espere um instante e tente de novo.';
  if (m.includes('payload too large') || m.includes('request entity too large')) return 'O arquivo é grande demais para enviar. Use uma foto menor e tente de novo.';
  if (msg && /\b(the|of|for|violates|relation|column|could not|invalid|failed|error|must|cannot|not found|unexpected)\b/i.test(msg) && !/[ãõçáéíóúâêô]/i.test(msg))
    return `Não foi possível concluir: o banco devolveu um erro. Tente de novo; se continuar, avise o suporte com este detalhe: ${msg}`;
  if (msg) return msg; // mensagens do nosso banco já vêm em português
  return 'Algo deu errado. Tente de novo.';
}

/** Executa uma consulta e devolve os dados; se der erro, lança o erro. */
export async function consulta<T = any>(pedido: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await pedido;
  if (error) throw error;
  return data as T;
}
