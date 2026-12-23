// V296: conta os bovinos de uma foto e devolve um ponto por animal, para a pessoa conferir em cima da foto.
// Não identifica animal, sexo nem peso. A chave da IA fica só aqui (secret ANTHROPIC_API_KEY).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Papel de quem chamou (o token já foi validado pelo Supabase): 'authenticated' = usuário logado no app. */
function papel(req: Request): string | null {
  try {
    const t = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return p.role ?? null;
  } catch {
    return null;
  }
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const MODELO = 'claude-sonnet-5-5';
const MODELO_RESERVA = 'claude-haiku-4-5-20251001';

const PROMPT = `Conte os bovinos (bois, vacas, bezerros, búfalos) desta foto de fazenda, marcando um ponto em cada um.
Responda SOMENTE com um JSON válido, sem texto antes ou depois, sem crases, neste formato:
{"animais": [[x, y], ...], "qualidade": "boa"|"regular"|"ruim", "duvidas": [string]}
Regras:
- Percorra a foto por faixas, do fundo para a frente e da esquerda para a direita, para não pular nem repetir animal.
- Um ponto por animal, no meio da parte visível do corpo (de preferência entre a cabeça e a cernelha). x e y vão de 0 a 1000: x = 0 na borda esquerda e 1000 na direita; y = 0 no alto e 1000 embaixo.
- Marque também o animal encoberto em parte, quando der para ver com clareza que é outro animal (cabeça, orelhas, lombo ou anca próprios). Conte bezerros.
- Não marque cavalo, cachorro, gente, sombra, reflexo, cocho, cupim nem pedra. Não chute animais que não aparecem.
- "qualidade": "ruim" se estiver longe, escura, tremida ou com o gado muito amontoado.
- "duvidas": em poucas palavras, em português, onde a conta pode falhar (ex.: "gado amontoado no fundo, à direita"). Sem dúvida, lista vazia.
- Sem bovinos na foto: "animais": [].`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Use POST.' }, 405);

  const chave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!chave) return resposta({ erro: 'A contagem por foto ainda não está ligada: falta a chave da IA (ANTHROPIC_API_KEY) nos Secrets do Supabase.' }, 503);
  if (papel(req) !== 'authenticated') return resposta({ erro: 'Entre no app para contar pela foto.' }, 401);

  let corpo: { imagem?: string; formato?: string };
  try {
    corpo = await req.json();
  } catch {
    return resposta({ erro: 'Pedido inválido.' }, 400);
  }
  if (!corpo.imagem || corpo.imagem.length < 1000) return resposta({ erro: 'Arquivo não recebido.' }, 400);
  if (corpo.imagem.length > 9_000_000) return resposta({ erro: 'Foto grande demais. Tire outra pelo próprio app.' }, 413);
  const formato = EXT[corpo.formato ?? ''] ? corpo.formato! : 'image/jpeg';
  const anexo = { type: 'image', source: { type: 'base64', media_type: formato, data: corpo.imagem } };

  const chamar = (modelo: string) =>
    fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': chave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: modelo, max_tokens: 16000, messages: [{ role: 'user', content: [anexo, { type: 'text', text: PROMPT }] }] }),
    });
  const lerComReserva = async () => {
    const r1 = await chamar(MODELO);
    if (r1.ok || !(r1.status === 404 || r1.status === 400)) return r1;
    const t = await r1.clone().text();
    if (r1.status === 400 && !/model/i.test(t)) return r1;
    console.error('modelo principal indisponível, usando o reserva', r1.status, t.slice(0, 200));
    return chamar(MODELO_RESERVA);
  };

  const r = await lerComReserva();
  if (!r.ok) {
    const t = await r.text();
    console.error('IA', r.status, t.slice(0, 500));
    return resposta(
      {
        erro:
          r.status === 401 ? 'A chave da IA não foi aceita. Confira o secret ANTHROPIC_API_KEY.'
          : r.status === 400 && /credit/i.test(t) ? 'Sem crédito na conta da IA. Compre créditos em platform.claude.com › Billing.'
          : r.status === 429 || r.status === 529 ? 'A IA está ocupada. Tente de novo em instantes.'
          : 'Não foi possível contar pela foto agora.',
      },
      502,
    );
  }
  const d = await r.json();
  const texto = (d.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
  const limpo = texto.replace(/```json|```/g, '').trim();
  try {
    const dados = JSON.parse(limpo.slice(limpo.indexOf('{'), limpo.lastIndexOf('}') + 1));
    return resposta({ dados });
  } catch {
    return resposta({ erro: d.stop_reason === 'max_tokens' ? 'Tem gado demais numa foto só. Fotografe em partes.' : 'Não consegui contar nesta foto. Tire outra, de um lugar mais alto e com boa luz.' }, 422);
  }
});
