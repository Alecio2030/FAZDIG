// V265: lê a relação de animais (brinco, sexo, idade, peso) de uma planilha .xlsx ou .csv, no próprio aparelho.
// Sem nada do Expo: dá para testar no Node.
import { strFromU8, unzipSync } from 'fflate';

export type Sexo = 'M' | 'F';
/** meses = idade na data da lista; nasc = nascimento exato (aaaa-mm-dd), quando a planilha traz a data. */
export type AnimalLido = { brinco: string; sexo: Sexo | null; meses: number | null; nasc: string | null; peso: number | null; raca?: string | null; escore?: number | null; dono?: string | null };

type Celula = string | number | null;

const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (t: Celula) => semAcento(String(t ?? '')).toLowerCase().replace(/\s+/g, ' ').trim();

// ---------- abrir o arquivo ----------
const desfazXml = (t: string) =>
  t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
const textos = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => desfazXml(m[1] ?? '')).join('');
const coluna = (ref: string) => [...ref.replace(/\d/g, '')].reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0) - 1;

function abrirXlsx(bytes: Uint8Array): { folhas: Celula[][][]; nomes: string[] } {
  const arq = unzipSync(bytes, { filter: (f) => /^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i.test(f.name) });
  const nomeSst = Object.keys(arq).find((n) => /sharedStrings\.xml$/i.test(n));
  const sst = nomeSst ? [...strFromU8(arq[nomeSst]).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textos(m[1] ?? '')) : [];
  // V267: as abas na ordem e com o nome do Excel (sem as ocultas); se o arquivo não disser, pelos arquivos
  const ler = (n: string) => (arq[n] ? strFromU8(arq[n]) : '');
  const atrib = (t: string, a: string) => desfazXml(new RegExp(`(?:^|\\s)${a}="([^"]*)"`).exec(t)?.[1] ?? '');
  const alvos = new Map([...ler('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g)].map((m) => [atrib(m[1], 'Id'), atrib(m[1], 'Target').replace(/^\/?(xl\/)?/, 'xl/')] as [string, string]));
  let abas = [...ler('xl/workbook.xml').matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)]
    .filter((m) => !/hidden/i.test(atrib(m[1], 'state')))
    .map((m) => ({ nome: atrib(m[1], 'name'), arquivo: alvos.get(atrib(m[1], 'r:id')) ?? '' }))
    .filter((x) => arq[x.arquivo] && /worksheets\//i.test(x.arquivo));
  if (!abas.length)
    abas = Object.keys(arq)
      .filter((n) => /worksheets\//i.test(n))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((arquivo) => ({ nome: '', arquivo }));
  const folhas = abas.map(({ arquivo: n }) => {
    const linhas: Celula[][] = [];
    for (const l of strFromU8(arq[n]).matchAll(/<row\b[^>]*?>([\s\S]*?)<\/row>/g)) {
      const linha: Celula[] = [];
      let pos = 0;
      for (const c of l[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+\d+)"/.exec(c[1])?.[1];
        const i = ref ? coluna(ref) : pos;
        pos = i + 1;
        const tipo = /\bt="(\w+)"/.exec(c[1])?.[1];
        const dentro = c[2] ?? '';
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(dentro)?.[1];
        if (tipo === 'inlineStr') linha[i] = textos(dentro);
        else if (v == null) continue;
        else if (tipo === 's') linha[i] = sst[Number(v)] ?? '';
        else if (tipo === 'str' || tipo === 'e' || tipo === 'd') linha[i] = tipo === 'e' ? null : desfazXml(v);
        else linha[i] = Number(v);
      }
      linhas.push(Array.from(linha, (x) => x ?? null));
    }
    return linhas;
  });
  return { folhas, nomes: abas.map((x) => x.nome) };
}

function abrirCsv(bytes: Uint8Array): Celula[][] {
  let t: string;
  try {
    t = strFromU8(bytes);
    if (t.includes('�')) throw new Error('latin');
  } catch {
    t = strFromU8(bytes, true);
  }
  t = t.replace(/^﻿/, '');
  const prim = t.split(/\r?\n/, 1)[0] ?? '';
  const conta = (s: string) => prim.split(s).length;
  const sep = [';', '\t', ','].reduce((a, b) => (conta(b) > conta(a) ? b : a));
  const linhas: Celula[][] = [];
  let linha: Celula[] = [];
  let cel = '';
  let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') {
        cel += '"';
        i++;
      } else if (c === '"') aspas = false;
      else cel += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      linha.push(cel);
      cel = '';
    } else if (c === '\n') {
      linha.push(cel.replace(/\r$/, ''));
      linhas.push(linha);
      linha = [];
      cel = '';
    } else cel += c;
  }
  if (cel || linha.length) linhas.push([...linha, cel]);
  return linhas;
}

// ---------- entender cada célula ----------
export function lerSexo(v: Celula): Sexo | null {
  const t = norm(v);
  if (!t) return null;
  if (/^(m|macho|machos|boi|bois|garrote|garrotes|bezerro|bezerros|touro|touros|novilho|novilhos|inteiro|castrado)$/.test(t)) return 'M';
  if (/^(f|femea|femeas|vaca|vacas|novilha|novilhas|bezerra|bezerras)$/.test(t)) return 'F';
  return null;
}

/** "312,5", "1.250,00", "312.5 kg" ou número da célula. Um ponto com 3 casas depois é milhar (padrão brasileiro). */
export function lerValor(v: Celula): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
  return Number.isFinite(n) ? n : null;
}

