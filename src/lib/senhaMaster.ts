// V270 – Senha Master. O banco recusa alterar ou excluir o que foi feito há mais de 2 horas (gatilho senha_master_trava) e
// responde com o sinal SENHA_MASTER. Aqui o pedido recusado espera a senha e é repetido sozinho: nenhuma tela precisa saber disso.

type Pedir = (motivo: string) => Promise<boolean>;
let pedir: Pedir | null = null;
let emAndamento: Promise<boolean> | null = null;

/** A caixa da senha (PedirSenhaMaster, no App.tsx) se registra aqui. */
export function registrarPedirSenhaMaster(fn: Pedir | null) {
  pedir = fn;
}

/** Vários pedidos recusados ao mesmo tempo esperam a mesma caixa. */
function pedirUmaVez(motivo: string): Promise<boolean> {
  if (!pedir) return Promise.resolve(false);
  if (!emAndamento) emAndamento = pedir(motivo).finally(() => (emAndamento = null));
  return emAndamento;
}

/** fetch do Supabase: igual ao de sempre, mas pede a Senha Master quando o banco exige e repete o mesmo pedido. */
export async function fetchComSenhaMaster(entrada: RequestInfo | URL, opcoes?: RequestInit): Promise<Response> {
  const r = await fetch(entrada as RequestInfo, opcoes);
  if (r.status !== 400) return r;
  const url = typeof entrada === 'string' ? entrada : 'url' in entrada ? entrada.url : String(entrada);
  if (!url.includes('/rest/v1/') || url.includes('/rpc/senha_master_')) return r;
  const texto = await r.text();
  const recusa = () => new Response(texto, { status: r.status, statusText: r.statusText, headers: r.headers });
  let corpo: { hint?: string | null; message?: string } | null = null;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return recusa();
  }
  if (corpo?.hint !== 'SENHA_MASTER') return recusa();
  // Cancelou: a tela recebe a recusa do banco (nada foi alterado).
  if (!(await pedirUmaVez(corpo.message ?? ''))) return recusa();
  return fetch(entrada as RequestInfo, opcoes);
}
