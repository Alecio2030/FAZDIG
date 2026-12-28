// V305 – App de Campo guiado: a pessoa conta o que viu ou fez, tudo de uma vez se quiser; o sistema separa cada
// lançamento, pergunta uma coisa de cada vez o que faltou e monta o registro para conferir.
// Regras puras: sem IA e sem internet (roda no próprio aparelho). Nunca adivinha: na dúvida, pergunta.
import type { AnimalCampo, LoteCampo, PacoteCampo, RegistroCampo } from './campo';
import { FAIXAS_IDADE, chaveFaixa, faixaPorChave, type Sexo } from './faixas';

export type TipoGuia = 'contagem' | 'vistoria' | 'sanidade' | 'nascimento' | 'morte' | 'transferencia' | 'chuva' | 'cio' | 'sumido' | 'achado';
type Grupo = { sexo?: Sexo; faixa?: string; raca?: string; qtd: number; nome?: string };
export type Ficha = {
  chave: string;
  tipo: TipoGuia;
  /** respostas: undefined = ainda não respondido; null = "não sei" / não se aplica */
  v: Record<string, any>;
  /** o pedaço da fala que virou este lançamento (vai na observação) */
  dito: string;
  /** candidatos quando o nome falado serve para mais de um (ex.: duas "manga 1") */
  duvida?: Record<string, string[]>;
};
export type OpcaoGuia = { valor: string; rotulo: string };
export type Pergunta = { campo: string; texto: string; ajuda?: string; opcoes: OpcaoGuia[]; /** aceita digitar ou falar */ aberto?: 'numero' | 'texto' };

export const NOME_TIPO: Record<TipoGuia, string> = {
  contagem: 'Contagem do gado', vistoria: 'Vistoria da manga', sanidade: 'Animal doente', nascimento: 'Nascimento', morte: 'Morte',
  transferencia: 'Mudança de manga ou de lote', chuva: 'Chuva', cio: 'Vaca no cio', sumido: 'Animal sumido', achado: 'Animal achado',
};
/** a operação do App de Campo (acesso e tela) de cada tipo */
export const CHAVE_TIPO = (t: TipoGuia) => (t === 'achado' ? 'sumido' : t);
const CAUSAS = ['Doença', 'Picada de cobra', 'Raio', 'Parto', 'Atolado', 'Acidente', 'Não sei'];
const NOTA = [{ valor: 'bom', rotulo: 'Bom' }, { valor: 'regular', rotulo: 'Regular' }, { valor: 'ruim', rotulo: 'Ruim' }];
const ITENS = ['agua', 'cocho', 'capim', 'cerca'] as const;
const NOME_ITEM: Record<string, string> = { agua: 'Água', cocho: 'Cocho', capim: 'Capim', cerca: 'Cerca' };

let cont = 0;
export const novaFicha = (tipo: TipoGuia, dito = '', v: Record<string, any> = {}): Ficha => ({ chave: `g${Date.now()}_${cont++}`, tipo, v, dito });

// ------------------------------------------------------------------ texto
const UNID: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9 };
const DEZ: Record<string, number> = { dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19 };
const DEZENA: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
const CENTO: Record<string, number> = { cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700, oitocentos: 800, novecentos: 900 };

/** "Trinta e dois bois, tá bão!" → "32 bois | ta bom". Vírgula de número vira x (12,5 → 12x5); pontuação vira |. */
export function limparFala(t: string): string {
  const s = t
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2').replace(/(\d)[,.](\d)/g, '$1x$2')
    .replace(/[.,;:!?\n]+/g, ' | ').replace(/[^a-z0-9|]+/g, ' ').trim();
  const p = s.split(' ').filter(Boolean);
  const r: string[] = [];
  for (let i = 0; i < p.length; i++) {
    let total = 0;
    let nivel = 4; // 3 centena, 2 dezena, 1 unidade
    let j = i;
    let achou = false;
    for (;;) {
      const w = p[j];
      const n = CENTO[w] ? 3 : DEZENA[w] ? 2 : DEZ[w] ? 1.5 : UNID[w] ? 1 : 0;
      if (!n || n >= nivel || (nivel === 1.5 && n === 1)) break;
      if (achou && p[j - 1] !== 'e') break;
      total += CENTO[w] ?? DEZENA[w] ?? DEZ[w] ?? UNID[w];
      nivel = n;
      achou = true;
      j++;
      if (p[j] === 'e' && p[j + 1]) j++;
      else break;
    }
    if (!achou) {
      r.push(p[i]);
      continue;
    }
    if (p[j - 1] === 'e') j--; // o "e" não era do número
    r.push(String(total));
    i = j - 1;
  }
  return r.join(' ').replace(/(\d+) (?:virgula|ponto) (\d+)/g, '$1x$2').replace(/(\d+) (mm|milimetros?) e mei[oa]\b/g, '$1x5 $2').replace(/\b(?:cerca de|uns|umas|mais ou menos|quase) (?=\d)/g, '').replace(/(\d+) e meio?a?\b/g, '$1x5').replace(/\bcoxo/g, 'cocho').replace(/\bbao\b/g, 'bom').replace(/\bta\b/g, 'esta').replace(/\btao\b/g, 'estao').replace(/\bpra\b/g, 'para').replace(/\bpro\b/g, 'para o');
}
const numero = (t: string): number | null => {
  const m = /(\d+)(?:x(\d+))?/.exec(t);
  return m ? Number(m[2] ? `${m[1]}.${m[2]}` : m[1]) : null;
};
const BICHO = '(?:bois?|vacas?|bezerr[oa]s?|novilh[oa]s?|garrot[ea]s?|touros?|tourinhos?|animal|animais|cabecas?|reses|rez|res|gados?|matriz(?:es)?|nelores?|desmam[ao]s?)';
const distancia1 = (a: string, b: string) => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
};

// ------------------------------------------------------------------ mangas pelo nome falado
const MIOLO = new Set(['manga', 'mangas', 'pasto', 'piquete', 'de', 'do', 'da', 'dos', 'das', 'o', 'a']);
const zero = (w: string) => (/^\d+$/.test(w) ? String(Number(w)) : w);
type MangaDita = { ids: string[]; de: number; ate: number };
function mangasDitas(ps: string[], pacote: PacoteCampo): MangaDita[] {
  const lista = pacote.mangas.map((m) => {
    const c = limparFala(m.nome).split(' ').map(zero).filter((w) => w !== '|' && !MIOLO.has(w));
    return { id: m.id, c: c.length ? c : limparFala(m.nome).split(' ') };
  });
  const r: MangaDita[] = [];
  for (let i = 0; i < ps.length; i++) {
    const comNome = ['manga', 'pasto', 'piquete'].includes(ps[i]);
    let k = comNome ? i + 1 : i;
    while (comNome && ['de', 'do', 'da', 'dos', 'das', 'numero'].includes(ps[k])) k++;
    let melhor: { n: number; ids: string[] } = { n: 0, ids: [] };
    for (const m of lista) {
      const variantes = [{ c: m.c, peso: 0.5 }];
      if (m.c.length > 1) {
        const letras = m.c.filter((w) => !/^\d+$/.test(w));
        const nums = m.c.filter((w) => /^\d+$/.test(w));
        if (letras.length && nums.length) variantes.push({ c: letras, peso: 0 }, { c: nums, peso: 0 });
        else variantes.push({ c: [m.c[0]], peso: 0 });
      }
      for (const { c, peso } of variantes) {
        const soNumero = c.every((w) => /^\d+$/.test(w));
        if (soNumero ? !comNome : !comNome && c.join('').length < 5) continue;
        let q = k;
        const ok = c.every((w) => {
          while (['de', 'do', 'da', 'dos', 'das'].includes(ps[q])) q++;
          return !!ps[q] && distancia1(zero(ps[q++]), w);
        });
        if (!ok) continue;
        const n = c.length + peso + (q - k) / 100;
        if (n > melhor.n) melhor = { n, ids: [m.id] };
        else if (n === melhor.n && !melhor.ids.includes(m.id)) melhor.ids.push(m.id);
      }
    }
    if (melhor.n) {
      const tam = Math.round((melhor.n % 1 >= 0.5 ? (melhor.n % 1) - 0.5 : melhor.n % 1) * 100);
      r.push({ ids: melhor.ids, de: i, ate: k + tam });
      i = k + tam - 1;
    }
  }
  return r;
}

