// V302 – "O que você quer lançar?": as operações do dia a dia, com o passo a passo de cada uma.
// Os nomes entre aspas “ ” são os que estão escritos nas telas: mudou na tela, mude aqui.
import type { NomeConceito } from './conceitos';
import { OPERACOES_2 } from './operacoes2';

export type Onde = 'fazenda' | 'adm' | 'particular';
export type OperacaoGuia = {
  id: string;
  titulo: string;
  /** o que acontece ao gravar, numa frase */
  resultado: string;
  /** acesso: aba e função de MODULOS */
  aba: 'pecuario' | 'agricola' | 'frota' | 'financeiro' | 'mais';
  chave: string;
  rota: string;
  params?: Record<string, unknown>;
  onde: Onde[];
  /** V303: vale para todo o Grupo (cadastros, relatórios): não pergunta a fazenda */
  semFazenda?: boolean;
  /** relatório ou consulta: a fazenda se escolhe na própria tela */
  escolheNaTela?: boolean;
  passos: string[];
  cuidado?: string;
  /** cada regra: conceitos que precisam aparecer na frase, separados por espaço */
  regras: Regra[];
  /** conceitos que afastam esta operação */
  nao?: NomeConceito[];
};
/** "COMPRAR GADO" (todos precisam aparecer; mais conceitos = nota maior). "LOTE~" = palavra fraca, só vale se nada melhor servir. */
export type Regra = string;

const FAZ: Onde[] = ['fazenda'];
const TODAS: Onde[] = ['fazenda', 'adm', 'particular'];

