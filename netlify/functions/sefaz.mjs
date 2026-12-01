// V223: ponte com a Receita (Ambiente Nacional da NF-e) para a função "dfe" do Supabase.
// O servidor nacional da NF-e pede o certificado do cliente numa renegociação do TLS 1.2, que o servidor
// das funções do Supabase não faz; o Node (OpenSSL) faz. Esta função só repassa o envelope SOAP com o certificado
// do produtor e devolve a resposta. Não guarda nada. Só atende quem tiver a chave guardada no cofre do Supabase.
import https from 'node:https';

const SUPABASE_URL = 'https://ultkkwvojisfgpebnhhl.supabase.co';
const CHAVE_PUBLICA = 'sb_publishable_sP9TZ53HT5rbGa4ah2gjtQ_FbECDhug';

const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

async function chaveValida(chave) {
  if (!chave || chave.length < 32) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/dfe_relay_ok`, {
      method: 'POST',
      headers: { apikey: CHAVE_PUBLICA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p: chave }),
    });
    return (await r.json()) === true;
  } catch {
    return false;
  }
}

function postar(url, acao, envelope, cert, key) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: u.hostname,
        port: 443,
        path: u.pathname + u.search,
        method: 'POST',
        cert,
        key,
        minVersion: 'TLSv1.2',
        maxVersion: 'TLSv1.2', // a renegociação só existe até o TLS 1.2
        headers: { 'Content-Type': `application/soap+xml; charset=utf-8; action="${acao}"`, 'Content-Length': Buffer.byteLength(envelope) },
        timeout: 9000,
      },
      (res) => {
        let dados = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (dados += c));
        res.on('end', () => resolve({ status: res.statusCode, conteudo: dados }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(envelope);
  });
}

export default async (req) => {
  if (req.method !== 'POST') return json({ erro: 'Use POST.' }, 405);
  if (!(await chaveValida(req.headers.get('x-relay-chave') ?? ''))) return json({ erro: 'Sem permissão.' }, 403);
  let p;
  try {
    p = await req.json();
  } catch {
    return json({ erro: 'Pedido inválido.' }, 400);
  }
  let host = '';
  try {
    host = new URL(p.url).hostname;
  } catch {
    /* fica vazio */
  }
  if (!/\.fazenda\.gov\.br$/.test(host) || !String(p.url).startsWith('https://')) return json({ erro: 'Endereço não permitido.' }, 400);
  try {
    return json(await postar(p.url, String(p.acao ?? ''), String(p.envelope ?? ''), String(p.cert ?? ''), String(p.chave ?? '')));
  } catch (e) {
    return json({ status: 0, erro: String(e?.message ?? e) });
  }
};