// ------------------------------------------------------------------ a fala inteira → lançamentos
const DOENTE = 'manc(?:a|o|ando|am|os|as)|manqu\\w+|machuc\\w+|ferid\\w*|bicheira|doentes?|diarreia|pneumonia|tristeza|mastite|carrapat\\w*|bernes?|inchad\\w*|inchac\\w*|tossindo|cega|cego|atolad\\w+|caid[oa]s?|magr\\w+|picad\\w+|sangrando|empanzin\\w+|babando';
const APLICOU = 'vacinei|vacinamos|mediquei|vermifuguei|apliquei|dei (?:remedio|vacina|injecao|vermifugo)|curei|tratei d\\w+';
const ANTES = `(?:(?:tem|tinha|vi|achei|encontrei|ha|mais|e|esta|estao) )*(?:(?:o|a|os|as|\\d+) )?(?:${BICHO} )?(?:(?:macho|femea)s? )?(?:(?:de|do|da|com)? ?(?:brinco|numero) )?(?:[a-z]{0,5}\\d+ )?(?:(?:do|no) lote \\d+ )?(?:(?:que|esta|estao|estava|anda|andando|com|de|o|a|pe|muito|ja|meio|foi|foram|ficou|os|olho|perna) )*`;
const GATILHOS: [TipoGuia, RegExp][] = [
  ['nascimento', new RegExp(`\\b(?:(?:a )?vaca (?:[a-z]{0,5}\\d+ )?)?(?:nasc(?:eu|eram|ido|imento)|pari(?:u|ram)|parto)\\b`, 'g')],
  ['morte', new RegExp(`\\b${ANTES}(?:morreu|morreram|mort[oa]s?|morte)\\b`, 'g')],
  ['achado', /\b(?:apareceu|apareceram|reapareceu|achado)\b|\bachei [a-z0-9 ]{0,40}(?:sumid|perdid|fugid)\w*/g],
  ['sumido', new RegExp(`\\b${ANTES}(?:sumiu|sumiram|sumid[oa]s?|fugiu|fugiram|desapareceu|desapareceram)\\b`, 'g')],
  ['cio', new RegExp(`\\b${ANTES}(?:(?:no|em|entrou no) )?cio\\b`, 'g')],
  ['transferencia', /\b(?:mudei|mudamos|mudar|mudou|mudanca|passei|passamos|passar|troquei|trocamos|trocar|transferi|transferimos|transferir|levei|levamos)\b/g],
  ['chuva', /\b(?:choveu|chuva|chuvas|chovendo)\b/g],
  ['contagem', /\b(?:contei|contamos|contando|contagem|contar|conferi o gado)\b/g],
  ['sanidade', new RegExp(`\\b${ANTES}(?:${DOENTE})\\b|\\b(?:${APLICOU})\\b`, 'g')],
];

type Achado = { tipo: TipoGuia; de: number; ate: number };
function gatilhos(t: string): Achado[] {
  const l: Achado[] = [];
  for (const [tipo, re] of GATILHOS) {
    re.lastIndex = 0;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      if (!m[0]) { re.lastIndex++; continue; }
      const de = m.index;
      const ate = m.index + m[0].trimEnd().length;
      if (!l.some((x) => de < x.ate && ate > x.de)) l.push({ tipo, de, ate });
    }
  }
  return l.sort((a, b) => a.de - b.de);
}

const QUEM = (t: string) => {
  const id = /\b(?:brinco|numero)(?: (?:e|numero|o|a))* ([a-z]{0,5} ?\d+)\b/.exec(t)?.[1] ?? new RegExp(`\\b(?:vaca|boi|touro|bezerr[oa]|novilh[oa]|garrote|matriz|animal|res) (?!lote)([a-z]{0,5}\\d+)\\b(?! (?:${BICHO}|kg|quilos))`).exec(t)?.[1] ?? null;
  return { id: id ? id.replace(/\s+/g, '') : null, lote: /\blote (?:numero )?(\d+)\b/.exec(t)?.[1] ?? null, qtd: numero(new RegExp(`\\b(\\d+) (?:${BICHO})\\b`).exec(t)?.[1] ?? '') };
};
const semEspaco = (t: string | null | undefined) => limparFala(t ?? '').replace(/[ |]/g, '');
export function acharAnimais(id: string, pacote: PacoteCampo, sexo?: Sexo): AnimalCampo[] {
  const t = zero(semEspaco(id));
  const l = pacote.animais.filter((a) => !sexo || a.sexo === sexo);
  const exatos = l.filter((a) => zero(semEspaco(a.brinco)) === t);
  if (exatos.length) return exatos;
  const porN = l.filter((a) => String(a.n) === t);
  if (porN.length) return porN;
  return t.length >= 2 ? l.filter((a) => semEspaco(a.brinco).endsWith(t)).slice(0, 6) : [];
}
export const nomeDoAnimal = (a: AnimalCampo) => a.brinco ?? a.nome ?? `Nº ${a.n}`;
const loteNum = (n: string | null | undefined, p: PacoteCampo) => (n ? p.lotes.find((l) => String(l.numero) === String(Number(n))) ?? null : null);

/** põe na ficha o animal, o lote e a quantidade falados */
function porQuem(f: Ficha, t: string, p: PacoteCampo, campoAnimal = 'animal', sexo?: Sexo) {
  const q = QUEM(t);
  if (q.id) {
    const a = acharAnimais(q.id, p, sexo);
    if (a.length === 1) f.v[campoAnimal] = a[0].id;
    else if (a.length > 1) f.duvida = { ...f.duvida, [campoAnimal]: a.map((x) => x.id) };
    else f.v.naoAchou = q.id;
  }
  const l = loteNum(q.lote, p);
  if (l) f.v.lote = l.id;
  if (q.qtd && !f.v[campoAnimal]) f.v.qtd = q.qtd;
}

const SEXO_BICHO: [RegExp, Sexo][] = [[/^(vacas?|novilhas?|bezerras?|garrotas?|matriz|matrizes)$/, 'F'], [/^(garrotes?|touros?|tourinhos?|novilhos?)$/, 'M']];
function gruposDitos(t: string, p: PacoteCampo): Grupo[] {
  const r: Grupo[] = [];
  const re = new RegExp(`\\b(\\d+) (${BICHO})(?: (?:de )?(macho|femea)s?)?((?: [a-z]+){0,3})`, 'g');
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const g: Grupo = { qtd: Number(m[1]), nome: m[2] };
    g.sexo = m[3] ? (m[3] === 'macho' ? 'M' : 'F') : SEXO_BICHO.find(([x]) => x.test(m![2]))?.[1];
    const raca = racasDe(p).find((x) => ` ${m![4]} `.includes(` ${limparFala(x)} `) || ` ${m![4]} `.includes(` ${limparFala(x)}s `));
    if (raca) g.raca = raca;
    r.push(g);
  }
  if (!r.length) {
    const n = /\b(?:contei|contamos|deu|deram|sao|tem|total|foram)(?: (?:de|o|a|no|na|lote \d+|gado|tudo|mg\d+))* (\d+)\b/.exec(t.replace(/\blote (\d+)/g, 'lote'))?.[1];
    if (n) r.push({ qtd: Number(n) });
  }
  return r;
}
export const racasDe = (p: PacoteCampo): string[] => {
  const s = new Set<string>(p.racas ?? []);
  p.lotes.forEach((l) => l.raca && s.add(l.raca));
  return [...s];
};

/** "esta faltando", "ta boa", "quebrada"... → nota */
export function notaDita(t: string): 'bom' | 'regular' | 'ruim' | null {
  const s = ` ${t} `;
  if (/ nao (?:esta |ta |e |estao )?(?:muito |tao )?(?:bo[am]s?|limp\w+|chei\w+) /.test(s)) return 'ruim';
  if (/ nao (?:esta |tem )?(?:falt\w+|ruim|quebrad\w+|suj\w+|problema) /.test(s) || / sem problema/.test(s)) return 'bom';
  if (/ (?:acabando|mais ou menos|regular|razoavel|pouc[oa]s?|frac[oa]s?|baix[oa]s?|meia boca) /.test(s)) return 'regular';
  if (/ (?:ruim|ruins|pessim\w+|falt\w+|acab\w+|sec[ao]u?s?|secando|suj\w+|quebr\w+|caid[oa]s?|caiu|abert[oa]s?|arrebent\w+|rebent\w+|arromb\w+|estourad\w+|estourou|rapad\w+|vazi[oa]s?|vazando|sem|entupid\w+|precisa\w*|nao tem|nao ha|estragad\w+) /.test(s)) return 'ruim';
  if (/ (?:bo[am]s?|otim[oa]s?|limp[oa]s?|chei[oa]s?|normal|cert[oa]s?|ok|beleza|joia|alt[oa]s?|verde|em ordem|firme|perfeit\w+) /.test(s)) return 'bom';
  return null;
}

