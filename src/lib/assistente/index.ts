// V302 – "O que você quer lançar?": acha a operação e a fazenda pelo que a pessoa escreveu ou falou.
// Sem IA e sem internet: só palavras. Nunca adivinha a fazenda e nunca grava nada: só abre a tela certa.
import { MODULOS, type ChaveModulo } from '../../navegacao/modulos';
import { FORA_ADM, FORA_PARTICULAR, nivelOperacao, podeModulo, eDono, OPERACOES_CAMPO, type NivelOperacao } from '../acessos';
import { conceitosDe, normalizar } from './conceitos';
import { DUVIDAS, OPERACOES, OPERACOES_DO_CAMPO, type OperacaoCampo, type OperacaoGuia, type Onde } from './operacoes';

export { OPERACOES, OPERACOES_DO_CAMPO, type OperacaoGuia, type OperacaoCampo };

export const ADM = 'adm';
type Acesso = NonNullable<Parameters<typeof nivelOperacao>[0]> & { id: string; nome: string; tipo: 'fazenda' | 'particular' };
/** Onde se lança: cada fazenda, o Particular ou o Administrativo. */
export type Unidade = { id: string; nome: string; onde: Onde; acesso: Acesso };

export function unidadesDe(fazendas: Acesso[]): Unidade[] {
  const l: Unidade[] = fazendas.map((f) => ({ id: f.id, nome: f.nome, onde: f.tipo === 'particular' ? 'particular' : 'fazenda', acesso: f }));
  // o Administrativo, para o Produtor, o Administrador e o Escritório com o Financeiro (a mesma regra da página de rosto)
  const chefe = fazendas.find((f) => eDono(f.perfil) || (f.perfil === 'escritorio' && f.financeiro));
  if (chefe) l.push({ id: ADM, nome: 'Administrativo', onde: 'adm', acesso: chefe });
  return l;
}

/** Como a pessoa abre a função nessa unidade (as mesmas regras das abas de baixo e do Mais). */
export function nivelNaUnidade(aba: ChaveModulo, chave: string, u: Unidade): NivelOperacao | null {
  if (u.onde === 'adm' && (!['financeiro', 'mais'].includes(aba) || FORA_ADM.includes(chave))) return null;
  if (u.onde === 'particular' && (!['financeiro', 'frota', 'mais'].includes(aba) || FORA_PARTICULAR.includes(chave))) return null;
  if (aba === 'financeiro' && u.acesso.financeiro === false) return null;
  const f = MODULOS[aba].funcoes.find((x) => x.chave === chave);
  if (f?.soDono) return eDono(u.acesso.perfil) ? 'abre' : null;
  if (aba !== 'mais') return nivelOperacao(u.acesso, aba, chave);
  if (chave === 'agenda') return 'abre';
  if (chave === 'app_campo') return OPERACOES_CAMPO.some((o) => nivelOperacao(u.acesso, 'campo', o.chave) !== null) ? 'abre' : null;
  if (u.acesso.acessos) return nivelOperacao(u.acesso, 'mais', chave);
  const verMais = podeModulo(u.acesso, 'mais');
  return (f?.soFinanceiro ? u.acesso.financeiro !== false || verMais : verMais) ? 'abre' : null;
}
export const nivelOp = (op: OperacaoGuia, u: Unidade) => (op.onde.includes(u.onde) ? nivelNaUnidade(op.aba, op.chave, u) : null);

// ------------------------------------------------------------------ a operação
const contem = (cs: Set<string>, regra: string) => regra.split(' ').every((c) => cs.has(c));
function nota(cs: Set<string>, o: { regras: string[]; nao?: string[] }): number {
  if (o.nao?.some((c) => cs.has(c))) return 0;
  return Math.max(0, ...o.regras.filter((r) => contem(cs, r.replace('~', ''))).map((r) => (r.endsWith('~') ? 5 : r.split(' ').length * 10)));
}

