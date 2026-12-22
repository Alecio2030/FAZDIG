// V288 · Contrato da parceria: brincos em sequência, campos do modelo e a página de impressão. Puro (testa no Node).
import { strFromU8, unzipSync } from 'fflate';

/** "001 a 020, 035, A40 a A45" → um brinco por animal, com os mesmos zeros e letras. */
export function lerFaixaBrincos(texto: string): { brincos: string[] } | { erro: string } {
  const brincos: string[] = [];
  const vistos = new Set<string>();
  for (const parte of texto.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean)) {
    const m = parte.match(/^(\D*?)(\d+)\s*(?:at[eé]|ao|a|à|-|–)\s*(\D*?)(\d+)$/i);
    let novos = [parte.toUpperCase()];
    if (m) {
      const [, l1, n1, l2, n2] = m;
      const letras = l1.trim().toUpperCase();
      if (l2.trim() && l2.trim().toUpperCase() !== letras) return { erro: `"${parte}": as letras do começo e do fim são diferentes.` };
      const [de, ate] = [Number(n1), Number(n2)];
      if (ate < de) return { erro: `"${parte}": o fim é menor que o começo.` };
      if (ate - de + 1 > 500) return { erro: `"${parte}": até 500 brincos por vez.` };
      novos = Array.from({ length: ate - de + 1 }, (_, i) => letras + String(de + i).padStart(n1.length, '0'));
    }
    for (const b of novos) {
      if (b.length > 20) return { erro: `"${b}": brinco com mais de 20 letras e números.` };
      if (vistos.has(b)) return { erro: `O brinco ${b} está repetido.` };
      vistos.add(b);
      brincos.push(b);
    }
  }
  return brincos.length ? { brincos } : { erro: 'Informe os brincos. Ex.: 001 a 020, 035' };
}

/** O contrário: junta os seguidos ("001 a 020, 035"). */
export function juntarBrincos(brincos: string[]): string {
  const l = brincos
    .map((b) => {
      const m = b.trim().match(/^(.*?)(\d+)$/);
      return m && m[2].length < 15 ? { b: b.trim(), letras: m[1], n: Number(m[2]), casas: m[2].length } : { b: b.trim(), letras: b.trim(), n: -1, casas: 0 };
    })
    .sort((x, y) => x.letras.localeCompare(y.letras) || x.n - y.n);
  const out: string[] = [];
  for (let i = 0; i < l.length; ) {
    let j = i;
    while (j + 1 < l.length && l[i].n >= 0 && l[j + 1].letras === l[i].letras && l[j + 1].n === l[j].n + 1 && l[j + 1].b === l[i].letras + String(l[j + 1].n).padStart(l[i].casas, '0')) j++;
    if (j - i >= 2) out.push(`${l[i].b} a ${l[j].b}`);
    else for (let k = i; k <= j; k++) out.push(l[k].b);
    i = j + 1;
  }
  return out.join(', ');
}

export const CAMPOS_CONTRATO = [
  'Nº DO CONTRATO', 'PARCEIRO', 'CPF/CNPJ DO PARCEIRO', 'ENDEREÇO DO PARCEIRO', 'FAZENDA', 'RAZÃO SOCIAL DA FAZENDA', 'CPF/CNPJ DA FAZENDA', 'INSCRIÇÃO DA FAZENDA', 'ENDEREÇO DA FAZENDA',
  'CIDADE', 'UF', 'DATA DE ENTRADA', 'DATA DO ACERTO', 'PRAZO', 'QUANTIDADE', 'DESCRIÇÃO DOS ANIMAIS', 'BRINCOS', 'RELAÇÃO DOS ANIMAIS', 'PESO TOTAL', 'PESO MÉDIO',
  '% GANHO FAZENDA', '% GANHO PARCEIRO', '% CUSTO FAZENDA', '% CUSTO PARCEIRO', 'QUEM PAGA OS CUSTOS', 'IMPOSTO', 'VALOR POR CABEÇA', 'DATA DE HOJE',
] as const;
export type CampoContrato = (typeof CAMPOS_CONTRATO)[number];
const chave = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const LINHA = '____________________';

