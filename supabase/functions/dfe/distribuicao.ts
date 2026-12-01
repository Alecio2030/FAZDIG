// V223: distribuição de DF-e do Ambiente Nacional (NF-e e CT-e de interesse do CPF/CNPJ) e manifestação do destinatário.
// NT 2014.002 (NF-e) e NT 2015.002 (CT-e). Só produção: as notas que interessam são as reais.
import { postarSoap } from './sefaz.ts';
import { assinar } from './assinatura.ts';
import { NS_NFE } from './xml.ts';

const URL_DIST_NFE = 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx';
const URL_DIST_CTE = 'https://www1.cte.fazenda.gov.br/CTeDistribuicaoDFe/CTeDistribuicaoDFe.asmx';
const URL_EVENTO_AN = 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx';

export type TipoDfe = 'nfe' | 'cte';

const soNum = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

/** Texto da primeira etiqueta com esse nome (com ou sem prefixo). */
export function tag(xml: string | null | undefined, nome: string): string | null {
  if (!xml) return null;
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1].trim() : null;
}
const docDe = (bloco: string | null) => soNum(tag(bloco, 'CNPJ') ?? tag(bloco, 'CPF'));

function envelope(corpo: string): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">' +
    `<soap12:Body>${corpo}</soap12:Body></soap12:Envelope>`
  );
}

export type Lote = { cStat: string; motivo: string; ultNSU: string | null; maxNSU: string | null; docs: { nsu: string; schema: string; xml: string }[] };

async function descompactar(b64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(b64.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const fluxo = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(fluxo).text();
}

/** Pede à Sefaz os documentos depois do último NSU. */
export async function distribuir(tipo: TipoDfe, documento: string, cUF: string, ultNSU: string, certPem: string, chavePem: string): Promise<Lote> {
  const ident = documento.length === 14 ? `<CNPJ>${documento}</CNPJ>` : `<CPF>${documento}</CPF>`;
  const nsu = ultNSU.padStart(15, '0');
  let resp: string;
  if (tipo === 'nfe') {
    const corpo = `<distDFeInt xmlns="${NS_NFE}" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${cUF}</cUFAutor>${ident}<distNSU><ultNSU>${nsu}</ultNSU></distNSU></distDFeInt>`;
    resp = await postarSoap(
      URL_DIST_NFE,
      envelope(`<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>${corpo}</nfeDadosMsg></nfeDistDFeInteresse>`),
      'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse',
      certPem,
      chavePem,
    );
  } else {
    const corpo = `<distDFeInt xmlns="http://www.portalfiscal.inf.br/cte" versao="1.00"><tpAmb>1</tpAmb><cUFAutor>${cUF}</cUFAutor>${ident}<distNSU><ultNSU>${nsu}</ultNSU></distNSU></distDFeInt>`;
    resp = await postarSoap(
      URL_DIST_CTE,
      envelope(`<cteDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe"><cteDadosMsg>${corpo}</cteDadosMsg></cteDistDFeInteresse>`),
      'http://www.portalfiscal.inf.br/cte/wsdl/CTeDistribuicaoDFe/cteDistDFeInteresse',
      certPem,
      chavePem,
    );
  }
  const ret = resp.match(/<retDistDFeInt[\s\S]*<\/retDistDFeInt>/)?.[0] ?? resp;
  const docs: Lote['docs'] = [];
  for (const m of ret.matchAll(/<docZip([^>]*)>([^<]+)<\/docZip>/g)) {
    const attrs = m[1];
    docs.push({
      nsu: attrs.match(/NSU="(\d+)"/)?.[1] ?? '',
      schema: attrs.match(/schema="([^"]+)"/)?.[1] ?? '',
      xml: await descompactar(m[2]),
    });
  }
  return { cStat: tag(ret, 'cStat') ?? '', motivo: tag(ret, 'xMotivo') ?? 'Sem resposta da Sefaz.', ultNSU: tag(ret, 'ultNSU'), maxNSU: tag(ret, 'maxNSU'), docs };
}

/** Fazendas do mesmo CPF/CNPJ: a nota vai para a fazenda pela Inscrição Estadual. */
export type FazendaIE = { id: string; ie: string };

