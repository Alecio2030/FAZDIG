# Regras do projeto FAZDIG (para programadores e assistentes de IA)

Leia antes de mexer no código. Estas regras foram definidas pelo dono do sistema ao longo das versões V1 a V153.

## Técnica

- App **Expo SDK 57 / React Native / TypeScript**. A navegação é **React Navigation** (`src/navegacao`), **não** Expo Router.
- O Expo muda muito a cada versão: antes de usar uma API do Expo, consulte a documentação da versão do `expo` no `package.json` (https://docs.expo.dev/versions/v57.0.0/). Instale pacotes com `npx expo install <pacote>`.
- O app roda no Expo Go, no navegador (Netlify) e precisa continuar funcionando nos três: iPhone, Android e PC.
- Antes de entregar: `npx tsc --noEmit` sem erros.
- A versão aparece no fim da tela Mais: atualize `VERSAO_APP` em `src/config.ts` a cada entrega.
- Mudança no banco: um arquivo SQL por versão em `supabase/historico-sql/`, que **não apaga nem altera dados**, pode rodar mais de uma vez e termina com uma linha de conferência ("V153 ok | ...").
- Chaves secretas só nos Secrets do Supabase (ou no cofre/Vault do banco). Nunca no código.
- Publicação (V223): o Netlify publica direto deste repositório (netlify.toml: `npx expo export --platform web` → `dist`) e sobe as funções de `netlify/functions`.
- NF-e sem venda (V237): Mais › Notas fiscais › "Emitir NF-e sem venda" (tela `NotaFiscalAvulsa`; ações `regra_avulsa`, `previa_avulsa` e `emitir_avulsa` da função `nfe`). Transferência, remessa e retorno de apascentamento, leilão, devolução (finNFe 4 com a chave referenciada) e outras saídas; tributação das Operações fiscais, editável por item; pagamento tPag 90. Não mexe em estoque nem no Contas a receber.
- Notas recebidas (V223): função `dfe` do Supabase busca NF-e/CT-e na Receita (Ambiente Nacional). O CT-e sai pelo curl do banco (`dfe_soap`); a NF-e pela ponte Node no Netlify (`netlify/functions/sefaz.mjs`), porque o servidor nacional pede o certificado numa renegociação do TLS 1.2.

## Filosofia do sistema

- ERP super completo de pecuária e agricultura, **simples de operar**, visual leve, intuitivo e inteligente: o máximo de operação com o mínimo de intervenção do usuário.
- Usar ao máximo dados disponíveis em órgãos públicos ou privados, evitar criar custos (R$) para o produtor e usar as melhores tecnologias.
- Sistema **gerencial, não contábil**: gera os dados por fazenda; a contabilidade apanha os dados exportados.
- O plano de contas é só estrutura de referência: **nenhuma tela pede conta contábil**; o sistema classifica sozinho.
  Exceção pedida pelo dono (V226): **Mais › Despesas a classificar** (documento sem nota fiscal, por foto) mostra e deixa trocar a conta; o que a IA não souber vai para "Outros a Classificar" (4.NN.01.999 na fazenda, 4.50.10.999 no Administrativo; receitas no 3).

## Estrutura Grupo / fazendas

- O **Produtor (Grupo)** é o tronco; cada **fazenda** é uma filial.
- Compras, vendas, custos e despesas são das fazendas. Ativos e passivos (caixa, bancos, contas a receber/pagar, financiamentos, imobilizado) são do Grupo.
- O resultado é do Grupo, apurado pelos movimentos de cada fazenda. Despesas e receitas da sede entram como **Administrativo**.
- **Particular**: despesas dos sócios (centro de custo no Patrimônio Líquido), identificando o sócio; só Produtor, Administrador e Escritório veem.
- Transferência entre fazendas só move bens e valores.
- Cada fazenda tem dados fiscais próprios para o faturamento.
- Na entrada de saldos já existentes (implantação), a contrapartida vai para o Patrimônio Líquido.
- O rateio só pode ser efetivado uma vez nas contas de resultado.

## Acessos

- Tipos de acesso: Produtor (dono), Administrador e Usuário. O usuário tem um **nome de perfil livre** (`cargo`: Gerente, Capataz, Vaqueiro, Veterinário...).
- **V250 – acesso por operação**: em Mais › Usuários e acessos o Produtor marca as fazendas, as agendas e, em cada aba (Pecuária, Agrícola, Frota, Financeiro, Mais e **App de Campo**), cada operação como **Não abre / Consulta / Abre** (`acessos` jsonb, chaves `aba.funcao`, ex.: `pecuario.animais`). Consulta abre a tela só na aba Consultar (`soConsulta` nos params; `AbasCadastro` esconde o Cadastrar). Aba sem operação marcada some. Regras em `src/lib/acessos.ts` (`nivelOperacao`) e `src/componentes/AcessosOperacoes.tsx`.
- O `perfil` do banco virou tipo interno, escolhido pelo app pelo que foi marcado: só App de Campo → `vaqueiro` (entra direto no App de Campo); com operação de dinheiro (Financeiro, Compras, Vendas, Notas...) → `escritorio` (vê saldos, Administrativo e Particular); o resto → `gerente`. O RLS do banco continua por fazenda e pelo Financeiro; as demais operações são escondidas no app.
- **App de Campo** = antigo Modo Vaqueiro (`src/telas/vaqueiro/ModoVaqueiro.tsx`); também abre por Mais › App de Campo para quem tem o sistema e operações de campo.

## Padrão das telas

- Abas **Cadastrar | Consultar**: formulário primeiro; consulta por busca, sem listar tudo.
- Na Consulta não se inclui nem altera nada; mostra todos os dados do registro.
- Campos que usam cadastros aceitam **digitar** e mantêm a opção de **escolher** os já cadastrados (sugestões a partir de 2 letras).
- Valores em formato monetário brasileiro: 2 casas decimais e ponto a cada 3 casas (1.234,56).
- Entrada por **foto** de documento abre sempre uma **tela de conferência**; nunca lança direto.
- Voltar/sair em todas as telas; letras legíveis no PC.
- Contas a pagar/receber (V232): nas listas, o fornecedor (ou cliente) vem primeiro e a origem da dívida abaixo; as contas em aberto podem ser vistas por período, por fornecedor/cliente ou por tipo.
- Cadastros podem ser alterados e excluídos (a implantação tem testes e erros de lançamento).

## Regras de negócio principais

- **Animais**: registro = Série Alfabética do criador + RGN/RGD sequencial por série (sem zero à esquerda) + nome + sufixo/afixo (antes ou depois do nome). Série+RGN é o brinco para sempre. Animal não é cadastrado sem idade. Guardar todos os pesos; a consulta mostra o último.
- **Pesagem**: nº sequencial por fazenda, arroba bruta padrão 30 kg; só registra peso, não cria nem altera animais.
- **Preço do gado**: por arroba (principal), kg vivo ou cabeça; a arroba pode ter outros kg (ex.: 31,45) e opção de descontar a barriga.
- **Custo das compras**: frete, seguro, outras despesas e acréscimos rateados pelo valor do item; descontos abatem; ICMS/IPI/PIS/COFINS reduzem o custo quando dão crédito (cadastro diz quem tem direito). Frete à parte (CT-e) é rateado nas mercadorias transportadas.
- **Estoque**: unidade de compra com a quantidade da embalagem (ex.: saco de 50 kg) convertida para a unidade de consumo. A saída é **só pela Atividade**; a sobra volta pelo Retorno, pelo nº da atividade.
- **Atividades agrícolas**: plantas = as efetivamente plantadas (não as calculadas pelo espaçamento).
- **Café**: colheita (automotriz, lona ou por produção), secagem e pilagem próprias ou de terceiros (R$ por saco ou % das sacas), armazém, classificação, venda por saca de 60 kg, venda futura (adiantamento é adiantamento de cliente, receita na entrega) e troca por insumos.
- **Financiamentos**: SAC, SPC (parcelas iguais, com valor da parcela obrigatório) e outras; o 1º vencimento informado manda nas seguintes; juros e correção monetária da atualização são só informação (nada gravado nas parcelas).
- **Imobilizado**: código automático com a sigla da fazenda de entrada (ex.: TI 001), mantido na transferência; imobilizado em formação acumula custos até entrar em operação.
- **Frota › Uso de veículos e máquinas** (V229): uso próprio (só registra km/horas por centro; o custo do bem já está na fazenda), cedido a terceiro (com cobrança → Contas a receber; V230: a cobrança é ressarcimento, a crédito das contas de combustível e manutenção do bem, nunca receita), serviço de terceiro (despesa + Contas a pagar; diesel do tanque entregue a ele sai do estoque e abate o título) e particular (ressarcido → Contas a receber, também a crédito dessas despesas; não ressarcido → V231: empréstimo a amigo ou funcionário, só registro, sem lançamento). Ressarcimento de despesa nunca vai para receita (gera imposto). O título só nasce no retorno.
- **Frota › Uso particular** (V239): cada saída tem nº próprio (o mesmo no retorno), data/hora do aparelho (editável), motorista em texto (repete "quem está usando") e os km; várias saídas no mesmo dia, e o particular não impede as outras opções de uso do mesmo bem. Combustível por km = preço médio do combustível no estoque ÷ consumo médio do veículo (abastecimentos com hodômetro), editável. Cada retorno pergunta se encerra o dia; o **fechamento diário** (tabela `frota_uso_fechamentos`, função `fechar_particular_dia`) soma km e valor: se for cobrar, Contas a receber a crédito da despesa de combustível do bem; senão, só registro. Mexer numa saída de dia fechado refaz o fechamento sozinho. V240: a cobrança vai em cada saída (vai cobrar? quem paga, só o combustível ou valor por km, prazo); o lançamento do dia fica aberto para várias saídas/retornos e encerrar é opção — sem encerrar, o pg_cron `frota-fechar-particular` (02:59 UTC = 23:59 de Brasília, função `frota_fechar_particulares_pendentes`) fecha sozinho; um título por pagador. Uso próprio com particular no meio: os km particulares saem do km do uso próprio (`quantidade` = km líquido). V241: **Uso nº** com **Saídas** dentro: a 1ª saída particular do veículo no dia abre o uso (linha de `frota_uso_fechamentos`, `encerrado = false`, nº na mesma sequência dos outros usos da fazenda); cada saída (`frota_usos`, mesmo `numero` do uso, `saida_seq` 1, 2, 3…) tem o seu retorno e os seus km; saída nova num uso encerrado reabre o uso.
- **Frota › Uso particular (V243)**: o uso é de **um responsável** (quem está usando); o mesmo veículo pode ter mais de um uso particular no dia (outro responsável = outro uso). Ao marcar Particular e escolher o veículo, a tela pergunta "Abrir o uso nº?" (usos abertos ou de hoje); pular = uso novo, com o nº mostrado na hora. A **cobrança é combinada na abertura** (vai cobrar? quem paga, combustível gasto ou valor por km, prazo), guardada em `frota_uso_fechamentos` (função `frota_particular_pai`). Saídas/retornos em duas listas (SAÍDA e RETORNO, mesmo nº, Km rod.). **Fechamento** (`fechar_particular_uso`): média de consumo (km/L) e valor do litro (custo médio do estoque), custo por km = litro ÷ média, km rodados, litros gastos, valor total; com valor por km informado, não calcula litros. Cobrando: um título no Contas a receber a crédito da despesa de combustível. O automático das 23:59 lança a cobrança da abertura. Mexer numa saída refaz pelo uso (`frota_particular_refazer_id`).
- **Frota › Uso particular (V244)**: tudo numa página só (`UsoParticular.tsx`, aberta pelo tipo Particular em `UsoForm`); não há mais tela separada de fechamento. Veículo: só veículos (carro, caminhonete, caminhão, moto) do Imobilizado controlados na Frota; o mesmo uso é sempre do mesmo veículo. Página: Uso nº + data → responsável e cobrança (resumo numa linha, "alterar") → lista SAÍDA (nº, data, hora, km) e lista RETORNO (nº, data, hora, km, Km rod.), com a linha de lançar aberta no lugar (nº, data e hora do aparelho; só falta o hodômetro) → FECHAMENTO na mesma página. V245: no Lançar o Particular é **sempre um uso novo** (não pergunta qual abrir); o uso aberto só é escolhido na **Consulta** (quadro USO EM ABERTO → Nova saída / Dar o retorno). Uso próprio/cedido/terceiro abrem sempre com o nº seguinte e não mostram nada do particular. Consulta: quadro "USO EM ABERTO" com botão para lançar as demais saídas/retornos do uso.
- **Pecuário › Lotes · puxar a pesagem (V246)**: componente `EscolherPesagem` (PesosLote.tsx) mostra as **3 últimas pesagens em aberto** (não usadas em lote, venda ou movimentação, dos últimos 15 dias) e o campo "Outra pesagem nº" para buscar qualquer outra. Lote novo: preenche o lote (e a grade individual quando a pesagem tem brinco de todos). Lote já aberto com controle individual: lança o peso de cada animal pelo brinco na grade (data = data da pesagem); brincos que não estão no lote são avisados e não gravados; ao salvar, o peso médio vira pesagem do lote ligada à pesagem (`lote_pesos.pesagem_id`), que deixa de estar em aberto.
- **Pecuário › Pesagem (V247)**: o **Lote nº** vem primeiro e traz os dados em comum (sexo, raça, idade, ferro; lote de parceiro → origem Parceiro com a pessoa). Parceiro (ou fornecedor/cliente) e a fazenda dele informados na Origem vão sozinhos para o Destino do mesmo tipo (editável). Lotes: lote aberto sem pesagem inicial também mostra as 3 pesagens em aberto.
- **Vendas › NF (V248)**: a tela mostra sozinha a próxima NF-e do sistema (série, nº e ambiente de `nfe_config` da fazenda). O campo de nº da NF é só para nota **já emitida fora do sistema**; digitar ali o nº/série da próxima NF-e do sistema é recusado (deixar em branco para emitir por aqui).
- **NF-e › Série (V249)**: a chave da NF-e de produtor PF leva o CPF e não a IE, então fazendas do mesmo CPF/CNPJ não podem ter a mesma série (trigger `nfe_config_trava_serie`, confere ao mudar a série e ao passar para Produção). A série continua por IE (uma `nfe_config` por fazenda); o dono prefere manter a 920 onde der, continuando a numeração do emissor antigo.
- **App de Campo (V252)**: foto em todas as abas de lançamento com duas opções, **Tirar foto** (câmera) e **Galeria / arquivo**. No navegador, `escolherImagem(true)` abre a câmera de verdade (getUserMedia: webcam no PC, traseira no celular, botão Virar); sem câmera, cai no arquivo. **Sanidade**: ao escrever o diagnóstico, `src/lib/doencas.ts` (sem sinal) cruza com as doenças comuns do gado e com nome, princípio ativo e indicações do cadastro, mostrando os remédios indicados com estoque (verde) ou SEM ESTOQUE (vermelho) e "Usar este remédio"; há a lista "para que serve cada remédio do estoque". A dose a aplicar aparece em vermelho, piscando. É sempre sugestão (veterinário decide).
- **Movimentações (V252)**: em Saídas, **Venda** abre Mais › Vendas (gado); em Transferências, **Entre fazendas** abre Mais › Transferências no gado. Transferência de gado e de estoque para estoque só entre fazendas do **mesmo CPF/CNPJ** (sem CPF na fazenda, vale o do Produtor) e com **Inscrição Estadual diferente** (função `transferencia_confere_fazendas`); CPF diferente é venda.
- **Reprodução (V253)**: **Acasalamento** (`AcasalamentoForm`, `src/lib/acasalamento.ts`) parte da matriz (procura touros do rebanho e sêmen em estoque) ou do touro/sêmen (procura matrizes). DEP esperada da cria = (pai + mãe) ÷ 2; sem DEP conta 0 e vai para o fim. Critério: índice do programa (iABCZ, MGTe, IQG) ou as características escolhidas, padronizadas; `dep_caracteristicas.menor_melhor` inverte (PN, PG, IPP, CAR). Parentesco acima de 6,25% avisa. O plano (`acasalamentos`, um planejado por matriz) aparece no lançamento do serviço ("Usar este touro") e vira feito ao gravar. **Sêmen**: DEPs no Cadastro de insumos (`insumo_deps`, `insumos.dep_programa`); no serviço com touro de fora dá para escolher o sêmen do estoque (`repro_eventos.semen_id`). **Embriões** (`EmbrioesForm`, tabela `embrioes` com nº por fazenda, `embriao_deps` opcional): entrada pela coleta (nº da coleta traz doadora, touro e o que falta), compra ou outro; baixa por descarte/venda; a TE escolhe o embrião do estoque e ele sai sozinho (`repro_eventos.embriao_id`). Sem DEP informada, o embrião mostra o índice previsto pela média doadora + touro.
- Não há folha de pagamento: só controle de salários, adiantamentos e empréstimo ao funcionário.

## Próximas frentes já decididas

Voz em todas as telas (depois do pente-fino), funcionamento offline, LCDPR, NF-e, GTA, entrada por foto e voz pelo WhatsApp, venda por módulos (financeiro básico e completo).
