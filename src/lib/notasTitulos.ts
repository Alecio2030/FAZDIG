// V307 – Consulta de contas pelo fornecedor (ou cliente): o nome uma vez só no cabeçalho e, abaixo, cada compra/nota com
// nº da compra, nº da NF, data e valor da NF e as parcelas (vencimento, valor e a data do pagamento). Partes puras.
import { doBanco } from './datas';
import { formatarMoeda } from './formatos';
import { comSigla, numeroCompra } from './numeroCompra';
import { filtrarAbertos, r2, saldoTitulo, textoPrazo, um, type FiltroAbertos, type TipoTitulo, type Titulo } from './titulos';

export type TituloNota = Titulo & { created_at?: string; data_pagamento?: string | null; compra?: any; venda?: any; /** baixas do título ainda sem data de pagamento ou pago em parte */ baixas?: { data: string; situacao: string }[] };

export type ParcelaNota = { id: string; rotulo: string; vencimento: string; valor: number; situacao: string; pago: boolean; vencida: boolean };
export type Nota = {
  chave: string;
  origem: 'compra' | 'venda' | 'financiamento' | 'avulso';
  origemId: string | null;
  /** "Compra nº FG 124", "Venda nº 8", "Financiamento nº 7 (contrato 69861)" ou a descrição do lançamento */
  nome: string;
  /** só o número, para a coluna da impressão */
  numero: string;
  documento: string | null;
  data: string | null;
  valor: number;
  /** compra no cartão: o título está no nome do cartão; aqui, de quem comprou */
  compradoDe: string | null;
  parcelas: ParcelaNota[];
  /** parcelas da mesma nota fora do período pedido */
  fora: number;
  /** V315: "2 parcelas já pagas" ou "1 parcela em aberto", quando a consulta pediu sem elas */
  outras: string | null;
};
export type GrupoNotas = { chave: string; nome: string; notas: Nota[]; aberto: number; vencido: number; pago: number };