const ITEM_RE = /\b(agua|aguas|aguada|bebedouro|cocho|cochos|sal|capim|pastagem|cerca|cercas|arame)\b/g;
const QUAL: Record<string, string> = { agua: 'agua', aguas: 'agua', aguada: 'agua', bebedouro: 'agua', cocho: 'cocho', cochos: 'cocho', sal: 'sal', capim: 'capim', pastagem: 'capim', cerca: 'cerca', cercas: 'cerca', arame: 'cerca' };

/** água, cocho, sal, capim e cerca com o estado falado; uma vistoria para cada manga */
function vistoriasDitas(t: string, ctx: (pos: number) => MangaDita | null, fim: (pos: number) => number): { ficha: Ficha; pos: number }[] {
  const itens = [...t.matchAll(ITEM_RE)].filter((m) => !(m[1] === 'cerca' && /^cerca de \d/.test(t.slice(m.index))));
  const porManga = new Map<string, { ficha: Ficha; pos: number }>();
  const pega = (pos: number) => {
    const m = ctx(pos);
    const k = m ? m.ids.join() : '';
    if (!porManga.has(k)) {
      const ficha = novaFicha('vistoria');
      porMangaNaFicha(ficha, m);
      porManga.set(k, { ficha, pos });
    }
    return porManga.get(k)!.ficha;
  };
  let usadoAte = 0;
  itens.forEach((m, i) => {
    const de = m.index!;
    const depoisDe = de + m[0].length;
    const prox = itens[i + 1]?.index ?? t.length;
    const barra = t.indexOf('|', depoisDe);
    const depois = t.slice(depoisDe, Math.min(prox, fim(depoisDe), barra < 0 ? t.length : barra)).trim().split(' ').slice(0, 8).join(' ');
    const antes = t.slice(Math.max(usadoAte, t.lastIndexOf('|', de) + 1), de).trim().split(' ').slice(-4).join(' ');
    const item = QUAL[m[1]];
    // "coloquei 2 sacos de sal"
    if (item === 'sal') {
      const s = /\b(?:coloquei|pus|botei|joguei|abasteci)\b.*?(\d+(?:x\d+)?) (?:sacos?|kg|quilos?)(?: de)?$/.exec(`${antes}`) ?? /\b(\d+(?:x\d+)?) (?:sacos?)(?: de)?$/.exec(antes);
      if (s) {
        pega(de).v.sal = numero(s[1]);
        usadoAte = depoisDe;
        return;
      }
    }
    let n = notaDita(depois);
    if (n) usadoAte = depoisDe + depois.length;
    else if (/\b(?:falt\w+|sem|acab\w+|quebr\w+|arrebent\w+|secou|nao tem|boa|bom|pouc[oa])\b/.test(antes)) n = notaDita(antes);
    // "falta sal no cocho": o estado do sal vale para o cocho
    if (!n) return;
    const f = pega(de);
    if (item === 'sal') {
      f.v.faltaSal = n !== 'bom';
      if (n !== 'bom') f.v.cocho = n;
      else f.v.cocho ??= n;
    } else if (item === 'cocho' && f.v.faltaSal) f.v.cocho = f.v.cocho === 'ruim' ? 'ruim' : n;
    else f.v[item] = n;
  });
  return [...porManga.values()];
}
function porMangaNaFicha(f: Ficha, m: MangaDita | null) {
  if (!m) return;
  if (m.ids.length === 1) f.v.manga = m.ids[0];
  else f.duvida = { ...f.duvida, manga: m.ids };
}

