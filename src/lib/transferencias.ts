// V297: transferência entre fazendas: foto da NF, GTAs e busca dos animais pelo brinco ou registro.
// Os valores da NF não entram: vale o custo médio do estoque ou o valor do bem no imobilizado.
import { escolherImagem } from './fotos';
import { lerFotoDocumento } from './documentos';
import { consulta, supabase } from './supabase';
import { lerFaixaBrincos } from './contratoParceria';
import { faixaDaIdade, FAIXAS_IDADE, type Sexo } from './faixas';
import { mesesEntre } from './rebanho';
import { mascaraCpfCnpj, somenteDigitos } from './formatos';

export type FazendaFiscal = { id: string; nome: string; doc: string; ie: string; codigo: string };
export type GtaTransf = { numero: string; serie: string; uf: string; arquivo: string | null };
export type ItemGadoTransf = {
  chave: string; quantidade: string; sexo: Sexo | ''; faixa: string; racaId: string | null; brincos: string;
  /** animais achados no cadastro da fazenda de origem */
  animais: string[];
  /** brincos que não estão no cadastro: o animal vai identificado com eles */
  novos: string[];
  info: string; loteOrigem: string | null; loteDestino: string | null;
};
let cont = 0;
export const itemGadoTransfVazio = (m: Partial<ItemGadoTransf> = {}): ItemGadoTransf => ({
  chave: `tg${Date.now()}_${cont++}`, quantidade: '', sexo: '', faixa: '', racaId: null, brincos: '', animais: [], novos: [], info: '', loteOrigem: null, loteDestino: null, ...m,
});

const limpo = (t: any) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const numero = (v: any) => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? null : Number(v));

/** CPF/CNPJ (sem ele, o do Produtor), Inscrição Estadual e Código do Estabelecimento de cada fazenda. */
export async function fazendasFiscais(): Promise<FazendaFiscal[]> {
  const [f, p] = await Promise.all([
    consulta<any[]>(supabase.from('fazendas').select('id, nome, cpf_cnpj, inscricao_estadual, inscricao_defesa').eq('ativa', true).eq('tipo', 'fazenda')),
    supabase.from('produtor').select('cpf_cnpj').order('created_at').limit(1).maybeSingle(),
  ]);
  return f.map((x) => ({
    id: x.id, nome: String(x.nome).replace(/\s+/g, ' ').trim(), doc: somenteDigitos(x.cpf_cnpj || (p.data as any)?.cpf_cnpj || ''),
    ie: somenteDigitos(x.inscricao_estadual ?? ''), codigo: somenteDigitos(x.inscricao_defesa ?? ''),
  }));
}

export type NotaTransf = {
  numero: string; serie: string; chave: string; data: string | null; paraId: string | null; arquivo: string | null; avisos: string[]; gtas: GtaTransf[];
  itens: { descricao: string; unidade: string; quantidade: number | null; cabecas: number | null; sexo: Sexo | ''; faixa: string }[];
};

