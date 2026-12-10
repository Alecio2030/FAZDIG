// V223 (função dfe): códigos das UF e envio SOAP com o certificado do produtor.
// O Ambiente Nacional (IIS) pede o certificado do cliente numa renegociação do TLS, que o Deno (rustls) não faz:
// por isso o envio sai pelo curl/OpenSSL do próprio banco (função dfe_soap) e, para a NF-e (cujo servidor usa HTTP/2,
// que o curl do banco escolhe e que não aceita a renegociação), pela ponte em Node no Netlify (netlify/functions/sefaz.mjs).
import { createClient } from 'npm:@supabase/supabase-js@2';

/** Código IBGE de cada UF (cUF da NF-e). */
export const CODIGO_UF: Record<string, string> = {
  RO: '11', AC: '12', AM: '13', RR: '14', PA: '15', AP: '16', TO: '17', MA: '21', PI: '22', CE: '23', RN: '24', PB: '25', PE: '26', AL: '27',
  SE: '28', BA: '29', MG: '31', ES: '32', RJ: '33', SP: '35', PR: '41', SC: '42', RS: '43', MS: '50', MT: '51', GO: '52', DF: '53',
};

const banco = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const PONTE = Deno.env.get('DFE_PONTE_URL') || 'https://fazendadigitalcaipira.netlify.app/.netlify/functions/sefaz';
let chavePonte: string | null = null;

async function pelaPonte(url: string, envelope: string, acao: string, certPem: string, chavePem: string): Promise<{ status?: number; conteudo?: string; erro?: string }> {
  if (!chavePonte) chavePonte = ((await banco.rpc('dfe_relay_chave')).data as string | null) ?? '';
  let r: Response;
  try {
    r = await fetch(PONTE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-relay-chave': chavePonte },
      body: JSON.stringify({ url, acao, envelope, cert: certPem, chave: chavePem }),
      signal: AbortSignal.timeout(28000),
    });
  } catch {
    return { erro: 'timeout ao falar com a ponte (Netlify)' };
  }
  const tipo = r.headers.get('content-type') ?? '';
  if (r.status === 401) {
    throw new Error('O site do app no Netlify está privado (Project configuration › Visitor access): deixe a produção pública para a ponte com a Receita funcionar.');
  }
  if (r.status === 404 || !tipo.includes('json')) {
    throw new Error('A ponte com a Receita para as NF-e ainda não está publicada no Netlify: ligue o Netlify ao GitHub FAZDIG (passo a passo no LEIA-ME da V223). Os CT-e já funcionam.');
  }
  return (await r.json()) as { status?: number; conteudo?: string; erro?: string };
}

/** Envia um envelope SOAP 1.2 já montado, com o certificado do produtor (mTLS), e devolve o XML da resposta. */
export async function postarSoap(url: string, envelope: string, acao: string, certPem: string, chavePem: string): Promise<string> {
  if (/(^|\.)nfe\.fazenda\.gov\.br$/.test(new URL(url).hostname)) return tratar(await pelaPonte(url, envelope, acao, certPem, chavePem));
  const { data, error } = await banco.rpc('dfe_soap', { p_url: url, p_acao: acao, p_envelope: envelope, p_cert: certPem, p_chave: chavePem });
  if (error) throw new Error(`Falha ao falar com a Sefaz: ${error.message}`);
  return tratar((data ?? {}) as { status?: number; conteudo?: string; erro?: string });
}

function tratar(r: { status?: number; conteudo?: string; erro?: string }): string {
  if (r.erro) {
    if (/timed? ?out|timeout/i.test(r.erro)) throw new Error('A Sefaz não respondeu a tempo. Tente de novo mais tarde.');
    throw new Error(`Falha ao falar com a Sefaz: ${r.erro}`);
  }
  const texto = r.conteudo ?? '';
  if (r.status === 403) throw new Error('A Sefaz recusou o certificado (acesso negado). Confira se o certificado A1 está dentro da validade.');
  if ((r.status ?? 0) >= 400 && !texto.includes('cStat>')) throw new Error(`A Sefaz respondeu com erro ${r.status}. Tente de novo mais tarde.`);
  return texto;
}