/** O coração do guia: a fala inteira vira um ou mais lançamentos (ainda com perguntas em aberto). */
export function entenderFala(frase: string, pacote: PacoteCampo): Ficha[] {
  const cru = limparFala(frase).split(' ').filter(Boolean);
  const mg = mangasDitas(cru, pacote);
  // o nome da manga vira mg0, mg1... para não se misturar com o resto ("manga do rio 2")
  const ps: string[] = [];
  let i = 0;
  mg.forEach((m, k) => {
    ps.push(...cru.slice(i, m.de), `mg${k}`);
    i = m.ate;
  });
  ps.push(...cru.slice(i));
  // "brinco SCS 12" → scs12 (só as séries que existem no rebanho)
  const series = [...new Set(pacote.animais.map((a) => /^([a-z]{1,5}) ?\d+$/.exec(limparFala(a.brinco ?? ''))?.[1]).filter(Boolean))];
  let t = ps.join(' ').replace(/\b((?:nasceu|nasceram|pariu)\b[^|]{0,30}?\b)mort([oa])s?\b/g, '$1natimort$2');
  if (series.length) t = t.replace(new RegExp(`\\b(${series.join('|')}) (\\d+)\\b`, 'g'), '$1$2');
  const mangas = [...t.matchAll(/\bmg(\d+)\b/g)].map((m) => ({ pos: m.index!, m: mg[Number(m[1])] }));
  const gs = gatilhos(t);
  // "tem 30 bois na manga 3", sem dizer "contei"
  if (!gs.some((g) => g.tipo === 'contagem'))
    for (const m of t.matchAll(new RegExp(`\\b(?:(?:aqui )?(?:tem|vi|estou vendo|sao|deu|ha) )(\\d+) ${BICHO}\\b`, 'g')))
      if (Number(m[1]) > 1 && !gs.some((g) => m.index! < g.ate && m.index! + m[0].length > g.de)) gs.push({ tipo: 'contagem', de: m.index!, ate: m.index! + m[0].length });
  gs.sort((a, b) => a.de - b.de);
  const fimDe = (pos: number) => gs.find((g) => g.de >= pos)?.de ?? t.length;
  const antesOuDepois = (pos: number) => [...mangas].reverse().find((x) => x.pos <= pos)?.m ?? mangas[0]?.m ?? null;

  const r: { ficha: Ficha; pos: number }[] = vistoriasDitas(t, antesOuDepois, fimDe);
  r.forEach((x) => (x.ficha.dito = frase.trim()));
  const dizer = (a: number, b: number) => t.slice(a, b).replace(/\bmg(\d+)\b/g, (_, k) => pacote.mangas.find((m) => m.id === mg[Number(k)].ids[0])?.nome ?? 'manga').replace(/(\d)x(\d)/g, '$1,$2').replace(/ \|.*$/, '').replace(/(?: (?:o|a|os|as|e|tem|na|no|de|do|da|com))+ *$/, '').trim();

  gs.forEach((g, k) => {
    const fim = Math.min(gs[k + 1]?.de ?? t.length, t.length);
    const itemDepois = [...t.slice(g.ate, fim).matchAll(ITEM_RE)][0]?.index;
    const seg = t.slice(g.de, g.tipo === 'chuva' || itemDepois == null ? fim : g.ate + itemDepois);
    const f = novaFicha(g.tipo, dizer(g.de, g.de + seg.length));
    const dentro = mangas.filter((x) => x.pos >= g.de && x.pos < g.de + seg.length).map((x) => x.m);
    const manga = dentro[0] ?? [...mangas].reverse().find((x) => x.pos < g.de)?.m ?? null;
    if (g.tipo === 'contagem') {
      porMangaNaFicha(f, manga);
      const l = loteNum(QUEM(seg).lote, pacote);
      if (l) f.v.lote = l.id;
      const gr = gruposDitos(seg, pacote);
      if (gr.length) f.v.grupos = gr;
    } else if (g.tipo === 'sanidade') {
      const aplicou = new RegExp(`\\b(?:${APLICOU})\\b`).test(seg);
      const soMais = !new RegExp(`${BICHO}|brinco|lote`).test(t.slice(g.de, g.ate));
      const ant = r.filter((x) => x.ficha.tipo === 'sanidade' && x.pos < g.de).sort((a, b) => b.pos - a.pos)[0];
      // "mancando e com o pé inchado", "mediquei ela": é o mesmo animal
      if (ant && soMais && !QUEM(seg).id && gs[k - 1]?.tipo === 'sanidade') {
        if (aplicou) ant.ficha.v.aplicou = 'sim';
        else ant.ficha.v.diag = [ant.ficha.v.diag, doencaDita(seg)].filter(Boolean).join(', ');
        ant.ficha.dito = `${ant.ficha.dito} ${f.dito}`;
        return;
      }
      porQuem(f, seg, pacote);
      porMangaNaFicha(f, manga);
      const d = doencaDita(seg);
      if (d) f.v.diag = d;
      if (aplicou) f.v.aplicou = 'sim';
      else if (/\bnao (?:apliquei|mediquei|dei)\b/.test(t.slice(g.de, fim))) f.v.aplicou = 'nao';
      if (/\bvacin/.test(seg)) f.v.tipoMed = 'vacina';
      else if (/\bvermifug/.test(seg)) f.v.tipoMed = 'vermifugo';
    } else if (g.tipo === 'morte') {
      if (/\bnasceu\b/.test(t.slice(Math.max(0, g.de - 8), g.ate)) || (gs[k - 1]?.tipo === 'nascimento' && g.de - gs[k - 1].ate <= 24 && /^mort[oa]$/.test(t.slice(g.de, g.ate)))) {
        const n = r.filter((x) => x.ficha.tipo === 'nascimento').pop();
        if (n) { n.ficha.v.vivo = 'morto'; return; }
      }
      porQuem(f, seg, pacote);
      const c = [[/cobra|picad/, 'Picada de cobra'], [/raio/, 'Raio'], [/parto|parindo/, 'Parto'], [/atolad/, 'Atolado'], [/acidente|atropel|buraco|cerca/, 'Acidente'], [/doen/, 'Doença']].find(([x]) => (x as RegExp).test(seg));
      if (c) f.v.causa = c[1];
    } else if (g.tipo === 'nascimento') {
      const mae = /\b(?:da|a|mae|vaca|e)(?: (?:da|a|vaca|e|brinco|numero|mae))* ([a-z]{0,5}\d+)\b/.exec(seg.replace(/\blote \d+/g, ''))?.[1];
      if (mae) porQuem(f, `brinco ${mae}`, pacote, 'mae', 'F');
      const l = loteNum(QUEM(seg).lote, pacote);
      if (l) f.v.lote = l.id;
      if (/\b(?:femea|femeas|bezerras?)\b/.test(seg)) f.v.sexo = 'F';
      else if (/\bmachos?\b/.test(seg)) f.v.sexo = 'M';
      if (/\b(?:nati)?mort[oa]\b/.test(seg)) f.v.vivo = 'morto';
      if (/\b(?:ajud\w+|puxei|puxamos|dificil)\b/.test(seg)) f.v.parto = 'assistido';
    } else if (g.tipo === 'transferencia') {
      if (/\b(?:oleo|pneu|agua)\b/.test(seg)) return;
      const [antes, ...resto] = seg.split(/\bpara\b/);
      const depois = resto.join(' para ');
      const lo = loteNum(QUEM(antes).lote, pacote);
      if (lo) f.v.lote = lo.id;
      const ld = loteNum(/\blote (\d+)/.exec(depois)?.[1], pacote);
      const md = /\bmg(\d+)\b/.exec(depois);
      const mo = /\bmg(\d+)\b/.exec(antes);
      if (ld) { f.v.modo = 'lote'; f.v.loteDestino = ld.id; }
      else if (md) {
        f.v.modo = 'manga';
        const m = mg[Number(md[1])];
        if (m.ids.length === 1) f.v.mangaDestino = m.ids[0];
        else f.duvida = { ...f.duvida, mangaDestino: m.ids };
      } else if (/\bde manga\b|\bde pasto\b/.test(seg)) f.v.modo = 'manga';
      else if (/\bde lote\b/.test(seg)) f.v.modo = 'lote';
      if (mo && mg[Number(mo[1])].ids.length === 1) f.v.mangaOrigem = mg[Number(mo[1])].ids[0];
      const q = QUEM(antes).qtd;
      if (q) f.v.qtd = q;
      const sx = / machos?\b/.test(antes) ? 'M' : / femeas?\b/.test(antes) ? 'F' : null;
      if (sx) f.v.sexo = sx;
    } else if (g.tipo === 'chuva') {
      const todo = t.slice(t.lastIndexOf('|', g.de) + 1, fim);
      const n = /(\d+(?:x\d+)?) ?(?:mm|milimetros?)/.exec(todo)?.[1] ?? /\b(?:choveu|chuva)(?: (?:de|hoje|ontem|uns|umas|deu))* (\d+(?:x\d+)?)/.exec(todo)?.[1];
      if (n) f.v.mm = numero(n);
      else if (/\bnao choveu\b/.test(todo)) f.v.mm = 0;
      if (/\bontem\b/.test(todo)) f.v.dia = 'ontem';
      else if (/\bhoje\b|\bagora\b/.test(todo)) f.v.dia = 'hoje';
      const lc = (pacote.pluviometros ?? []).find((x) => x && ` ${todo} `.includes(` ${limparFala(x)} `));
      if (lc) f.v.local = lc;
    } else {
      porQuem(f, seg, pacote, 'animal', g.tipo === 'cio' ? 'F' : undefined);
      if (g.tipo === 'cio' && /\bmanha\b/.test(seg)) f.v.inicio = 'manha';
      else if (g.tipo === 'cio' && /\btarde\b/.test(seg)) f.v.inicio = 'tarde';
    }
    // dois gatilhos do mesmo fato ("choveu, chuva de 20"): completa o anterior
    const igual = ['contagem', 'chuva', 'transferencia', 'nascimento'].includes(g.tipo) ? r.filter((x) => x.ficha.tipo === g.tipo).pop() : null;
    if (igual && Object.keys(f.v).every((c) => igual.ficha.v[c] === undefined)) {
      igual.ficha.v = { ...igual.ficha.v, ...f.v };
      return;
    }
    r.push({ ficha: f, pos: g.de });
  });
  return r.sort((a, b) => a.pos - b.pos).map((x) => x.ficha).slice(0, 12);
}
const PROBLEMA: [RegExp, string][] = [
  [/manc|manqu/, 'Mancando'], [/bicheira/, 'Bicheira'], [/diarreia/, 'Diarreia'], [/pneumonia|toss/, 'Pneumonia ou tosse'], [/tristeza/, 'Tristeza'], [/mastite/, 'Mastite'],
  [/carrapat/, 'Carrapato'], [/berne/, 'Berne'], [/inchad|inchac/, 'Inchaço'], [/ferid|machuc|sangr/, 'Machucado'], [/ceg[ao]/, 'Problema no olho'], [/picad/, 'Picada'],
  [/atolad/, 'Atolado'], [/caid/, 'Caído'], [/magr/, 'Magro'], [/empanzin/, 'Empanzinado'], [/bab/, 'Babando'],
];
function doencaDita(t: string): string {
  const l = PROBLEMA.filter(([x]) => x.test(t)).map(([, n]) => n);
  const onde = /\b(pe|perna|mao|casco|olho|umbigo|ubere|orelha|pescoco|barriga|rabo|cabeca|costela|boca)\b/.exec(t.replace(/\d+ cabecas?/g, ''))?.[1];
  return l.length ? l.join(', ') + (onde ? ` (${{ pe: 'pé', mao: 'mão', pescoco: 'pescoço', ubere: 'úbere', cabeca: 'cabeça' }[onde] ?? onde})` : '') : '';
}

// ------------------------------------------------------------------ as perguntas, uma de cada vez
const rotLote = (l: LoteCampo) => `Lote ${l.numero}${l.descricao ? ` · ${l.descricao}` : l.manga ? ` · ${l.manga}` : ''} (${l.cabecas})`;
/** lotes para escolher: primeiro os da manga falada */
const opLotes = (p: PacoteCampo, manga?: string | null, menos?: string) =>
  [...p.lotes].filter((l) => l.id !== menos).sort((a, b) => Number(b.manga_id === manga) - Number(a.manga_id === manga) || a.numero - b.numero).slice(0, 14).map((l) => ({ valor: l.id, rotulo: rotLote(l) }));
