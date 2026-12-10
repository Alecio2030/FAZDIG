// V255: tira os XML de dentro dos arquivos escolhidos (XML soltos ou ZIP, inclusive ZIP dentro de ZIP). Sem nada do Expo: dá para testar no Node.
import { unzipSync } from 'fflate';

/** Texto do XML respeitando a codificação declarada (UTF-8 ou ISO-8859-1). */
function deLatin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}
const semBom = (t: string) => t.replace(/^\uFEFF/, '');
function textoDoXml(bytes: Uint8Array): string {
  const latin = /encoding=["']?(iso-8859-1|latin1|windows-1252)/i.test(deLatin1(bytes.subarray(0, 200)));
  if (latin) return deLatin1(bytes);
  try {
    return semBom(new TextDecoder('utf-8').decode(bytes));
  } catch {
    const t = deLatin1(bytes);
    try {
      return semBom(decodeURIComponent(escape(t)));
    } catch {
      return t;
    }
  }
}

function abrir(nome: string, bytes: Uint8Array, saida: string[], profundidade = 0) {
  const ehZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // "PK"
  if (ehZip && profundidade < 3) {
    const arquivos = unzipSync(bytes);
    for (const [n, b] of Object.entries(arquivos)) {
      if (n.endsWith('/')) continue;
      if (/\.zip$/i.test(n) || (b[0] === 0x50 && b[1] === 0x4b)) abrir(n, b, saida, profundidade + 1);
      else if (/\.xml$/i.test(n)) saida.push(textoDoXml(b));
    }
    return;
  }
  if (/\.xml$/i.test(nome) || bytes[0] === 0x3c || (bytes[0] === 0xef && bytes[3] === 0x3c)) saida.push(textoDoXml(bytes));
}

/** Lê um arquivo (XML ou ZIP) e devolve os XML de dentro. */
export function xmlsDoArquivo(nome: string, bytes: Uint8Array): string[] {
  const saida: string[] = [];
  abrir(nome, bytes, saida);
  return saida;
}