/** Foto do DANFE da transferência: confere quem emitiu e acha a fazenda de destino pela Inscrição Estadual. */
export async function lerNotaTransferencia(camera: boolean, origemId: string, fazendas: FazendaFiscal[]): Promise<{ erro: string } | NotaTransf | null> {
  const r = await escolherImagem(camera, { quality: 0.8, ladoWeb: 2400 });
  if ('negado' in r) return { erro: 'Sem permissão para usar a câmera ou as fotos. Libere nas configurações do aparelho.' };
  if (!r.foto) return null;
  const res = await lerFotoDocumento('nota_venda', r.foto.base64, r.foto.mimeType);
  if ('erro' in res) return { erro: res.erro };
  const d = res.dados ?? {};
  if (d.legivel === false || !d.numero) return { erro: 'Não deu para ler a NF. Tire a foto de novo, com o DANFE inteiro e bem iluminado.' };
  const num = String(d.numero).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const origem = fazendas.find((f) => f.id === origemId);
  const [emit, emitIe, dest, destIe] = [d.emitente?.cnpj_cpf, d.emitente?.ie, d.destinatario?.cnpj_cpf, d.destinatario?.ie].map((x) => somenteDigitos(String(x ?? '')));
  if (origem?.doc && emit && emit !== origem.doc) return { erro: `A NF nº ${num} foi emitida por ${mascaraCpfCnpj(emit)}, e esta fazenda é do CPF/CNPJ ${mascaraCpfCnpj(origem.doc)}. Confira se é a nota desta transferência.` };
  if (origem?.ie && emitIe && emitIe !== origem.ie) {
    const outra = fazendas.find((f) => f.ie === emitIe);
    if (outra) return { erro: `A NF nº ${num} saiu da ${outra.nome}. Abra o sistema nessa fazenda para lançar a transferência.` };
  }
  const avisos: string[] = [];
  const para = fazendas.find((f) => f.id !== origemId && !!f.ie && f.ie === destIe) ?? null;
  if (!para) avisos.push('a fazenda de destino não foi achada pela Inscrição Estadual: escolha abaixo');
  else if (dest && para.doc && dest !== para.doc) avisos.push('o CPF/CNPJ do destino é diferente do cadastro da fazenda: confira');
  if (Array.isArray(d.nao_lido) && d.nao_lido.length) avisos.push(`não deu para ler: ${d.nao_lido.join(', ')}`);
  const itens = (Array.isArray(d.itens) ? d.itens : []).map((x: any) => {
    const sexo: Sexo | '' = x?.sexo === 'M' || x?.sexo === 'F' ? x.sexo : '';
    const de = numero(x?.idade_de);
    const ate = numero(x?.idade_ate);
    let faixa = '';
    if (sexo && de !== null) {
      // fêmeas "0 a 12" são três faixas aqui: fica para escolher
      const f = faixaDaIdade(sexo, de);
      if ((ate === null ? f.ate === null : f.ate !== null && ate <= f.ate) || FAIXAS_IDADE[sexo].some((y) => y.de === de && y.ate === ate)) faixa = String(f.de);
    }
    const un = String(x?.unidade ?? '').toUpperCase().replace(/[^A-Z@]/g, '');
    const q = numero(x?.quantidade);
    const porCabeca = !['KG', 'KGS', '@'].includes(un) && !un.startsWith('ARR');
    return { descricao: String(x?.descricao ?? ''), unidade: un, quantidade: q, cabecas: numero(x?.cabecas) ?? (porCabeca ? q : null), sexo, faixa };
  });
  return {
    numero: num, serie: String(d.serie ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 3), chave: somenteDigitos(String(d.chave ?? '')),
    data: /^\d{4}-\d{2}-\d{2}$/.test(d.data_emissao ?? '') ? d.data_emissao : null, paraId: para?.id ?? null, arquivo: res.arquivo, avisos, itens,
    gtas: (Array.isArray(d.gtas) ? d.gtas : [])
      .map((g: any) => ({ numero: String(g?.numero ?? '').replace(/\D/g, ''), serie: String(g?.serie ?? '').toUpperCase().slice(0, 5), uf: String(g?.uf ?? '').toUpperCase().slice(0, 2), arquivo: null }))
      .filter((g: GtaTransf) => g.numero),
  };
}

/** O cadastro cujo nome (ou código) aparece na descrição da nota; o nome mais comprido ganha. */
export function acharPelaDescricao<T extends { nome: string; codigo?: string | null }>(descricao: string, lista: T[]): T | null {
  const d = ` ${limpo(descricao)} `;
  let melhor: T | null = null;
  let tamanho = 0;
  for (const x of lista) {
    const n = limpo(x.nome);
    const c = limpo(x.codigo);
    const achou = (n.length >= 3 && (d.includes(` ${n} `) || (d.trim().length >= 5 && ` ${n} `.includes(d)))) || (c.length >= 4 && d.includes(` ${c} `));
    if (achou && n.length > tamanho) {
      melhor = x;
      tamanho = n.length;
    }
  }
  return melhor;
}

/**
 * Brincos ou registros digitados ("001 a 020, SCS1"): acha os animais na fazenda de origem e separa um item
 * para cada sexo, idade e raça. O que não está no cadastro vai como brinco novo do primeiro item.
 */