const OPERACOES_1: OperacaoGuia[] = [
  // ---------- compras e contas ----------
  {
    id: 'comprar-produto', titulo: 'Compra de produtos', resultado: 'Entra no estoque da fazenda e vai para o contas a pagar.',
    aba: 'mais', chave: 'compras', rota: 'CompraForm', params: { inicio: 'produtos' }, onde: FAZ,
    regras: ['COMPRAR PRODUTO', 'COMPRAR', 'CHEGAR PRODUTO', 'NOTA PRODUTO', 'COMPRAR NOTA', 'COMPRAR DIESEL', 'COMPRAR PECA VEICULO', 'COMPRAR PRODUTO GADO', 'COMPRAR PRODUTO VEICULO'],
    passos: [
      'Toque em “Foto da nota” ou em “XML (NF-e / CT-e)”: os dados entram sozinhos. Sem isso, digite o fornecedor e o nº da nota.',
      'Confira cada produto: quantidade, unidade e “R$ unitário”.',
      'Em “Pagamento (contas a pagar)”, escolha “À vista”, “A prazo / parcelado”, “Financiado” ou “Cartão de crédito”. No financiado, informe a financiadora, a entrada e as intermediárias, se houver.',
      'Toque em “Gravar compra”.',
    ],
    cuidado: 'Se não veio nota, marque “Esta compra não tem nota”.',
  },
  {
    id: 'comprar-gado', titulo: 'Compra de gado', resultado: 'Os animais entram no rebanho; com o preço informado, vai também para o contas a pagar.',
    aba: 'pecuario', chave: 'movimentacoes', rota: 'MovimentacaoForm', params: { inicio: 'compra' }, onde: FAZ,
    regras: ['COMPRAR GADO', 'CHEGAR GADO COMPRAR'],
    passos: [
      'Se o gado já foi pesado, digite o “Nº da pesagem” e toque em “Puxar dados”.',
      'Informe a quantidade, o sexo, a raça, a idade e o vendedor. O lote é opcional.',
      'Em “Documentos”, ponha a nota fiscal e a GTA (pode ser por foto).',
      'Informe o preço e o pagamento e toque no botão de lançar.',
    ],
  },
  {
    id: 'comprar-bem', titulo: 'Compra de máquina, veículo ou outro bem', resultado: 'Vai para o Imobilizado e para o contas a pagar. Não entra no estoque nem na despesa.',
    aba: 'mais', chave: 'compras', rota: 'CompraForm', params: { inicio: 'imobilizado' }, onde: FAZ,
    regras: ['COMPRAR VEICULO', 'COMPRAR BEM', 'IMOBILIZADO', 'COMPRAR IMOBILIZADO'], nao: ['PECA', 'DIESEL'],
    passos: [
      'Escolha o tipo do bem e o fornecedor. A “Foto da nota” preenche quase tudo.',
      'Confira o valor e o pagamento e toque em “Gravar compra”.',
      'O cadastro do bem abre sozinho: complete e grave.',
    ],
  },
  {
    id: 'despesa', titulo: 'Despesa ou serviço (sem estoque)', resultado: 'Vai direto para a despesa; se já pagou, sai do caixa ou do banco; se não, vai para o contas a pagar.',
    aba: 'mais', chave: 'compras', rota: 'CompraForm', params: { inicio: 'despesa' }, onde: TODAS,
    regras: ['DESPESA', 'PAGAR DESPESA', 'COMPRAR DESPESA', 'SALARIO', 'VALE'], nao: ['VENDER', 'RECEBER', 'NOVO', 'CADASTRAR', 'TAREFA'],
    passos: [
      'Informe a data, “De quem (fornecedor)” e “O que é” (energia, salário, contador, seguro...).',
      'Digite o valor e confira “De quem é esta despesa” e o centro de custo.',
      'Em “Pagamento”, escolha “Já paguei”, “A pagar” ou “Cartão de crédito”.',
      'Toque em “Gravar despesa”.',
    ],
  },
  {
    id: 'recibo-foto', titulo: 'Recibo, Pix ou papel sem nota, por foto', resultado: 'A IA lê e classifica; o que ela não souber fica em Outros a Classificar.',
    aba: 'mais', chave: 'despesas_classificar', rota: 'DespesasClassificar', onde: TODAS,
    regras: ['RECIBO', 'PAGAR RECIBO', 'DESPESA RECIBO', 'FOTO RECIBO'], nao: ['RECEBER'],
    passos: [
      'Confira “De quem é” (a fazenda) e toque em “Foto do documento”.',
      'Confira o que a IA leu: data, valor, despesa e fornecedor.',
      'Informe se já está pago e toque em “Gravar”.',
    ],
  },
  {
    id: 'pagar', titulo: 'Pagar uma conta já lançada', resultado: 'Dá baixa no contas a pagar e tira o dinheiro do caixa ou do banco.',
    aba: 'financeiro', chave: 'pagar', rota: 'TituloForm', params: { tipo: 'pagar', aba: 'pagar' }, onde: TODAS,
    regras: ['PAGAR CONTA', 'PAGAR', 'BAIXA CONTA', 'BAIXA', 'PAGAR FINANCIAMENTO CONTA', 'PAGAR FINANCIAMENTO', 'PAGAR EMPRESTIMO CONTA', 'PAGAR EMPRESTIMO'], nao: ['RECEBER', 'SALDO'],
    passos: [
      'Aparecem as contas de “Hoje e mais 7 dias”. Para achar outra, digite o nome do fornecedor.',
      'Toque na conta e confira o valor pago, os juros e a multa.',
      'Diga de qual conta ou caixa saiu e confirme.',
    ],
    cuidado: 'Conta que ainda não foi lançada não aparece aqui: lance como despesa ou compra.',
  },
  {
    id: 'conta-nova', titulo: 'Lançar uma conta a pagar', resultado: 'Fica no contas a pagar até o vencimento.',
    aba: 'financeiro', chave: 'pagar', rota: 'TituloForm', params: { tipo: 'pagar', aba: 'lancar' }, onde: TODAS,
    regras: ['LANCAR CONTA', 'CHEGAR CONTA', 'CONTA', 'CONTA NOVA'], nao: ['RECEBER', 'SALDO', 'VENDER'],
    passos: [
      'Informe o fornecedor, a descrição e o nº do documento.',
      'Em “Como é esta conta”, escolha “Uma vez / parcelada” ou “Contínua (todo mês)”.',
      'Digite o valor e o vencimento, e escolha “O que é esta conta”.',
      'Toque em “Gravar título”.',
    ],
  },
  {
    id: 'receber', titulo: 'Receber uma conta já lançada', resultado: 'Dá baixa no contas a receber e põe o dinheiro no caixa ou no banco.',
    aba: 'financeiro', chave: 'receber', rota: 'TituloForm', params: { tipo: 'receber', aba: 'pagar' }, onde: TODAS,
    regras: ['RECEBER CONTA', 'RECEBER', 'RECEBER CLIENTE'],
    passos: [
      'Aparece o que vence em “Hoje e mais 7 dias”. Para achar outro, digite o nome do cliente.',
      'Toque no título e confira o valor recebido.',
      'Diga em qual conta ou caixa entrou e confirme.',
    ],
  },
  {
    id: 'receita-nova', titulo: 'Lançar outra conta a receber', resultado: 'Fica no contas a receber até o cliente pagar.',
    aba: 'financeiro', chave: 'receber', rota: 'TituloForm', params: { tipo: 'receber', aba: 'lancar' }, onde: TODAS,
    regras: ['LANCAR RECEBER', 'ALUGUEL RECEBER'],
    passos: [
      'Informe o cliente, a descrição e o valor.',
      'Informe o vencimento e escolha “O que é esta receita”.',
      'Toque em “Gravar título”.',
    ],
    cuidado: 'Venda de gado, de café e de produtos se lança em Vendas, que já gera o contas a receber.',
  },
  {
    id: 'vender-bem', titulo: 'Venda de máquina ou outro bem', resultado: 'Fica no contas a receber. Depois, dê a baixa do bem no Imobilizado.',
    aba: 'financeiro', chave: 'receber', rota: 'TituloForm', params: { tipo: 'receber', aba: 'lancar' }, onde: ['fazenda', 'adm'],
    regras: ['VENDER VEICULO', 'VENDER BEM', 'VENDER IMOBILIZADO'],
    passos: [
      'Informe quem comprou, a descrição e o valor.',
      'Em “O que é esta receita”, escolha venda de máquina ou outro bem.',
      'Informe o vencimento e toque em “Gravar título”.',
      'Depois, em Mais › Imobilizado, abra o bem e informe a baixa, com a data e o motivo.',
    ],
  },
  // ---------- vendas ----------
  {
    id: 'vender-gado', titulo: 'Venda de gado', resultado: 'Tira os animais do rebanho e gera o contas a receber. No fim, pergunta se quer emitir a NF-e.',
    aba: 'mais', chave: 'vendas', rota: 'VendaForm', params: { inicio: 'animais' }, onde: FAZ,
    regras: ['VENDER GADO', 'SAIR GADO VENDER'],
    passos: [
      'Escolha o cliente e a “Fazenda do cliente (para onde vai)”.',
      'Em “Itens da venda”, informe a pesagem ou a quantidade, o sexo, a idade e o preço.',
      'Em “Recebimento (contas a receber)”, escolha “À vista”, “Prazo em dias” ou “Data certa”.',
      'Informe a GTA (pode ser por foto) e toque em “Gravar venda”.',
    ],
    cuidado: 'Só preencha “Nº da NF já emitida fora do sistema” se a nota já saiu em outro programa.',
  },
  {
    id: 'vender-cafe', titulo: 'Venda de café', resultado: 'Baixa o café do armazém e gera o contas a receber.',
    aba: 'mais', chave: 'vendas', rota: 'VendaForm', params: { inicio: 'cafe' }, onde: FAZ,
    regras: ['VENDER CAFE'],
    passos: [
      'Escolha o cliente. Se for entrega de contrato, escolha o contrato.',
      'Informe as “Sacas de 60 kg” e o “Preço por saca (R$)”.',
      'Confira os descontos e o recebimento e toque em “Gravar venda”.',
    ],
  },
  {
    id: 'vender-outros', titulo: 'Venda de outros produtos e serviços', resultado: 'Gera o contas a receber; produto do estoque também dá baixa.',
    aba: 'mais', chave: 'vendas', rota: 'VendaForm', params: { inicio: 'outros' }, onde: FAZ,
    regras: ['VENDER', 'VENDER PRODUTO', 'VENDER LAVOURA'], nao: ['GADO', 'CAFE'],
    passos: [
      'Escolha o cliente.',
      'Escolha “Produto da fazenda / serviço” ou “Produto do estoque”, a quantidade e o valor.',
      'Confira o recebimento e toque em “Gravar venda”.',
    ],
  },
  // ---------- gado ----------
  {
    id: 'pesar', titulo: 'Pesagem', resultado: 'Guarda os pesos com um número, para usar na compra, na venda ou no lote.',
    aba: 'pecuario', chave: 'pesagens', rota: 'PesagemForm', onde: FAZ,
    regras: ['PESAR', 'PESAR GADO', 'PESAR LOTE'],
    passos: [
      'Informe a data, o nº do lote (se tiver) e o “Objetivo”.',
      'Em “Pesadas”, digite o brinco e o peso de cada animal, ou a quantidade e o peso do grupo.',
      'Confira os totais e toque no botão de lançar. Anote o nº da pesagem.',
    ],
  },
  {
    id: 'nascimento', titulo: 'Nascimento', resultado: 'O bezerro entra no rebanho.',
    aba: 'pecuario', chave: 'movimentacoes', rota: 'MovimentacaoForm', params: { inicio: 'nascimento' }, onde: FAZ,
    regras: ['NASCER', 'NASCER GADO'], nao: ['IDAF', 'FICHA'],
    passos: [
      'Informe a data, o nº do lote e a “Mãe” (se souber).',
      'Informe o sexo e a raça. Sem a mãe, informe também a quantidade.',
      'Toque no botão de lançar.',
    ],
  },
  {
    id: 'morte', titulo: 'Morte de animal', resultado: 'O animal sai do rebanho e a perda vai para o resultado.',
    aba: 'pecuario', chave: 'movimentacoes', rota: 'MovimentacaoForm', params: { inicio: 'morte' }, onde: FAZ,
    regras: ['MORRER', 'MORRER GADO'], nao: ['IDAF'],
    passos: ['Informe a data e escolha o animal pelo brinco, número ou nome.', 'Escreva a causa em “Causa / observações”.', 'Toque no botão de lançar.'],
  },
  {
    id: 'troca-lote', titulo: 'Passar animais para outro lote', resultado: 'Os animais mudam de lote; a quantidade do rebanho não muda.',
    aba: 'pecuario', chave: 'movimentacoes', rota: 'MovimentacaoForm', params: { inicio: 'transferencia_lote' }, onde: FAZ,
    regras: ['MUDAR LOTE', 'MUDAR GADO LOTE', 'MANDAR LOTE', 'MANDAR GADO LOTE'], nao: ['MANGA'],
    passos: [
      'Escolha o “Lote de origem” e digite o “Nº do lote de destino”.',
      'Escolha “Por quantidade” ou “Escolher os animais”.',
      'Toque no botão de lançar.',
    ],
  },
  {
    id: 'troca-manga', titulo: 'Mudar o lote de manga (pasto)', resultado: 'O lote inteiro passa para a outra manga.',
    aba: 'pecuario', chave: 'movimentacoes', rota: 'MovimentacaoForm', params: { inicio: 'transferencia_manga' }, onde: FAZ,
    regras: ['MUDAR MANGA', 'MUDAR GADO MANGA', 'MUDAR LOTE MANGA', 'MANDAR MANGA', 'MANDAR GADO MANGA', 'MANDAR LOTE MANGA'],
    passos: ['Escolha o lote.', 'Escolha a “Manga de destino”.', 'Toque no botão de lançar.'],
  },
  {
    id: 'gado-outra-fazenda', titulo: 'Mandar gado para outra fazenda sua', resultado: 'Os animais passam para a outra fazenda com pesos, sanidade e genealogia.',
    aba: 'mais', chave: 'transferencias', rota: 'TransferenciaForm', params: { tipo: 'gado' }, onde: FAZ,
    regras: ['MUDAR GADO FAZENDA', 'TRANSFERIR GADO FAZENDA'],
    passos: [
      'A fazenda em uso é a que manda o gado. Escolha “Para onde vai”.',
      'Ponha a nota fiscal e a GTA (pode ser por foto).',
      'Em “Animais”, informe os que vão e toque em “Transferir”.',
    ],
    cuidado: 'Só entre fazendas do mesmo CPF/CNPJ. Com CPF diferente, é venda.',
  },
  {
    id: 'estoque-outra-fazenda', titulo: 'Mandar produto do estoque para outra fazenda', resultado: 'Sai do estoque daqui e entra na outra fazenda.',
    aba: 'mais', chave: 'transferencias', rota: 'TransferenciaForm', params: { tipo: 'estoque' }, onde: FAZ,
    regras: ['MUDAR PRODUTO FAZENDA', 'TRANSFERIR PRODUTO', 'MUDAR PRODUTO', 'MUDAR DIESEL FAZENDA', 'TRANSFERIR DIESEL FAZENDA'], nao: ['GADO'],
    passos: ['A fazenda em uso é a que manda. Escolha “Para onde vai”.', 'Escolha o produto e a quantidade.', 'Toque em “Transferir”.'],
  },
  {
    id: 'bem-outra-fazenda', titulo: 'Mandar máquina ou outro bem para outra fazenda', resultado: 'O bem muda de fazenda e leva o código, o valor e a depreciação.',
    aba: 'mais', chave: 'transferencias', rota: 'TransferenciaForm', params: { tipo: 'bem' }, onde: ['fazenda', 'adm'],
    regras: ['MUDAR VEICULO FAZENDA', 'TRANSFERIR VEICULO', 'TRANSFERIR IMOBILIZADO'],
    passos: ['Escolha “Para onde vai” e o bem.', 'Informe a nota fiscal, se tiver.', 'Toque em “Transferir”.'],
  },
  {
    id: 'parceria-entrada', titulo: 'Entrada de gado de parceria', resultado: 'Registra o gado do parceiro e as condições; pode sair já com o contrato.',
    aba: 'pecuario', chave: 'parcerias', rota: 'Parcerias', onde: FAZ,
    regras: ['PARCERIA', 'PARCERIA GADO', 'CHEGAR PARCERIA', 'CHEGAR GADO PARCERIA'],
    passos: [
      'Informe a data, o parceiro e, se quiser, o modelo do contrato.',
      'Em “Itens da entrada”, informe a pesagem ou a quantidade, o sexo e o peso.',
      'Preencha as condições (divisão do ganho, dieta, prazo) e toque no botão de lançar.',
    ],
  },
  {
    id: 'parceria-saida', titulo: 'Acerto e saída da parceria', resultado: 'Os animais saem e o acerto vai para o contas a pagar ou a receber.',
    aba: 'pecuario', chave: 'parcerias', rota: 'Parcerias', params: { saida: true }, onde: FAZ,
    regras: ['PARCERIA ACERTO', 'PARCERIA SAIR', 'PARCERIA GADO SAIR'],
    passos: ['Informe a data do acerto e o lote.', 'Escolha os animais e o peso de saída.', 'Confira a conta do acerto e toque no botão de lançar.'],
  },
  {
    id: 'vacinar', titulo: 'Vacinação', resultado: 'Registra a vacina nos animais e baixa o estoque.',
    aba: 'pecuario', chave: 'sanidade', rota: 'SanidadeForm', params: { inicio: 'vacina' }, onde: FAZ,
    regras: ['VACINAR', 'VACINAR GADO', 'APLICAR VACINA'],
    passos: ['Informe a data e “Em quem”: “Lote” ou “Um animal”.', 'Escolha a vacina: o sistema calcula a dose.', 'Toque em “Aplicado”.'],
  },
  {
    id: 'vermifugar', titulo: 'Vermífugo', resultado: 'Registra a aplicação nos animais e baixa o estoque.',
    aba: 'pecuario', chave: 'sanidade', rota: 'SanidadeForm', params: { inicio: 'vermifugo' }, onde: FAZ,
    regras: ['VERMIFUGAR', 'APLICAR VERMIFUGO', 'VERMIFUGO GADO'], nao: ['COMPRAR'],
    passos: ['Informe a data e “Em quem”: “Lote” ou “Um animal”.', 'Confira o peso: a dose é calculada por ele.', 'Escolha o produto e toque em “Aplicado”.'],
  },
  {
    id: 'tratar', titulo: 'Tratar animal doente', resultado: 'Registra o tratamento e baixa o remédio do estoque.',
    aba: 'pecuario', chave: 'sanidade', rota: 'SanidadeForm', params: { inicio: 'tratamento' }, onde: FAZ,
    regras: ['DOENCA', 'DOENCA GADO', 'APLICAR REMEDIO', 'REMEDIO GADO'], nao: ['COMPRAR', 'LAVOURA', 'CAFE', 'HOSPITAL'],
    passos: [
      'Informe a data e o animal ou o lote.',
      'Confira o peso e escreva o “Diagnóstico provável”: aparecem os remédios indicados que há no estoque.',
      'Escolha o produto, marque “Com reforço” se tiver mais doses e toque em “Aplicado”.',
    ],
    cuidado: 'A indicação é só sugestão: quem decide é o veterinário.',
  },
  {
    id: 'cadastrar-animal', titulo: 'Cadastrar animal (brinco)', resultado: 'Fica no rebanho, com a ficha dele.',
    aba: 'pecuario', chave: 'animais', rota: 'AnimalForm', params: {}, onde: FAZ,
    regras: ['CADASTRAR GADO', 'BRINCO', 'CADASTRAR BRINCO'], nao: ['LOTE'],
    passos: [
      'Escolha “Sem controle genealógico” ou “Com controle genealógico”.',
      'Informe o sexo, o brinco, a idade e o peso.',
      'Toque em “Salvar e cadastrar outro” ou “Salvar e voltar”.',
    ],
    cuidado: 'Gado comprado agora entra pela Compra de gado, e não por aqui.',
  },
  {
    id: 'abrir-lote', titulo: 'Abrir um lote', resultado: 'Cria o lote com os animais dele.',
    aba: 'pecuario', chave: 'lotes', rota: 'LoteForm', params: {}, onde: FAZ,
    regras: ['NOVO LOTE', 'CADASTRAR LOTE', 'LOTE~'], nao: ['MUDAR', 'PESAR', 'CONTAR', 'APARTAR'],
    passos: ['Informe a data, a “Manga/Curral”, a “Origem” e a “Finalidade”.', 'Informe de onde vêm os animais, o sexo e a quantidade.', 'Toque em “Abrir lote”.'],
  },
  {
    id: 'trato', titulo: 'Trato do dia', resultado: 'O trato sai sozinho pela dieta; aqui se corrige o que foi servido.',
    aba: 'pecuario', chave: 'trato', rota: 'TratoDia', onde: FAZ,
    regras: ['TRATO', 'TRATO GADO', 'TRATO RACAO'],
    passos: ['Em “Trato por lote”, toque no lote que foi diferente do previsto.', 'Corrija os quilos em “Servido (kg)” e toque em “Gravar o servido”.', 'Se não tratou, toque em “Não houve trato”.'],
  },
  {
    id: 'inseminar', titulo: 'Inseminação, cobertura ou TE', resultado: 'Fica na ficha da fêmea; o sêmen do estoque dá baixa.',
    aba: 'pecuario', chave: 'reproducao', rota: 'ReproducaoForm', params: { tipo: 'servico' }, onde: FAZ,
    regras: ['INSEMINAR', 'INSEMINAR GADO'], nao: ['COMPRAR'],
    passos: ['Informe a data e a “Fêmea”.', 'Escolha o “Tipo de serviço” e o touro ou o sêmen.', 'Toque em “Gravar lançamento”.'],
  },
  {
    id: 'toque', titulo: 'Diagnóstico de gestação (toque)', resultado: 'Marca a fêmea como prenhe ou vazia.',
    aba: 'pecuario', chave: 'reproducao', rota: 'ReproducaoForm', params: { tipo: 'dg' }, onde: FAZ,
    regras: ['TOQUE', 'TOQUE GADO'],
    passos: ['Informe a data e a “Fêmea”.', 'Escolha o “Resultado” e o “Método”.', 'Toque em “Gravar lançamento”.'],
  },
  {
    id: 'conferir-campo', titulo: 'Conferir o que veio do campo', resultado: 'Só depois de confirmado o lançamento do App de Campo vale no sistema.',
    aba: 'pecuario', chave: 'conferir_campo', rota: 'CampoConferir', onde: FAZ,
    regras: ['CONFERIR CAMPO', 'CAMPO~'],
    passos: ['Veja os lançamentos em “A conferir”.', 'Toque em “Confirmar” ou em “Rejeitar” (escreva o motivo).'],
  },
  // ---------- frota ----------
  {
    id: 'abastecer-posto', titulo: 'Abastecimento no posto', resultado: 'Vai para a despesa de combustível e para o consumo do veículo.',
    aba: 'frota', chave: 'abastecimentos', rota: 'AbastecimentoForm', params: { inicio: 'posto' }, onde: ['fazenda', 'particular'],
    regras: ['ABASTECER POSTO', 'DIESEL POSTO', 'ABASTECER PAGAR'],
    passos: [
      'Escolha o veículo e digite o hodômetro e os litros.',
      'Informe o “Posto”, o valor total e o nº do cupom.',
      'Em “Pagamento”, escolha “Já paguei”, “A pagar” ou “Cartão de crédito”.',
      'Toque em “Lançar abastecimento”.',
    ],
    cuidado: 'Não lance de novo em Compras: aqui já entra a despesa.',
  },
  {
    id: 'abastecer-tanque', titulo: 'Abastecimento no tanque da fazenda', resultado: 'Baixa o combustível do estoque e vai para o consumo do veículo.',
    aba: 'frota', chave: 'abastecimentos', rota: 'AbastecimentoForm', params: { inicio: 'tanque' }, onde: ['fazenda', 'particular'],
    regras: ['ABASTECER TANQUE'],
    passos: ['Escolha o veículo e digite o hodômetro ou o horímetro e os litros.', 'Confira o “Combustível do estoque”.', 'Toque em “Lançar abastecimento”.'],
  },
  {
    id: 'manutencao', titulo: 'Manutenção, conserto ou troca de óleo', resultado: 'Fica na ficha do veículo; o serviço de fora vai para a despesa.',
    aba: 'frota', chave: 'manutencoes', rota: 'ManutencaoForm', onde: ['fazenda', 'particular'],
    regras: ['CONSERTAR', 'CONSERTAR VEICULO', 'PAGAR CONSERTAR', 'APLICAR PECA', 'PECA VEICULO'],
    passos: [
      'Escolha o veículo e digite o hodômetro ou o horímetro.',
      'Escolha “Preventiva (troca, revisão)” ou “Corretiva (conserto)” e diga o que foi feito.',
      'Informe as peças do estoque e onde foi feito. Na oficina, informe o valor e o pagamento.',
      'Toque em “Lançar manutenção”.',
    ],
  },
  {
    id: 'uso-veiculo', titulo: 'Saída e retorno de veículo ou máquina', resultado: 'Registra os km ou as horas de quem usou.',
    aba: 'frota', chave: 'usos', rota: 'UsoForm', params: { inicio: 'proprio' }, onde: FAZ,
    regras: ['USAR VEICULO', 'SAIR VEICULO', 'CHEGAR VEICULO'], nao: ['PARTICULAR'],
    passos: ['Escolha o veículo e o motorista.', 'Confira a data e a hora e digite o hodômetro ou o horímetro da saída.', 'Na volta, abra o uso e informe o retorno.'],
  },
  {
    id: 'uso-particular', titulo: 'Uso particular de veículo da fazenda', resultado: 'Registra os km; se for cobrar, vai para o contas a receber.',
    aba: 'frota', chave: 'usos', rota: 'UsoForm', params: { inicio: 'particular' }, onde: FAZ,
    regras: ['PARTICULAR VEICULO', 'USAR VEICULO PARTICULAR', 'EMPRESTAR VEICULO'],
    passos: ['Escolha o veículo, “Quem está usando (responsável)” e se “Vai cobrar?”.', 'Digite o hodômetro e toque em “Gravar saída”.', 'Na volta, digite o hodômetro e toque em “Gravar retorno”.'],
  },
  {
    id: 'maquina-terceiro', titulo: 'Serviço de máquina de terceiro', resultado: 'Vai para a despesa e para o contas a pagar.',
    aba: 'frota', chave: 'usos', rota: 'UsoForm', params: { inicio: 'terceiro' }, onde: FAZ,
    regras: ['TERCEIRO VEICULO', 'HORA VEICULO', 'PAGAR HORA VEICULO'], nao: ['FRETE'],
    passos: ['Informe o “Fornecedor (dono da máquina)” e a máquina.', 'Informe o início e o fim do serviço e o centro de custo.', 'Informe o preço e o pagamento e grave.'],
  },
  {
    id: 'frete', titulo: 'Frete ou viagem de caminhão', resultado: 'Registra a viagem, as despesas e, se for para terceiro, o valor a receber.',
    aba: 'frota', chave: 'fretes', rota: 'FreteForm', onde: FAZ,
    regras: ['FRETE', 'FRETE VEICULO', 'FRETE RECEBER'], nao: ['PAGAR', 'COMPRAR'],
    passos: ['Escolha “Para terceiros (receita)” ou “Transporte próprio”, o veículo e o motorista.', 'Informe a origem, o destino, a carga e os km.', 'Informe o valor do frete e as despesas da viagem.', 'Toque em “Lançar frete”.'],
  },
  // ---------- lavoura ----------
  ...(
    [
      ['adubar', 'adubacao', 'Adubação da lavoura', ['ADUBAR', 'APLICAR ADUBO', 'ADUBO LAVOURA', 'ADUBAR LAVOURA', 'ADUBO CAFE']],
      ['pulverizar', 'pulverizacao', 'Pulverização da lavoura', ['PULVERIZAR', 'APLICAR DEFENSIVO', 'DEFENSIVO LAVOURA', 'PULVERIZAR LAVOURA', 'DEFENSIVO CAFE']],
      ['capina', 'capina', 'Capina ou roçada', ['CAPINAR', 'CAPINAR LAVOURA', 'CAPINAR DEFENSIVO']],
      ['poda', 'poda', 'Poda ou desbrota', ['PODAR', 'PODAR LAVOURA']],
      ['irrigar', 'irrigacao', 'Irrigação', ['IRRIGAR', 'IRRIGAR LAVOURA']],
      ['plantio', 'plantio', 'Plantio ou replantio', ['PLANTAR', 'PLANTAR LAVOURA']],
      ['outra-atividade', 'outro', 'Outro serviço na lavoura', ['LAVOURA', 'SERVICO LAVOURA', 'LANCAR LAVOURA']],
    ] as [string, string, string, string[]][]
  ).map(
    ([id, tipo, titulo, regras]): OperacaoGuia => ({
      id, titulo, regras, resultado: 'Vai para o custo do talhão; os produtos saem do estoque.',
      aba: 'agricola', chave: 'atividades', rota: 'AtividadeForm', params: { inicio: tipo }, onde: FAZ, nao: ['COMPRAR', 'VENDER', 'SOBRAR'],
      passos: [
        'Informe a data e, em “Onde”, marque os talhões.',
        ...(tipo === 'irrigacao' ? ['Informe a “Lâmina aplicada (mm)”.'] : tipo === 'poda' || tipo === 'outro' ? ['Se usou produto, informe qual e a dose.'] : ['Escolha os produtos e a “Dose”: o sistema calcula o total.']),
        'Em “Execução”, informe o início, o fim, a máquina e quem trabalhou.',
        'Toque em “Lançar atividade”.',
      ],
      cuidado: tipo === 'adubacao' || tipo === 'pulverizacao' ? 'Sobrou produto? Lance em “Retorno”, pelo nº da atividade.' : undefined,
    }),
  ),
  {
    id: 'retorno', titulo: 'Devolver sobra de produto ao estoque', resultado: 'A sobra volta ao estoque e sai do custo do talhão.',
    aba: 'agricola', chave: 'atividades', rota: 'AtividadeForm', params: { aba: 'retorno' }, onde: FAZ,
    regras: ['SOBRAR', 'SOBRAR PRODUTO', 'SOBRAR DEFENSIVO', 'SOBRAR ADUBO'],
    passos: ['Digite o “Nº da atividade” e toque em “Abrir”.', 'Informe a quantidade que voltou de cada produto.', 'Toque em “Dar entrada no estoque”.'],
  },
  {
    id: 'colheita', titulo: 'Colheita', resultado: 'Registra o que foi colhido no talhão e a produção de cada colhedor.',
    aba: 'agricola', chave: 'colheitas', rota: 'ColheitaForm', params: { aba: 'lancar' }, onde: FAZ,
    regras: ['COLHER', 'COLHER CAFE', 'COLHER LAVOURA'], nao: ['VENDER', 'PAGAR'],
    passos: ['Informe a data, o talhão e a safra.', 'Escolha como foi colhido e a medida.', 'Informe a quantidade de cada colhedor ou a da máquina.', 'Toque em “Lançar colheita”.'],
  },
  {
    id: 'pagar-colheita', titulo: 'Pagar colhedores ou dar vale da colheita', resultado: 'Gera um título por colhedor no contas a pagar, já com os vales descontados.',
    aba: 'agricola', chave: 'colheitas', rota: 'ColheitaForm', params: { aba: 'pagamento' }, onde: FAZ,
    regras: ['PAGAR COLHER', 'VALE COLHER'],
    passos: ['Para vale, toque em “+ Lançar vale”.', 'Para pagar, confira a produção e os vales de cada colhedor.', 'Toque em “Fechar pagamento”. Depois, dê a baixa no contas a pagar.'],
  },
  // ---------- documentos e consultas ----------
  {
    id: 'emitir-nota', titulo: 'Emitir nota fiscal (NF-e)', resultado: 'Emite na Sefaz pelos dados da venda.',
    aba: 'mais', chave: 'notas', rota: 'NotasFiscais', onde: FAZ,
    regras: ['EMITIR NOTA', 'NOTA VENDER'], nao: ['COMPRAR', 'CHEGAR', 'GTA'],
    passos: ['Se tem venda lançada, digite o nº dela e toque em “Emitir NF-e”.', 'Sem venda (transferência, devolução, apascentamento), toque em “Emitir NF-e sem venda”.', 'Confira tudo antes de emitir.'],
  },
  {
    id: 'notas-recebidas', titulo: 'Lançar compra pela nota que veio da Receita', resultado: 'A nota já vem lida: é só conferir e lançar.',
    aba: 'mais', chave: 'notas_recebidas', rota: 'NotasRecebidas', onde: FAZ,
    regras: ['CHEGAR NOTA', 'NOTA RECEBER', 'NOTA~'], nao: ['EMITIR', 'VENDER'],
    passos: ['Procure a nota em “A conferir”.', 'Toque nela e confirme de qual fazenda é.', 'Toque em “Conferir e lançar a compra”.'],
  },
  {
    id: 'gta', titulo: 'GTA', resultado: 'Prepara a ficha para emitir no Siapec e guarda a GTA emitida.',
    aba: 'mais', chave: 'gta', rota: 'GtaForm', onde: FAZ,
    regras: ['GTA', 'EMITIR GTA', 'GTA GADO'],
    passos: ['Informe de onde sai, para onde vai e a “Finalidade”.', 'Informe os animais por sexo e idade.', 'Toque em “Abrir o Siapec (IDAF) para emitir” e depois guarde o número ou a foto em “GTA emitida”.'],
  },
  {
    id: 'ver-estoque', titulo: 'Ver o estoque', resultado: 'Mostra o saldo e o custo de cada produto. Não lança nada.',
    aba: 'mais', chave: 'estoque', rota: 'EstoqueInsumos', onde: FAZ,
    regras: ['SALDO PRODUTO', 'SALDO DIESEL', 'ESTOQUE'], nao: ['GADO', 'CONTAR', 'MUDAR', 'CAFE'],
    passos: ['Escolha a fazenda.', 'Toque no produto para ver fornecedores, últimas compras, entradas e saídas.'],
  },
  {
    id: 'contar-estoque', titulo: 'Contagem de estoque', resultado: 'Mostra a diferença entre o contado e o sistema e acerta o estoque.',
    aba: 'mais', chave: 'contagem_estoque', rota: 'ContagemEstoque', onde: FAZ,
    regras: ['CONTAR ESTOQUE', 'CONTAR PRODUTO', 'CONTAR'], nao: ['GADO'],
    passos: ['Escolha a fazenda e se a lista vai com o saldo ou às cegas.', 'Digite o que contou de cada produto.', 'Confira as diferenças antes de encerrar.'],
  },
  {
    id: 'contar-gado', titulo: 'Contagem do gado', resultado: 'Mostra as diferenças por lote. Não muda o rebanho.',
    aba: 'pecuario', chave: 'contagem_gado', rota: 'ContagemEstoque', params: { tipo: 'gado' }, onde: FAZ,
    regras: ['CONTAR GADO', 'CONTAR LOTE'],
    passos: ['Escolha se a lista vai com o número do sistema ou às cegas.', 'Digite os machos e as fêmeas de cada lote.', 'O que faltar se acerta em Movimentações, com o motivo.'],
  },
  {
    id: 'conciliacao', titulo: 'Conferir o extrato do banco', resultado: 'Compara o extrato com o sistema e mostra o que não bateu.',
    aba: 'financeiro', chave: 'conciliacao', rota: 'ConciliacaoBancaria', onde: TODAS,
    regras: ['EXTRATO', 'EXTRATO BANCO'], nao: ['CAIXA'],
    passos: ['Escolha a conta e traga o extrato (arquivo do banco, PDF, Excel ou foto).', 'Confira o que o sistema casou sozinho.', 'No que sobrou, dê a baixa ou lance como despesa ou receita.'],
  },
  {
    id: 'financiamento', titulo: 'Financiamento de banco', resultado: 'Cria as parcelas do contrato no contas a pagar.',
    aba: 'financeiro', chave: 'financiamentos', rota: 'FinanciamentoForm', params: { tipo: 'financiamento' }, onde: ['fazenda', 'adm'],
    regras: ['FINANCIAMENTO', 'LANCAR FINANCIAMENTO', 'EMPRESTIMO BANCO'], nao: ['PAGAR'],
    passos: ['Informe o nº do contrato, o titular, o banco e o valor.', 'Escolha o sistema de cálculo, os juros e a quantidade de parcelas.', 'Confira o vencimento e o valor da primeira parcela com o contrato e grave.'],
  },
  {
    id: 'despesa_rapida', titulo: 'Pagar despesa à vista (sem estoque)', resultado: 'Lança a despesa da fazenda e já dá a baixa no caixa ou no banco, numa tela só.',
    aba: 'financeiro', chave: 'pagar', rota: 'DespesaRapida', onde: TODAS, semFazenda: true, escolheNaTela: true,
    regras: ['PAGAR DESPESA'], nao: ['VENDER', 'RECEBER', 'NOVO', 'CADASTRAR', 'TAREFA'],
    passos: ['Escolha a fazenda. Se quiser, tire a foto do documento: ela preenche quase tudo.', 'Informe “A quem pagou”, “O que é” e o “Centro de custo”.', 'Em “Com que pagou”, escolha dinheiro, banco ou cartão.', 'Digite o “Principal” e, se houve atraso, os juros e a multa. Toque em “Gravar o pagamento”.'],
  },
  {
    id: 'emprestimo', titulo: 'Empréstimo particular', resultado: 'Cria as parcelas do empréstimo no contas a pagar.',
    aba: 'financeiro', chave: 'financiamentos', rota: 'FinanciamentoForm', params: { tipo: 'emprestimo' }, onde: ['fazenda', 'adm'],
    regras: ['EMPRESTIMO', 'LANCAR EMPRESTIMO'], nao: ['PAGAR', 'BANCO'],
    passos: ['Informe o credor, para que é, a data e o valor.', 'Escolha como os juros são calculados, a taxa e quando vencem.', 'Confira a tabela de parcelas com o combinado e grave.'],
  },
];

