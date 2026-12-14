// V263: Mercado dos Dados Econômicos — preços (Conab, Cooabriel e os informados pelo Produtor), índices do Banco Central e relações de troca.
import { consulta, supabase } from './supabase';

export type Unidade = '@' | 'sc' | 'litro' | 'cab';
export type ProdutoMercado = {
  chave: string;
  nome: string;
  unidade: Unidade;
  /** kg por unidade (preço da Conab é por kg): @ = 15, saca = 60 (arroz e açúcar 50), litro = 1 */
  kg?: number;
  /** produtos da Conab (id_produto), na ordem de preferência */
  conab?: number[];
  /** conilon: cotação da Cooabriel/informada em Agrícola › Cotação */
  cooabriel?: boolean;
  /** preço por cabeça (informado), com peso médio opcional para mostrar @ e kg */
  cabeca?: boolean;
};

export const PRODUTOS: ProdutoMercado[] = [
  { chave: 'boi_gordo', nome: 'Boi gordo', unidade: '@', kg: 15, conab: [4193] },
  { chave: 'vaca_gorda', nome: 'Vaca gorda', unidade: '@', kg: 15 },
  { chave: 'novilha_gorda', nome: 'Novilha gorda', unidade: '@', kg: 15 },
  { chave: 'bezerro', nome: 'Bezerro', unidade: 'cab', cabeca: true },
  { chave: 'boi_magro', nome: 'Boi magro', unidade: 'cab', cabeca: true },
  { chave: 'leite', nome: 'Leite', unidade: 'litro', kg: 1, conab: [6542] },
  { chave: 'cafe_conilon', nome: 'Café conilon', unidade: 'sc', kg: 60, cooabriel: true },
  { chave: 'cafe_arabica', nome: 'Café arábica', unidade: 'sc', kg: 60, conab: [11195, 11232] },
  { chave: 'milho', nome: 'Milho', unidade: 'sc', kg: 60, conab: [4742] },
  { chave: 'soja', nome: 'Soja', unidade: 'sc', kg: 60, conab: [4744] },
  { chave: 'feijao', nome: 'Feijão (cores)', unidade: 'sc', kg: 60, conab: [8778, 8777] },
  { chave: 'arroz', nome: 'Arroz em casca', unidade: 'sc', kg: 50, conab: [4685, 11159] },
  { chave: 'algodao', nome: 'Algodão em pluma', unidade: '@', kg: 15, conab: [11182] },
  { chave: 'cacau', nome: 'Cacau', unidade: '@', kg: 15, conab: [11953] },
  { chave: 'acucar', nome: 'Açúcar', unidade: 'sc', kg: 50 },
];

export const ROTULO_UNIDADE: Record<Unidade, string> = { '@': 'por @', sc: 'por saca', litro: 'por litro', cab: 'por cabeça' };

/** Estados vizinhos, do mais perto para o mais longe: sem preço na UF, vale o vizinho que tiver. */
const VIZINHOS: Record<string, string[]> = {
  ES: ['MG', 'BA', 'RJ', 'SP', 'GO'], MG: ['SP', 'GO', 'BA', 'ES', 'RJ', 'MS', 'DF'], SP: ['MG', 'PR', 'MS', 'RJ', 'GO'],
  RJ: ['MG', 'SP', 'ES'], BA: ['MG', 'GO', 'TO', 'PI', 'PE', 'SE', 'ES'], GO: ['DF', 'MG', 'MT', 'MS', 'TO', 'BA'], DF: ['GO', 'MG'],
  MT: ['MS', 'GO', 'RO', 'TO', 'PA'], MS: ['MT', 'GO', 'SP', 'PR', 'MG'], PR: ['SP', 'SC', 'MS'], SC: ['PR', 'RS'], RS: ['SC', 'PR'],
  TO: ['GO', 'MA', 'PA', 'BA', 'MT'], PA: ['TO', 'MA', 'MT', 'AP', 'AM'], MA: ['PI', 'TO', 'PA'], PI: ['MA', 'CE', 'BA', 'PE'],
  CE: ['PI', 'RN', 'PB', 'PE'], RN: ['PB', 'CE'], PB: ['RN', 'PE', 'CE'], PE: ['PB', 'AL', 'BA', 'PI', 'CE'], AL: ['PE', 'SE', 'BA'],
  SE: ['AL', 'BA'], RO: ['MT', 'AC', 'AM'], AC: ['RO', 'AM'], AM: ['RO', 'PA', 'RR', 'AC'], RR: ['AM'], AP: ['PA'],
};
export const UFS = Object.keys(VIZINHOS).sort();