export async function itensPelosBrincos(it: ItemGadoTransf, origemId: string, dataIso: string): Promise<{ erro: string } | ItemGadoTransf[]> {
  const partes = it.brincos.split(/[,;\n]+/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (!partes.length) return [{ ...it, animais: [], novos: [], info: '' }];
  const ids: string[] = [];
  const nums: number[] = []; // "nº 123": animal sem brinco, pelo número do sistema
  for (const p of partes) {
    const n = /^n[ºo°.]\s*(\d+)$/i.exec(p);
    if (n) {
      nums.push(Number(n[1]));
      continue;
    }
    const f = lerFaixaBrincos(p);
    if ('brincos' in f) ids.push(...f.brincos);
    else if (/ (a|ao|até|-) /i.test(p)) return { erro: f.erro };
    else ids.push(p.toUpperCase()); // registro completo
  }
  const unicos = [...new Set(ids)];
  const achados = new Map<string, any>();
  const formas = [...new Set([...unicos, ...partes])];
  for (let i = 0; i < formas.length; i += 100) {
    const l = formas.slice(i, i + 100);
    const base = () => supabase.from('animais').select(CAMPOS_GADO).eq('fazenda_id', origemId).eq('situacao', 'ativo');
    const [a, b] = await Promise.all([consulta<any[]>(base().in('brinco', l)), consulta<any[]>(base().in('registro', l))]);
    for (const x of [...a, ...b]) achados.set(x.id, x);
  }
  for (let i = 0; i < nums.length; i += 100) {
    const l = nums.slice(i, i + 100);
    const c = await consulta<any[]>(supabase.from('animais').select(CAMPOS_GADO).eq('fazenda_id', origemId).eq('situacao', 'ativo').in('numero_interno', l));
    for (const x of c) achados.set(x.id, x);
    const nao = l.filter((n) => !c.some((x) => x.numero_interno === n));
    if (nao.length) return { erro: `Não há animal com o nº ${nao.join(', ')} do sistema nesta fazenda.` };
  }
  const lista = [...achados.values()];
  const tem = new Set(lista.flatMap((x) => [String(x.brinco ?? '').toUpperCase(), String(x.registro ?? '').toUpperCase()]));
  const novos = unicos.filter((x) => !tem.has(x));
  return separarItens(lista, novos, it, dataIso);
}

/** Lote inteiro: todos os animais dele, com ou sem brinco, próprios ou de parceiro, um item para cada sexo, idade e raça. */
export async function itensDoLote(it: ItemGadoTransf, origemId: string, dataIso: string): Promise<{ erro: string } | ItemGadoTransf[]> {
  const lista: any[] = [];
  for (let de = 0; ; de += 1000) {
    const l = await consulta<any[]>(
      supabase.from('animais').select(CAMPOS_GADO).eq('fazenda_id', origemId).eq('situacao', 'ativo').eq('lote_id', it.loteOrigem!).order('numero_interno').range(de, de + 999),
    );
    lista.push(...l);
    if (l.length < 1000) break;
  }
  if (!lista.length) return { erro: 'Este lote não tem animais no cadastro. Informe a quantidade, o sexo, a idade e a raça.' };
  return separarItens(lista, [], { ...it, quantidade: '' }, dataIso);
}

const CAMPOS_GADO = 'id, numero_interno, brinco, registro, nome, sexo, raca_id, data_nascimento, controle_genealogico, lote_id, dono_tipo';

function separarItens(lista: any[], novos: string[], it: ItemGadoTransf, dataIso: string): ItemGadoTransf[] {
  const grupos = new Map<string, any[]>();
  for (const x of lista) {
    const sexo = String(x.sexo ?? '').trim() as Sexo;
    const faixa = x.data_nascimento && sexo ? String(faixaDaIdade(sexo, Math.max(0, mesesEntre(x.data_nascimento, dataIso) - (dataIso.slice(8, 10) < x.data_nascimento.slice(8, 10) ? 1 : 0))).de) : '';
    const k = `${sexo}|${faixa}|${x.raca_id ?? ''}`;
    grupos.set(k, [...(grupos.get(k) ?? []), x]);
  }
  if (!grupos.size) return [{ ...it, animais: [], novos, quantidade: String(Math.max(Number(it.quantidade || 0), novos.length)), info: `Não ${novos.length === 1 ? 'está' : 'estão'} no cadastro desta fazenda: ${novos.join(', ')}. Vão identificados com esse brinco.` }];
  return [...grupos.entries()].map(([k, l], i) => {
    const [sexo, faixa, raca] = k.split('|');
    const nv = i === 0 ? novos : [];
    const comRegistro = l.filter((x) => x.controle_genealogico);
    const info = [
      `${l.length} ${l.length === 1 ? 'animal achado' : 'animais achados'} no cadastro.`,
      comRegistro.length ? `Controle genealógico (${comRegistro.map((x) => x.registro || x.brinco).join('; ')}): vai com o registro, a genealogia, as DEPs, os pesos, a reprodução e a sanidade.` : '',
      nv.length ? `Fora do cadastro: ${nv.join(', ')} (${nv.length === 1 ? 'vai identificado' : 'vão identificados'} com esse brinco).` : '',
    ].filter(Boolean).join(' ');
    return itemGadoTransfVazio({
      ...(i === 0 ? { chave: it.chave } : {}), quantidade: String(i === 0 && grupos.size === 1 ? Math.max(Number(it.quantidade || 0), l.length + nv.length) : l.length + nv.length),
      sexo: (sexo as Sexo) || it.sexo, faixa: faixa || (sexo === it.sexo ? it.faixa : ''), racaId: raca || it.racaId, loteOrigem: it.loteOrigem, loteDestino: it.loteDestino,
      brincos: [...l.map((x) => x.brinco || x.registro || `nº ${x.numero_interno}`), ...nv].join(', '), animais: l.map((x) => x.id), novos: nv, info,
    });
  });
}

/** Falta alguma coisa no item? (raça, idade e sexo são obrigatórios; lote e brinco, não) */
export function erroItemGado(it: ItemGadoTransf, i: number): string | null {
  const falta = [!(Number(it.quantidade) > 0) && 'quantidade', !it.sexo && 'sexo', !it.faixa && 'idade', !it.racaId && 'raça'].filter(Boolean);
  if (falta.length) return `Item ${i + 1}: falta ${falta.join(', ')}.`;
  if (it.animais.length + it.novos.length > Number(it.quantidade)) return `Item ${i + 1}: há mais brincos (${it.animais.length + it.novos.length}) do que cabeças (${it.quantidade}).`;
  return null;
}
