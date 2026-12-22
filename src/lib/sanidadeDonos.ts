// V290 · Sanidade: de quem são os animais tratados. Próprio = custo da fazenda; de parceiro = a receber dele.
import { consulta, supabase } from './supabase';
import { formatarMoeda, formatarNumero } from './formatos';

export type ModoCobranca = 'parte' | 'tudo' | 'acerto' | 'custo';
export type DonoTratado = {
  chave: string;
  /** false = próprio */
  parceiro: boolean;
  pessoa: string | null;
  nome: string | null;
  cabecas: string;
  parceria: string | null;
  parceriaNumero: number | null;
  /** % dos medicamentos que é do parceiro, pelas condições da parceria */
  perc: number | null;
  modo: ModoCobranca;
};
let seq = 1;
export const donoVazio = (cabecas = ''): DonoTratado => ({ chave: `d${seq++}`, parceiro: false, pessoa: null, nome: null, cabecas, parceria: null, parceriaNumero: null, perc: null, modo: 'tudo' });
export const modoPadrao = (perc: number | null): ModoCobranca => (perc == null || perc >= 100 ? 'tudo' : perc <= 0 ? 'custo' : 'parte');

/** Pelo cadastro dos animais do lote (ou do animal). */
export async function lerDonos(fazenda: string, lote: string | null, animal: string | null): Promise<DonoTratado[]> {
  const d = await consulta<any[]>(supabase.rpc('sanidade_donos_de', { p_fazenda: fazenda, p_lote: lote, p_animal: animal }));
  return (d ?? []).map((x) => {
    const perc = x.perc != null ? Number(x.perc) : null;
    return { ...donoVazio(String(x.cabecas)), parceiro: !!x.pessoa, pessoa: x.pessoa, nome: x.nome, parceria: x.parceria, parceriaNumero: x.parceria_numero, perc, modo: modoPadrao(perc) };
  });
}

/** Quanto do custo é cobrado do parceiro, em %. */
export const percCobrado = (d: DonoTratado) => (!d.parceiro || d.modo === 'custo' || d.modo === 'acerto' ? 0 : d.modo === 'parte' ? d.perc ?? 100 : 100);

export function conferirDonos(donos: DonoTratado[], cabecas: number): string | null {
  if (!donos.length) return 'Informe de quem são os animais tratados.';
  if (donos.some((d) => d.parceiro && !d.pessoa)) return 'Escolha o parceiro dono dos animais.';
  if (donos.length > 1 && donos.some((d) => !(Number(d.cabecas) >= 1))) return 'Informe quantas cabeças são de cada proprietário (ou tire quem não teve animal tratado).';
  const chaves = donos.map((d) => `${d.parceiro ? d.pessoa : ''}|${d.parceria ?? ''}`);
  if (new Set(chaves).size !== chaves.length) return 'O mesmo proprietário aparece duas vezes.';
  const soma = donos.length === 1 ? cabecas : donos.reduce((s, d) => s + Number(d.cabecas || 0), 0);
  return soma === cabecas ? null : `Propriedade: a soma dá ${formatarNumero(soma)} cabeças e foram tratadas ${formatarNumero(cabecas)}.`;
}
export const donosParaBanco = (donos: DonoTratado[], cabecas: number) =>
  donos.map((d) => ({
    pessoa: d.parceiro ? d.pessoa : null,
    parceria: d.parceiro ? d.parceria : null,
    cabecas: donos.length === 1 ? cabecas : Number(d.cabecas),
    modo: d.parceiro ? (d.modo === 'acerto' || d.modo === 'custo' ? d.modo : 'cobrar') : null,
    perc_cobrar: d.parceiro && (d.modo === 'tudo' || d.modo === 'parte') ? percCobrado(d) : null,
  }));

export type Cobranca = { titulos?: number; total?: number; sem_custo?: boolean; no_acerto?: boolean; indefinido?: boolean } | null;
export function textoCobranca(c: Cobranca): string {
  if (!c) return '';
  if (c.indefinido) return ' Falta informar de quem são os animais tratados (na consulta da aplicação).';
  return (
    (c.titulos ? ` A receber do parceiro: ${formatarMoeda(Number(c.total))} (${c.titulos} ${c.titulos === 1 ? 'título' : 'títulos'}).` : '') +
    (c.sem_custo ? ' Há remédio sem preço de compra: o custo e a cobrança dele ficam pendentes. Lance o valor da compra e depois toque em "Atualizar o custo" na consulta da aplicação.' : '') +
    (c.no_acerto ? ' Este custo já entrou no acerto final da parceria: não foi cobrado de novo.' : '')
  );
}

export function textoDonos(donos: any): string | null {
  const l = (Array.isArray(donos) ? donos : donos ? [donos] : []) as any[];
  if (!l.length) return 'Propriedade não informada';
  return l.map((d) => `${d.pessoa_id ? (Array.isArray(d.pessoa) ? d.pessoa[0] : d.pessoa)?.nome ?? 'Parceiro' : 'Próprio'}${l.length > 1 ? `: ${formatarNumero(d.cabecas)}` : ''}`).join(' · ');
}
