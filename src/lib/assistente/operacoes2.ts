// V303 – etapa 2 do "O que você quer lançar?": cadastros, café, relatórios, agenda, acessos e o resto das funções.
// Os nomes entre aspas “ ” são os que estão escritos nas telas: mudou na tela, mude aqui.
import type { OperacaoGuia, Onde } from './operacoes';

const FAZ: Onde[] = ['fazenda'];
const TODAS: Onde[] = ['fazenda', 'adm', 'particular'];
/** cadastros e relatórios de todo o Grupo: não precisa escolher a fazenda */
const GRUPO = { onde: TODAS, semFazenda: true } as const;
/** relatórios e consultas em que a fazenda se escolhe na própria tela */
const NA_TELA = { ...GRUPO, escolheNaTela: true } as const;

export const OPERACOES_2: OperacaoGuia[] = [
  // ---------- cadastros ----------
  {
    id: 'cadastrar-pessoa', titulo: 'Cadastrar cliente, fornecedor, funcionário ou parceiro', resultado: 'Fica em Empresas e Pessoas, para usar em todas as fazendas.',
    aba: 'mais', chave: 'pessoas', rota: 'PessoaForm', params: {}, ...GRUPO,
    regras: ['CADASTRAR CLIENTE', 'CADASTRAR SALARIO', 'NOVO SALARIO', 'CADASTRAR PARCERIA', 'CADASTRAR PESSOA', 'NOVO PESSOA', 'NOVO CLIENTE', 'PESSOA~', 'CLIENTE~', 'CADASTRAR CARTAO', 'CADASTRAR POSTO', 'CADASTRAR~'], nao: ['VENDER', 'COMPRAR', 'PAGAR'],
    passos: ['Digite o nome e marque o tipo (pode marcar mais de um).', 'Informe o CPF ou CNPJ, a cidade e a UF.', 'Se é cartão de crédito, marque “É cartão de crédito” e informe os dias que fecha e vence.', 'Toque em “Cadastrar”.'],
    cuidado: 'Antes, veja em “Consultar” se a pessoa já não está cadastrada.',
  },
  {
    id: 'cadastrar-insumo', titulo: 'Cadastrar um produto (insumo)', resultado: 'Fica na lista de produtos, para usar nas compras e no estoque de todas as fazendas.',
    aba: 'mais', chave: 'cadastro_insumos', rota: 'InsumoForm', params: {}, ...GRUPO,
    regras: ['CADASTRAR PRODUTO', 'NOVO PRODUTO', 'CADASTRAR DIESEL'], nao: ['REMEDIO', 'VACINA', 'VERMIFUGO', 'GADO'],
    passos: ['Digite o nome e escolha a “Categoria”.', 'Informe as unidades de compra e de consumo.', 'Complete os dados técnicos que tiver e toque no botão de confirmar.'],
    cuidado: 'Produto novo também pode ser cadastrado na própria compra.',
  },
  {
    id: 'cadastrar-remedio', titulo: 'Cadastrar remédio ou vacina', resultado: 'Com a dose recomendada, o sistema calcula a dose na aplicação.',
    aba: 'pecuario', chave: 'medicamentos', rota: 'InsumoForm', params: { grupo: 'veterinario' }, ...GRUPO,
    regras: ['CADASTRAR REMEDIO', 'CADASTRAR VACINA', 'CADASTRAR VERMIFUGO', 'NOVO REMEDIO'],
    passos: ['Digite o nome e escolha a categoria.', 'Em “Uso veterinário”, informe a dose recomendada, a via e a carência.', 'Toque no botão de confirmar.'],
    cuidado: 'Sem a dose recomendada, o produto não pode ser aplicado.',
  },
  {
    id: 'cadastrar-bem', titulo: 'Cadastrar máquina, veículo ou outro bem que já é seu', resultado: 'Entra no Imobilizado, com depreciação; pode ser controlado também na Frota.',
    aba: 'mais', chave: 'imobilizado', rota: 'ImobilizadoForm', params: {}, onde: ['fazenda', 'adm'],
    regras: ['CADASTRAR VEICULO', 'CADASTRAR BEM', 'CADASTRAR IMOBILIZADO', 'NOVO VEICULO', 'SALDO IMOBILIZADO'],
    passos: ['Escolha “Pronto, já em uso” ou em formação.', 'Se veio de uma compra lançada, digite o nº dela e toque em “Puxar”.', 'Informe o nome, a categoria, o valor e a vida útil.', 'Se é veículo ou máquina, responda “Controlar na Frota?”.', 'Toque em “Cadastrar bem”.'],
  },
  {
    id: 'ficha-veiculo', titulo: 'Ficha do veículo e plano de manutenção', resultado: 'O sistema avisa a troca de óleo e as revisões pelos km, pelas horas ou pelo tempo.',
    aba: 'frota', chave: 'veiculos', rota: 'VeiculoForm', params: {}, onde: ['fazenda', 'particular'],
    regras: ['PLANO VEICULO', 'PLANO CONSERTAR', 'PLANO CONSERTAR VEICULO'],
    passos: ['Abra o veículo. Se ele ainda não existe, toque em “Cadastrar no Imobilizado”.', 'Em “Plano de manutenção”, informe cada item e de quanto em quanto se faz.', 'Informe a última vez que foi feito e toque em “Salvar alterações”.'],
  },
  {
    id: 'cadastrar-manga', titulo: 'Cadastrar manga (pasto)', resultado: 'A manga fica pronta para receber lotes, com a capacidade estimada.',
    aba: 'pecuario', chave: 'mangas', rota: 'AreaForm', params: { tipo: 'manga' }, onde: FAZ,
    regras: ['CADASTRAR MANGA', 'NOVO MANGA', 'MANGA~'], nao: ['MUDAR', 'MANDAR'],
    passos: ['Digite o nome e a “Área (ha)”.', 'Escolha o “Capim para a estimativa” e a “Fertilidade do solo”.', 'Informe bebedouros, cochos e cercas, se quiser, e toque em “Cadastrar”.'],
  },
  {
    id: 'ver-pastos', titulo: 'Ver os pastos: ocupados, em descanso e vedados', resultado: 'Mostra o mapa e há quantos dias cada manga está ocupada.',
    aba: 'pecuario', chave: 'visao_pasto', rota: 'VisaoPasto', onde: FAZ,
    regras: ['SALDO MANGA', 'MAPA MANGA', 'DESCANSO MANGA', 'DESCANSO'],
    passos: ['Escolha “Mapa” ou “Painel de ocupação”.', 'Toque no pasto para ver o lote, os dias e a lotação.', 'Ali mesmo dá para mudar o lote de pasto ou vedar a manga.'],
  },
  {
    id: 'capins', titulo: 'Tabela dos capins', resultado: 'É a base da estimativa de capacidade das mangas.',
    aba: 'pecuario', chave: 'capins', rota: 'Capins', onde: FAZ, semFazenda: true,
    regras: ['CAPIM', 'CADASTRAR CAPIM'], nao: ['CAPINAR'],
    passos: ['Escolha o capim ou toque em “+ Novo capim”.', 'Confira a produção, o ganho de peso, o descanso e as alturas.', 'Toque em “Gravar capim”.'],
  },
  {
    id: 'racas', titulo: 'Cadastrar raça', resultado: 'A raça aparece na lista em todas as telas.',
    aba: 'pecuario', chave: 'racas', rota: 'RacaForm', params: {}, onde: FAZ, semFazenda: true,
    regras: ['RACA', 'CADASTRAR RACA'], passos: ['Digite o “Nome da raça”.', 'Toque em “Cadastrar”.'],
  },
  {
    id: 'ferros', titulo: 'Cadastrar ferro (marca)', resultado: 'O ferro aparece na lista em todas as telas.',
    aba: 'pecuario', chave: 'ferros', rota: 'FerroForm', params: {}, onde: FAZ, semFazenda: true,
    regras: ['FERRO', 'CADASTRAR FERRO'], passos: ['Digite a “Descrição do ferro”.', 'Marque se é “Ferro próprio”; se não for, diga de quem é.', 'Toque em “Cadastrar”.'],
  },
  {
    id: 'cadastrar-banco', titulo: 'Cadastrar conta de banco, caixa ou aplicação', resultado: 'A conta aparece nos pagamentos e recebimentos.',
    aba: 'financeiro', chave: 'contas', rota: 'ContaBancariaForm', params: {}, ...GRUPO,
    regras: ['CADASTRAR BANCO', 'CADASTRAR CONTA BANCO', 'NOVO CONTA BANCO', 'NOVO BANCO', 'CADASTRAR CAIXA', 'APLICACAO BANCO'],
    passos: ['Escolha “Conta bancária”, “Caixa (dinheiro)” ou “Aplicação (liquidez imediata)”.', 'Informe o nome, o banco, a agência e a conta.', 'Informe o saldo inicial e a data dele e toque em “Cadastrar”.'],
  },
  {
    id: 'cadastrar-fazenda', titulo: 'Cadastrar ou acertar os dados da fazenda', resultado: 'Os dados fiscais daqui saem na nota fiscal e na GTA.',
    aba: 'mais', chave: 'fazendas', rota: 'FazendaForm', params: {}, ...GRUPO,
    regras: ['CADASTRAR DAFAZENDA', 'NOVO DAFAZENDA', 'INSCRICAO', 'CADASTRAR INSCRICAO', 'SOCIO', 'CADASTRAR SOCIO'],
    passos: ['Para acertar uma fazenda, vá em “Consultar” e toque nela. Para uma nova, escolha “Fazenda” ou “Particular dos sócios”.', 'Confira os “Dados fiscais (faturamento)”: nome, CPF ou CNPJ e inscrição.', 'Confira o CEP, a cidade e a UF e grave.'],
  },
  // ---------- gado ----------
  {
    id: 'confinamento', titulo: 'Confinamento: mover animais, hospital e alta', resultado: 'Cada animal muda de lote com a data, e o custo acompanha.',
    aba: 'pecuario', chave: 'confinamento', rota: 'Confinamento', onde: FAZ,
    regras: ['CONFINAMENTO', 'HOSPITAL', 'CONFINAMENTO GADO', 'HOSPITAL GADO', 'MUDAR GADO HOSPITAL', 'MANDAR GADO HOSPITAL', 'MUDAR GADO CONFINAMENTO', 'READAPTAR'],
    passos: ['Toque em “Mover animais” e marque os brincos.', 'Em “Para”, escolha “Outro lote”, “Readaptação” ou “Hospital”.', 'Confira a data e confirme. Para tirar do hospital, toque em “Dar alta”.'],
  },
  {
    id: 'formar-lotes', titulo: 'Formar lotes parelhos', resultado: 'O sistema sugere os lotes; nada muda antes de confirmar.',
    aba: 'pecuario', chave: 'confinamento', rota: 'Apartacao', onde: FAZ,
    regras: ['APARTAR', 'APARTAR LOTE', 'APARTAR GADO', 'APARTAR GADO LOTE'],
    passos: ['Marque de quais lotes usar os animais e “Como formar”.', 'Diga o que pode ficar junto: sexo, idade, peso, escore e raça.', 'Toque no botão de sugerir e confira os animais.', 'Informe o curral e toque em “Guardar em formação” ou “Efetivar agora”.'],
  },
  {
    id: 'estoque-gado', titulo: 'Estoque de gado para o IDAF (com e sem GTA)', resultado: 'Compara o gado que existe com o que está coberto por GTA.',
    aba: 'pecuario', chave: 'estoque_fiscal', rota: 'EstoqueFiscal', onde: FAZ,
    regras: ['ESTOQUE GADO', 'SALDO GADO', 'SALDO ESTOQUE GADO', 'IDAF', 'IDAF GADO', 'NASCER IDAF', 'MORRER IDAF'],
    passos: ['Em “Consultar”, veja o total, o que tem GTA e a diferença, por sexo e idade.', 'Para lançar, escolha “De quem é o gado” e “O que está lançando” (saldo inicial, nascimento, morte...).', 'Informe as quantidades por idade e grave.'],
  },
  {
    id: 'dieta', titulo: 'Montar a dieta do lote', resultado: 'O trato passa a sair sozinho todo dia e baixa o estoque.',
    aba: 'pecuario', chave: 'dietas', rota: 'DietaForm', params: {}, onde: FAZ,
    regras: ['DIETA', 'DIETA GADO', 'DIETA LOTE', 'DIETA GADO LOTE', 'DIETA RACAO'],
    passos: ['Escolha o lote e confira o peso médio.', 'Em “Como formular”, escolha “Pelo animal (exigências)” ou “Pelos % que eu quero”.', 'Escolha os insumos e confira o resultado por cabeça.', 'Informe os “Tratos por dia” e toque em “Gravar dieta”.'],
  },
  {
    id: 'alimento', titulo: 'Cadastrar alimento, ração pronta ou mistura', resultado: 'A composição é usada para calcular a dieta.',
    aba: 'pecuario', chave: 'alimentos', rota: 'AlimentoForm', params: {}, onde: FAZ, semFazenda: true,
    regras: ['CADASTRAR RACAO', 'MISTURA', 'MISTURA RACAO', 'ALIMENTO', 'CADASTRAR ALIMENTO', 'ROTULO RACAO'],
    passos: ['Digite o nome e o tipo.', 'Em “Como informar a composição”, escolha os valores, “Rótulo da ração pronta” ou “Mistura feita na fazenda”.', 'Ligue ao “Produto do estoque”, para dar baixa sozinho.', 'Toque em “Cadastrar alimento”.'],
  },
  {
    id: 'iatf', titulo: 'Protocolo de IATF', resultado: 'Cria a agenda do curral, com o dia de cada manejo.',
    aba: 'pecuario', chave: 'reproducao', rota: 'ReproducaoForm', params: { tipo: 'iatf' }, onde: FAZ,
    regras: ['IATF', 'IATF GADO', 'IATF LOTE', 'IATF GADO LOTE'],
    passos: ['Informe o “Início (D0)” e o “Modelo de protocolo”.', 'Escolha o lote de fêmeas ou inclua uma a uma.', 'Toque em “Abrir protocolo”.', 'No dia, digite o nº em “Continuar o protocolo nº” e registre a inseminação e o DG.'],
  },
  {
    id: 'parto', titulo: 'Parto ou aborto de fêmea acompanhada', resultado: 'Fica na ficha da fêmea, com a cria.',
    aba: 'pecuario', chave: 'reproducao', rota: 'ReproducaoForm', params: { tipo: 'parto' }, onde: FAZ,
    regras: ['ABORTO', 'ABORTO GADO', 'FICHA NASCER'],
    passos: ['Informe a data e a “Fêmea”.', 'Escolha o tipo (parto ou aborto) e as crias.', 'Toque em “Gravar lançamento”.'],
  },
  {
    id: 'coleta-oocitos', titulo: 'Coleta de oócitos', resultado: 'Fica na ficha da doadora; os embriões viáveis vão para o estoque.',
    aba: 'pecuario', chave: 'reproducao', rota: 'ReproducaoForm', params: { tipo: 'coleta' }, onde: FAZ,
    regras: ['OOCITO', 'OOCITO GADO'],
    passos: ['Informe a data e a “Doadora”.', 'Informe o touro ou o sêmen, os oócitos e os “Embriões viáveis”.', 'Toque em “Gravar lançamento” e depois ponha os embriões no estoque.'],
  },
  {
    id: 'embrioes', titulo: 'Estoque de embriões', resultado: 'Guarda os embriões com o pai, a mãe e onde estão. A TE dá baixa sozinha.',
    aba: 'pecuario', chave: 'embrioes', rota: 'EmbrioesForm', onde: FAZ,
    regras: ['COMPRAR EMBRIAO', 'CHEGAR EMBRIAO', 'EMBRIAO ESTOQUE', 'EMBRIAO SALDO', 'CADASTRAR EMBRIAO', 'EMBRIAO~'],
    passos: ['Escolha “Entrada no estoque” ou “Baixa (descarte ou venda)”.', 'Diga a origem: coleta da fazenda, compra ou outro.', 'Informe a mãe, o pai e “Onde está (botijão / caneca)”.', 'Toque em “Pôr no estoque”.'],
  },
  {
    id: 'acasalamento', titulo: 'Escolher o touro para a matriz (acasalamento)', resultado: 'Mostra os melhores pares pelas DEPs e avisa parentesco. O plano aparece na hora de inseminar.',
    aba: 'pecuario', chave: 'acasalamento', rota: 'AcasalamentoForm', onde: FAZ,
    regras: ['ACASALAR', 'ACASALAR GADO', 'DEP', 'DEP GADO'],
    passos: ['Em “Partir de”, escolha “Matriz”, “Touro do rebanho” ou “Sêmen do estoque”.', 'Escolha o programa das DEPs e o que quer melhorar.', 'Veja a lista dos melhores e guarde o plano.'],
  },
  // ---------- lavoura e café ----------
  {
    id: 'safra', titulo: 'Abrir ou encerrar a safra', resultado: 'Junta a previsão, a colheita e o resultado de cada safra.',
    aba: 'agricola', chave: 'safras', rota: 'SafraForm', params: {}, onde: FAZ,
    regras: ['SAFRA', 'NOVO SAFRA', 'CADASTRAR SAFRA', 'ACERTO SAFRA', 'SAFRA CAFE'],
    passos: ['Digite o nome, a cultura, o início e o fim previsto.', 'Informe a previsão de sacas por hectare de cada talhão.', 'Toque em “Abrir safra”. Para encerrar, abra a safra e toque em “Encerrar safra”.'],
  },
  {
    id: 'talhao', titulo: 'Cadastrar talhão', resultado: 'O talhão ganha o seu centro de custo e recebe os gastos e a produção.',
    aba: 'agricola', chave: 'talhoes', rota: 'TalhaoForm', params: {}, onde: FAZ,
    regras: ['CADASTRAR LAVOURA', 'NOVO LAVOURA', 'CADASTRAR LAVOURA CAFE', 'MAPA LAVOURA', 'SATELITE', 'SATELITE LAVOURA'],
    passos: ['Digite o nome e a área.', 'Informe a cultura, a variedade, o plantio e o “Total de plantas efetivamente plantadas (no talhão)”.', 'Desenhe o contorno no mapa, para usar o satélite.', 'Toque em “Cadastrar talhão”.'],
    cuidado: 'Lavoura ainda em formação entra pelo Imobilizado, e o talhão é criado quando ela ficar pronta.',
  },
  {
    id: 'laudo', titulo: 'Análise de solo, folha, adubo ou calcário', resultado: 'Mostra o que está fora do padrão e sugere a correção.',
    aba: 'agricola', chave: 'analises', rota: 'LaudoForm', onde: FAZ,
    regras: ['LAUDO', 'LAUDO LAVOURA', 'LAUDO ADUBO', 'LAUDO CAFE'],
    passos: ['Escolha o “Tipo de laudo” e mande a foto ou o PDF.', 'Confira os números lidos e o talhão de cada amostra.', 'Grave e veja o diagnóstico.'],
    cuidado: 'A correção é sugestão: confirme com o agrônomo.',
  },
  {
    id: 'praga', titulo: 'Praga ou doença na lavoura, por foto', resultado: 'A IA aponta o problema provável e fica no histórico do talhão.',
    aba: 'agricola', chave: 'pragas', rota: 'MonitoramentoForm', onde: FAZ,
    regras: ['PRAGA', 'PRAGA LAVOURA', 'PRAGA CAFE', 'DOENCA LAVOURA', 'DOENCA CAFE', 'FOTO LAVOURA', 'PRAGA FOTO'], nao: ['APLICAR', 'PULVERIZAR', 'COMPRAR'],
    passos: ['Escolha o talhão e tire a foto da planta.', 'Escreva o que percebeu e toque em “Analisar com a IA”.', 'Confira, complete a severidade e toque em “Gravar ocorrência”.'],
  },
  {
    id: 'chuva', titulo: 'Lançar chuva', resultado: 'Entra no balanço de água dos talhões.',
    aba: 'agricola', chave: 'clima', rota: 'ClimaForm', params: { aba: 'chuva' }, onde: FAZ,
    regras: ['CHUVA'], nao: ['CLIMA'],
    passos: ['Informe o “Dia da chuva” e a “Chuva (mm)”.', 'Escolha o pluviômetro e toque em “Lançar chuva”.'],
  },
  {
    id: 'previsao', titulo: 'Previsão do tempo e hora de pulverizar', resultado: 'Mostra os próximos 7 dias e as melhores horas para pulverizar. Não lança nada.',
    aba: 'agricola', chave: 'clima', rota: 'ClimaForm', params: { aba: 'previsao' }, onde: FAZ,
    regras: ['CLIMA', 'CLIMA CHUVA', 'CLIMA PULVERIZAR'],
    passos: ['Veja os “Próximos 7 dias”.', 'Em “Pulverização”, veja as horas boas.'],
  },
  {
    id: 'secagem', titulo: 'Secagem do café', resultado: 'O café sai da colheita e fica seco, aguardando a pilagem.',
    aba: 'agricola', chave: 'pos_colheita', rota: 'PosColheitaForm', params: { aba: 'secagem' }, onde: FAZ,
    regras: ['SECAR', 'SECAR CAFE', 'PAGAR SECAR', 'PAGAR SECAR CAFE'],
    passos: ['Informe a entrada no secador e onde secou.', 'Marque as “Colheitas que entraram”.', 'Quando sair, marque “Já saiu do secador” e informe as sacas secas.', 'Se é de terceiro, informe a cobrança. Toque no botão de lançar.'],
  },
  {
    id: 'pilagem', titulo: 'Pilagem do café', resultado: 'O café seco vira café beneficiado, pronto para o armazém.',
    aba: 'agricola', chave: 'pos_colheita', rota: 'PosColheitaForm', params: { aba: 'pilagem' }, onde: FAZ,
    regras: ['PILAR', 'PILAR CAFE', 'PAGAR PILAR', 'PAGAR PILAR CAFE'],
    passos: ['Informe a data e “Onde pilou”.', 'Marque o café seco que foi pilado.', 'Informe as “Sacas beneficiadas (60 kg)”.', 'Se é de terceiro, informe a cobrança. Toque em “Lançar pilagem”.'],
  },
  {
    id: 'armazem-entrada', titulo: 'Guardar café no armazém', resultado: 'O café entra no estoque, com a classificação.',
    aba: 'agricola', chave: 'armazem_cafe', rota: 'ArmazemForm', params: { aba: 'entrada' }, onde: FAZ,
    regras: ['ARMAZEM', 'ARMAZEM CAFE', 'CHEGAR CAFE', 'CLASSIFICAR CAFE', 'CLASSIFICAR'], nao: ['MUDAR', 'SALDO'],
    passos: ['Informe a data e de onde veio o café.', 'Escolha “Na fazenda” ou “Em terceiros”.', 'Informe as “Sacas de 60 kg” e a classificação do laudo.', 'Toque em “Lançar entrada no armazém”.'],
  },
  {
    id: 'armazem-mover', titulo: 'Transferir café, quebra ou taxa de armazenagem', resultado: 'Acerta o estoque de café guardado.',
    aba: 'agricola', chave: 'armazem_cafe', rota: 'ArmazemForm', params: { aba: 'movimentar' }, onde: FAZ,
    regras: ['MUDAR CAFE', 'MANDAR CAFE', 'MUDAR CAFE ARMAZEM', 'MANDAR CAFE ARMAZEM', 'QUEBRA CAFE'],
    passos: ['Escolha o “Café guardado” e “O que fazer”.', 'Informe a data e as sacas.', 'Toque em “Lançar movimentação”.'],
  },
  {
    id: 'armazem-saldo', titulo: 'Ver o café em estoque', resultado: 'Mostra as sacas por armazém e por tipo. Não lança nada.',
    aba: 'agricola', chave: 'armazem_cafe', rota: 'ArmazemForm', params: { aba: 'consultar' }, onde: FAZ,
    regras: ['SALDO CAFE', 'ESTOQUE CAFE', 'SALDO CAFE ARMAZEM', 'SALDO ESTOQUE CAFE'],
    passos: ['Veja “Estoque por armazém” ou “Estoque por tipo de café”.', 'Toque no lote para ver a origem e a classificação.'],
  },
  {
    id: 'contrato-cafe', titulo: 'Contrato de café: venda futura ou troca por insumos', resultado: 'A receita só entra quando o café for entregue.',
    aba: 'agricola', chave: 'armazem_cafe', rota: 'ArmazemForm', params: { aba: 'contratos' }, onde: FAZ,
    regras: ['CONTRATO CAFE', 'VENDER CAFE FUTURA', 'FUTURA', 'MUDAR CAFE PRODUTO', 'BARTER'],
    passos: ['Toque em “+ Novo contrato” e escolha o tipo.', 'Informe o cliente, a data da entrega, as sacas e o preço (fixo ou “A fixar na entrega”).', 'Toque em “Gravar contrato”.', 'Na entrega, lance a Venda de café e escolha o contrato.'],
  },
  {
    id: 'cotacao-cafe', titulo: 'Cotação do café', resultado: 'Mostra o preço do dia e quanto vale o café em estoque.',
    aba: 'agricola', chave: 'armazem_cafe', rota: 'ArmazemForm', params: { aba: 'cotacao' }, onde: FAZ,
    regras: ['COTACAO', 'COTACAO CAFE'], nao: ['VENDER'],
    passos: ['Toque em “Atualizar agora” para buscar o conilon do dia.', 'Para usar o preço da sua praça, toque em “+ Informar a cotação do dia”.'],
  },
  // ---------- frota ----------
  {
    id: 'frota-situacao', titulo: 'Situação da frota: o que está vencido', resultado: 'Mostra as manutenções vencidas e perto de vencer. Não lança nada.',
    aba: 'frota', chave: 'frota_painel', rota: 'FrotaPainel', onde: ['fazenda', 'particular'],
    regras: ['SALDO VEICULO', 'SALDO CONSERTAR', 'SALDO CONSERTAR VEICULO', 'FROTA', 'VENCIDO VEICULO', 'VENCIDO CONSERTAR'],
    passos: ['Em “Avisos”, veja o que venceu (vermelho) e o que está perto (amarelo).', 'Toque no veículo para abrir a ficha.'],
  },
  {
    id: 'atualizar-km', titulo: 'Atualizar os km ou as horas', resultado: 'Mantém em dia os avisos de manutenção.',
    aba: 'frota', chave: 'leituras', rota: 'LeituraForm', onde: ['fazenda', 'particular'],
    regras: ['KM', 'KM VEICULO', 'HORIMETRO', 'HORIMETRO VEICULO'], nao: ['USAR', 'SAIR', 'ABASTECER'],
    passos: ['Escolha o veículo.', 'Digite o hodômetro ou o horímetro e a data.', 'Toque em “Gravar leitura”.'],
  },
  {
    id: 'gastos-frota', titulo: 'Quanto cada veículo gasta', resultado: 'Mostra combustível, manutenção e custo por km ou por hora.',
    aba: 'frota', chave: 'frota_gastos', rota: 'FrotaRelatorio', onde: ['fazenda', 'particular'],
    regras: ['GASTO VEICULO', 'SALDO GASTO VEICULO', 'GASTO DIESEL VEICULO', 'CONSUMO VEICULO', 'CONSUMO DIESEL', 'CONSUMO'], nao: ['PAGAR', 'COMPRAR'],
    passos: ['Escolha o “Período”.', 'Veja o total por uso e por veículo.'],
  },
  // ---------- financeiro: consultas e relatórios ----------
  {
    id: 'consultar-pagar', titulo: 'Consultar contas a pagar', resultado: 'Só mostra: vencidas, a vencer e pagas.',
    aba: 'financeiro', chave: 'pagar', rota: 'TituloForm', params: { tipo: 'pagar', aba: 'consultar' }, ...NA_TELA,
    regras: ['SALDO CONTA', 'VENCIDO CONTA', 'VENCIDO'], nao: ['BANCO', 'RECEBER'],
    passos: ['Digite o nome do fornecedor ou escolha o período.', 'No alto aparecem os totais vencidos e a vencer.', 'Toque no título para ver a origem e os pagamentos.'],
  },
  {
    id: 'consultar-receber', titulo: 'Consultar contas a receber', resultado: 'Só mostra: vencidas, a vencer e recebidas.',
    aba: 'financeiro', chave: 'receber', rota: 'TituloForm', params: { tipo: 'receber', aba: 'consultar' }, ...NA_TELA,
    regras: ['SALDO RECEBER', 'SALDO RECEBER CONTA', 'VENCIDO RECEBER'],
    passos: ['Digite o nome do cliente ou escolha o período.', 'No alto aparecem os totais vencidos e a vencer.', 'Toque no título para ver a origem e os recebimentos.'],
  },
  {
    id: 'ver-caixa', titulo: 'Saldo e movimento do caixa e dos bancos', resultado: 'Mostra o que entrou, o que saiu e o saldo previsto. Não lança nada.',
    aba: 'financeiro', chave: 'rel_caixa', rota: 'RelatorioCaixa', ...NA_TELA,
    regras: ['SALDO BANCO', 'SALDO CAIXA', 'CAIXA', 'EXTRATO CAIXA', 'FLUXO', 'FLUXO CAIXA', 'SALDO CONTA BANCO'], nao: ['CADASTRAR'],
    passos: ['Em “Extrato”, escolha a conta e o período.', 'Em “Fluxo previsto”, veja o que há a pagar e a receber, mês a mês.'],
  },
  {
    id: 'resultado', titulo: 'Resultado: lucro ou prejuízo do período', resultado: 'Mostra as receitas, os custos e o resultado, por fazenda ou de todas.',
    aba: 'financeiro', chave: 'rel_resultado', rota: 'RelatorioResultado', ...NA_TELA,
    regras: ['RESULTADO', 'RESULTADO GADO', 'RESULTADO CAFE', 'SALDO RESULTADO', 'RELATORIO'],
    passos: ['Em “De quem”, escolha a fazenda ou todas.', 'Escolha o “Período”.', 'Toque numa linha para abrir os lançamentos.'],
  },
  {
    id: 'balancete', titulo: 'Balancete', resultado: 'Mostra o saldo de cada conta do plano.',
    aba: 'financeiro', chave: 'balancete', rota: 'Balancete', ...NA_TELA,
    regras: ['BALANCETE'],
    passos: ['Escolha “De quem” e o período.', 'Escolha “Sintético (grau 3)” ou “Analítico (grau 4)”.', 'Toque numa conta para ver os lançamentos.'],
  },
  {
    id: 'fechamento', titulo: 'Fechamento do mês', resultado: 'Mostra a depreciação lançada sozinha e o que precisa de acerto.',
    aba: 'financeiro', chave: 'fechamento', rota: 'FechamentoMes', ...NA_TELA,
    regras: ['ACERTO MES', 'DEPRECIACAO'],
    passos: ['Escolha “De quem” e o mês.', 'Veja a lista “Precisa de alguém” e acerte cada item.'],
  },
  {
    id: 'encerrar-ano', titulo: 'Encerrar ou reabrir o período de apuração', resultado: 'Trava os lançamentos do período encerrado. Só o Produtor Master encerra e reabre.',
    aba: 'financeiro', chave: 'periodos', rota: 'PeriodosApuracao', ...GRUPO,
    regras: ['ACERTO PERIODO', 'PERIODO', 'ACERTO ANO'],
    passos: ['Confira a data do “Encerramento do período”.', 'Confira o resultado e toque em “Encerrar este período”.'],
    cuidado: 'Depois de encerrado, nada muda nesse período sem reabrir.',
  },
  {
    id: 'exportar', titulo: 'Mandar os dados para a contabilidade', resultado: 'Gera um arquivo que abre no Excel.',
    aba: 'financeiro', chave: 'exportar', rota: 'ExportarContabilidade', ...NA_TELA,
    regras: ['EXPORTAR', 'EXPORTAR CONTABILIDADE', 'MANDAR CONTABILIDADE'],
    passos: ['Escolha “De quem” e o período.', 'Toque em “Gerar o arquivo”.', 'Baixe ou toque em “Enviar o link (WhatsApp, e-mail…)”.'],
  },
  {
    id: 'plano-contas', titulo: 'Plano de contas', resultado: 'É só a referência dos relatórios: o sistema classifica sozinho.',
    aba: 'financeiro', chave: 'plano', rota: 'ContaForm', params: {}, ...GRUPO,
    regras: ['PLANO CONTA', 'PLANOCONTAS'],
    passos: ['Em “Consultar”, procure a conta pelo nome ou pelo código.', 'Para criar, escolha “Dentro da conta”, o nome e toque em “Cadastrar conta”.'],
  },
  {
    id: 'tipos', titulo: 'Tipos de despesa e receita', resultado: 'É a lista de “O que é” que aparece ao lançar.',
    aba: 'financeiro', chave: 'tipos', rota: 'TipoLancamentoForm', ...GRUPO,
    regras: ['TIPO DESPESA', 'TIPO RECEBER', 'CADASTRAR DESPESA', 'NOVO DESPESA'], nao: ['PAGAR'],
    passos: ['Escolha “Onde aparece”.', 'Digite o “Nome do tipo” e a conta do plano que ele usa.', 'Toque em “Cadastrar tipo”.'],
  },
  {
    id: 'centros', titulo: 'Centros de custo', resultado: 'Mostra os centros de cada fazenda e permite criar divisões.',
    aba: 'financeiro', chave: 'centros', rota: 'CentroForm', params: {}, onde: TODAS,
    regras: ['CENTRO', 'CADASTRAR CENTRO', 'NOVO CENTRO'],
    passos: ['Em “Consultar”, veja os centros da fazenda.', 'Para criar uma divisão, escolha o centro, o nome e a que ela se liga (talhão, manga ou lote).'],
  },
  {
    id: 'parametros', titulo: 'Parâmetros: rateio, vida útil e valores usuais', resultado: 'São os números que o sistema usa quando ninguém informa outro.',
    aba: 'financeiro', chave: 'parametros', rota: 'Parametros', ...NA_TELA,
    regras: ['RATEIO', 'PARAMETRO'],
    passos: ['Em “Rateio padrão”, escolha a unidade e os percentuais.', 'Confira a vida útil e os valores usuais da Pecuária.', 'Toque em “Gravar os parâmetros”.'],
  },
  // ---------- agenda, acessos e segurança ----------
  {
    id: 'agenda', titulo: 'Agenda e tarefas', resultado: 'A tarefa aparece na agenda de quem vai cumprir, com o prazo.',
    aba: 'mais', chave: 'agenda', rota: 'Agenda', ...GRUPO,
    regras: ['AGENDA', 'TAREFA', 'MANDAR TAREFA', 'NOVO TAREFA', 'AGENDA TAREFA'],
    passos: ['Para mandar, toque em “Enviar tarefa”.', 'Escreva “O que fazer”, o prazo e para quem.', 'Para ver as suas, abra a agenda. Cumpriu? Toque em “Feita”.'],
  },
  {
    id: 'app-campo', titulo: 'Abrir o App de Campo', resultado: 'Para lançar no curral ou no pasto, com ou sem sinal.',
    aba: 'mais', chave: 'app_campo', rota: 'ModoVaqueiro', onde: FAZ,
    regras: ['ABRIRCAMPO'], nao: ['CONFERIR'],
    passos: ['Antes de sair, abra com sinal e toque em “Atualizar agora”.', 'No campo, escolha o que vai lançar.', 'O que lançar fica guardado e vai sozinho quando houver sinal.'],
  },
  {
    id: 'usuarios', titulo: 'Liberar acesso para uma pessoa', resultado: 'Ela entra com o e-mail dela e vê só o que você marcar.',
    aba: 'mais', chave: 'usuarios', rota: 'UsuarioForm', params: {}, ...GRUPO,
    regras: ['ACESSO', 'CADASTRAR ACESSO', 'NOVO ACESSO', 'SENHAMASTER'],
    passos: ['Digite o nome e o e-mail e escolha o “Tipo de acesso”.', 'Marque as fazendas e as agendas que ela pode ver.', 'Em “Sistema e App de Campo”, marque cada operação.', 'Toque em “Liberar acesso”.'],
    cuidado: 'A Senha Master também fica nesta tela, e só o Produtor Master cadastra.',
  },
  {
    id: 'trocar-senha', titulo: 'Trocar a minha senha', resultado: 'Vale a partir da próxima entrada.',
    aba: 'mais', chave: 'agenda', rota: 'Principal', params: { screen: 'Mais' }, ...GRUPO,
    regras: ['SENHA'], nao: ['SENHAMASTER'],
    passos: ['Abre a aba Mais. Desça até “Trocar minha senha” e toque.', 'Digite a senha nova e toque em “Gravar senha”.'],
  },
  {
    id: 'auditoria', titulo: 'Ver quem lançou (Auditoria)', resultado: 'Mostra o que cada pessoa lançou no período.',
    aba: 'mais', chave: 'registro', rota: 'RegistroLancamentos', ...GRUPO,
    regras: ['AUDITORIA', 'QUEM LANCAR'],
    passos: ['Escolha o “Período” e “Quem”.', 'Toque em “Consultar”.'],
  },
  {
    id: 'copia', titulo: 'Cópia de segurança', resultado: 'Guarda todos os dados. Também é feita sozinha toda semana.',
    aba: 'mais', chave: 'copia', rota: 'CopiaSeguranca', ...GRUPO,
    regras: ['COPIA'], passos: ['Toque em “Fazer cópia agora”.', 'Quando terminar, toque em “Baixar” e guarde o arquivo fora do computador.'],
  },
  {
    id: 'config-nfe', titulo: 'Configurar a nota fiscal: certificado, série e número', resultado: 'Cada fazenda tem o seu certificado, a sua série e a sua numeração.',
    aba: 'mais', chave: 'nfe', rota: 'NotaFiscalConfig', ...NA_TELA,
    regras: ['CERTIFICADO', 'CERTIFICADO NOTA', 'SERIE', 'SERIE NOTA', 'CONFIGURAR NOTA'],
    passos: ['Escolha a fazenda e confira os dados fiscais.', 'Envie o certificado A1 e a senha dele.', 'Confira a série e o “Próximo número da nota” e toque em “Gravar numeração e ambiente”.'],
    cuidado: 'Em “Produção (vale de verdade)”, a nota emitida vale na Sefaz.',
  },
];