/** Troca os [CAMPOS] do modelo. Sem o dado, fica uma linha para escrever à mão; campo que não existe fica como está. */
export function preencherModelo(modelo: string, dados: Partial<Record<CampoContrato, string | null>>): { texto: string; faltam: string[]; desconhecidos: string[] } {
  const por = new Map(CAMPOS_CONTRATO.map((c) => [chave(c), c] as [string, CampoContrato]));
  const faltam = new Set<string>();
  const desconhecidos = new Set<string>();
  const texto = modelo.replace(/\[([^\][\n]{2,60})\]/g, (tudo, nome: string) => {
    const c = por.get(chave(nome));
    if (!c) {
      desconhecidos.add(nome.trim());
      return tudo;
    }
    const v = dados[c]?.trim();
    if (v) return v;
    faltam.add(c);
    return LINHA;
  });
  return { texto, faltam: [...faltam], desconhecidos: [...desconhecidos] };
}

/** O texto em pedaços: título, cláusula, tabela (linhas com " | ") e parágrafo. A mesma regra está em public/contrato.html. */
export type Bloco = { tipo: 'titulo' | 'clausula' | 'texto' | 'vazio'; texto: string } | { tipo: 'tabela'; linhas: string[][] };
export function blocosContrato(texto: string): Bloco[] {
  const out: Bloco[] = [];
  texto.replace(/\r/g, '').split('\n').forEach((l) => {
    const t = l.trim();
    if (t.split(' | ').length > 2) {
      const cel = t.split(' | ').map((x) => x.trim());
      const u = out[out.length - 1];
      if (u?.tipo === 'tabela') u.linhas.push(cel);
      else out.push({ tipo: 'tabela', linhas: [cel] });
    } else if (!t) out.push({ tipo: 'vazio', texto: '' });
    else if (!out.some((b) => b.tipo !== 'vazio')) out.push({ tipo: 'titulo', texto: t });
    else out.push({ tipo: /^cl[aá]usula\b/i.test(t) || /^RELAÇÃO DOS ANIMAIS$/.test(t) ? 'clausula' : 'texto', texto: t });
  });
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Página A4 para imprimir e assinar (ou salvar em PDF). */
export function htmlContrato(titulo: string, texto: string, rodape?: string | null): string {
  const corpo = blocosContrato(texto)
    .map((b) =>
      b.tipo === 'tabela'
        ? `<table>${b.linhas.map((l, i) => `<tr>${l.map((c) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`
        : b.tipo === 'titulo' ? `<h1>${esc(b.texto)}</h1>` : b.tipo === 'clausula' ? `<h2>${esc(b.texto)}</h2>` : b.tipo === 'vazio' ? '<div class="v"></div>' : `<p>${esc(b.texto)}</p>`,
    )
    .join('\n');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
@page { size: A4; margin: 20mm 18mm; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.45; color: #111; margin: 0; }
h1 { font-size: 14pt; text-align: center; margin: 0 0 6px; } h2 { font-size: 11pt; margin: 6px 0 2px; page-break-after: avoid; }
p { margin: 0; text-align: justify; } .v { height: 9px; }
table { width: 100%; border-collapse: collapse; font-size: 10pt; } th, td { border: 1px solid #999; padding: 2px 6px; text-align: left; } tr { page-break-inside: avoid; }
.rod { margin-top: 16px; border-top: 1px solid #999; padding-top: 6px; font-size: 10pt; }
</style></head><body>${corpo}${rodape ? `<div class="rod">${esc(rodape)}</div>` : ''}</body></html>`;
}

/** O texto de um arquivo do Word (.docx) ou de texto, para virar modelo. */
export function textoDoArquivo(nome: string, bytes: Uint8Array): { texto: string } | { erro: string } {
  if (/\.txt$/i.test(nome)) {
    const t = strFromU8(bytes);
    return { texto: t.includes('\uFFFD') ? strFromU8(bytes, true) : t };
  }
  if (!/\.docx$/i.test(nome)) return { erro: 'Escolha um arquivo do Word (.docx) ou de texto (.txt). Se for .doc ou PDF, abra no Word e salve como .docx.' };
  try {
    const xml = strFromU8(unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' })['word/document.xml']);
    const texto = xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:(instrText|delText)[^>]*>[\s\S]*?<\/w:\1>/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/\n{4,}/g, '\n\n\n')
      .trim();
    return texto ? { texto } : { erro: 'O arquivo está sem texto (pode ser uma imagem colada).' };
  } catch {
    return { erro: 'Não consegui ler este arquivo do Word.' };
  }
}
