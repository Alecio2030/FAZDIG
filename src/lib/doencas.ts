// V252 – Sanidade no App de Campo: quais remédios do estoque servem para a doença informada.
// Funciona sem sinal: cruza o que o vaqueiro escreveu com as doenças mais comuns do gado e com o cadastro
// do medicamento (nome, princípio ativo e "indicações"). É só sugestão: quem receita é o veterinário.

export type Doenca = { nome: string; nomes: string[]; termos: string[] };

/** nomes = como o pessoal fala; termos = princípios ativos e palavras que aparecem nas bulas/indicações */
export const DOENCAS: Doenca[] = [
  { nome: 'Bicheira (miíase)', nomes: ['bicheira', 'miiase', 'bicho', 'larva', 'umbigo bichado'], termos: ['miiase', 'bicheira', 'larvicida', 'ivermectina', 'doramectina', 'abamectina', 'triclorfon', 'diclorvos', 'clorpirifos', 'cipermetrina', 'spinosad', 'prata', 'cicatrizante'] },
  { nome: 'Berne', nomes: ['berne'], termos: ['berne', 'ivermectina', 'doramectina', 'abamectina', 'moxidectina', 'triclorfon', 'eprinomectina'] },
  { nome: 'Carrapato', nomes: ['carrapato', 'carrapatos', 'carrapaticida'], termos: ['carrapat', 'ectoparasit', 'ivermectina', 'doramectina', 'moxidectina', 'eprinomectina', 'fluazuron', 'fipronil', 'amitraz', 'cipermetrina', 'deltametrina', 'clorpirifos', 'diazinon'] },
  { nome: 'Mosca-dos-chifres', nomes: ['mosca', 'moscas', 'mosca dos chifres', 'mosca do chifre'], termos: ['mosca', 'ectoparasit', 'cipermetrina', 'deltametrina', 'fipronil', 'diazinon', 'clorpirifos', 'diclorvos', 'abamectina'] },
  { nome: 'Piolho e sarna', nomes: ['piolho', 'sarna', 'coceira'], termos: ['piolho', 'sarna', 'ectoparasit', 'ivermectina', 'doramectina', 'cipermetrina', 'deltametrina', 'amitraz'] },
  { nome: 'Verminose', nomes: ['verme', 'vermes', 'verminose', 'barriga d agua', 'magro', 'pelo arrepiado'], termos: ['vermifug', 'verminose', 'endoparasit', 'helmint', 'nematoide', 'ivermectina', 'doramectina', 'moxidectina', 'eprinomectina', 'albendazol', 'fenbendazol', 'oxfendazol', 'ricobendazol', 'levamisol', 'closantel', 'nitroxinil', 'disofenol'] },
  { nome: 'Tristeza parasitária (babesiose/anaplasmose)', nomes: ['tristeza', 'tpb', 'babesiose', 'anaplasmose', 'babesia', 'anaplasma', 'urina vermelha', 'urina escura'], termos: ['tristeza', 'babesi', 'anaplasm', 'hemoparasit', 'imidocarb', 'diminazen', 'diaceturato', 'oxitetraciclina', 'enrofloxacina'] },
  { nome: 'Pneumonia (doença respiratória)', nomes: ['pneumonia', 'gripe', 'tosse', 'catarro', 'respiratoria', 'chiado', 'febre'], termos: ['pneumon', 'respirat', 'broncopneumon', 'oxitetraciclina', 'florfenicol', 'tulatromicina', 'tilmicosina', 'ceftiofur', 'enrofloxacina', 'marbofloxacina', 'gamitromicina', 'penicilina'] },
  { nome: 'Diarreia de bezerro (curso)', nomes: ['diarreia', 'curso', 'caganeira', 'disenteria', 'enterite'], termos: ['diarr', 'enterit', 'colibacil', 'salmonel', 'sulfa', 'trimetoprim', 'enrofloxacina', 'neomicina', 'gentamicina', 'florfenicol', 'eletrolit', 'soro'] },
  { nome: 'Umbigo inflamado (onfalite)', nomes: ['umbigo', 'onfalite', 'umbigo inchado'], termos: ['umbig', 'onfal', 'iodo', 'oxitetraciclina', 'penicilina', 'ceftiofur'] },
  { nome: 'Casco / manqueira (pododermatite)', nomes: ['casco', 'manqueira', 'mancando', 'manco', 'podridao', 'frieira', 'pododermatite'], termos: ['casco', 'pododerm', 'podal', 'manqueira', 'oxitetraciclina', 'ceftiofur', 'penicilina', 'florfenicol', 'sulfato de cobre', 'formol'] },
  { nome: 'Olho branco (ceratoconjuntivite)', nomes: ['olho', 'olho branco', 'conjuntivite', 'ceratoconjuntivite', 'lacrimejando', 'cegueira'], termos: ['conjuntiv', 'ceratoc', 'oftalm', 'olho', 'oxitetraciclina', 'florfenicol', 'tulatromicina'] },
  { nome: 'Mastite', nomes: ['mastite', 'ubere', 'teta', 'leite empedrado', 'peito'], termos: ['mastit', 'intramamar', 'cefalexina', 'cloxacilina', 'ceftiofur', 'cefquinoma', 'gentamicina', 'penicilina'] },
  { nome: 'Infecção no útero / placenta retida', nomes: ['placenta', 'metrite', 'retencao', 'utero', 'corrimento', 'aborto'], termos: ['metrit', 'placent', 'uterin', 'endometr', 'oxitetraciclina', 'ceftiofur', 'cloprostenol', 'dinoprost'] },
  { nome: 'Ferida, abscesso e infecção', nomes: ['ferida', 'ferimento', 'machucado', 'corte', 'abscesso', 'caroco', 'inchaco', 'infeccao', 'pus'], termos: ['ferid', 'infec', 'abscess', 'cicatriz', 'antibiot', 'antimicrob', 'oxitetraciclina', 'penicilina', 'ceftiofur', 'florfenicol', 'enrofloxacina', 'repelente'] },
  { nome: 'Febre, dor e inflamação', nomes: ['febre', 'dor', 'inflamacao', 'inchado', 'abatido', 'parado'], termos: ['anti-inflamat', 'antiinflamat', 'antitermic', 'analges', 'febre', 'flunixin', 'meloxicam', 'cetoprofeno', 'dipirona', 'dexametasona', 'fenilbutazona'] },
  { nome: 'Tripanossomose', nomes: ['tripanossomose', 'tripanossoma', 'trypanosoma'], termos: ['tripanoss', 'trypanos', 'isometamidio', 'diminazen'] },
  { nome: 'Febre do leite (falta de cálcio)', nomes: ['febre do leite', 'hipocalcemia', 'caida', 'deitada', 'nao levanta', 'paresia'], termos: ['calcio', 'hipocalcem', 'borogluconato', 'gluconato', 'paresia'] },
  { nome: 'Fraqueza / carência de vitaminas e minerais', nomes: ['fraco', 'fraqueza', 'anemia', 'carencia', 'vitamina', 'pelo feio', 'desnutrido'], termos: ['vitamin', 'mineral', 'modificador', 'organico', 'b12', 'ferro', 'fosforo', 'selenio', 'adelaide', 'anemia'] },
  { nome: 'Clostridioses (manqueira, carbúnculo)', nomes: ['clostridiose', 'carbunculo', 'carbunco', 'morte subita', 'gangrena', 'botulismo'], termos: ['clostrid', 'carbunc', 'botul', 'polivalente', 'penicilina'] },
  { nome: 'Papilomatose (verruga)', nomes: ['verruga', 'papiloma', 'papilomatose', 'figueira'], termos: ['papilom', 'verrug', 'autovacina'] },
  { nome: 'Raiva', nomes: ['raiva', 'morcego', 'hidrofobia'], termos: ['raiva', 'antirrabica', 'anti-rabica'] },
  { nome: 'Brucelose', nomes: ['brucelose', 'brucella'], termos: ['bruce', 'b19', 'rb51'] },
  { nome: 'Leptospirose', nomes: ['leptospirose', 'lepto'], termos: ['leptospir', 'estreptomicina'] },
  { nome: 'Aftosa', nomes: ['aftosa', 'febre aftosa'], termos: ['aftosa'] },
];