const igual = (a?: string | null, b?: string | null) => (a ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === (b ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const chaveNota = (t: TituloNota) =>
  t.compra_id ? `c${t.compra_id}` : t.venda_id ? `v${t.venda_id}` : t.financiamento_id ? `f${t.financiamento_id}` : Number(t.total_parcelas) > 1 && t.created_at ? `a${t.created_at}|${t.descricao ?? ''}` : `t${t.id}`;

/** "Pago em 12/11/2026", "Pago em 24/12/2026 (aguardando aprovação)" ou o prazo ("Vence em 5 dias"). */
export function situacaoParcela(t: TituloNota, tipo: TipoTitulo): string {
  const P = tipo === 'receber' ? 'Recebido' : 'Pago';
  const bs = [...(t.baixas ?? [])].sort((a, b) => a.data.localeCompare(b.data));
  const ultima = bs[bs.length - 1];
  const espera = bs.some((b) => b.situacao === 'pendente') ? ' (aguardando aprovação)' : '';
  if (t.situacao === 'pago') {
    const d = t.data_pagamento ?? ultima?.data;
    return d ? `${P} em ${doBanco(d)}${espera}` : P;
  }
  const prazo = textoPrazo({ ...t, situacao: 'aberto', tipo });
  if (t.situacao === 'parcial') return `${P} em parte: ${formatarMoeda(Number(t.valor_pago))}${ultima ? ` em ${doBanco(ultima.data)}` : ''}${espera} · falta ${formatarMoeda(saldoTitulo(t))} · ${prazo}`;
  return prazo;
}

/**
 * Junta os títulos por fornecedor/cliente e por nota. `todos` traz todas as parcelas dos fornecedores; entram só as notas
 * que têm ao menos um dos títulos `escolhidos`. Com período, lista as parcelas que vencem nele e conta as de fora.
 */
export function montarNotas(todos: TituloNota[], escolhidos: Set<string>, tipo: TipoTitulo, hoje: string, de?: string | null, ate?: string | null, sit: FiltroAbertos = 'com'): GrupoNotas[] {
  const pessoas = new Map<string, { nome: string; notas: Map<string, TituloNota[]> }>();
  for (const t of todos) {
    if (t.situacao === 'cancelado') continue;
    const pk = t.pessoa_id ?? '-';
    const p = pessoas.get(pk) ?? { nome: um(t.pessoa)?.nome ?? (tipo === 'receber' ? 'Sem cliente informado' : 'Sem fornecedor informado'), notas: new Map() };
    const nk = chaveNota(t);
    p.notas.set(nk, [...(p.notas.get(nk) ?? []), t]);
    pessoas.set(pk, p);
  }
  const grupos: GrupoNotas[] = [];
  for (const [pk, p] of pessoas) {
    const g: GrupoNotas = { chave: pk, nome: p.nome, notas: [], aberto: 0, vencido: 0, pago: 0 };
    for (const [nk, ts] of p.notas) {
      if (!ts.some((t) => escolhidos.has(t.id))) continue;
      const ordem = ts.sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento) || a.numero - b.numero);
      const noPeriodo = ordem.filter((t) => !(de && t.data_vencimento < de) && !(ate && t.data_vencimento > ate));
      const dentro = filtrarAbertos(noPeriodo, sit);
      const no = noPeriodo.length - dentro.length;
      if (!dentro.length) continue;
      const t0 = ordem[0];
      const compra = um(t0.compra);
      const venda = um(t0.venda);
      const soma = r2(ordem.reduce((s, t) => s + Number(t.valor), 0));
      const docs = [...new Set(ordem.map((t) => t.documento).filter(Boolean))];
      const base = { chave: nk, data: t0.data_emissao ?? null, valor: soma, documento: docs.join(', ') || null, compradoDe: null as string | null, numero: '—' };
      const nota: Nota = {
        ...base,
        origem: 'avulso',
        origemId: null,
        // o nome do fornecedor já está no cabeçalho: não repete quando a descrição é só ele
        nome: [tipo === 'receber' ? 'Sem venda' : 'Sem compra', igual(t0.descricao, p.nome) ? null : comSigla(t0.descricao, { id: t0.fazenda_id })].filter(Boolean).join(' · '),
        parcelas: dentro.map((t) => ({
          id: t.id,
          rotulo: t.intermediaria ? `Int. ${t.parcela}/${t.total_parcelas}` : Number(t.total_parcelas) > 1 ? `${t.parcela}/${t.total_parcelas}` : / – entrada$/.test(t.descricao ?? '') ? 'Entrada' : 'Única',
          vencimento: t.data_vencimento,
          valor: Number(t.valor),
          situacao: situacaoParcela(t, tipo),
          pago: t.situacao === 'pago',
          vencida: t.situacao !== 'pago' && t.data_vencimento < hoje,
        })),
        fora: ordem.length - noPeriodo.length,
        outras: no ? `${no} ${no === 1 ? 'parcela' : 'parcelas'} ${sit === 'sem' ? 'em aberto' : `já ${tipo === 'receber' ? 'recebida' : 'paga'}${no === 1 ? '' : 's'}`}` : null,
      };
      if (t0.compra_id) {
        nota.origem = 'compra';
        nota.origemId = t0.compra_id;
        nota.numero = numeroCompra(compra?.numero, compra?.fazenda_id ?? t0.fazenda_id);
        nota.nome = `Compra nº ${nota.numero}`;
      } else if (t0.venda_id) {
        nota.origem = 'venda';
        nota.origemId = t0.venda_id;
        nota.numero = String(venda?.numero ?? '?');
        nota.nome = `Venda nº ${nota.numero}`;
      } else if (t0.financiamento_id) {
        nota.origem = 'financiamento';
        nota.origemId = t0.financiamento_id;
        nota.nome = (t0.descricao ?? 'Financiamento').replace(/\s*[–-]\s*(parcela|intermedi).*$/i, '');
      }
      const doc = compra ?? venda;
      if (doc) {
        nota.documento = doc.numero_documento ?? null;
        nota.data = doc.data ?? nota.data;
        if (doc.valor_total != null) nota.valor = Number(doc.valor_total);
      }
      if (compra?.pessoa_id && compra.pessoa_id !== t0.pessoa_id) nota.compradoDe = um(compra.fornecedor)?.nome ?? null;
      g.notas.push(nota);
      for (const t of dentro) {
        const falta = t.situacao === 'pago' ? 0 : saldoTitulo(t);
        g.aberto = r2(g.aberto + falta);
        if (t.data_vencimento < hoje) g.vencido = r2(g.vencido + falta);
        g.pago = r2(g.pago + Number(t.valor_pago ?? 0));
      }
    }
    if (g.notas.length) grupos.push({ ...g, notas: g.notas.sort((a, b) => (a.data ?? '').localeCompare(b.data ?? '') || a.nome.localeCompare(b.nome)) });
  }
  return grupos.sort((a, b) => a.nome.localeCompare(b.nome));
}

/** Linhas da impressão: os dados da nota só na 1ª parcela. */
export function linhasImpressao(g: GrupoNotas): (string | null)[][] {
  return g.notas.flatMap((n) =>
    n.parcelas.map((p, k) => [
      ...(k === 0
        ? [n.origem === 'compra' || n.origem === 'venda' ? `${n.numero}${n.compradoDe ? ` (de ${n.compradoDe})` : ''}` : n.nome, n.documento ?? '—', doBanco(n.data) || '—', formatarMoeda(n.valor)]
        : ['', '', '', '']),
      p.rotulo,
      doBanco(p.vencimento),
      formatarMoeda(p.valor),
      `${p.situacao}${k === n.parcelas.length - 1 ? `${n.outras ? ` · mais ${n.outras}` : ''}${n.fora ? ` · mais ${n.fora} fora do período` : ''}` : ''}`,
    ]),
  );
}