function fazendaPelaIE(fazendas: FazendaIE[], ies: (string | null)[]): string | null {
  if (fazendas.length === 1) return fazendas[0].id;
  for (const ie of ies.map(soNum).filter(Boolean)) {
    const f = fazendas.find((x) => x.ie && x.ie === ie);
    if (f) return f.id;
  }
  return null;
}

export type Registro = Record<string, unknown> & { chave: string };
export type Leitura = { registro?: Registro; cancelada?: string };

/** Lê um documento distribuído e devolve o que gravar (ou a chave cancelada). */
export function interpretar(tipo: TipoDfe, documento: string, fazendas: FazendaIE[], d: { nsu: string; schema: string; xml: string }): Leitura {
  const base = { documento, tipo, nsu: d.nsu };
  const s = d.schema;
  if (tipo === 'nfe') {
    if (s.startsWith('resNFe')) {
      const sit = tag(d.xml, 'cSitNFe');
      const tpNF = tag(d.xml, 'tpNF');
      return {
        registro: {
          ...base,
          chave: soNum(tag(d.xml, 'chNFe')),
          emitente_doc: docDe(d.xml),
          emitente_nome: tag(d.xml, 'xNome'),
          emitente_ie: soNum(tag(d.xml, 'IE')),
          data_emissao: tag(d.xml, 'dhEmi'),
          valor: tag(d.xml, 'vNF'),
          tp_nf: tpNF,
          natureza: tpNF === '0' ? 'venda' : 'compra',
          situacao_sefaz: sit === '3' ? 'cancelada' : sit === '2' ? 'denegada' : 'autorizada',
          fazenda_id: fazendas.length === 1 ? fazendas[0].id : null,
          completo: false,
        },
      };
    }
    if (s.startsWith('procNFe')) {
      const chave = d.xml.match(/<infNFe[^>]*Id="NFe(\d{44})"/)?.[1] ?? soNum(tag(d.xml, 'chNFe'));
      const ide = tag(d.xml, 'ide');
      const emit = tag(d.xml, 'emit');
      const dest = tag(d.xml, 'dest');
      const emitDoc = docDe(emit);
      const tpNF = tag(ide, 'tpNF');
      const propria = emitDoc === documento;
      const cStat = tag(tag(d.xml, 'protNFe'), 'cStat');
      return {
        registro: {
          ...base,
          chave,
          numero: tag(ide, 'nNF'),
          serie: tag(ide, 'serie'),
          emitente_doc: emitDoc,
          emitente_nome: tag(emit, 'xNome'),
          emitente_ie: soNum(tag(emit, 'IE')),
          data_emissao: tag(ide, 'dhEmi') ?? tag(ide, 'dEmi'),
          valor: tag(tag(d.xml, 'ICMSTot'), 'vNF') ?? tag(d.xml, 'vNF'),
          tp_nf: tpNF,
          natureza: propria ? 'emitida' : tpNF === '0' ? 'venda' : 'compra',
          situacao_sefaz: cStat === '101' || cStat === '135' || cStat === '151' ? 'cancelada' : cStat === '110' || cStat === '301' || cStat === '302' ? 'denegada' : 'autorizada',
          fazenda_id: fazendaPelaIE(fazendas, propria ? [tag(emit, 'IE')] : [tag(dest, 'IE')]),
          completo: true,
          xml: d.xml,
        },
      };
    }
    // eventos: só o cancelamento muda a nota
    if (s.startsWith('resEvento') || s.startsWith('procEventoNFe')) {
      if (tag(d.xml, 'tpEvento') === '110111') return { cancelada: soNum(tag(d.xml, 'chNFe')) };
    }
    return {};
  }
  // CT-e
  if (s.startsWith('procCTe') || s.startsWith('procCTeOS')) {
    const chave = d.xml.match(/<infCte[^>]*Id="CTe(\d{44})"/)?.[1] ?? '';
    if (!chave) return {};
    const ide = tag(d.xml, 'ide');
    const emit = tag(d.xml, 'emit');
    const emitDoc = docDe(emit);
    const ies = ['rem', 'dest', 'exped', 'receb', 'toma4', 'toma']
      .map((b) => tag(d.xml, b))
      .filter((b) => b && docDe(b) === documento)
      .map((b) => tag(b, 'IE'));
    return {
      registro: {
        ...base,
        chave,
        numero: tag(ide, 'nCT'),
        serie: tag(ide, 'serie'),
        emitente_doc: emitDoc,
        emitente_nome: tag(emit, 'xNome'),
        emitente_ie: soNum(tag(emit, 'IE')),
        data_emissao: tag(ide, 'dhEmi'),
        valor: tag(tag(d.xml, 'vPrest'), 'vTPrest'),
        natureza: emitDoc === documento ? 'emitida' : 'frete',
        fazenda_id: fazendaPelaIE(fazendas, ies),
        completo: true,
        xml: d.xml,
      },
    };
  }
  if (s.startsWith('procEventoCTe') && tag(d.xml, 'tpEvento') === '110111') return { cancelada: soNum(tag(d.xml, 'chCTe')) };
  return {};
}