/** tira acento, deixa minúsculo e troca pontuação por espaço */
export function normalizar(t: string | null | undefined): string {
  return (t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** doenças da lista que batem com o que foi escrito no diagnóstico */
export function doencasDoTexto(texto: string): Doenca[] {
  const t = ` ${normalizar(texto)} `;
  if (t.trim().length < 3) return [];
  return DOENCAS.filter((d) => d.nomes.some((n) => t.includes(` ${normalizar(n)}`)));
}

type Med = { id: string; nome: string; categoria: string; serve: string | null; ativo?: string | null; saldo: number };

export type Indicado<M extends Med> = { med: M; doencas: string[]; porCadastro: boolean };

/**
 * Remédios do cadastro que servem para o diagnóstico: primeiro os que o próprio cadastro diz (indicações),
 * depois os que o princípio ativo ou o nome indicam. Com estoque antes dos sem estoque.
 */
export function remediosParaDiagnostico<M extends Med>(diagnostico: string, meds: M[]): { doencas: Doenca[]; indicados: Indicado<M>[] } {
  const doencas = doencasDoTexto(diagnostico);
  const palavras = normalizar(diagnostico).split(' ').filter((p) => p.length >= 4);
  const r: Indicado<M>[] = [];
  for (const m of meds) {
    const serve = normalizar(m.serve);
    const tudo = ` ${normalizar(`${m.nome} ${m.ativo ?? ''} ${m.serve ?? ''}`)} `;
    // o cadastro diz que serve (palavra do diagnóstico nas indicações)
    const porCadastro = !!serve && (palavras.some((p) => serve.includes(p)) || doencas.some((d) => d.nomes.some((n) => serve.includes(normalizar(n)))));
    const porTermo = doencas.filter((d) => d.termos.some((x) => tudo.includes(normalizar(x))));
    if (porCadastro || porTermo.length) r.push({ med: m, doencas: porTermo.map((d) => d.nome), porCadastro });
  }
  r.sort((a, b) => Number(b.med.saldo > 0) - Number(a.med.saldo > 0) || Number(b.porCadastro) - Number(a.porCadastro) || a.med.nome.localeCompare(b.med.nome, 'pt-BR'));
  return { doencas, indicados: r };
}

/** Para cada remédio do estoque: para que doenças ele é indicado (pelo cadastro e pelo princípio ativo). */
export function paraQueServe(m: { nome: string; serve: string | null; ativo?: string | null }): string[] {
  const tudo = ` ${normalizar(`${m.nome} ${m.ativo ?? ''} ${m.serve ?? ''}`)} `;
  return DOENCAS.filter((d) => d.termos.some((x) => tudo.includes(normalizar(x)))).map((d) => d.nome);
}
