// V302 – palavras do campo → conceitos. A frase é comparada sem acento e em minúsculas; "*" = qualquer final.
const P = {
  COMPRAR: 'compr* adquir*',
  VENDER: 'vend* venda vendas',
  PAGAR: 'paguei pagar pagou pagamos pagando pagamento pagamentos pago paga quitei quitar quitacao',
  VERPAGAR: 'conta_a_pagar contas_a_pagar',
  RECEBER: 'recebi receber recebeu recebemos recebimento recebimentos recebido conta_a_receber contas_a_receber',
  CHEGAR: 'cheg* entrou entraram entrada veio vieram',
  SAIR: 'saiu sairam saida sair embarc*',
  MANDAR: 'mandei mandar mandou levei levar levou',
  LANCAR: 'lancar lancei lancamento incluir registrar',
  NOVO: 'novo nova abrir formar criar montar',
  CADASTRAR: 'cadastr*',
  CONFERIR: 'conferir confirmar aprovar',
  EMITIR: 'emit* tirar tirei imprimir',
  GADO: 'gado gados boi bois boiada vaca* bezerr* novilh* garrot* touro* touros nelore* animal animais rebanho cabeca cabecas res reses matriz matrizes tourinho* desmama*',
  LOTE: 'lote lotes curral currais',
  MANGA: 'manga mangas pasto pastos piquete* pastagem',
  FAZENDA: 'outra_fazenda entre_fazendas para_a_fazenda pra_fazenda outro_sitio fazenda_minha',
  CAFE: 'cafe cafezal conilon arabica',
  LAVOURA: 'lavoura* talhao talhoes cafezal roca plantacao',
  ADUBO: 'adubo adubos fertilizante* calcario ureia npk esterco gesso cloreto sulfato map',
  ADUBAR: 'adubei adubar adubou adubamos adubacao adubacoes adubando',
  DEFENSIVO: 'defensiv* veneno* herbicid* fungicid* inseticid* roundup glifosato agrotoxic* fulland orkestra',
  PULVERIZAR: 'pulveriz* bati_veneno bater_veneno passei_veneno passar_veneno joguei_veneno',
  APLICAR: 'aplic* apliquei joguei jogar usei_no usei_na dei_remedio dei_vacina gastei coloquei passei_no passei_na',
  VACINA: 'vacina vacinas aftosa brucelose clostridi* raiva',
  VACINAR: 'vacinei vacinar vacinou vacinamos vacinacao vacinando',
  VERMIFUGO: 'vermifug* verme vermes ivermect* doramect* carrapat* mosca_do_chifre',
  VERMIFUGAR: 'vermifuguei vermifugar',
  REMEDIO: 'remedi* medicament* antibiotic* terramicina',
  DOENCA: 'doent* doenca* machuc* bicheira diarreia mastite pneumonia tristeza tratamento medicar mediquei medicacao ferid* manco mancando',
  RACAO: 'racao racoes silagem milho farelo nucleo volumoso feno guabi* soja caroco',
  SAL: 'sal sal_mineral sal_proteinado',
  PECA: 'peca pecas filtro filtros correia rolamento bateria oleo oleos pneu pneus',
  DIVERSO: 'semente* muda mudas arame estaca* insumo insumos material materiais mercadoria* produto produtos semen ferramenta* cimento tijolo* tela racaozinha epi',
  DIESEL: 'diesel combustive* gasolina etanol alcool arla',
  ABASTECER: 'abastec* enchi_o_tanque encher_o_tanque completei_o_tanque',
  POSTO: 'posto postos',
  TANQUE: 'tanque_da_fazenda no_tanque do_tanque pro_tanque para_o_tanque tanque',
  VEICULO: 'trator* carro carros camionet* caminhonet* caminhao caminhoes moto motos veicul* maquina* colheitadeira* implement* rocadeira* carreta* retroescavadeira pa_carregadeira hilux strada toyota',
  BEM: 'terreno galpao casa curral_novo balanca_nova bomba motor gerador ordenha pulverizador computador',
  IMOBILIZADO: 'imobilizad* patrimonio',
  CONSERTAR: 'consert* manuten* revisao revisei oficina mecanic* troca_de_oleo troquei_o_oleo trocar_o_oleo trocar_oleo troquei_oleo quebr* borrachar* arrumei_o arrumar_o reparo*',
  CONTA: 'conta contas boleto* titulo titulos fatura* parcela* duplicata* prestacao divida*',
  BAIXA: 'dar_baixa dei_baixa baixar baixa_na',
  DESPESA: 'despesa* energia luz internet telefone contador contabilidade aluguel seguro imposto* taxa* itr servico servicos gasto gastos honorari* mensalidade cartorio reform* agua_da edp',
  SERVICO: 'servico servicos trabalho trabalhos',
  ALUGUEL: 'aluguel arrend*',
  SALARIO: 'salario* funcionari* empregad* diaria* diarista* peao peoes ferias decimo rescisao mao_de_obra empreita* vaqueiro* gerente',
  VALE: 'vale vales adiantament* adiantei',
  RECIBO: 'recibo* pix cupom cupons anotacao sem_nota papel_sem comprovante*',
  FOTO: 'foto fotos fotograf*',
  NOTA: 'nota notas nf nfe nf_e xml danfe',
  GTA: 'gta gtas guia guias',
  CLIENTE: 'cliente clientes comprador',
  PESAR: 'pesei pesar pesou pesamos pesagem pesagens pesando balanca romaneio peso pesos',
  NASCER: 'nasc* pariu paricao pariram parto partos cria_nova',
  MORRER: 'morreu morreram morrer morte mortes morto morta mortos mortas perdi_um perdi_uma',
  PARCERIA: 'parceri* parceir* apascent* apacent* a_meia meeiro de_meia',
  ACERTO: 'acert* devolvi devolver encerr* fechar fechei',
  MUDAR: 'mudar mudei mudou mudamos mudanca troquei trocar trocou troca passei passar transfer* remanej*',
  TRANSFERIR: 'transfer* mudei mandei mandar levei levar',
  INSEMINAR: 'insemin* iatf monta cobertura cobri cobriu cobrir te fiv embria* transferencia_de_embriao',
  TOQUE: 'toque prenhe* prenhez ultrassom gestacao dg diagnostico_de_gestacao',
  TRATO: 'trato tratos tratei cocho dei_racao dar_racao tratar_o_gado tratar_do_gado servi',
  COLHER: 'colh* panha apanha',
  SECAR: 'sec* secador pil* armazem',
  IRRIGAR: 'irrig* molhei molhar aguei pivo gotejo',
  CAPINAR: 'capin* rocei rocar rocada rocagem mato arruacao',
  PODAR: 'poda podas podei podar desbrot* esquelet*',
  PLANTAR: 'plantei plantar plantio plantamos replant*',
  SOBRAR: 'sobr* devolvi_ao devolver_ao voltou_para_o_estoque retorno_de_produto',
  USAR: 'usei usar usou uso peguei pegar rodei rodou',
  EMPRESTAR: 'emprest*',
  PARTICULAR: 'particular particulares pessoal passeio',
  TERCEIRO: 'terceiro terceiros alugad* de_fora prestador',
  HORA: 'hora horas hora_maquina horas_maquina',
  FRETE: 'frete fretes viagem viagens carreto',
  ESTOQUE: 'estoque',
  SALDO: 'saldo quanto_tem quantos_tem ver consultar olhar quanto_tenho tem_no_estoque',
  CONTAR: 'contei contar contagem contamos inventario',
  BRINCO: 'brinco* brincar identific*',
  PROCURAR: 'procur* achar buscar ver',
  CAMPO: 'app_de_campo do_campo veio_do_campo',
  EXTRATO: 'extrato* concili*',
  BANCO: 'banco bancos sicoob cresol',
  FINANCIAMENTO: 'financi* emprestimo* pronaf pronamp custeio',
  CHUVA: 'chuv* choveu pluviometr* milimetro*',
  VISTORIAR: 'vistori* cerca cercas aguada bebedouro capim olhei_o_pasto',
  CIO: 'cio no_cio',
  SUMIR: 'sumi* desaparec* fugi* extravi* roub* achei apareceu',
  TAREFA: 'tarefa* servico_do_dia',
} as const;
export type NomeConceito = keyof typeof P | 'PRODUTO';