const dois = (n: number) => String(n).padStart(2, '0');
const dataBR = (iso: string) => iso.split('-').reverse().join('/');
export function lerData(v: Celula): string | null {
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null; // nº de série de data do Excel (1954 a 2119)
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return `${d.getUTCFullYear()}-${dois(d.getUTCMonth() + 1)}-${dois(d.getUTCDate())}`;
  }
  const t = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  let a = 0, me = 0, d = 0;
  if (m) [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t);
    if (m) [d, me, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else {
      m = /^(\d{1,2})[/-](\d{4})$/.exec(t); // mês/ano
      if (!m) return null;
      [d, me, a] = [1, Number(m[1]), Number(m[2])];
    }
  }
  if (a < 100) a += 2000;
  if (me < 1 || me > 12 || d < 1 || d > new Date(a, me, 0).getDate()) return null;
  return `${a}-${dois(me)}-${dois(d)}`;
}

/** Idade em meses: 18, "18 meses", "2 anos", "1 ano e 6 meses", "13 a 24 meses" (meio da faixa), "+ 36 meses". */
export function lerMeses(v: Celula, emAnos = false): number | null {
  if (typeof v === 'number') return v >= 0 ? Math.round(emAnos ? v * 12 : v) : null;
  const t = norm(v);
  if (!/\d/.test(t)) return null;
  const faixa = /(\d+)(?:\s+a\s+|\s*-\s*|\s*ate\s*)(\d+)/.exec(t);
  const mult = emAnos || (/ano/.test(t) && !/mes/.test(t)) ? 12 : 1;
  if (faixa && !/anos?\s*(?:e|a)\b/.test(t)) return Math.round(((Number(faixa[1]) + Number(faixa[2])) / 2) * mult);
  if (/^(\+|mais|acima|maior)/.test(t) || /\d\s*(meses)?\s*\+/.test(t)) return Number(/\d+/.exec(t)![0]) * mult + 7; // última faixa: 6 meses depois do início (37)
  const anos = /(\d+(?:[.,]\d+)?)\s*(?:anos?|a\b)/.exec(t);
  const meses = /(\d+)\s*(?:mes|m\b)/.exec(t);
  if (anos || meses) return Math.round((anos ? Number(anos[1].replace(',', '.')) * 12 : 0) + (meses ? Number(meses[1]) : 0));
  const n = lerValor(t);
  return n == null || n < 0 ? null : Math.round(n * mult);
}

/** Escore de 1 a 5 (3,5 vira 4; fora disso, em branco). */
export function lerEscore(v: Celula): number | null {
  const n = lerValor(v);
  return n != null && n >= 1 && n <= 5 ? Math.round(n) : null;
}

// ---------- achar as colunas ----------
type Mapa = { brinco?: number; sexo?: number; idade?: number; idadeAnos?: boolean; nasc?: number; /** V267: todas as colunas de peso; data = a do título ("30/10/2026"), quando houver */ pesos: { i: number; titulo: string; data: string | null }[]; raca?: number; escore?: number; dono?: number };
function mapear(linha: Celula[]): Mapa {
  const m: Mapa = { pesos: [] };
  const datas: { i: number; titulo: string; data: string }[] = [];
  linha.forEach((c, i) => {
    const t = norm(c);
    // V267: coluna cujo título é só a data da pesagem
    const so = lerData(typeof c === 'string' ? c.trim() : c);
    if (so && (typeof c === 'number' || /^[\d/.-]+$/.test(String(c).trim()))) {
      datas.push({ i, titulo: dataBR(so), data: so });
      return;
    }
    if (!t || t.length > 40 || (/^data\b/.test(t) && !/nasc/.test(t))) return;
    if (m.brinco == null && /brinco|identifica|\bsisbov\b|\bbotton\b|^n[o.º°]* (do )?animal|^animal$|^id$/.test(t)) m.brinco = i;
    else if (m.raca == null && /^raca|cruzamento|grau de sangue/.test(t)) m.raca = i;
    else if (m.escore == null && /escore|^ecc?\b|condicao corporal/.test(t)) m.escore = i;
    else if (m.dono == null && /^dono|parceiro|proprietario/.test(t)) m.dono = i;
    else if (m.sexo == null && /^sexo|^categoria/.test(t)) m.sexo = i;
    else if (m.nasc == null && /nasc/.test(t)) m.nasc = i;
    else if (m.idade == null && /idade|^era\b|^meses/.test(t)) {
      m.idade = i;
      m.idadeAnos = /ano/.test(t);
    } else if (/peso|pesagem|^kg|\bkg\b/.test(t) && !/@|arroba|ganho|gmd|diferenca|total/.test(t)) {
      const d = /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.exec(String(c));
      m.pesos.push({ i, titulo: String(c).trim(), data: d ? lerData(d[0]) : null });
    }
  });
  m.pesos = [...m.pesos, ...datas].sort((a, b) => a.i - b.i);
  return m;
}

