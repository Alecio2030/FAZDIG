// V305 – ouvir a pessoa e ler a pergunta em voz alta, com o que o próprio navegador já tem (sem custo e sem pacote novo).
// Onde não há (Expo Go, alguns navegadores), a tela usa o microfone do teclado e os botões.
import { Platform } from 'react-native';

const w: any = Platform.OS === 'web' ? globalThis : null;
const Reconhecedor = w?.SpeechRecognition ?? w?.webkitSpeechRecognition ?? null;
export const temMicrofone = !!Reconhecedor;
export const temLeitura = !!w?.speechSynthesis && typeof w?.SpeechSynthesisUtterance === 'function';

const ERROS: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere o microfone para este site nos ajustes do celular, ou use o microfone do teclado.',
  'service-not-allowed': 'Este navegador não deixou usar o microfone. Use o microfone do teclado.',
  'audio-capture': 'Não achei o microfone deste aparelho.',
  network: 'Sem sinal, este celular não entende a voz. Toque nas respostas, ou use o microfone do teclado.',
  'no-speech': 'Não ouvi nada. Toque e fale de novo.',
};

/** Começa a ouvir. Devolve como parar. aoOuvir recebe o texto (final = terminou de falar). */
export function ouvir(aoOuvir: (texto: string, final: boolean) => void, aoFim: (erro?: string) => void): () => void {
  calar();
  const r = new Reconhecedor();
  r.lang = 'pt-BR';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let erro: string | undefined;
  let ultimo = '';
  let entregue = false;
  r.onresult = (e: any) => {
    let t = '';
    let final = false;
    for (let i = 0; i < e.results.length; i++) {
      t += `${e.results[i][0].transcript} `;
      final = !!e.results[i].isFinal;
    }
    ultimo = t.replace(/\s+/g, ' ').trim();
    if (entregue) return;
    entregue = final;
    aoOuvir(ultimo, final);
  };
  r.onerror = (e: any) => {
    if (e.error !== 'aborted') erro = ERROS[e.error] ?? 'Não consegui ouvir. Tente de novo ou toque nas respostas.';
  };
  r.onend = () => {
    if (!entregue && ultimo) aoOuvir(ultimo, true); // alguns celulares param sem mandar o resultado final
    aoFim(ultimo ? undefined : erro);
  };
  try {
    r.start();
  } catch {
    aoFim('Não consegui abrir o microfone. Tente de novo.');
  }
  return () => {
    try {
      r.stop();
    } catch {
      /* já parou */
    }
  };
}

export function calar() {
  if (temLeitura) w.speechSynthesis.cancel();
}
export function ler(texto: string) {
  if (!temLeitura) return;
  calar();
  const u = new w.SpeechSynthesisUtterance(texto);
  u.lang = 'pt-BR';
  const voz = w.speechSynthesis.getVoices().find((v: any) => /^pt.BR/i.test(v.lang));
  if (voz) u.voice = voz;
  w.speechSynthesis.speak(u);
}
