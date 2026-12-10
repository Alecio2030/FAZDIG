// V255 – Importar XMLs de NF-e e CT-e (notas antigas, exportadas pela contabilidade ou baixadas do portal da SEFAZ).
// Aceita vários arquivos de uma vez: XML soltos ou ZIP (também ZIP dentro de ZIP). Lê no aparelho e manda
// o texto dos XML para a função "dfe" (ação "importar"), que grava na mesma lista das Notas recebidas.
import * as DocumentPicker from 'expo-document-picker';
import { xmlsDoArquivo } from './xmlArquivos';
import { arquivoEmBase64, deBase64 } from './conciliacao';
import { supabase } from './supabase';

/** Abre o seletor (vários arquivos) e devolve o texto de todos os XML achados, ou null se cancelou. */
export async function escolherXmls(): Promise<{ xmls: string[]; arquivos: number } | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['text/xml', 'application/xml', 'application/zip', 'application/x-zip-compressed', '*/*'],
    multiple: true,
    copyToCacheDirectory: true,
  });
  if (r.canceled || !r.assets?.length) return null;
  const xmls: string[] = [];
  for (const a of r.assets) {
    const b = deBase64(await arquivoEmBase64(a.uri));
    xmls.push(...xmlsDoArquivo(a.name ?? '', b));
  }
  // só os que são NF-e, CT-e ou evento de cancelamento
  return { xmls: xmls.filter((x) => /<(?:\w+:)?(infNFe|infCte|infEvento)\b/.test(x)), arquivos: r.assets.length };
}

export type ResultadoImportacao = { novas: number; atualizadas: number; canceladas: number; fora: number; invalidos: number; erros: string[] };

/** Manda os XML em lotes para a função dfe e soma o resultado. */
export async function importarXmls(xmls: string[], marcarConferidas: boolean, progresso?: (feitos: number) => void): Promise<ResultadoImportacao> {
  const total: ResultadoImportacao = { novas: 0, atualizadas: 0, canceladas: 0, fora: 0, invalidos: 0, erros: [] };
  const LOTE = 60;
  for (let i = 0; i < xmls.length; i += LOTE) {
    const { data, error } = await supabase.functions.invoke('dfe', { body: { acao: 'importar', xmls: xmls.slice(i, i + LOTE), conferidas: marcarConferidas } });
    if (error) {
      let msg = 'Não foi possível falar com o servidor agora.';
      try {
        const j = await (error as any).context?.json();
        if (j?.erro) msg = j.erro;
      } catch {
        /* mantém */
      }
      total.erros.push(msg);
      break;
    }
    for (const k of ['novas', 'atualizadas', 'canceladas', 'fora', 'invalidos'] as const) total[k] += Number(data?.[k] ?? 0);
    progresso?.(Math.min(i + LOTE, xmls.length));
  }
  return total;
}