export const COLUNAS_PLANILHA = 'Brinco, Sexo (M ou F), Idade (meses) ou Nascimento, Peso (kg) e, se tiver, Raça, Escore (1 a 5) e Dono';

/** V267: uma lista que a planilha traz: cada aba e cada coluna de peso é uma opção (a pessoa escolhe quando há mais de uma). */
export type OpcaoPlanilha = { rotulo: string; data: string | null; comPeso: number; animais: AnimalLido[] };

/** Lê a planilha e devolve as listas que ela traz, ou o que está errado nela. */
export function lerPlanilhaGado(nome: string, bytes: Uint8Array): { opcoes: OpcaoPlanilha[] } | { erro: string } {
  let folhas: Celula[][][];
  let nomes: string[] = [];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      ({ folhas, nomes } = abrirXlsx(bytes));
    } catch {
      return { erro: 'Não consegui abrir a planilha. Salve de novo no Excel como .xlsx e tente outra vez.' };
    }
  } else if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    return { erro: 'Esta planilha está no formato antigo (.xls) ou tem senha. No Excel, use Salvar como › Pasta de Trabalho do Excel (.xlsx), sem senha.' };
  } else if (/\.(csv|txt)$/i.test(nome) || !/\.\w+$/.test(nome)) folhas = [abrirCsv(bytes)];
  else return { erro: 'Escolha uma planilha do Excel (.xlsx) ou um arquivo .csv.' };

  const opcoes: OpcaoPlanilha[] = [];
  folhas.forEach((linhas, fi) => {
    for (let k = 0; k < Math.min(linhas.length, 25); k++) {
      const m = mapear(linhas[k]);
      if (m.brinco == null || (!m.pesos.length && m.sexo == null && m.idade == null && m.nasc == null && m.raca == null)) continue;
      const ler = (peso?: number) => {
        const animais: AnimalLido[] = [];
        for (const l of linhas.slice(k + 1)) {
          const de = (i?: number): Celula => (i == null ? null : l[i] ?? null);
          const brinco = String(de(m.brinco) ?? '').trim().toUpperCase();
          if (/^(total|media|soma|subtotal)\b/.test(norm(brinco))) continue;
          const nasc = lerData(de(m.nasc));
          const a: AnimalLido = {
            brinco,
            sexo: lerSexo(de(m.sexo)),
            meses: nasc ? null : lerMeses(de(m.idade), m.idadeAnos),
            nasc,
            peso: lerValor(de(peso)),
            raca: String(de(m.raca) ?? '').trim() || null,
            escore: lerEscore(de(m.escore)),
            dono: String(de(m.dono) ?? '').trim() || null,
          };
          if (a.peso != null && a.peso <= 0) a.peso = null;
          // linha vazia, ou linha de total no pé (só o peso, sem brinco nem sexo nem idade)
          if (!a.brinco && a.sexo == null && a.meses == null && a.nasc == null) continue;
          animais.push(a);
        }
        return animais;
      };
      const aba = folhas.length > 1 && nomes[fi] ? `Aba ${nomes[fi]}` : '';
      const antes = opcoes.length;
      for (const p of m.pesos) {
        const animais = ler(p.i);
        const comPeso = animais.filter((a) => a.peso != null).length;
        if (comPeso) opcoes.push({ rotulo: [aba, p.titulo].filter(Boolean).join(' · '), data: p.data, comPeso, animais });
      }
      if (opcoes.length === antes) {
        const animais = ler();
        if (animais.length) opcoes.push({ rotulo: aba || 'Lista de animais', data: null, comPeso: 0, animais });
      }
      if (opcoes.length > antes) break;
    }
  });
  if (opcoes.length) return { opcoes };
  return { erro: `Não achei a lista na planilha. A primeira linha precisa ter os nomes das colunas: ${COLUNAS_PLANILHA}.` };
}

/** Planilha modelo (abre no Excel). */
export const MODELO_PLANILHA = '﻿Brinco;Sexo;Idade (meses);Peso (kg);Raça;Escore;Dono\r\n1001;M;18;350,5;Nelore;3;Próprio\r\n1002;F;20;310;Cruzado;4;Nome do parceiro\r\n';