/** As demais funções do sistema entram pela palavra do título ou da descrição (o passo a passo delas vem na próxima etapa). */
const COMUNS = new Set(['para', 'com', 'uma', 'das', 'dos', 'que', 'por', 'ver', 'quero', 'fazer', 'lancar', 'abrir', 'como', 'novo', 'nova', 'onde', 'sistema', 'fazenda', 'hoje', 'ontem', 'preciso', 'tenho', 'minha', 'meu']);
export function outrasFuncoes(frase: string): OperacaoGuia[] {
  const pal = normalizar(frase).split(' ').filter((p) => p.length >= 4 && !COMUNS.has(p)).map((p) => p.replace(/(oes|ais|s)$/, ''));
  if (!pal.length) return [];
  const r: { op: OperacaoGuia; n: number }[] = [];
  for (const aba of Object.keys(MODULOS) as ChaveModulo[])
    for (const f of MODULOS[aba].funcoes) {
      if (!f.tela) continue;
      const t = ` ${normalizar(f.titulo)}`;
      const d = ` ${normalizar(f.descricao)}`;
      const n = pal.reduce((s, p) => s + (t.includes(` ${p}`) ? 3 : d.includes(` ${p}`) ? 1 : 0), 0);
      if (n) r.push({ n, op: { id: `f-${aba}-${f.chave}`, titulo: f.titulo, resultado: f.descricao, aba, chave: f.chave, rota: f.tela.rota, params: f.tela.params as Record<string, unknown>, onde: ['fazenda', 'adm', 'particular'], passos: [], regras: [] } });
    }
  r.sort((a, b) => b.n - a.n);
  return r.filter((x) => x.n >= Math.max(1, r[0].n - 1)).slice(0, 4).map((x) => x.op);
}

export type Achado =
  | { tipo: 'uma'; op: OperacaoGuia }
  | { tipo: 'pergunta'; pergunta: string; opcoes: { texto: string; op: OperacaoGuia }[] }
  | { tipo: 'nada' };

