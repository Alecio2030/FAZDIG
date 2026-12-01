// V222: adaptação do gado à dieta (entrada no cocho) e modo de uso dos insumos (orientação do fabricante).
//
// Serve para qualquer dieta: o plano é uma escada de fases. Em cada fase informa-se quanto vai de
// concentrado (tudo o que não é volumoso: grãos, mistura, núcleo, ração, mineral) e de volumoso, em % do peso vivo.
// No trato, cada grupo é dividido entre os insumos dele na mesma proporção da dieta final.
// Terminada a última fase, vale a dieta inteira (kg/cab da dieta, peso do lote e leitura de cocho).
//
// Os modelos são referências usuais e EDITÁVEIS; o rótulo do fabricante e o nutricionista mandam.

import { formatarNumero } from './formatos';

export type Base = 'mn' | 'ms';
export type FonteVolumoso = 'dieta' | 'alimento' | 'pasto';

export type Fase = {
  /** último dia da fase (contando o 1º dia na dieta como dia 1) */
  ate: number;
  /** concentrado em % do peso vivo */
  conc: number;
  /** volumoso em % do peso vivo (0 = sem volumoso) */
  vol: number;
};

export type PlanoAdaptacao = {
  ativo: boolean;
  modelo?: string | null;
  baseConc: Base;
  baseVol: Base;
  volumoso: FonteVolumoso;
  /** alimento do volumoso da adaptação (quando a dieta final não tem volumoso) */
  volumosoId?: string | null;
  volumosoNome?: string | null;
  fases: Fase[];
};

/** Modo de uso do insumo, como vem no rótulo do fabricante. */
export type ModoUso = {
  texto?: string | null;
  /** consumo da dieta toda depois da adaptação, em % do peso vivo (como vai no cocho) */
  consumoPvMin?: number | null;
  consumoPvMax?: number | null;
  /** dose do produto por cabeça por dia (g) */
  doseMinG?: number | null;
  doseMaxG?: number | null;
  /** dose do produto em % do peso vivo (ex.: suplemento a 0,1% do PV) */
  dosePvMin?: number | null;
  dosePvMax?: number | null;
  /** mistura recomendada: % deste produto + o resto de outro alimento (ex.: 15% + 85% de milho grão inteiro) */
  misturaPerc?: number | null;
  misturaComId?: string | null;
  misturaComNome?: string | null;
  /** escada de adaptação do fabricante */
  adaptacao?: PlanoAdaptacao | null;
};

export const PLANO_VAZIO: PlanoAdaptacao = { ativo: false, baseConc: 'mn', baseVol: 'ms', volumoso: 'dieta', fases: [] };

export type Modelo = { valor: string; rotulo: string; detalhe: string; plano: Omit<PlanoAdaptacao, 'ativo'> };

/** Modelos de referência. "sem_volumoso" é a escada usual dos núcleos para grão inteiro. */
export const MODELOS: Modelo[] = [
  {
    valor: 'sem_volumoso',
    rotulo: 'Grão inteiro, sem volumoso (16 dias)',
    detalhe: 'A mistura (núcleo + grão) sobe de 1,2% a 1,8% do PV e o volumoso cai de 1% a 0,2% do PV na MS; do 16º dia em diante, só a mistura.',
    plano: {
      modelo: 'sem_volumoso',
      baseConc: 'mn',
      baseVol: 'ms',
      volumoso: 'alimento',
      fases: [
        { ate: 4, conc: 1.2, vol: 1.0 },
        { ate: 8, conc: 1.4, vol: 0.8 },
        { ate: 12, conc: 1.6, vol: 0.6 },
        { ate: 15, conc: 1.8, vol: 0.2 },
      ],
    },
  },
  {
    valor: 'escada_volumoso',
    rotulo: 'Confinamento com volumoso (escada de 3 fases, 15 dias)',
    detalhe: 'Na MS: o concentrado sobe de 0,9% a 1,6% do PV e o volumoso desce de 1,2% a 0,7%; do 16º dia, a dieta final.',
    plano: {
      modelo: 'escada_volumoso',
      baseConc: 'ms',
      baseVol: 'ms',
      volumoso: 'dieta',
      fases: [
        { ate: 5, conc: 0.9, vol: 1.2 },
        { ate: 10, conc: 1.2, vol: 1.0 },
        { ate: 15, conc: 1.6, vol: 0.7 },
      ],
    },
  },
  {
    valor: 'semiconfinamento',
    rotulo: 'Suplemento no pasto (7 dias)',
    detalhe: 'O suplemento começa na metade e chega à dose cheia no 8º dia; o pasto é o volumoso (não vai no trato).',
    plano: {
      modelo: 'semiconfinamento',
      baseConc: 'mn',
      baseVol: 'ms',
      volumoso: 'pasto',
      fases: [
        { ate: 3, conc: 0.15, vol: 0 },
        { ate: 7, conc: 0.25, vol: 0 },
      ],
    },
  },
];

export const BASES = [
  { valor: 'mn', rotulo: 'Como vai no cocho' },
  { valor: 'ms', rotulo: 'Na matéria seca' },
];