/** Preço da Conab mais velho que isto não vale (a Conab às vezes para de cotar um produto num estado). */
const MAX_DIAS_CONAB = 45;

export type LinhaConab = { id_produto: number; uf: string; produto: string; classificacao: string | null; semana_fim: string; preco_kg: number; preco_kg_anterior: number | null };
export type Informado = { chave: string; preco: number; peso_kg: number | null; data: string };
export type Indice = { serie: number; nome: string; unidade: string; data: string; valor: number; data_anterior: string | null; valor_anterior: number | null };
export type Cotacao = { preco: number; fonte: string; data: string; tipo: string };

export type PrecoMercado = {
  produto: ProdutoMercado;
  preco: number | null;
  /** variação em % sobre a semana anterior (Conab) */
  variacao: number | null;
  /** de onde veio: texto curto para a tela */
  fonte: string;
  data: string | null;
  informado: Informado | null;
  /** cabeça com peso médio informado: preço por @ (30 kg vivo) e por kg */
  porArroba: number | null;
  porKg: number | null;
};

export type DadosMercado = { conab: LinhaConab[]; informados: Informado[]; indices: Indice[]; cotacao: Cotacao | null; atualizado: string | null; ufPadrao: string };

export async function lerMercado(): Promise<DadosMercado> {
  const ids = PRODUTOS.flatMap((p) => p.conab ?? []);
  const [conab, informados, indices, cot, buscas, fz] = await Promise.all([
    consulta<any[]>(supabase.from('mercado_conab').select('id_produto, uf, produto, classificacao, semana_fim, preco_kg, preco_kg_anterior').in('id_produto', ids)),
    consulta<any[]>(supabase.from('mercado_informados').select('chave, preco, peso_kg, data')),
    consulta<any[]>(supabase.from('mercado_indices').select('serie, nome, unidade, data, valor, data_anterior, valor_anterior')),
    consulta<any[]>(supabase.from('cafe_cotacoes').select('preco, fonte, data, tipo, origem').order('data', { ascending: false }).limit(20)),
    consulta<any[]>(supabase.from('mercado_buscas').select('em').eq('ok', true).order('em', { ascending: false }).limit(1)).catch(() => []),
    consulta<any[]>(supabase.from('fazendas').select('uf').eq('ativa', true).eq('tipo', 'fazenda')),
  ]);
  // cotação de referência do conilon: a mais nova; no mesmo dia, a informada à mão, depois a Cooabriel, tipo 7 primeiro
  const peso = (c: any) => (c.origem === 'manual' ? 0 : /cooabriel/i.test(c.fonte) ? 1 : 2) * 10 + (c.tipo === '7' ? 0 : 1);
  const melhor = [...cot].sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : peso(a) - peso(b)))[0];
  const contagem: Record<string, number> = {};
  for (const f of fz) if (f.uf) contagem[f.uf] = (contagem[f.uf] ?? 0) + 1;
  const ufPadrao = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'ES';
  return {
    conab: conab.map((c) => ({ ...c, preco_kg: Number(c.preco_kg), preco_kg_anterior: c.preco_kg_anterior == null ? null : Number(c.preco_kg_anterior) })),
    informados: informados.map((i) => ({ ...i, preco: Number(i.preco), peso_kg: i.peso_kg == null ? null : Number(i.peso_kg) })),
    indices: indices.map((i) => ({ ...i, valor: Number(i.valor), valor_anterior: i.valor_anterior == null ? null : Number(i.valor_anterior) })).sort((a, b) => ORDEM_INDICES.indexOf(a.serie) - ORDEM_INDICES.indexOf(b.serie)),
    cotacao: melhor ? { preco: Number(melhor.preco), fonte: melhor.fonte, data: melhor.data, tipo: melhor.tipo } : null,
    atualizado: buscas[0]?.em ?? null,
    ufPadrao,
  };
}

const ORDEM_INDICES = [1, 432, 4389, 433, 13522, 188, 189];

const diasDesde = (iso: string) => (Date.now() - new Date(`${iso}T12:00:00`).getTime()) / 86400000;

