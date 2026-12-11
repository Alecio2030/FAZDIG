// V256: foto da NF de venda emitida em outro sistema (o produtor tira a nota fora e lança a venda aqui).
// A IA lê o DANFE (função ler-documento, tipo nota_venda) e a tela confere com a venda antes de gravar.
import { escolherImagem } from './fotos';
import { lerFotoDocumento } from './documentos';
import { mascaraCpfCnpj, somenteDigitos } from './formatos';
import { FAIXAS_IDADE, faixaDaIdade, type Sexo } from './faixas';
import type { FormaPreco } from './vendas';

/** V257: um item da NF já convertido para o item da venda de gado (cabeças, sexo, idade e preço). */
export type ItemNotaVenda = {
  descricao: string;
  cabecas: number | null;
  sexo: Sexo | '';
  /** início da faixa de idade ("0", "13"...); '' se a NF não diz ou não dá para saber (fêmeas "0 a 12") */
  faixa: string;
  forma: FormaPreco;
  preco: number | null;
  /** peso bruto em kg (NF em kg ou em arroba) */
  peso: number | null;
  total: number | null;
};

const num = (v: any) => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v));

/** Converte a linha da NF: unidade cabeça → preço por cabeça; KG → preço por kg vivo; arroba → preço por arroba (30 kg). */
function itemDaNota(x: any): ItemNotaVenda {
  const un = String(x?.unidade ?? '').toUpperCase().replace(/[^A-Z@]/g, '');
  const qtd = num(x?.quantidade);
  const forma: FormaPreco = un === 'KG' || un === 'KGS' ? 'kg' : un === '@' || un.startsWith('ARR') ? 'arroba' : 'cabeca';
  const sexo: Sexo | '' = x?.sexo === 'M' || x?.sexo === 'F' ? x.sexo : '';
  let faixa = '';
  const de = num(x?.idade_de);
  const ate = num(x?.idade_ate);
  if (sexo && de !== null) {
    // a faixa da NF tem de caber numa faixa do sistema (fêmeas "0 a 12" são três faixas aqui: fica para escolher)
    const f = faixaDaIdade(sexo, de);
    const cabe = ate === null ? f.ate === null : f.ate !== null && ate <= f.ate;
    if (cabe || FAIXAS_IDADE[sexo].some((y) => y.de === de && y.ate === ate)) faixa = String(f.de);
  }
  const cab = num(x?.cabecas) ?? (forma === 'cabeca' ? qtd : null);
  return {
    descricao: String(x?.descricao ?? ''),
    cabecas: cab !== null ? Math.round(cab) : null,
    sexo,
    faixa,
    forma,
    preco: num(x?.valor_unitario),
    peso: forma === 'kg' ? qtd : forma === 'arroba' && qtd !== null ? Math.round(qtd * 30 * 100) / 100 : null,
    total: num(x?.valor_total),
  };
}

export type ConferirNotaVenda = {
  /** CPF/CNPJ de quem fatura (a fazenda ou o produtor) */
  emitente?: string | null;
  /** CPF/CNPJ do comprador da venda */
  comprador?: string | null;
  /** Inscrição Estadual da fazenda do comprador */
  ieComprador?: string | null;
};

export type NotaVendaLida = {
  numero: string;
  serie: string;
  chave: string | null;
  quantidade: number | null;
  valor: number | null;
  gtas: { numero: string; serie: string; uf: string }[];
  itens: ItemNotaVenda[];
  arquivo: string | null;
  avisos: string[];
};

