// V221: mapa do trato — o que vai em cada curral em um trato do dia, por insumo e por mistura,
// com o total de cada curral e o total do trato (para o tratador ou o vagão misturador).
import { formatarNumero } from './formatos';

export type ItemDia = { nome: string; mistura: string | null; kg_servido: number };
export type TratoDoLote = { lote: string; curral: string | null; cabecas: number; tratosDia: number; itens: ItemDia[] };

export type LinhaMapa = { nome: string; kg: number; componentes?: { nome: string; kg: number }[] };
export type CurralMapa = { curral: string; lotes: { lote: string; cabecas: number; kg: number }[]; linhas: LinhaMapa[]; total: number };
export type Mapa = { trato: number; currais: CurralMapa[]; totais: LinhaMapa[]; total: number; maxTratos: number };

const r = (x: number) => Math.round(x * 10) / 10;

/** Junta os itens: as misturas numa linha (com os componentes embaixo) e os demais insumos cada um na sua. */
function agrupar(itens: ItemDia[]): LinhaMapa[] {
  const out: LinhaMapa[] = [];
  const idx: Record<string, number> = {};
  for (const i of itens) {
    if (!(i.kg_servido > 0)) continue;
    const chave = i.mistura ? `m:${i.mistura}` : `i:${i.nome}`;
    if (idx[chave] == null) {
      idx[chave] = out.length;
      out.push(i.mistura ? { nome: i.mistura, kg: 0, componentes: [] } : { nome: i.nome, kg: 0 });
    }
    const l = out[idx[chave]];
    l.kg += i.kg_servido;
    if (i.mistura) {
      const c = l.componentes!.find((x) => x.nome === i.nome);
      if (c) c.kg += i.kg_servido;
      else l.componentes!.push({ nome: i.nome, kg: i.kg_servido });
    }
  }
  return out;
}

/** Divide o dia pelos tratos de cada dieta: o trato nº N leva 1/tratos do dia (lote com menos tratos não entra nos últimos). */
export function montarMapa(tratos: TratoDoLote[], trato: number): Mapa {
  const maxTratos = Math.max(1, ...tratos.map((t) => t.tratosDia || 1));
  const porCurral: Record<string, { curral: string; lotes: CurralMapa['lotes']; itens: ItemDia[]; total: number }> = {};
  const itensTotais: ItemDia[] = [];
  for (const t of tratos) {
    const n = Math.max(1, t.tratosDia || 1);
    if (trato > n) continue;
    const itens = t.itens.map((i) => ({ ...i, kg_servido: i.kg_servido / n }));
    const nome = t.curral ?? 'Sem curral';
    const c = (porCurral[nome] ??= { curral: nome, lotes: [], itens: [], total: 0 });
    const kgLote = itens.reduce((s, i) => s + i.kg_servido, 0);
    c.lotes.push({ lote: t.lote, cabecas: t.cabecas, kg: r(kgLote) });
    c.itens.push(...itens);
    c.total += kgLote;
    itensTotais.push(...itens);
  }
  const currais: CurralMapa[] = Object.values(porCurral)
    .map((c) => ({ curral: c.curral, lotes: c.lotes, total: r(c.total), linhas: agrupar(c.itens).map(arred) }))
    .sort((a, b) => a.curral.localeCompare(b.curral, 'pt-BR', { numeric: true }));
  const totais = agrupar(itensTotais).map(arred);
  return { trato, currais, totais, total: r(itensTotais.reduce((s, i) => s + i.kg_servido, 0)), maxTratos };
}

function arred(l: LinhaMapa): LinhaMapa {
  return { nome: l.nome, kg: r(l.kg), componentes: l.componentes?.map((c) => ({ nome: c.nome, kg: r(c.kg) })) };
}

/** Texto do mapa para mandar ao tratador (WhatsApp etc.). */
export function textoMapa(m: Mapa, dataBr: string): string {
  const kg = (x: number) => `${formatarNumero(x, 1)} kg`;
  const linhas: string[] = [`MAPA DO TRATO ${m.trato} de ${m.maxTratos} – ${dataBr}`, ''];
  for (const c of m.currais) {
    linhas.push(`▶ ${c.curral} (${c.lotes.map((l) => `${l.lote}: ${formatarNumero(l.cabecas)} cab.`).join('; ')})`);
    for (const l of c.linhas) {
      linhas.push(`• ${l.nome}: ${kg(l.kg)}`);
      for (const x of l.componentes ?? []) linhas.push(`    – ${x.nome}: ${kg(x.kg)}`);
    }
    linhas.push(`  Total do curral: ${kg(c.total)}`, '');
  }
  linhas.push('TOTAL DO TRATO');
  for (const l of m.totais) {
    linhas.push(`• ${l.nome}: ${kg(l.kg)}`);
    for (const x of l.componentes ?? []) linhas.push(`    – ${x.nome}: ${kg(x.kg)}`);
  }
  linhas.push(`Total: ${kg(m.total)} (matéria natural)`);
  return linhas.join('\n');
}

/** Escala da leitura de cocho (nota de 0 a 4) e o ajuste no trato. */
export const NOTAS_COCHO = [
  { valor: '0', rotulo: '0 · Lambido', ajuste: '+10%', texto: 'Cocho limpo e lambido: faltou comida' },
  { valor: '1', rotulo: '1 · Vazio', ajuste: '+5%', texto: 'Vazio, sem lamber: quase no ponto' },
  { valor: '2', rotulo: '2 · Pouca sobra', ajuste: '0', texto: 'Pouca sobra (até 5%): no ponto' },
  { valor: '3', rotulo: '3 · Sobra', ajuste: '−5%', texto: 'Sobra de 5 a 10%' },
  { valor: '4', rotulo: '4 · Muita sobra', ajuste: '−10%', texto: 'Mais de 10% de sobra' },
];