/** Preço de cada produto para a UF: informado > Conab da UF > Conab do vizinho > (conilon) Cooabriel. */
export function precosParaUF(d: DadosMercado, uf: string): PrecoMercado[] {
  return PRODUTOS.map((p) => {
    const inf = d.informados.find((i) => i.chave === p.chave) ?? null;
    const base: PrecoMercado = { produto: p, preco: null, variacao: null, fonte: 'Sem preço: toque para informar o da sua praça', data: null, informado: inf, porArroba: null, porKg: null };
    if (inf) {
      const r = { ...base, preco: inf.preco, fonte: 'Informado por você', data: inf.data };
      if (p.cabeca && inf.peso_kg) {
        r.porArroba = inf.preco / (inf.peso_kg / 30);
        r.porKg = inf.preco / inf.peso_kg;
      }
      return r;
    }
    if (p.cooabriel && d.cotacao) return { ...base, preco: d.cotacao.preco, fonte: `${d.cotacao.fonte}, tipo ${d.cotacao.tipo}`, data: d.cotacao.data };
    if (p.conab?.length && p.kg) {
      for (const u of [uf, ...(VIZINHOS[uf] ?? [])]) {
        const l = p.conab
          .map((id) => d.conab.find((c) => c.id_produto === id && c.uf === u && diasDesde(c.semana_fim) <= MAX_DIAS_CONAB))
          .find(Boolean);
        if (l) {
          return {
            ...base,
            preco: l.preco_kg * p.kg,
            variacao: l.preco_kg_anterior ? ((l.preco_kg - l.preco_kg_anterior) / l.preco_kg_anterior) * 100 : null,
            fonte: `Conab ${u}${u === uf ? '' : ' (vizinho)'}, semana até`,
            data: l.semana_fim,
          };
        }
      }
    }
    return base;
  });
}

export type RelacaoTroca = { nome: string; valor: number | null; texto: string; falta: string | null };

/** Relações de troca com os preços da UF. Boi gordo de 16,5 @ (o peso usual nessa conta). */
export function relacoesTroca(precos: PrecoMercado[]): RelacaoTroca[] {
  const p = (k: string) => precos.find((x) => x.produto.chave === k)?.preco ?? null;
  const boi = p('boi_gordo');
  const bez = p('bezerro');
  const magro = p('boi_magro');
  const soja = p('soja');
  const milho = p('milho');
  const leite = p('leite');
  const r = (nome: string, valor: number | null, texto: string, falta: string[]): RelacaoTroca => ({ nome, valor, texto, falta: valor == null ? `Falta o preço: ${falta.join(' e ')}` : null });
  return [
    r('Boi gordo × bezerro', boi && bez ? (boi * 16.5) / bez : null, 'bezerros por boi gordo de 16,5 @', [...(boi ? [] : ['boi gordo']), ...(bez ? [] : ['bezerro'])]),
    r('Boi magro × bezerro', magro && bez ? magro / bez : null, 'bezerros por boi magro', [...(magro ? [] : ['boi magro']), ...(bez ? [] : ['bezerro'])]),
    r('Boi × soja', boi && soja ? boi / soja : null, 'sacas de soja por @ de boi', [...(boi ? [] : ['boi gordo']), ...(soja ? [] : ['soja'])]),
    r('Boi × milho', boi && milho ? boi / milho : null, 'sacas de milho por @ de boi', [...(boi ? [] : ['boi gordo']), ...(milho ? [] : ['milho'])]),
    r('Leite × milho', leite && milho ? milho / leite : null, 'litros de leite para pagar 1 saca de milho', [...(leite ? [] : ['leite']), ...(milho ? [] : ['milho'])]),
  ];
}

export async function salvarPrecoInformado(chave: string, preco: number | null, peso: number | null): Promise<void> {
  const { error } = await supabase.rpc('salvar_preco_informado', { p_chave: chave, p_preco: preco ?? 0, p_peso: peso });
  if (error) throw error;
}

/** "Buscar agora": a função mercado traz a Conab e o Banco Central (leva uns 15 segundos). */
export async function buscarMercadoAgora(): Promise<{ conab: boolean; bcb: boolean; erro?: string }> {
  const { data, error } = await supabase.functions.invoke('mercado', { body: { acao: 'atualizar' } });
  if (error) return { conab: false, bcb: false, erro: 'Não foi possível buscar agora. Tente de novo em instantes.' };
  const d = data as any;
  return { conab: !!d?.conab?.ok, bcb: !!d?.bcb?.ok, erro: d?.erro };
}

/** Índice para a tela: dólar com 4 casas; taxas em %. Mensais mostram o mês; o dólar, o dia. */
export function textoIndice(i: Indice): { valor: string; quando: string } {
  const casas = i.serie === 1 ? 4 : 2;
  const v = i.valor.toFixed(casas).replace('.', ',');
  const [a, m, dd] = i.data.split('-');
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const quando = i.serie === 1 ? `fechamento de ${dd}/${m}` : i.serie === 432 ? 'meta vigente' : i.serie === 4389 ? `em ${dd}/${m}` : `${meses[Number(m) - 1]}/${a}`;
  return { valor: i.serie === 1 ? v : `${v}%`, quando };
}
