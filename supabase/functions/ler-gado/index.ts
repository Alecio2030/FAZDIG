// V265: lê a foto (ou PDF) da relação de animais do lote — romaneio, caderno, ficha, ou o brinco com o visor da balança —
// e devolve brinco, sexo, idade e peso para a tela de conferência do lote. A chave da IA fica só aqui (secret ANTHROPIC_API_KEY).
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

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

const MODELO = 'claude-sonnet-5-5';
const MODELO_RESERVA = 'claude-haiku-4-5-20251001';

const PROMPT = `A foto traz animais bovinos de uma fazenda: uma relação escrita (romaneio, ficha, caderno, tela ou ticket da balança) ou o brinco de um animal, com ou sem o visor da balança.
Responda SOMENTE com um JSON válido, sem texto antes ou depois, sem crases, neste formato:
{"data": "aaaa-mm-dd"|null,
 "animais": [{"brinco": string|null, "sexo": "M"|"F"|null, "idade_meses": number|null, "nascimento": "aaaa-mm-dd"|null, "peso": number|null, "raca": string|null, "escore": number|null}],
 "duvidas": [string]}
Regras:
- Uma entrada por animal, na ordem do papel. Copie os números do brinco dígito a dígito, com as letras e os zeros à esquerda.
- "sexo": M = macho, boi, garrote, bezerro, touro, novilho; F = fêmea, vaca, novilha, bezerra. Se a folha inteira for de um sexo só (no título), use para todos.
- "idade_meses": idade em meses; "2 anos" = 24; numa faixa ("13 a 24 meses") use o meio (18); "+36 meses" ou "acima de 36" = 43. Se houver data de nascimento, preencha "nascimento" e deixe a idade null.
- "peso": quilos, com ponto decimal (312,5 vira 312.5). Se a coluna estiver em arrobas, deixe null e avise em "duvidas".
- "raca": a raça ou o cruzamento como está escrito. "escore": escore corporal de 1 a 5, se houver coluna para isso.
- "data": a data escrita no papel, se houver (dd/mm/aaaa vira aaaa-mm-dd).
- Copie só o que está escrito. Nunca estime peso, idade ou sexo olhando para o animal. Linhas de total, média e soma não são animais.
- Campo ilegível ou ausente = null. Em "duvidas", diga em poucas palavras o que ficou em dúvida (ex.: "brinco da linha 7: 1041 ou 1047").`;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Use POST.' }, 405);

  const chave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!chave) return resposta({ erro: 'A leitura por foto ainda não está ligada: falta a chave da IA (ANTHROPIC_API_KEY) nos Secrets do Supabase.' }, 503);
  if (papel(req) !== 'authenticated') return resposta({ erro: 'Entre no app para ler a foto.' }, 401);

  let corpo: { imagem?: string; formato?: string };
  try {
    corpo = await req.json();
  } catch {
    return resposta({ erro: 'Pedido inválido.' }, 400);
  }
  if (!corpo.imagem || corpo.imagem.length < 1000) return resposta({ erro: 'Arquivo não recebido.' }, 400);
  if (corpo.imagem.length > 9_000_000) return resposta({ erro: 'Arquivo grande demais. Fotografe uma folha por vez.' }, 413);
  const formato = EXT[corpo.formato ?? ''] ? corpo.formato! : 'image/jpeg';
  const anexo =
    formato === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: corpo.imagem } }
      : { type: 'image', source: { type: 'base64', media_type: formato, data: corpo.imagem } };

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
          : 'Não foi possível ler a foto agora.',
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
    return resposta({ erro: d.stop_reason === 'max_tokens' ? 'A lista é grande demais para uma foto só. Fotografe em partes.' : 'Não consegui ler esta foto. Tire outra, de frente e com boa luz.' }, 422);
  }
});