const REGEX = Object.fromEntries(
  Object.entries(P).map(([k, v]) => [k, new RegExp(`(^| )(${v.split(' ').map((x) => x.replace(/_/g, ' ').replace(/\*/g, '[a-z]*')).join('|')})(?= |$)`)]),
) as Record<string, RegExp>;

/** "Comprei adubo p/ a Garças!" → "comprei adubo p a garcas" */
export const normalizar = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Conceitos que aparecem na frase (já normalizada). PRODUTO = qualquer coisa que se guarda no estoque. */
export function conceitosDe(frase: string): Set<string> {
  const s = new Set<string>();
  for (const [k, r] of Object.entries(REGEX)) if (r.test(frase)) s.add(k);
  // "emprestei a camionete" não é empréstimo; "empréstimo do banco" não é emprestar
  if (s.has('EMPRESTAR') && s.has('FINANCIAMENTO')) s.delete('EMPRESTAR');
  // "transferência de embrião" não muda gado de lugar
  if (/transferencia de embria/.test(frase)) s.delete('MUDAR'), s.delete('TRANSFERIR');
  // "troca de óleo", "troquei o pneu" é manutenção
  if (s.has('CONSERTAR') || (s.has('MUDAR') && s.has('PECA') && !s.has('FAZENDA'))) s.add('CONSERTAR'), s.delete('MUDAR');
  // "dar baixa", "conta a pagar"
  if (s.has('ALUGUEL') && s.has('RECEBER')) s.delete('DESPESA');
  if (['ADUBO', 'DEFENSIVO', 'VACINA', 'VERMIFUGO', 'REMEDIO', 'RACAO', 'SAL', 'PECA', 'DIVERSO'].some((x) => s.has(x))) s.add('PRODUTO');
  return s;
}