/** pode: a pessoa abre esta operação em alguma unidade? */
/** paraFazenda: a frase diz "para a fazenda tal" (mandei gado para a Garças = transferência entre fazendas) */
export function acharOperacao(frase: string, pode: (op: OperacaoGuia) => boolean = () => true, paraFazenda = false): Achado {
  const cs = conceitosDe(normalizar(frase));
  if (paraFazenda && (cs.has('MUDAR') || cs.has('MANDAR')) && !cs.has('LOTE') && !cs.has('MANGA')) cs.add('FAZENDA');
  const porId = (id: string) => OPERACOES.find((o) => o.id === id)!;
  for (const d of DUVIDAS) {
    if (!d.se.some((r) => contem(cs, r)) || d.nao?.some((c) => cs.has(c))) continue;
    const opcoes = d.opcoes.map((o) => ({ texto: o.texto, op: porId(o.op) })).filter((o) => pode(o.op));
    if (opcoes.length > 1) return { tipo: 'pergunta', pergunta: d.pergunta, opcoes };
    if (opcoes.length === 1) return { tipo: 'uma', op: opcoes[0].op };
  }
  const notas = OPERACOES.map((op) => ({ op, n: nota(cs, op) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  if (notas.length) {
    // a melhor nota vale mesmo sem acesso: a tela avisa que a pessoa não tem acesso, em vez de abrir outra coisa
    const melhores = notas.filter((x) => x.n === notas[0].n).map((x) => x.op);
    if (melhores.length === 1) return { tipo: 'uma', op: melhores[0] };
    const liberadas = melhores.filter(pode).slice(0, 5);
    if (liberadas.length === 1) return { tipo: 'uma', op: liberadas[0] };
    if (liberadas.length) return { tipo: 'pergunta', pergunta: 'É uma destas?', opcoes: liberadas.map((op) => ({ texto: op.titulo, op })) };
    return { tipo: 'uma', op: melhores[0] };
  }
  const outras = outrasFuncoes(frase).filter(pode);
  if (outras.length === 1) return { tipo: 'uma', op: outras[0] };
  if (outras.length) return { tipo: 'pergunta', pergunta: 'É uma destas?', opcoes: outras.map((op) => ({ texto: op.titulo, op })) };
  return { tipo: 'nada' };
}

export function acharNoCampo(frase: string, pode: (chave: string) => boolean = () => true): { ops: OperacaoCampo[]; semAcesso?: OperacaoCampo; noSistema?: OperacaoGuia } {
  const cs = conceitosDe(normalizar(frase));
  // compra, venda e pagamento não são do campo, mesmo quando falam de vacina ou de gado
  const doEscritorio = ['COMPRAR', 'VENDER', 'PAGAR', 'ABASTECER'].some((c) => cs.has(c)) || (cs.has('CONSERTAR') && cs.has('VEICULO'));
  const notas = doEscritorio ? [] : OPERACOES_DO_CAMPO.map((op) => ({ op, n: nota(cs, op) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const melhores = notas.filter((x) => x.n === notas[0].n).map((x) => x.op);
  const ops = melhores.filter((o) => pode(o.chave));
  if (ops.length) return { ops };
  if (melhores.length) return { ops: [], semAcesso: melhores[0] };
  const s = acharOperacao(frase);
  return { ops: [], noSistema: s.tipo === 'uma' ? s.op : s.tipo === 'pergunta' ? s.opcoes[0].op : undefined };
}

// ------------------------------------------------------------------ a fazenda
// palavras que não distinguem uma fazenda da outra
const GENERICAS = new Set('fazenda fazendas sitio das dos da de do e a o so para teste cafe agricola pecuaria ltda sede bacia imoveis ambiental'.split(' '));
// palavras do dia a dia: sozinhas não valem como nome de fazenda ("dois amigos" vale; "amigos", não)
const DO_DIA_A_DIA = new Set('grande amigos dois marco baixa santa sao irmaos igreja tres gigante vargem gera ranch mac ti'.split(' '));
const NUMEROS: Record<string, string> = { um: '1', dois: '2', tres: '3', quatro: '4', cinco: '5' };
const palavras = (t: string) => normalizar(t).split(' ').filter(Boolean);
const igual = (a: string, b: string) => a === b || (NUMEROS[a] ?? a) === (NUMEROS[b] ?? b) || (a.length >= 6 && b.length >= 6 && distancia1(a, b));
/** diferença de no máximo uma letra ("geremias" × "jeremias") */
function distancia1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

export type FazendaNaFrase = { certa: Unidade | null; provaveis: Unidade[]; /** a frase sem o nome da fazenda */ resto: string; /** "para a fazenda tal" */ destino: boolean };

export function acharUnidade(frase: string, unidades: Unidade[]): FazendaNaFrase {
  const ps = palavras(frase);
  const cs = conceitosDe(ps.join(' '));
  const achadas: { u: Unidade; n: number; firme: boolean; usadas: Set<number> }[] = [];
  for (const u of unidades) {
    if (u.onde === 'adm') {
      const i = ps.findIndex((p, k) => /^(administrativ[oa]|administracao)$/.test(p) || (p === 'escritorio' && ['no', 'pro', 'pelo'].includes(ps[k - 1])));
      if (i >= 0) achadas.push({ u, n: 2, firme: true, usadas: new Set([i]) });
      continue;
    }
    if (u.onde === 'particular') {
      const i = ps.findIndex((p) => p === 'particular');
      if (i >= 0 && !cs.has('VEICULO')) achadas.push({ u, n: 2, firme: true, usadas: new Set([i]) });
      continue;
    }
    // sequência mais longa de palavras do nome da fazenda que aparece na frase, na mesma ordem
    const nome = palavras(u.nome).filter((p) => !GENERICAS.has(p));
    let n = 0;
    const usadas = new Set<number>();
    let seguidas = 0;
    let anterior = -9;
    let ultimoNome = -9;
    ps.forEach((p, i) => {
      if (GENERICAS.has(p)) return;
      const k = nome.findIndex((x) => igual(p, x));
      if (k < 0) return;
      const vizinha = [...ps.slice(anterior + 1, i)].every((x) => GENERICAS.has(x)) && anterior >= 0 && k === ultimoNome + 1;
      if (vizinha) seguidas = Math.max(seguidas, 2);
      usadas.add(i);
      n++;
      anterior = i;
      ultimoNome = k;
    });
    if (!n) continue;
    if (!seguidas) {
      // uma palavra só do nome: vale se for própria dela; firme só depois de "na", "para a", "fazenda"...
      const boas = [...usadas].filter((i) => !DO_DIA_A_DIA.has(ps[i]) && ps[i].length >= 4);
      if (!boas.length) continue;
      const firme = boas.some((i) => {
        const antes = ps.slice(Math.max(0, i - 2), i);
        const colada = antes[antes.length - 1];
        return ['na', 'no', 'nas', 'nos', 'em', 'fazenda', 'sitio', 'pra', 'pro'].includes(colada) || (['a', 'o'].includes(colada) && ['para', 'pra'].includes(antes[0])) || colada === 'para' || (['das', 'da', 'do'].includes(colada) && ['fazenda', 'sitio'].includes(antes[0]));
      });
      achadas.push({ u, n: boas.length, firme, usadas: new Set(boas) });
    } else achadas.push({ u, n: n + 1, firme: true, usadas });
  }
  if (!achadas.length) return { certa: null, provaveis: [], resto: frase, destino: false };
  const max = Math.max(...achadas.map((x) => x.n));
  const melhores = achadas.filter((x) => x.n === max);
  const tirar = new Set(melhores.flatMap((x) => [...x.usadas]));
  const resto = ps.filter((_, i) => !tirar.has(i)).join(' ');
  let k = Math.min(...tirar) - 1;
  while (k > 0 && ['a', 'o', 'as', 'os', 'fazenda', 'sitio', 'das', 'da', 'do', 'de'].includes(ps[k])) k--;
  const destino = ['para', 'pra', 'pro'].includes(ps[k]);
  if (melhores.length === 1 && melhores[0].firme) return { certa: melhores[0].u, provaveis: [], resto, destino };
  return { certa: null, provaveis: melhores.map((x) => x.u), resto, destino };
}

/** V304: a frase falada dentro de uma tela cita outra fazenda? Devolve o nome dela (para não lançar na fazenda errada). */
export function outraUnidade(frase: string, fazendas: Acesso[], emUso: string): string | null {
  const { certa } = acharUnidade(frase, unidadesDe(fazendas));
  return certa && certa.id !== emUso ? certa.nome : null;
}

/** V304: operações que a tela sabe preencher pela fala (com IA). */
export const COM_VOZ: Record<string, 'compra' | 'despesa' | 'abastecimento'> = { 'comprar-produto': 'compra', despesa: 'despesa', 'abastecer-posto': 'abastecimento', 'abastecer-tanque': 'abastecimento' };
/** A frase tem o que preencher? (um número ou valor e mais do que o nome da operação) */
export const fraseCompleta = (t: string) => normalizar(t).split(' ').length >= 5 && (/\d/.test(t) || /\b(dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|quinze|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzent|trezent|quinhent|mil)/.test(normalizar(t)));

/** Passo a passo da tela aberta: o da operação escolhida; senão, os da tela. */
export function guiasDaTela(rota: string, params: Record<string, unknown> | undefined): OperacaoGuia[] {
  if (['Principal', 'ModoVaqueiro'].includes(rota)) return []; // nas abas de baixo e no App de Campo a faixa não entra
  const porId = params?.guia ? OPERACOES.filter((o) => o.id === params.guia) : [];
  if (porId.length) return porId;
  return OPERACOES.filter((o) => {
    if (o.rota !== rota) return false;
    if (rota === 'InsumoForm') return o.params?.grupo === params?.grupo;
    if (rota === 'AreaForm') return params?.tipo === 'manga';
    // telas usadas para coisas diferentes conforme o parâmetro (a pagar × a receber; estoque × gado)
    const t = o.params?.tipo;
    if (rota === 'TituloForm') return t === (params?.tipo ?? 'pagar');
    if (rota === 'ContagemEstoque') return (t ?? 'insumos') === (params?.tipo ?? 'insumos');
    return true;
  });
}
