// V299 – Alerta de lançamento em dobro. O banco compara o que está sendo gravado com o que já existe (gatilhos trg_zz_dup) e, se for
// parecido, responde com o sinal DUPLICADO. Aqui a pergunta aparece e, confirmada, o mesmo pedido é repetido: nenhuma tela precisa saber.
import { perguntar } from './perguntar';

/** O banco só manda o aviso para quem se apresenta assim (versão que sabe perguntar). */
export const CLIENTE_APP = 'fazdig-v299';

type Buscar = (entrada: RequestInfo | URL, opcoes?: RequestInit) => Promise<Response>;

/** Envolve o fetch do Supabase. No máximo 4 avisos por gravação. */
export function comAlertaDuplicado(buscar: Buscar): Buscar {
  return async (entrada, opcoes) => {
    const url = typeof entrada === 'string' ? entrada : 'url' in entrada ? entrada.url : String(entrada);
    for (let vez = 0; ; vez++) {
      const r = await buscar(entrada, opcoes);
      if (r.status !== 400 || !url.includes('/rest/v1/') || url.includes('/rpc/duplicado_ciente')) return r;
      const texto = await r.text();
      const devolver = (t = texto) => new Response(t, { status: r.status, statusText: r.statusText, headers: { 'content-type': 'application/json' } });
      let corpo: { hint?: string | null; details?: string | null; message?: string } | null = null;
      try {
        corpo = JSON.parse(texto);
      } catch {
        return devolver();
      }
      if (corpo?.hint !== 'DUPLICADO') return devolver();
      const naoGravado = () => devolver(JSON.stringify({ ...corpo, message: `Não gravado, porque parece repetido:\n${corpo?.message ?? ''}` }));
      if (vez >= 4) return naoGravado();
      const outro = await perguntar('Este lançamento parece repetido', `Já existe no sistema:\n\n${corpo.message}\n\nÉ outro lançamento?`, 'É outro, gravar', 'Não gravar');
      if (!outro) return naoGravado();
      const base = url.slice(0, url.indexOf('/rest/v1/') + 9);
      const c = await buscar(`${base}rpc/duplicado_ciente`, { method: 'POST', headers: opcoes?.headers, body: JSON.stringify({ p_chave: corpo.details, p_motivo: corpo.message }) });
      if (!c.ok) return c;
    }
  };
}