const opMangas = (p: PacoteCampo, so?: string[]) => p.mangas.filter((m) => !so || so.includes(m.id)).map((m) => ({ valor: m.id, rotulo: m.nome }));
const SEXOS: OpcaoGuia[] = [{ valor: 'M', rotulo: 'Macho' }, { valor: 'F', rotulo: 'Fêmea' }];
const falta = (f: Ficha, c: string) => f.v[c] === undefined;
const lo = (p: PacoteCampo, id: any) => p.lotes.find((l) => l.id === id) ?? null;
const an = (p: PacoteCampo, id: any) => p.animais.find((a) => a.id === id) ?? null;

function perguntaAnimal(f: Ficha, p: PacoteCampo, campo: string, texto: string, naoSei?: string): Pergunta {
  const dv = f.duvida?.[campo];
  const ops = dv ? dv.map((id) => an(p, id)!).filter(Boolean).map((a) => ({ valor: a.id, rotulo: `${nomeDoAnimal(a)}${lo(p, a.lote_id) ? ` · lote ${lo(p, a.lote_id)!.numero}` : ''}` })) : [];
  return {
    campo, texto: dv ? 'Qual destes?' : texto, aberto: 'texto',
    ajuda: f.v.naoAchou ? `Não achei o ${f.v.naoAchou} nos dados deste celular. Fale ou digite o brinco de novo.` : 'Fale ou digite o brinco ou o número.',
    opcoes: [...ops, ...(naoSei ? [{ valor: '__nao', rotulo: naoSei }] : [])],
  };
}
const NAO_SEI = { valor: '__nao', rotulo: 'Não sei' };

/** A próxima coisa que falta saber; null = pronto para conferir. */
export function proximaPergunta(f: Ficha, p: PacoteCampo): Pergunta | null {
  const v = f.v;
  const perguntaManga = (texto: string, campo = 'manga', nao?: OpcaoGuia): Pergunta => ({ campo, texto: f.duvida?.[campo] ? 'Qual destas mangas?' : texto, opcoes: [...opMangas(p, f.duvida?.[campo]), ...(nao ? [nao] : [])], aberto: 'texto' });
  switch (f.tipo) {
    case 'contagem': {
      if (falta(f, 'manga') && p.mangas.length && !v.lote) return perguntaManga('Em qual manga você contou?', 'manga', { valor: '__nao', rotulo: 'Fora da manga / não sei' });
      if (falta(f, 'lote')) {
        if (p.lotes.length) {
          const naManga = p.lotes.filter((l) => l.manga_id && l.manga_id === v.manga);
          return { campo: 'lote', texto: naManga.length === 1 ? `É o lote ${naManga[0].numero}, que está nessa manga?` : 'Qual é o lote?', opcoes: [...opLotes(p, v.manga), { valor: '__nao', rotulo: 'Sem lote / não sei' }], aberto: 'numero' };
        }
      }
      const gs: Grupo[] = v.grupos ?? [];
      if (!gs.length) return { campo: 'qtd', texto: 'Quantas cabeças você contou?', opcoes: [], aberto: 'numero' };
      if (v.lote) return null;
      for (let i = 0; i < gs.length; i++) {
        const g = gs[i];
        const quem = gs.length > 1 ? `${g.qtd} ${g.nome ?? 'cabeças'}` : `As ${g.qtd} cabeças`;
        if (!g.sexo) return { campo: `g.sexo.${i}`, texto: `${quem}: machos ou fêmeas?`, opcoes: [{ valor: 'M', rotulo: 'Machos' }, { valor: 'F', rotulo: 'Fêmeas' }, { valor: 'MF', rotulo: 'Tem dos dois' }] };
        if (!g.faixa) return { campo: `g.faixa.${i}`, texto: `${quem}${g.sexo === 'M' ? ', machos' : ', fêmeas'}: qual a idade, mais ou menos?`, opcoes: FAIXAS_IDADE[g.sexo].map((x) => ({ valor: chaveFaixa(x), rotulo: x.rotulo })), aberto: 'numero', ajuda: 'Pode falar em meses ou em anos.' };
        if (!g.raca) return { campo: `g.raca.${i}`, texto: `${quem}: qual a raça?`, opcoes: racasDe(p).slice(0, 14).map((x) => ({ valor: x, rotulo: x })), aberto: 'texto' };
      }
      return null;
    }
    case 'vistoria': {
      if (falta(f, 'manga')) return perguntaManga('Em qual manga?');
      for (const k of ITENS) if (falta(f, k)) return { campo: k, texto: { agua: 'Como está a água?', cocho: 'Como está o cocho?', capim: 'Como está o capim?', cerca: 'Como está a cerca?' }[k], opcoes: [...NOTA, { valor: '__nao', rotulo: 'Não olhei' }] };
      const sais = p.sais ?? [];
      if (falta(f, 'sal')) return { campo: 'sal', texto: `Você pôs sal no cocho? Quanto${sais.length === 1 ? ` (${sais[0].unidade})` : ''}?`, opcoes: [{ valor: '__nao', rotulo: 'Não pus' }], aberto: 'numero' };
      if (v.sal && sais.length > 1 && falta(f, 'salId')) return { campo: 'salId', texto: 'Qual sal?', opcoes: [...sais.map((s) => ({ valor: s.id, rotulo: `${s.nome} (${s.unidade})` })), NAO_SEI] };
      return null;
    }
    case 'sanidade':
      if (falta(f, 'animal') && !v.lote) return perguntaAnimal(f, p, 'animal', 'Qual é o animal?', 'Não sei o brinco');
      if (!v.animal && falta(f, 'lote') && p.lotes.length) return { campo: 'lote', texto: 'De qual lote ele é?', opcoes: [...opLotes(p, v.manga), NAO_SEI], aberto: 'numero' };
      if (!v.animal && !v.lote && falta(f, 'manga')) return perguntaManga('Em qual manga ele está?');
      if (v.aplicou === 'sim') return null; // o remédio e a dose se escolhem na tela da Sanidade
      if (falta(f, 'diag')) return { campo: 'diag', texto: 'O que ele tem?', opcoes: ['Mancando', 'Bicheira', 'Diarreia', 'Machucado', 'Carrapato', 'Inchaço'].map((x) => ({ valor: x, rotulo: x })), aberto: 'texto' };
      if (falta(f, 'aplicou')) return { campo: 'aplicou', texto: 'Você deu algum remédio?', opcoes: [{ valor: 'nao', rotulo: 'Não, só vi' }, { valor: 'sim', rotulo: 'Sim, apliquei' }] };
      return null;
    case 'nascimento': {
      if (falta(f, 'mae')) return perguntaAnimal(f, p, 'mae', 'Qual é a mãe?', 'Não sei a mãe');
      const m = an(p, v.mae);
      if (falta(f, 'lote') && (v.pedirLote || !lo(p, m?.lote_id))) return { campo: 'lote', texto: 'Em qual lote fica o bezerro?', opcoes: opLotes(p), aberto: 'numero' };
      if (falta(f, 'vivo')) return { campo: 'vivo', texto: 'Nasceu vivo?', opcoes: [{ valor: 'vivo', rotulo: 'Sim, vivo' }, { valor: 'morto', rotulo: 'Nasceu morto' }] };
      if (falta(f, 'sexo') && v.vivo !== 'morto') return { campo: 'sexo', texto: 'Macho ou fêmea?', opcoes: SEXOS };
      return null;
    }
    case 'morte':
    case 'sumido':
    case 'achado':
      if (falta(f, 'animal') && !v.lote) return perguntaAnimal(f, p, 'animal', f.tipo === 'morte' ? 'Qual animal morreu?' : f.tipo === 'sumido' ? 'Qual animal sumiu?' : 'Qual animal você achou?', 'Não sei o brinco');
      if (!v.animal && !v.lote) return { campo: 'lote', texto: 'De qual lote?', ajuda: p.lotes.length ? undefined : 'Esta fazenda não tem lote neste celular: volte e informe o brinco, ou fale com o gerente.', opcoes: opLotes(p, v.manga), aberto: 'numero' };
      if (!v.animal && falta(f, 'qtd')) return { campo: 'qtd', texto: 'Quantos animais?', opcoes: ['1', '2', '3'].map((x) => ({ valor: x, rotulo: x })), aberto: 'numero' };
      if (f.tipo === 'morte' && falta(f, 'causa')) return { campo: 'causa', texto: 'Morreu de quê?', opcoes: CAUSAS.map((x) => ({ valor: x, rotulo: x })), aberto: 'texto' };
      return null;
    case 'cio':
      if (falta(f, 'animal')) return perguntaAnimal(f, p, 'animal', 'Qual é a vaca?');
      if (falta(f, 'inicio')) return { campo: 'inicio', texto: 'Desde quando está no cio?', opcoes: [{ valor: 'agora', rotulo: 'Vi agora' }, { valor: 'manha', rotulo: 'De manhã' }, { valor: 'tarde', rotulo: 'À tarde' }] };
      return null;
    case 'chuva': {
      if (falta(f, 'mm')) return { campo: 'mm', texto: 'Quantos milímetros marcou?', opcoes: [{ valor: '0', rotulo: 'Não choveu' }], aberto: 'numero' };
      if (falta(f, 'dia')) return { campo: 'dia', texto: 'A chuva foi quando?', opcoes: [{ valor: 'hoje', rotulo: 'Hoje' }, { valor: 'ontem', rotulo: 'Ontem' }] };
      const l = (p.pluviometros ?? []).filter(Boolean);
      if (falta(f, 'local') && l.length > 1) return { campo: 'local', texto: 'Qual pluviômetro?', opcoes: [...l.map((x) => ({ valor: x, rotulo: x })), NAO_SEI] };
      return null;
    }
    case 'transferencia': {
      if (falta(f, 'modo')) return { campo: 'modo', texto: 'O que você mudou?', opcoes: [{ valor: 'manga', rotulo: 'O lote foi para outra manga' }, { valor: 'lote', rotulo: 'Animais foram para outro lote' }] };
      if (falta(f, 'lote')) return { campo: 'lote', texto: v.modo === 'manga' ? 'Qual lote você mudou?' : 'De qual lote saíram?', opcoes: opLotes(p, v.mangaOrigem), aberto: 'numero' };
      if (v.modo === 'manga') return falta(f, 'mangaDestino') ? { ...perguntaManga('Para qual manga foi?', 'mangaDestino') } : null;
      if (falta(f, 'loteDestino')) return { campo: 'loteDestino', texto: 'Para qual lote foram?', opcoes: opLotes(p, null, v.lote), aberto: 'numero' };
      const o = lo(p, v.lote);
      if (falta(f, 'qtd')) return { campo: 'qtd', texto: 'Quantas cabeças passaram?', opcoes: o ? [{ valor: String(o.cabecas), rotulo: `O lote todo (${o.cabecas})` }] : [], aberto: 'numero' };
      if (falta(f, 'sexo') && o && o.machos > 0 && o.femeas > 0 && v.qtd !== o.cabecas) return { campo: 'sexo', texto: 'Machos ou fêmeas?', opcoes: [...SEXOS.map((s) => ({ valor: s.valor, rotulo: `${s.rotulo}s` })), { valor: '__nao', rotulo: 'Dos dois' }] };
      return null;
    }
  }
}

