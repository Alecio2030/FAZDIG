// V266 · Lê a relação de animais por foto, PDF ou planilha (usado na entrada de animais e na pesagem do lote).
import * as DocumentPicker from 'expo-document-picker';
import { arquivoEmBase64, deBase64 } from './conciliacao';
import { escolherImagem } from './fotos';
import { lerFotoGado } from './confinamento';
import { lerPlanilhaGado, type AnimalLido, type OpcaoPlanilha } from './planilhaGado';

/** null = a pessoa desistiu de escolher o arquivo */
export type Leitura = { animais: AnimalLido[]; data: string | null; avisos: string[] } | { erro: string } | null;

export async function lerGadoPorFoto(modo: 'camera' | 'galeria' | 'pdf', aoLer: (texto: string) => void): Promise<Leitura> {
  let base64: string;
  let formato: string;
  if (modo === 'pdf') {
    const r = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return null;
    base64 = await arquivoEmBase64(r.assets[0].uri);
    formato = 'application/pdf';
  } else {
    const r = await escolherImagem(modo === 'camera', { quality: 0.8, ladoWeb: 2400 });
    if ('negado' in r) return { erro: 'Sem permissão para a câmera/fotos. Libere nos Ajustes do celular.' };
    if (!r.foto) return null;
    base64 = r.foto.base64;
    formato = r.foto.mimeType;
  }
  aoLer('Lendo a foto… (pode levar até 1 minuto numa lista grande)');
  return lerFotoGado(base64, formato);
}

/** V267: as listas da planilha (uma por aba e por coluna de peso) */
export async function lerGadoPorPlanilha(aoLer: (texto: string) => void): Promise<{ opcoes: OpcaoPlanilha[] } | { erro: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'text/csv', 'text/comma-separated-values', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  aoLer('Lendo a planilha…');
  return lerPlanilhaGado(r.assets[0].name ?? '', deBase64(await arquivoEmBase64(r.assets[0].uri)));
}