export const OPERACOES: OperacaoGuia[] = [...OPERACOES_1, ...OPERACOES_2];

// ---------- App de Campo ----------
export type OperacaoCampo = { id: string; titulo: string; pagina: string; chave: string; passos: string[]; regras: Regra[]; nao?: NomeConceito[]; cuidado?: string };
export const OPERACOES_DO_CAMPO: OperacaoCampo[] = [
  { id: 'c-pesagem', titulo: 'Pesar o gado', pagina: 'pesagem', chave: 'pesagem', regras: ['PESAR'], passos: ['Digite o “Nº do lote”.', 'Digite o brinco e o peso e toque em “Pôr na lista”. Faça assim com cada animal.', 'No fim, toque em “Lançar pesagem”.'] },
  { id: 'c-nascimento', titulo: 'Nascimento', pagina: 'nascimento', chave: 'nascimento', regras: ['NASCER'], passos: ['Informe a mãe pelo brinco, ou o nº do lote do bezerro.', 'Marque “Vivo” ou “Morto” e o sexo.', 'Toque em “Lançar nascimento”.'] },
  { id: 'c-morte', titulo: 'Morte', pagina: 'morte', chave: 'morte', regras: ['MORRER'], nao: ['NASCER'], passos: ['Informe o animal, ou o lote se não tiver brinco.', 'Escolha a “Causa provável” e tire a foto.', 'Toque em “Lançar morte”.'] },
  { id: 'c-sanidade', titulo: 'Vacina, remédio ou animal doente', pagina: 'sanidade', chave: 'sanidade', regras: ['VACINAR', 'VACINA', 'VERMIFUGO', 'VERMIFUGAR', 'REMEDIO', 'DOENCA'], passos: ['Informe o animal ou o lote.', 'Responda “Sim, apliquei” ou “Só identifiquei”.', 'Se aplicou, escolha o produto e confira a dose em vermelho.', 'Toque em “Lançar a aplicação” ou “Mandar o aviso”.'] },
  { id: 'c-transferencia', titulo: 'Mudar o gado de manga ou de lote', pagina: 'transferencia', chave: 'transferencia', regras: ['MUDAR GADO', 'MUDAR MANGA', 'MUDAR LOTE', 'MUDAR'], passos: ['Escolha “Mudar o lote de manga” ou “Passar animais para outro lote”.', 'Digite o lote de origem e o destino.', 'Toque em “Lançar transferência”.'] },
  { id: 'c-contagem', titulo: 'Contar o gado', pagina: 'contagem', chave: 'contagem', regras: ['CONTAR'], passos: ['Digite o “Nº do lote”. Sem lote, informe o sexo, a idade e a raça.', 'Digite as “Cabeças contadas”, ou conte pela foto.', 'Toque em “Lançar contagem”.'] },
  { id: 'c-vistoria', titulo: 'Vistoria da manga: água, cocho, capim, cerca e sal', pagina: 'vistoria', chave: 'vistoria', regras: ['VISTORIAR', 'SAL', 'MANGA'], nao: ['MUDAR'], passos: ['Escolha a manga.', 'Diga como estão a água, o cocho, o capim e a cerca.', 'Se pôs sal, informe qual e quanto.', 'Toque em “Lançar vistoria”.'] },
  { id: 'c-trato', titulo: 'Trato do dia e leitura de cocho', pagina: 'trato', chave: 'trato', regras: ['TRATO', 'TRATO RACAO'], passos: ['Escolha o lote e faça a leitura do cocho antes de tratar.', 'Diga se foi “Como previsto”, “Diferente” ou “Não tratou”.', 'Toque em “Lançar trato”.'] },
  { id: 'c-chuva', titulo: 'Chuva', pagina: 'chuva', chave: 'chuva', regras: ['CHUVA'], passos: ['Escolha “Hoje” ou “Ontem”.', 'Digite os milímetros do pluviômetro (0 se não choveu).', 'Toque em “Lançar chuva”.'] },
  { id: 'c-cio', titulo: 'Vaca no cio', pagina: 'cio', chave: 'cio', regras: ['CIO'], passos: ['Informe a fêmea pelo brinco ou número.', 'Diga desde quando.', 'Toque em “Lançar cio”.'] },
  { id: 'c-sumido', titulo: 'Animal que sumiu ou apareceu', pagina: 'sumido', chave: 'sumido', regras: ['SUMIR'], passos: ['Marque “Sumiu” ou “Achei”.', 'Informe o animal e onde foi visto.', 'Toque em “Lançar”.'] },
  { id: 'c-tarefas', titulo: 'Minhas tarefas', pagina: 'tarefas', chave: 'tarefas', regras: ['TAREFA'], passos: ['Veja as tarefas em aberto.', 'Quando fizer, toque em “Cumprida”.'] },
  { id: 'c-lotes', titulo: 'Ver um lote', pagina: 'lotes', chave: 'lotes', regras: ['LOTE'], nao: ['MUDAR', 'PESAR', 'CONTAR'], passos: ['Digite o nº do lote, a manga ou a raça.', 'Toque no lote para ver os animais.'] },
  { id: 'c-animais', titulo: 'Procurar um animal', pagina: 'animais', chave: 'animais', regras: ['BRINCO', 'PROCURAR GADO'], passos: ['Digite o brinco, o número ou o nome.', 'Toque no animal para ver a ficha.'] },
];