// ---------- manifestação do destinatário (NF-e) ----------
export type TipoManifestacao = 'ciencia' | 'confirmacao' | 'desconhecimento' | 'nao_realizada';
const EVENTO: Record<TipoManifestacao, { cod: string; desc: string }> = {
  ciencia: { cod: '210210', desc: 'Ciencia da Operacao' },
  confirmacao: { cod: '210200', desc: 'Confirmacao da Operacao' },
  desconhecimento: { cod: '210220', desc: 'Desconhecimento da Operacao' },
  nao_realizada: { cod: '210240', desc: 'Operacao nao Realizada' },
};

const agoraBrasilia = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 19) + '-03:00';
const limpar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[<>&"']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 255);

/** Manda um lote (até 20) de manifestações e devolve o resultado de cada chave. */
export async function manifestar(
  documento: string,
  tipo: TipoManifestacao,
  chaves: string[],
  justificativa: string | null,
  certPem: string,
  chavePem: string,
): Promise<Record<string, { ok: boolean; cStat: string; motivo: string }>> {
  const e = EVENTO[tipo];
  const ident = documento.length === 14 ? `<CNPJ>${documento}</CNPJ>` : `<CPF>${documento}</CPF>`;
  const quando = agoraBrasilia();
  const eventos: string[] = [];
  for (const ch of chaves.slice(0, 20)) {
    const inf =
      `<infEvento Id="ID${e.cod}${ch}01"><cOrgao>91</cOrgao><tpAmb>1</tpAmb>${ident}<chNFe>${ch}</chNFe><dhEvento>${quando}</dhEvento>` +
      `<tpEvento>${e.cod}</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento>` +
      `<detEvento versao="1.00"><descEvento>${e.desc}</descEvento>${tipo === 'nao_realizada' && justificativa ? `<xJust>${limpar(justificativa)}</xJust>` : ''}</detEvento></infEvento>`;
    eventos.push(`<evento xmlns="${NS_NFE}" versao="1.00">${inf}${await assinar(inf, certPem, chavePem)}</evento>`);
  }
  const lote = `<envEvento xmlns="${NS_NFE}" versao="1.00"><idLote>${String(Date.now()).slice(-15)}</idLote>${eventos.join('')}</envEvento>`;
  const resp = await postarSoap(
    URL_EVENTO_AN,
    envelope(`<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">${lote}</nfeDadosMsg>`),
    'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento',
    certPem,
    chavePem,
  );
  const out: Record<string, { ok: boolean; cStat: string; motivo: string }> = {};
  const geral = { cStat: tag(resp, 'cStat') ?? '', motivo: tag(resp, 'xMotivo') ?? 'Sem resposta da Sefaz.' };
  for (const m of resp.matchAll(/<retEvento[\s\S]*?<\/retEvento>/g)) {
    const ch = soNum(tag(m[0], 'chNFe'));
    const cStat = tag(m[0], 'cStat') ?? '';
    // 135/136 registrado; 573 = já havia esse evento (duplicidade): vale como feito
    out[ch] = { ok: ['135', '136', '573'].includes(cStat), cStat, motivo: tag(m[0], 'xMotivo') ?? '' };
  }
  for (const ch of chaves.slice(0, 20)) if (!out[ch]) out[ch] = { ok: false, ...geral };
  return out;
}