const tira = (f: Ficha, c: string): Ficha => {
  const d = { ...f.duvida };
  delete d[c];
  return { ...f, duvida: Object.keys(d).length ? d : undefined };
};
/** Toque ou fala → resposta. Devolve a ficha nova, ou o que dizer quando não deu para entender. */
export function responder(f0: Ficha, q: Pergunta, resposta: { valor?: string; texto?: string }, p: PacoteCampo): { ficha: Ficha } | { erro: string } {
  let valor = resposta.valor;
  const t = limparFala(resposta.texto ?? '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
  const f: Ficha = { ...tira(f0, q.campo), v: { ...f0.v } };
  delete f.v.naoAchou;
  const por = (v: any) => {
    f.v[q.campo] = v;
    return { ficha: f };
  };
  if (valor === undefined) {
    if (!t) return { erro: 'Fale ou toque em uma resposta.' };
    if (/^(?:eu )?(?:nao sei|nao olhei|nao vi|nao lembro|sem lote|nao tem|nao pus|nao coloquei|nenhum|nao)\b/.test(t) && q.opcoes.some((o) => o.valor === '__nao')) valor = '__nao';
    else if (['manga', 'mangaDestino'].includes(q.campo)) {
      const ps = t.split(' ');
      const m = mangasDitas(ps[0] === 'manga' || ps[0] === 'pasto' ? ps : ['manga', ...ps.filter((x) => !['na', 'no', 'foi', 'e', 'para'].includes(x))], p)[0];
      const ids = m?.ids.filter((id) => q.opcoes.some((o) => o.valor === id)) ?? [];
      if (ids.length === 1) valor = ids[0];
      else if (ids.length > 1) return { ficha: { ...f, duvida: { ...f.duvida, [q.campo]: ids } } };
      else return { erro: `Não achei a manga "${resposta.texto!.trim()}". Fale de novo ou toque no nome dela.` };
    } else if (['lote', 'loteDestino'].includes(q.campo)) {
      if (/^(?:sim|e|isso|esse|este|ele mesmo|e sim)$/.test(t) && q.texto.startsWith('É o lote')) valor = q.opcoes[0].valor;
      else {
        const l = loteNum(/\d+/.exec(t)?.[0], p);
        if (!l) return { erro: 'Não achei esse lote neste celular. Fale só o número, ou toque no lote.' };
        valor = l.id;
      }
    } else if (['animal', 'mae'].includes(q.campo)) {
      const id = t.replace(/\b(?:e|a|o|do|da|brinco|numero|vaca|boi|animal|mae)\b/g, '').replace(/\s+/g, '');
      const l = acharAnimais(id, p, f.tipo === 'cio' || q.campo === 'mae' ? 'F' : undefined);
      if (l.length === 1) valor = l[0].id;
      else if (l.length > 1) return { ficha: { ...f, duvida: { ...f.duvida, [q.campo]: l.map((x) => x.id) } } };
      else return { erro: `Não achei o "${resposta.texto!.trim()}" nos dados deste celular. Fale de novo${q.opcoes.some((o) => o.valor === '__nao') ? ' ou toque em "Não sei"' : ''}.` };
    } else if (q.campo.startsWith('g.faixa')) {
      const n = numero(t);
      if (n == null) return { erro: 'Fale a idade em meses ou em anos, ou toque na faixa.' };
      const meses = /\banos?\b/.test(t) ? n * 12 : n;
      const sx = q.opcoes[0].valor[0] as Sexo;
      const x = FAIXAS_IDADE[sx].find((y) => meses >= y.de && (y.ate === null || meses <= y.ate));
      if (!x) return { erro: 'Não entendi a idade. Toque na faixa.' };
      valor = chaveFaixa(x);
    } else if (q.aberto === 'numero' && numero(t) != null) valor = String(numero(t));
    else {
      const nt = notaDita(t);
      const sx = /\b(?:macho|machos|boi|bois|garrote)\b/.test(t) && !/\bfemea/.test(t) ? 'M' : /\b(?:femea|femeas|vaca|vacas|bezerra)\b/.test(t) && !/\bmacho/.test(t) ? 'F' : null;
      const o =
        q.opcoes.find((x) => limparFala(x.rotulo).replace(/ \| /g, ' ') === t) ??
        ((ITENS as readonly string[]).includes(q.campo) && nt ? q.opcoes.find((x) => x.valor === nt) : undefined) ??
        (q.opcoes.some((x) => x.valor === 'M') ? q.opcoes.find((x) => x.valor === (sx ?? (/dois|2|macho.*femea|femea.*macho/.test(t) ? q.opcoes[2]?.valor : ''))) : undefined) ??
        (q.campo === 'aplicou' ? q.opcoes.find((x) => x.valor === (/^nao|so vi|ainda nao/.test(t) ? 'nao' : /sim|apliquei|dei|mediquei/.test(t) ? 'sim' : '')) : undefined) ??
        (q.campo === 'vivo' ? q.opcoes.find((x) => x.valor === (/mort|nao/.test(t) ? 'morto' : /sim|vivo/.test(t) ? 'vivo' : '')) : undefined) ??
        q.opcoes.find((x) => x.valor !== '__nao' && t.length >= 3 && (limparFala(x.rotulo).includes(t) || t.includes(limparFala(x.rotulo))));
      if (o) valor = o.valor;
      else if (q.aberto === 'texto') return por(resposta.texto!.trim());
      else return { erro: q.aberto === 'numero' ? 'Fale só o número.' : 'Não entendi. Fale de novo ou toque em uma resposta.' };
    }
  }
  if (q.campo === 'qtd' && f.tipo === 'contagem') {
    f.v.grupos = [{ qtd: Number(valor) }];
    return { ficha: f };
  }
  if (q.campo.startsWith('g.')) {
    const [, c, i] = q.campo.split('.');
    const gs: Grupo[] = (f.v.grupos as Grupo[]).map((g) => ({ ...g }));
    if (c === 'sexo' && valor === 'MF') {
      f.v.dividir = Number(i); // a tela pergunta quantos machos
      return { ficha: f };
    }
    (gs[Number(i)] as any)[c] = valor;
    f.v.grupos = gs;
    return { ficha: f };
  }
  if (valor === '__nao') return por(q.campo === 'sexo' && f.tipo === 'transferencia' ? 'todos' : null);
  if (['qtd', 'mm', 'sal'].includes(q.campo)) return por(Number(String(valor).replace(',', '.')));
  return por(valor);
}
/** "tem dos dois": pergunta quantos machos e divide o grupo */
export function perguntaDividir(f: Ficha): Pergunta | null {
  const g = (f.v.grupos as Grupo[] | undefined)?.[f.v.dividir];
  return g ? { campo: 'dividir', texto: `Das ${g.qtd}, quantos são machos?`, opcoes: [], aberto: 'numero' } : null;
}
export function dividir(f0: Ficha, texto: string): { ficha: Ficha } | { erro: string } {
  const gs: Grupo[] = f0.v.grupos;
  const i = f0.v.dividir as number;
  const n = numero(limparFala(texto));
  if (n == null || n > gs[i].qtd) return { erro: `Fale um número até ${gs[i].qtd}.` };
  const novos: Grupo[] = [{ ...gs[i], sexo: 'M' as Sexo, qtd: n, nome: 'machos' }, { ...gs[i], sexo: 'F' as Sexo, qtd: gs[i].qtd - n, nome: 'fêmeas' }].filter((g) => g.qtd > 0);
  const v: Record<string, any> = { ...f0.v, grupos: [...gs.slice(0, i), ...novos, ...gs.slice(i + 1)] };
  delete v.dividir;
  return { ficha: { ...f0, v } };
}

// ------------------------------------------------------------------ conferir e lançar
export type LinhaGuia = { campo: string; rotulo: string; valor: string };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export function linhasDaFicha(f: Ficha, p: PacoteCampo): LinhaGuia[] {
  const v = f.v;
  const l: LinhaGuia[] = [];
  const manga = (id: any) => p.mangas.find((m) => m.id === id)?.nome ?? 'Não informada';
  const lote = (id: any) => (lo(p, id) ? `Lote ${lo(p, id)!.numero}` : 'Sem lote');
  const quem = () => {
    if (v.animal) l.push({ campo: 'animal', rotulo: 'Animal', valor: nomeDoAnimal(an(p, v.animal)!) });
    else l.push({ campo: 'lote', rotulo: 'De onde', valor: v.lote ? `${v.qtd ?? 1} do ${lote(v.lote).toLowerCase()}` : `${v.qtd ?? 1} sem brinco e sem lote, ${comManga(manga(v.manga))}` });
  };
  if (f.tipo === 'contagem') {
    if (!v.lote || v.manga) l.push({ campo: 'manga', rotulo: 'Manga', valor: manga(v.manga) });
    l.push({ campo: 'lote', rotulo: 'Lote', valor: lote(v.lote) });
    const gs: Grupo[] = v.grupos ?? [];
    if (v.lote) l.push({ campo: 'grupos', rotulo: 'Cabeças', valor: String(gs.reduce((s, g) => s + g.qtd, 0)) });
    else gs.forEach((g) => l.push({ campo: 'grupos', rotulo: `${g.qtd} cabeças`, valor: `${g.sexo === 'M' ? 'machos' : 'fêmeas'}, ${faixaPorChave(g.faixa)?.rotulo ?? ''}, ${g.raca ?? ''}` }));
  } else if (f.tipo === 'vistoria') {
    l.push({ campo: 'manga', rotulo: 'Manga', valor: manga(v.manga) });
    ITENS.forEach((k) => l.push({ campo: k, rotulo: NOME_ITEM[k], valor: v[k] ? cap(v[k]) + (k === 'cocho' && v.faltaSal ? ' (falta sal)' : '') : 'Não olhou' }));
    const s = (p.sais ?? []).find((x) => x.id === (v.salId ?? (p.sais?.length === 1 ? p.sais[0].id : null)));
    l.push({ campo: 'sal', rotulo: 'Sal colocado', valor: v.sal ? `${String(v.sal).replace('.', ',')} ${s ? `${s.unidade} de ${s.nome}` : ''}`.trim() : 'Não pôs' });
  } else if (f.tipo === 'sanidade') {
    quem();
    l.push({ campo: 'diag', rotulo: 'O que tem', valor: v.diag ?? '—' }, { campo: 'aplicou', rotulo: 'Remédio', valor: v.aplicou === 'sim' ? 'Aplicou' : 'Não aplicou' });
  } else if (f.tipo === 'nascimento') {
    l.push({ campo: 'mae', rotulo: 'Mãe', valor: v.mae ? nomeDoAnimal(an(p, v.mae)!) : 'Não sabe' }, { campo: 'lote', rotulo: 'Lote', valor: lote(loteNasc(f, p)?.id) });
    l.push({ campo: 'vivo', rotulo: 'Nasceu', valor: v.vivo === 'morto' ? 'Morto' : 'Vivo' });
    if (v.sexo) l.push({ campo: 'sexo', rotulo: 'Sexo', valor: v.sexo === 'M' ? 'Macho' : 'Fêmea' });
  } else if (f.tipo === 'cio') {
    quem();
    l.push({ campo: 'inicio', rotulo: 'Desde', valor: { agora: 'Visto agora', manha: 'De manhã', tarde: 'À tarde' }[v.inicio as string] ?? '' });
  } else if (f.tipo === 'chuva') {
    l.push({ campo: 'mm', rotulo: 'Milímetros', valor: `${String(v.mm).replace('.', ',')} mm` }, { campo: 'dia', rotulo: 'Dia', valor: v.dia === 'ontem' ? 'Ontem' : 'Hoje' });
    if (localChuva(f, p)) l.push({ campo: 'local', rotulo: 'Pluviômetro', valor: localChuva(f, p) });
  } else if (f.tipo === 'transferencia') {
    l.push({ campo: 'lote', rotulo: v.modo === 'manga' ? 'Lote' : 'Saiu do', valor: lote(v.lote) });
    if (v.modo === 'manga') l.push({ campo: 'mangaDestino', rotulo: 'Foi para a manga', valor: manga(v.mangaDestino) });
    else l.push({ campo: 'loteDestino', rotulo: 'Foi para o', valor: lote(v.loteDestino) }, { campo: 'qtd', rotulo: 'Cabeças', valor: `${v.qtd}${v.sexo === 'M' ? ' machos' : v.sexo === 'F' ? ' fêmeas' : ''}` });
  } else {
    quem();
    if (f.tipo === 'morte') l.push({ campo: 'causa', rotulo: 'Causa', valor: v.causa });
  }
  return l;
}
/** Corrigir uma linha: apaga a resposta (e o que depende dela) para perguntar de novo. */
export function corrigir(f: Ficha, campo: string): Ficha {
  const v = { ...f.v };
  delete v[campo];
  if (campo === 'animal') delete v.lote;
  if (campo === 'lote' && ['sanidade', 'morte', 'sumido', 'achado'].includes(f.tipo)) { delete v.animal; delete v.qtd; }
  if (campo === 'cocho') delete v.faltaSal;
  if (campo === 'sal') delete v.salId;
  if (campo === 'lote' && f.tipo === 'nascimento') v.pedirLote = true;
  if (campo === 'mae') delete v.lote;
  return { ...f, v, duvida: undefined };
}
const loteNasc = (f: Ficha, p: PacoteCampo) => lo(p, f.v.lote) ?? lo(p, an(p, f.v.mae)?.lote_id);
const localChuva = (f: Ficha, p: PacoteCampo): string => f.v.local ?? ((p.pluviometros ?? []).filter(Boolean).length === 1 ? p.pluviometros!.filter(Boolean)[0] : '');
export const precisaFoto = (f: Ficha) => f.tipo === 'morte';

/** "manga MILTON 1", mas só "MANGA 4" (sem repetir a palavra) */
const comManga = (nome: string | undefined) => (nome && /^(?:manga|pasto|mangueiro)/i.test(nome) ? nome : `manga ${nome ?? ''}`.trim());
const isoDia = (dias = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
type Pronto = Pick<RegistroCampo, 'fazenda_id' | 'tipo' | 'dados' | 'fotos' | 'resumo'>;
/** Monta o registro igual ao das telas do App de Campo. "campo" = o que precisa ser perguntado de novo. */
export function montarRegistro(f: Ficha, p: PacoteCampo): { registro: Pronto } | { erro: string; campo: string } {
  const v = f.v;
  const obs = f.dito ? `Falou: "${f.dito.slice(0, 400)}"` : '';
  const base = { fazenda_id: p.fazenda.id, fotos: [] as string[] };
  const pronto = (tipo: RegistroCampo['tipo'], dados: Record<string, unknown>, resumo: string) => ({ registro: { ...base, tipo, dados: { ...dados, obs: [dados.obs, obs].filter(Boolean).join('. ') }, resumo } });
  const mg = (id: any) => p.mangas.find((m) => m.id === id) ?? null;
  const a = an(p, v.animal);
  const l = lo(p, v.lote);
  const alvo = a ? { animal_id: a.id, lote_id: a.lote_id, quantidade: 1 } : { animal_id: null, lote_id: l?.id ?? null, quantidade: v.qtd ?? 1 };
  const nome = a ? nomeDoAnimal(a) : l ? `${v.qtd ?? 1} cab. do lote ${l.numero}` : `${v.qtd ?? 1} cab. na ${comManga(mg(v.manga)?.nome)}`;
  if (['sanidade', 'morte', 'sumido', 'achado'].includes(f.tipo) && !a && l && (v.qtd ?? 1) > l.cabecas) return { erro: `O lote ${l.numero} tem ${l.cabecas} cabeças neste celular.`, campo: 'lote' };
  switch (f.tipo) {
    case 'contagem': {
      const gs: Grupo[] = v.grupos;
      const total = gs.reduce((s, g) => s + g.qtd, 0);
      const m = mg(v.manga ?? l?.manga_id);
      if (l) return pronto('contagem', { lote_id: l.id, manga_id: m?.id ?? null, contadas: total }, `Contagem do lote ${l.numero}${m ? ` na ${comManga(m.nome)}` : ''}: ${total} cab.`);
      if (gs.some((g) => !(g.qtd > 0))) return { erro: 'Falta a quantidade.', campo: 'grupos' };
      const grupos = gs.map((g) => {
        const x = faixaPorChave(g.faixa)!;
        return { sexo: g.sexo, faixa: x.rotulo, faixa_de: x.de, faixa_ate: x.ate, raca: g.raca, qtd: g.qtd };
      });
      return pronto('contagem', { lote_id: null, manga_id: m?.id ?? null, grupos, contadas: total }, `Contagem sem lote${m ? ` na ${comManga(m.nome)}` : ''}: ${total} cab.`);
    }
    case 'vistoria': {
      const m = mg(v.manga)!;
      const ruins = ITENS.filter((k) => v[k] === 'ruim').map((k) => NOME_ITEM[k]);
      const salId = v.sal ? v.salId ?? (p.sais?.length === 1 ? p.sais[0].id : null) : null;
      return pronto('vistoria', { manga_id: m.id, agua: v.agua, cocho: v.cocho, capim: v.capim, cerca: v.cerca, sal_sacos: v.sal || null, sal_insumo_id: salId, sal_qtd: v.sal || null, obs: v.faltaSal ? 'Falta sal no cocho' : '' }, `Vistoria da ${comManga(m.nome)}${ruins.length ? ` (${ruins.join(', ')} ruim)` : ''}`);
    }
    case 'sanidade':
      return pronto('sanidade', { ...alvo, manga_id: v.manga ?? null, tipo: 'tratamento', diagnostico: v.diag, peso: a?.peso ? Number(a.peso) : null, medicamentos: [] }, `Problema de saúde – ${nome}: ${v.diag}`);
    case 'nascimento': {
      const mae = an(p, v.mae);
      const lt = loteNasc(f, p);
      if (!lt) return { erro: 'Falta o lote do bezerro.', campo: 'lote' };
      const morto = v.vivo === 'morto';
      return pronto('nascimento', { mae_id: mae?.id ?? null, lote_id: lt.id, sexo: v.sexo ?? null, natimorto: morto, parto: v.parto ?? 'normal', peso: null, brinco: '' }, `Nascimento – ${v.sexo === 'M' ? 'macho' : v.sexo === 'F' ? 'fêmea' : 'bezerro'}${mae ? `, mãe ${nomeDoAnimal(mae)}` : ''}${morto ? ' (nasceu morto)' : ''}`);
    }
    case 'morte':
      return pronto('morte', { ...alvo, causa: v.causa }, `Morte – ${nome}: ${v.causa}`);
    case 'sumido':
    case 'achado':
      return pronto(f.tipo, { ...alvo }, `${f.tipo === 'sumido' ? 'Sumido' : 'Achado'} – ${nome}`);
    case 'cio':
      return pronto('cio', { animal_id: v.animal, inicio: v.inicio, obs: { manha: 'cio desde de manhã', tarde: 'cio desde a tarde' }[v.inicio as string] ?? 'cio visto agora' }, `Cio – ${nome}`);
    case 'chuva': {
      if (!(v.mm >= 0 && v.mm <= 500)) return { erro: 'Confira os milímetros (até 500).', campo: 'mm' };
      const lc = localChuva(f, p);
      return pronto('chuva', { data: isoDia(v.dia === 'ontem' ? -1 : 0), mm: v.mm, local: lc }, `Chuva: ${String(v.mm).replace('.', ',')} mm${lc ? ` (${lc})` : ''}`);
    }
    case 'transferencia': {
      if (!l) return { erro: 'Falta o lote.', campo: 'lote' };
      if (v.modo === 'manga') {
        const m = mg(v.mangaDestino)!;
        if (m.id === l.manga_id) return { erro: `O lote ${l.numero} já está na ${comManga(m.nome)}.`, campo: 'mangaDestino' };
        return pronto('transferencia', { modo: 'manga', lote_origem: l.id, manga_destino: m.id }, `Troca de manga – lote ${l.numero} para a ${comManga(m.nome)}`);
      }
      const d = lo(p, v.loteDestino)!;
      if (d.id === l.id) return { erro: 'O lote de destino é o mesmo de onde saiu.', campo: 'loteDestino' };
      const sx = v.sexo === 'M' || v.sexo === 'F' ? v.sexo : null;
      const tem = sx === 'M' ? l.machos : sx === 'F' ? l.femeas : l.cabecas;
      if (!(v.qtd > 0) || v.qtd > tem) return { erro: `O lote ${l.numero} tem ${tem} ${sx === 'M' ? 'machos' : sx === 'F' ? 'fêmeas' : 'cabeças'} neste celular.`, campo: 'qtd' };
      if (d.sexo && (sx ? sx !== d.sexo : (d.sexo === 'M' ? l.femeas : l.machos) > 0)) return { erro: `O lote ${d.numero} é só de ${d.sexo === 'M' ? 'machos' : 'fêmeas'}.`, campo: sx ? 'loteDestino' : 'sexo' };
      return pronto('transferencia', { modo: 'lote', lote_origem: l.id, lote_destino: d.id, animais: [], quantidade: v.qtd, sexo: sx }, `Troca de lote – ${v.qtd} cab. do lote ${l.numero} para o lote ${d.numero}`);
    }
  }
}

/** "como que eu faço para lançar...": a pessoa quer orientação, não está contando um fato */
export const pedeAjuda = (frase: string) => /\b(?:como|onde)\b.*\b(?:faco|faz|fazer|lanco|lanca|lancar|registro|registrar|coloco|anoto|ponho)\b|\bnao sei\b.*\b(?:fazer|lancar|mexer)\b|\bme ajuda\b|\bquero (?:lancar|registrar|anotar)\b/.test(limparFala(frase));
