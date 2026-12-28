// V304 – contas da voz em Compras, Despesas e Abastecimento (puro: sem tela e sem banco).
// A IA só diz o que foi falado; quem converte unidade, preço e vencimento é daqui, e toda dúvida vira aviso.
import { normalizar } from './assistente/conceitos';
import { somarDias } from './reproducao';

// ------------------------------------------------------------------ o que a IA devolve
export type VozAchado = { n?: number | null; falado?: string | null } | null;
export type VozPagamento = { forma?: string | null; parcelas?: number | null; dias?: number[]; vencimentos?: string[]; cartao?: number | null; conta?: number | null } | null;
export type VozItem = { n?: number | null; falado?: string | null; quantidade?: number | null; unidade?: string | null; conteudo?: number | null; conteudo_medida?: string | null; preco?: number | null; preco_por?: string | null; total?: number | null; desconto?: number | null };
type VozBase = { entendido?: boolean; data?: string | null; documento?: string | null; pagamento?: VozPagamento; observacoes?: string | null; nao_achado?: string[] };
export type VozCompra = VozBase & { fornecedor?: VozAchado; sem_nota?: boolean; itens?: VozItem[]; frete?: number | null; desconto_geral?: number | null; total?: number | null };
export type VozDespesa = VozBase & { fornecedor?: VozAchado; tipo?: number | null; descricao?: string | null; valor?: number | null };
export type VozAbastecimento = VozBase & {
  veiculo?: VozAchado; leitura?: number | null; litros?: number | null; completou?: boolean | null; origem?: string | null; combustivel?: number | null;
  posto?: VozAchado; preco_litro?: number | null; total?: number | null; arla_litros?: number | null; arla_valor?: number | null;
};

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
/** número positivo ou null (a IA pode mandar texto, zero ou nada) */
export const positivo = (v: unknown): number | null => {
  const x = typeof v === 'string' ? Number(v) : v;
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null;
};

// ------------------------------------------------------------------ nomes parecidos
const COMUNS = new Set('comprei compra para pela pelo com sem que dos das uma uns umas foi hoje ontem fazenda sitio reais real valor cada sacos saco quilos quilo litros litro dias vezes nota paguei pagar pago vista prazo cartao ltda eireli comercio'.split(' '));
const NUM: Record<string, string> = { zero: '0', dez: '10', quinze: '15', vinte: '20', trinta: '30', quarenta: '40', cinquenta: '50' };
const pal = (t: string) => normalizar(t).split(' ').map((p) => NUM[p] ?? p).filter((p) => (/^\d+$/.test(p) ? p !== '00' : p.length >= 3 && !COMUNS.has(p)));
/** diferença de no máximo uma letra */
function quase(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}
const parecida = (a: string, b: string) => a === b || (/\D/.test(a) && /\D/.test(b) && ((a.length >= 4 && b.startsWith(a)) || (b.length >= 4 && a.startsWith(b)) || (a.length >= 5 && b.length >= 5 && quase(a, b))));
const nota = (nome: string, falado: string[]) => pal(nome).reduce((s, p) => s + (falado.some((f) => parecida(f, p)) ? (/^\d+$/.test(p) ? 1 : 3) : 0), 0);

/** Os cadastros mais parecidos com o que foi falado, na frente. `completar` põe os demais atrás até o limite; sem isso, só os parecidos. */
export function parecidos<T>(lista: T[], texto: string, nome: (x: T) => string, max: number, completar = false): T[] {
  const f = pal(texto);
  const l = lista.map((x, i) => ({ x, i, n: nota(nome(x), f) })).sort((a, b) => b.n - a.n || a.i - b.i);
  return (completar ? l : l.filter((y) => y.n > 0)).slice(0, max).map((y) => y.x);
}
/** O nome escolhido tem alguma palavra do que foi falado? (se não tem, a tela pede conferência) */
export const combina = (falado: string | null | undefined, nome: string) => {
  const f = pal(falado ?? '').filter((p) => p !== 'posto');
  return !f.length || nota(nome, f) > 0;
};

// ------------------------------------------------------------------ data
export function dataFalada(d: string | null | undefined, hoje: string): { data: string; aviso?: string } {
  const ok = !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
  if (!d) return { data: hoje, aviso: 'a data não foi falada: ficou a de hoje' };
  if (!ok) return { data: hoje, aviso: 'a data não foi entendida: ficou a de hoje' };
  if (d > hoje) return { data: hoje, aviso: 'a data falada é futura: ficou a de hoje' };
  return { data: d };
}