// ---------- perguntas de dúvida ----------
export type Duvida = { se: Regra[]; nao?: NomeConceito[]; pergunta: string; opcoes: { texto: string; op: string }[] };
export const DUVIDAS: Duvida[] = [
  {
    se: ['VERPAGAR'], nao: ['COMPRAR', 'VENDER', 'BAIXA', 'SALDO', 'VENCIDO'], pergunta: 'Contas a pagar: o que você quer fazer?',
    opcoes: [
      { texto: 'Pagar uma conta que já está lançada', op: 'pagar' },
      { texto: 'Lançar uma conta nova', op: 'conta-nova' },
      { texto: 'Só consultar', op: 'consultar-pagar' },
    ],
  },
  {
    se: ['PAGAR DIESEL', 'DIESEL', 'COMPRAR DIESEL'], nao: ['POSTO', 'TANQUE', 'MUDAR', 'MANDAR', 'SALDO', 'ABASTECER', 'CONTAR'], pergunta: 'Sobre o combustível, o que aconteceu?',
    opcoes: [
      { texto: 'Abasteci um veículo no posto', op: 'abastecer-posto' },
      { texto: 'Comprei para o tanque da fazenda', op: 'comprar-produto' },
      { texto: 'Paguei uma conta que já estava lançada', op: 'pagar' },
      { texto: 'Abasteci no tanque da fazenda', op: 'abastecer-tanque' },
    ],
  },
  {
    se: ['DIESEL TANQUE'], nao: ['COMPRAR', 'ABASTECER', 'SALDO', 'MUDAR', 'CONTAR'], pergunta: 'O combustível entrou no tanque ou saiu dele?',
    opcoes: [
      { texto: 'Entrou: comprei para o tanque', op: 'comprar-produto' },
      { texto: 'Saiu: abasteci um veículo', op: 'abastecer-tanque' },
    ],
  },
  {
    se: ['ABASTECER'], nao: ['POSTO', 'TANQUE'], pergunta: 'De onde saiu o combustível?',
    opcoes: [
      { texto: 'Do posto', op: 'abastecer-posto' },
      { texto: 'Do tanque da fazenda', op: 'abastecer-tanque' },
    ],
  },
  {
    se: ['PAGAR CONSERTAR'], nao: ['VEICULO', 'PECA', 'COMPRAR', 'VENDER', 'RECEBER', 'LAVOURA'], pergunta: 'O conserto foi de quê?',
    opcoes: [{ texto: 'Veículo ou máquina da Frota', op: 'manutencao' }, { texto: 'Outra coisa (bomba, cerca, casa, energia...)', op: 'despesa' }],
  },
  {
    se: ['SALARIO', 'VALE', 'PAGAR SALARIO'], nao: ['COLHER', 'VEICULO', 'RECEBER', 'NOVO', 'CADASTRAR', 'TAREFA', 'ACESSO'], pergunta: 'Esse pagamento já estava lançado no contas a pagar?',
    opcoes: [
      { texto: 'Sim, é só dar a baixa', op: 'pagar' },
      { texto: 'Não, vou lançar agora', op: 'despesa' },
      { texto: 'É vale ou pagamento da colheita', op: 'pagar-colheita' },
    ],
  },
  {
    se: ['PAGAR'], nao: ['DIESEL', 'COMPRAR', 'VENDER', 'RECEBER', 'COLHER', 'CONSERTAR', 'PARCERIA', 'SALARIO', 'VALE', 'ABASTECER', 'HORA', 'RECIBO', 'VERPAGAR', 'CADASTRAR', 'FINANCIAMENTO', 'EMPRESTIMO', 'SECAR', 'PILAR', 'TIPO', 'FRETE'], pergunta: 'Essa conta já estava lançada no sistema?',
    opcoes: [
      { texto: 'Sim, já está no contas a pagar', op: 'pagar' },
      { texto: 'Não: é despesa ou serviço', op: 'despesa' },
      { texto: 'Não: é compra de produto para o estoque', op: 'comprar-produto' },
      { texto: 'Não: tenho só um recibo ou Pix', op: 'recibo-foto' },
    ],
  },
  {
    se: ['RECEBER'], nao: ['NOTA', 'GADO', 'PRODUTO', 'PARCERIA', 'VENDER', 'LANCAR', 'FRETE', 'DIESEL', 'SALDO', 'VENCIDO', 'TIPO'], pergunta: 'O que você recebeu já estava no contas a receber?',
    opcoes: [
      { texto: 'Sim (venda ou conta já lançada)', op: 'receber' },
      { texto: 'Não: é uma venda que falta lançar', op: 'vender-outros' },
      { texto: 'Não: é outra receita', op: 'receita-nova' },
    ],
  },
  {
    se: ['CHEGAR GADO', 'RECEBER GADO'], nao: ['COMPRAR', 'PARCERIA', 'NASCER', 'MUDAR', 'VENDER'], pergunta: 'De onde veio esse gado?',
    opcoes: [
      { texto: 'Comprei', op: 'comprar-gado' },
      { texto: 'É de parceiro', op: 'parceria-entrada' },
      { texto: 'Nasceu aqui', op: 'nascimento' },
      { texto: 'Veio de outra fazenda minha', op: 'gado-outra-fazenda' },
    ],
  },
  {
    se: ['SAIR GADO', 'MANDAR GADO'], nao: ['VENDER', 'PARCERIA', 'LOTE', 'MANGA', 'FAZENDA', 'MORRER', 'HOSPITAL', 'CONFINAMENTO', 'IDAF'], pergunta: 'Por que o gado saiu?',
    opcoes: [
      { texto: 'Vendi', op: 'vender-gado' },
      { texto: 'Foi para outra fazenda minha', op: 'gado-outra-fazenda' },
      { texto: 'Acertei com o parceiro', op: 'parceria-saida' },
      { texto: 'Morreu', op: 'morte' },
    ],
  },
  {
    se: ['MUDAR GADO'], nao: ['LOTE', 'MANGA', 'FAZENDA', 'VENDER', 'COMPRAR', 'PARCERIA'], pergunta: 'Para onde o gado foi?',
    opcoes: [
      { texto: 'Para outra manga (pasto)', op: 'troca-manga' },
      { texto: 'Para outro lote', op: 'troca-lote' },
      { texto: 'Para outra fazenda minha', op: 'gado-outra-fazenda' },
    ],
  },
  {
    se: ['VACINA', 'VERMIFUGO', 'REMEDIO'], nao: ['COMPRAR', 'APLICAR', 'VACINAR', 'VERMIFUGAR', 'DOENCA', 'GADO', 'SALDO', 'MUDAR', 'MANDAR', 'CHEGAR', 'CONTAR', 'VENDER', 'PAGAR', 'CADASTRAR', 'NOVO'], pergunta: 'Você comprou ou aplicou?',
    opcoes: [
      { texto: 'Comprei', op: 'comprar-produto' },
      { texto: 'Apliquei vacina', op: 'vacinar' },
      { texto: 'Apliquei vermífugo', op: 'vermifugar' },
      { texto: 'Tratei animal doente', op: 'tratar' },
    ],
  },
  {
    se: ['ADUBO', 'DEFENSIVO'], nao: ['COMPRAR', 'APLICAR', 'ADUBAR', 'PULVERIZAR', 'CAPINAR', 'LAVOURA', 'SALDO', 'MUDAR', 'MANDAR', 'CHEGAR', 'CONTAR', 'VENDER', 'SOBRAR', 'PAGAR', 'FRETE', 'CADASTRAR', 'NOVO', 'LAUDO', 'CAFE', 'BARTER'], pergunta: 'Você comprou ou usou na lavoura?',
    opcoes: [
      { texto: 'Comprei', op: 'comprar-produto' },
      { texto: 'Usei na adubação', op: 'adubar' },
      { texto: 'Usei na pulverização', op: 'pulverizar' },
      { texto: 'Sobrou e voltou para o estoque', op: 'retorno' },
    ],
  },
  {
    se: ['CAFE'], nao: ['VENDER', 'COLHER', 'ADUBAR', 'PULVERIZAR', 'CAPINAR', 'PODAR', 'IRRIGAR', 'PLANTAR', 'COMPRAR', 'ADUBO', 'DEFENSIVO', 'PAGAR', 'SECAR', 'PILAR', 'ARMAZEM', 'COTACAO', 'CONTRATO', 'FUTURA', 'BARTER', 'SAFRA', 'LAUDO', 'PRAGA', 'DOENCA', 'CLASSIFICAR', 'QUEBRA', 'ESTOQUE', 'RESULTADO', 'MANDAR', 'CHEGAR', 'CADASTRAR', 'FOTO', 'SERVICO', 'SALDO', 'MUDAR', 'APLICAR', 'CONSERTAR'], pergunta: 'O que foi feito com o café?',
    opcoes: [
      { texto: 'Colhi', op: 'colheita' },
      { texto: 'Sequei', op: 'secagem' },
      { texto: 'Pilei', op: 'pilagem' },
      { texto: 'Guardei no armazém', op: 'armazem-entrada' },
      { texto: 'Vendi', op: 'vender-cafe' },
      { texto: 'Fiz um serviço na lavoura', op: 'outra-atividade' },
    ],
  },
  {
    se: ['VEICULO'], nao: ['COMPRAR', 'ABASTECER', 'DIESEL', 'CONSERTAR', 'USAR', 'SAIR', 'CHEGAR', 'PARTICULAR', 'EMPRESTAR', 'MUDAR', 'VENDER', 'TERCEIRO', 'HORA', 'PAGAR', 'FRETE', 'PECA', 'CADASTRAR', 'LAVOURA', 'DESPESA', 'FINANCIAMENTO', 'EMPRESTIMO', 'NOVO', 'SALDO', 'PLANO', 'KM', 'HORIMETRO', 'GASTO', 'CONSUMO', 'VENCIDO', 'FROTA'], pergunta: 'O que você quer lançar do veículo ou da máquina?',
    opcoes: [
      { texto: 'Abastecimento', op: 'abastecer-posto' },
      { texto: 'Conserto ou manutenção', op: 'manutencao' },
      { texto: 'Saída ou retorno', op: 'uso-veiculo' },
      { texto: 'Compra', op: 'comprar-bem' },
    ],
  },
];