/** Tira (ou escolhe) a foto do DANFE e confere: emitente = quem fatura, destinatário = comprador da venda, mesma IE. */
export async function lerFotoNotaVenda(camera: boolean, c: ConferirNotaVenda): Promise<{ erro: string } | NotaVendaLida | null> {
  const r = await escolherImagem(camera, { quality: 0.8, ladoWeb: 2400 });
  if ('negado' in r) return { erro: 'Sem permissão para usar a câmera ou as fotos. Libere nas configurações do aparelho.' };
  if (!r.foto) return null;
  const res = await lerFotoDocumento('nota_venda', r.foto.base64, r.foto.mimeType);
  if ('erro' in res) return { erro: res.erro };
  const d = res.dados ?? {};
  if (d.legivel === false || !d.numero) return { erro: 'Não deu para ler a NF. Tire a foto de novo, com o DANFE inteiro e bem iluminado.' };
  const emit = somenteDigitos(d.emitente?.cnpj_cpf ?? '');
  const dest = somenteDigitos(d.destinatario?.cnpj_cpf ?? '');
  const ie = somenteDigitos(d.destinatario?.ie ?? '');
  const num = String(d.numero).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (c.emitente && emit && emit !== somenteDigitos(c.emitente))
    return { erro: `A NF nº ${num} foi emitida por ${mascaraCpfCnpj(emit)}, e esta fazenda fatura em ${mascaraCpfCnpj(c.emitente)}. Confira se a nota é desta fazenda.` };
  if (c.comprador && dest && dest !== somenteDigitos(c.comprador))
    return { erro: `A NF nº ${num} é para o CPF/CNPJ ${mascaraCpfCnpj(dest)}, e o comprador desta venda é ${mascaraCpfCnpj(c.comprador)}.` };
  if (c.ieComprador && ie && somenteDigitos(c.ieComprador) && ie !== somenteDigitos(c.ieComprador))
    return { erro: `A NF nº ${num} é para a Inscrição Estadual ${ie}, e a fazenda do comprador escolhida na venda tem a IE ${c.ieComprador}.` };
  const avisos: string[] = [];
  if (!dest) avisos.push('o CPF/CNPJ do comprador não foi lido: confira');
  if (Array.isArray(d.nao_lido) && d.nao_lido.length) avisos.push(`não deu para ler: ${d.nao_lido.join(', ')}`);
  const gtas = (Array.isArray(d.gtas) ? d.gtas : [])
    .map((g: any) => ({ numero: String(g?.numero ?? '').replace(/\D/g, ''), serie: String(g?.serie ?? '').toUpperCase().slice(0, 5), uf: String(g?.uf ?? '').toUpperCase().slice(0, 2) }))
    .filter((g: { numero: string }) => g.numero);
  return {
    numero: num,
    serie: String(d.serie ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 3),
    chave: d.chave ? somenteDigitos(String(d.chave)) : null,
    quantidade: d.quantidade_total != null ? Number(d.quantidade_total) : null,
    valor: d.valor_total != null ? Number(d.valor_total) : null,
    gtas,
    itens: (Array.isArray(d.itens) ? d.itens : []).map(itemDaNota),
    arquivo: res.arquivo,
    avisos,
  };
}

/**
 * V256: várias GTAs na NF-e: o texto vai no campo da GTA, que a nota escreve como "GTA nº <texto>." nas informações complementares.
 * Ex.: "834032 série D/ES (18 F +36); nº 834033 série D/ES (18 F +36)". Fêmeas 0-2, 3-8 e 9-12 somam 0-12, como no papel da GTA.
 */
export function textoGtasNota(gtas: { numero: string; serie: string | null; uf: string | null; quantidades: Record<string, number> }[]): string {
  const faixa: Record<string, string> = { '0': '0-12', '3': '0-12', '9': '0-12', '13': '13-24', '25': '25-36', '37': '+36' };
  const idades = (q: Record<string, number>) => {
    const soma = new Map<string, number>();
    for (const [k, v] of Object.entries(q ?? {})) {
      const n = Number(v) || 0;
      if (n <= 0) continue;
      const r = `${k[0]} ${faixa[k.slice(1)] ?? k.slice(1)}`;
      soma.set(r, (soma.get(r) ?? 0) + n);
    }
    return [...soma.entries()].map(([r, n]) => `${n} ${r}`).join(', ');
  };
  return gtas
    .map((g, i) => `${i ? 'nº ' : ''}${g.numero}${g.serie ? ` série ${g.serie}` : ''}${g.uf ? `/${g.uf}` : ''}${idades(g.quantidades) ? ` (${idades(g.quantidades)})` : ''}`)
    .join('; ');
}