// ------------------------------------------------------------------ pagamento
export type Pagamento = { forma: 'avista' | 'prazo' | 'cartao'; falada: boolean; vencimentos: string[]; parcelas: number; avisos: string[] };
/** À vista, a prazo (com os vencimentos) ou cartão. data em aaaa-mm-dd. */
export function resolverPagamento(p: VozPagamento | undefined, data: string): Pagamento {
  const avisos: string[] = [];
  const qt = Math.min(60, Math.max(1, Math.round(positivo(p?.parcelas) ?? 1)));
  const dias = [...new Set((p?.dias ?? []).map(Number).filter((x) => Number.isInteger(x) && x > 0 && x <= 3650))].sort((a, b) => a - b);
  const datas = [...new Set((p?.vencimentos ?? []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x)) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`))))].sort();
  const validas = datas.filter((x) => x >= data);
  if (validas.length < datas.length) avisos.push('um vencimento falado é antes da data da compra e ficou de fora');
  const temPrazo = dias.length > 0 || datas.length > 0 || qt > 1;
  const falada = ['avista', 'prazo', 'cartao'].includes(String(p?.forma));
  const forma = (falada ? p!.forma : temPrazo ? 'prazo' : 'avista') as Pagamento['forma'];
  if (forma === 'cartao') return { forma, falada: true, vencimentos: [], parcelas: Math.min(24, qt), avisos };
  if (forma === 'avista') {
    if (!falada) avisos.push('não foi falado como pagou: ficou à vista');
    return { forma, falada, vencimentos: [], parcelas: 1, avisos };
  }
  let v = validas.length ? validas : dias.map((x) => somarDias(data, x));
  if (!v.length) {
    v = Array.from({ length: qt }, (_, i) => somarDias(data, 30 * (i + 1)));
    avisos.push(qt > 1 ? 'os vencimentos não foram falados: ficaram de 30 em 30 dias' : 'o vencimento não foi falado: ficou para 30 dias');
  } else if (qt > v.length) {
    const passo = v.length > 1 ? Math.max(1, Math.round((Date.parse(v[1]) - Date.parse(v[0])) / 86400000)) : 30;
    while (v.length < qt) v.push(somarDias(v[v.length - 1], passo));
    avisos.push(`foram faladas ${qt} parcelas: as datas seguintes foram calculadas de ${passo} em ${passo} dias`);
  }
  return { forma, falada: true, vencimentos: v, parcelas: v.length, avisos };
}
/** Divide o total em partes iguais; a última fica com a sobra dos centavos. */
export function dividir(total: number, qt: number): number[] {
  const cada = Math.floor((total / qt) * 100 + 1e-6) / 100;
  return Array.from({ length: qt }, (_, i) => (i === qt - 1 ? r2(total - cada * (qt - 1)) : cada));
}

// ------------------------------------------------------------------ produto: quantidade, unidade e preço
const MEDIDA: Record<string, { tipo: 'peso' | 'volume'; f: number }> = { kg: { tipo: 'peso', f: 1 }, g: { tipo: 'peso', f: 0.001 }, t: { tipo: 'peso', f: 1000 }, L: { tipo: 'volume', f: 1 }, mL: { tipo: 'volume', f: 0.001 } };
const NOMES: Record<string, string> = { sc: 'saco', un: 'unidade', cx: 'caixa', bigbag: 'big bag', galao: 'galão', L: 'litro', t: 'tonelada' };
const nomeUn = (u: string) => NOMES[u] ?? u;
const qtdUn = (x: number, u: string) => `${num(x)} ${x > 1 && !['kg', 'g', 'mL'].includes(u) ? nomeUn(u).replace(/ão$/, 'õe').replace(/m$/, 'n') + 's' : nomeUn(u)}`;
const JUNTA = new Set(['cx', 'bigbag']); // embalagem que costuma ter várias dentro: não vale como a unidade do cadastro
export type ProdutoVoz = { nome: string; unidade: string; emb: { qtd: number; medida: string } | null };
export type ItemConvertido = { qtd: number | null; conteudo: number | null; unit: number | null; desc: number | null; total: number | null; avisos: string[] };
const num = (x: number) => String(r4(x)).split('.').map((p, i) => (i ? p : p.replace(/\B(?=(\d{3})+(?!\d))/g, '.'))).join(',');

/** Passa o que foi falado para a unidade em que o produto é comprado no cadastro. Sem certeza, deixa em branco e avisa. */
export function converterItem(i: VozItem, p: ProdutoVoz): ItemConvertido {
  const avisos: string[] = [];
  const pu = p.unidade;
  const q = positivo(i.quantidade);
  const u = i.unidade && String(i.unidade).trim() ? String(i.unidade) : null;
  // quanto tem cada embalagem: a falada; senão, a do cadastro
  const cFalado = positivo(i.conteudo);
  const mFalada = MEDIDA[String(i.conteudo_medida)] ? String(i.conteudo_medida) : null;
  const cont = cFalado && mFalada ? { q: cFalado, m: mFalada } : p.emb ? { q: p.emb.qtd, m: p.emb.medida } : null;
  let palpite = false;
  const passar = (qt: number, de: string, para: string): number | null => {
    if (de === para) return qt;
    const a = MEDIDA[de];
    const b = MEDIDA[para];
    if (a && b) return a.tipo === b.tipo ? (qt * a.f) / b.f : null;
    const c = cont ? MEDIDA[cont.m] : null;
    if (!a && b) return cont && c && c.tipo === b.tipo && (cFalado || de === pu) ? (qt * cont.q * c.f) / b.f : null;
    if (a && !b) return cont && c && c.tipo === a.tipo && (cFalado || para === pu) ? (qt * a.f) / (cont.q * c.f) : null;
    if ((JUNTA.has(de) || JUNTA.has(para)) && !(cFalado && p.emb)) return null; // caixa e big bag: não dá para saber quantas são
    palpite = true;
    return qt;
  };
  const de = u ?? pu;
  let qtd = q != null ? passar(q, de, pu) : null;
  if (q == null) avisos.push('informe a quantidade');
  else if (qtd == null) avisos.push(`foi falado ${qtdUn(q, de)} e o cadastro é em ${nomeUn(pu)}: informe a quantidade`);
  else if (de !== pu) avisos.push(palpite ? `foi falado em ${nomeUn(de)} e o cadastro é em ${nomeUn(pu)}: confira a quantidade` : `${qtdUn(q, de)} = ${qtdUn(qtd, pu)}`);
  else if (!u) avisos.push(`a unidade não foi falada: ficou em ${nomeUn(pu)}`);
  if (qtd != null) qtd = r4(qtd);

  // conteúdo desta compra, na medida do cadastro
  let conteudo: number | null = p.emb?.qtd ?? null;
  if (p.emb && cFalado && mFalada) {
    const a = MEDIDA[mFalada];
    const b = MEDIDA[p.emb.medida];
    if (b && a.tipo === b.tipo) conteudo = r4((cFalado * a.f) / b.f);
    if (conteudo !== p.emb.qtd) avisos.push(`cada ${nomeUn(pu)} com ${num(conteudo!)} ${p.emb.medida} (no cadastro é ${num(p.emb.qtd)})`);
  }

  // valores
  const desc = positivo(i.desconto);
  const falTotal = positivo(i.total);
  const preco = positivo(i.preco);
  const por = i.preco_por && String(i.preco_por).trim() ? String(i.preco_por) : de;
  let total: number | null = null;
  if (preco != null && q != null) {
    const qp = por === pu && qtd != null ? qtd : passar(q, de, por);
    if (qp != null) total = r2(preco * qp - (desc ?? 0));
    else if (falTotal == null) avisos.push(`o preço foi falado por ${nomeUn(por)}: informe o valor`);
  }
  if (falTotal != null) {
    if (total != null && Math.abs(total - falTotal) > Math.max(0.05, falTotal * 0.005)) avisos.push('o preço vezes a quantidade não dá o total falado: ficou o total');
    total = falTotal;
  }
  if (total != null && total <= 0) total = null;
  if (total == null && preco == null) avisos.push('informe o valor');
  const unit = total != null && qtd ? (total + (desc ?? 0)) / qtd : null;
  return { qtd, conteudo, unit, desc, total, avisos };
}

// ------------------------------------------------------------------ combustível
export function valoresAbastecimento(d: Pick<VozAbastecimento, 'litros' | 'preco_litro' | 'total'>): { litros: number | null; litro: number | null; total: number | null; avisos: string[] } {
  const avisos: string[] = [];
  let litros = positivo(d.litros);
  let litro = positivo(d.preco_litro);
  let total = positivo(d.total);
  if (litros == null && litro != null && total != null) {
    litros = Math.round((total / litro) * 100) / 100;
    avisos.push('os litros não foram falados: foram calculados pelo valor');
  }
  if (total == null && litro != null && litros != null) total = r2(litro * litros);
  else if (total != null && litros != null) {
    if (litro != null && Math.abs(litro * litros - total) > Math.max(0.05, total * 0.01)) avisos.push('os litros vezes o preço não dão o total falado: ficou o total');
    litro = total / litros;
  }
  return { litros, litro, total, avisos };
}

/** O aviso azul do alto da tela: o que foi falado e o que falta conferir. */
export function avisoVoz(texto: string, botao: string, conferir: string[], naoAchado: (string | null | undefined)[]): string {
  const na = [...new Set(naoAchado.map((x) => String(x ?? '').trim()).filter(Boolean))];
  const partes = [`Preenchido pela fala: nada foi gravado ainda. Confira a tela e toque em “${botao}”.`, `Você disse: “${texto}”`];
  if (na.length) partes.push(`Não achei no cadastro ou não entendi: ${na.join('; ')}.`);
  if (conferir.length) partes.push(`Confira: ${conferir.join('; ')}.`);
  return partes.join('\n');
}