/** Plano a partir do que vem do banco (jsonb), sempre com fases em ordem e sem valores quebrados. */
export function lerPlano(x: any): PlanoAdaptacao {
  if (!x || typeof x !== 'object') return { ...PLANO_VAZIO };
  const fases: Fase[] = (Array.isArray(x.fases) ? x.fases : [])
    .map((f: any) => ({ ate: Math.round(Number(f.ate) || 0), conc: Number(f.conc) || 0, vol: Number(f.vol) || 0 }))
    .filter((f: Fase) => f.ate > 0)
    .sort((a: Fase, b: Fase) => a.ate - b.ate);
  return {
    ativo: !!x.ativo,
    modelo: x.modelo ?? null,
    baseConc: x.baseConc === 'ms' ? 'ms' : 'mn',
    baseVol: x.baseVol === 'mn' ? 'mn' : 'ms',
    volumoso: x.volumoso === 'alimento' || x.volumoso === 'pasto' ? x.volumoso : 'dieta',
    volumosoId: x.volumosoId ?? null,
    volumosoNome: x.volumosoNome ?? null,
    fases,
  };
}

export const diasDoPlano = (p: PlanoAdaptacao) => (p.fases.length ? p.fases[p.fases.length - 1].ate : 0);

/** Problemas do plano (para não gravar coisa sem sentido). */
export function conferirPlano(p: PlanoAdaptacao): string | null {
  if (!p.ativo) return null;
  if (!p.fases.length) return 'Informe as fases da adaptação.';
  let ant = 0;
  for (const f of p.fases) {
    if (f.ate <= ant) return 'Os dias das fases precisam crescer (ex.: até o dia 4, até o dia 8...).';
    if (f.conc < 0 || f.vol < 0) return 'Percentual negativo na adaptação.';
    if (f.conc > 4 || f.vol > 4) return 'Percentual do peso vivo muito alto na adaptação (acima de 4%).';
    ant = f.ate;
  }
  if (ant > 60) return 'Adaptação com mais de 60 dias: confira os dias.';
  if (p.volumoso === 'alimento' && p.fases.some((f) => f.vol > 0) && !p.volumosoId) return 'Escolha o volumoso da adaptação (ou marque que vem do pasto).';
  return null;
}


/**
 * kg por cabeça (como vai no cocho) de concentrado e de volumoso numa fase, para o peso informado.
 * msConc / msVol: MS média (%) do concentrado e do volumoso da dieta (ou do volumoso da adaptação).
 */
export function kgDaFase(f: Fase, p: PlanoAdaptacao, peso: number, msConc: number | null, msVol: number | null) {
  const paraMn = (perc: number, base: Base, ms: number | null) => {
    const kg = (perc / 100) * peso;
    if (base === 'mn') return kg;
    return ms && ms > 0 ? kg / (ms / 100) : null;
  };
  return {
    conc: paraMn(f.conc, p.baseConc, msConc),
    vol: p.volumoso === 'pasto' ? null : paraMn(f.vol, p.baseVol, msVol),
  };
}

/** Texto curto do plano: "4 fases em 15 dias (1,2% → 1,8% do PV)". */
export function resumoPlano(p: PlanoAdaptacao): string {
  if (!p.ativo || !p.fases.length) return 'Sem adaptação';
  const a = p.fases[0];
  const b = p.fases[p.fases.length - 1];
  return `${p.fases.length} ${p.fases.length === 1 ? 'fase' : 'fases'} em ${b.ate} dias (concentrado de ${formatarNumero(a.conc, 2)}% a ${formatarNumero(b.conc, 2)}% do PV)`;
}

/** Texto do modo de uso para a consulta e para a dieta. */
export function textoModoUso(u: ModoUso | null | undefined): string[] {
  if (!u) return [];
  const l: string[] = [];
  if (u.misturaPerc) l.push(`Mistura: ${formatarNumero(u.misturaPerc, 1)}% deste produto + ${formatarNumero(100 - u.misturaPerc, 1)}% de ${u.misturaComNome ?? 'outro alimento'}`);
  if (u.consumoPvMin || u.consumoPvMax)
    l.push(`Consumo depois da adaptação: ${u.consumoPvMin ? formatarNumero(u.consumoPvMin, 2) : '?'}% a ${u.consumoPvMax ? formatarNumero(u.consumoPvMax, 2) : '?'}% do peso vivo`);
  if (u.doseMinG || u.doseMaxG) l.push(`Dose: ${u.doseMinG ? formatarNumero(u.doseMinG, 0) : '?'} a ${u.doseMaxG ? formatarNumero(u.doseMaxG, 0) : '?'} g/cab/dia`);
  if (u.dosePvMin || u.dosePvMax) l.push(`Dose: ${u.dosePvMin ? formatarNumero(u.dosePvMin, 2) : '?'}% a ${u.dosePvMax ? formatarNumero(u.dosePvMax, 2) : '?'}% do peso vivo`);
  if (u.adaptacao?.ativo) l.push(`Adaptação do fabricante: ${resumoPlano(u.adaptacao)}`);
  return l;
}

export const temModoUso = (u: ModoUso | null | undefined) => !!u && (!!u.texto?.trim() || textoModoUso(u).length > 0);
