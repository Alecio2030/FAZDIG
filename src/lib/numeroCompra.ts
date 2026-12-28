// V306 – As letras da fazenda na frente do nº da compra: "FG 125". O nº da compra é um só no Grupo inteiro
// (não se repete entre as fazendas); as letras são a sigla do cadastro da fazenda (a mesma dos lotes e do imobilizado).
// No banco nada muda: a compra continua guardando só o número.
import { siglaDe, siglaPeloNome } from './useSigla';

/** "FG 125". Sem sigla no cadastro (Administrativo, Particular ou fazenda que a pessoa não abre), só o número. */
export function numeroCompra(numero: number | string | null | undefined, fazendaId: string | null | undefined): string {
  if (numero == null || numero === '') return '?';
  const s = siglaDe(fazendaId);
  return s ? `${s} ${numero}` : String(numero);
}

const NUMERO_NO_TEXTO = /(compra nº )(\d+)/gi;

/** Descrição gravada pelo sistema ("Compra nº 41 – 10 cab.") com as letras da fazenda: "Compra nº FG 41 – 10 cab.". */
export function comSigla<T extends string | null | undefined>(texto: T, fazenda: { id?: string | null; nome?: string | null }): T {
  if (!texto) return texto;
  const s = siglaDe(fazenda.id) ?? siglaPeloNome(fazenda.nome);
  return (s ? texto.replace(NUMERO_NO_TEXTO, `$1${s} $2`) : texto) as T;
}

/** Histórico dos relatórios: usa as letras que já vêm no documento da mesma linha ("Compra nº FG 41"). */
export function historicoComSigla(historico: string | null, documento: string | null): string | null {
  const m = /compra nº ([A-Z]{2}) (\d+)/i.exec(documento ?? '');
  return m && historico ? historico.replace(NUMERO_NO_TEXTO, (x, a, n) => (n === m[2] ? `${a}${m[1]} ${n}` : x)) : historico;
}

/** O que foi digitado é um nº de compra? "125", "FG 125", "fg-125" ou "FG125" → 125. */
export function lerNumeroCompra(texto: string): { numero: number; comLetras: boolean } | null {
  const m = /^([a-z]{2})?[\s-]*0*(\d{1,9})$/i.exec(texto.trim());
  return m ? { numero: Number(m[2]), comLetras: !!m[1] } : null;
}
