// Foto pela câmera ou pela galeria, igual no celular (Expo Go) e no navegador (PC e celular pelo site).
// No navegador a foto vem do tamanho que a câmera fez (vários MB): aqui ela é reduzida antes de seguir.
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

export type Foto = { uri: string; base64: string; mimeType: string };

type Opcoes = {
  quality?: number;
  allowsEditing?: boolean;
  aspect?: [number, number];
  /** maior lado da imagem no navegador, em pontos (padrão 2000: dá para ler nota fiscal) */
  ladoWeb?: number;
};

/** { negado: true } = sem permissão; { foto: null } = a pessoa desistiu. */
export async function escolherImagem(camera: boolean, opcoes: Opcoes = {}): Promise<{ negado: true } | { foto: Foto | null }> {
  const { ladoWeb = 2000, ...resto } = opcoes;
  const web = Platform.OS === 'web';
  if (!web) {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return { negado: true };
  }
  // V252: no navegador (PC, Android e iPhone pelo site) a "câmera" do expo abria o arquivo do sistema:
  // agora abre a câmera de verdade (webcam no PC, câmera traseira no celular). Sem câmera, cai no arquivo.
  if (web && camera) {
    const tirada = await fotoDaCameraWeb().catch(() => null);
    if (tirada === 'cancelou') return { foto: null };
    if (tirada) {
      const reduzida = await reduzirNoNavegador(tirada, ladoWeb, Math.max(0.6, opcoes.quality ?? 0.7));
      if (reduzida) return { foto: reduzida };
    }
  }
  const pedido = { base64: true, ...resto };
  const r = camera ? await ImagePicker.launchCameraAsync(pedido) : await ImagePicker.launchImageLibraryAsync(pedido);
  const a = r.canceled ? null : r.assets?.[0];
  if (!a) return { foto: null };
  if (web) {
    const reduzida = await reduzirNoNavegador(a.uri, ladoWeb, Math.max(0.6, opcoes.quality ?? 0.7));
    if (reduzida) return { foto: reduzida };
    const m = /^data:([^;,]+);base64,(.*)$/s.exec(a.uri);
    if (m) return { foto: { uri: a.uri, base64: m[2], mimeType: m[1] } };
  }
  if (!a.base64) return { foto: null };
  return { foto: { uri: a.uri, base64: a.base64, mimeType: a.mimeType ?? 'image/jpeg' } };
}

/** V167: reduz uma imagem escolhida de arquivo (no navegador), igual à da câmera. Null fora do navegador ou se falhar. */
export async function reduzirImagemArquivo(uri: string, lado = 2000): Promise<Foto | null> {
  if (Platform.OS !== 'web') return null;
  return reduzirNoNavegador(uri, lado, 0.7);
}

/** Desenha a imagem num quadro menor e devolve em JPEG. Null se o navegador não conseguir. */
async function reduzirNoNavegador(uri: string, lado: number, qualidade: number): Promise<Foto | null> {
  try {
    const w = globalThis as any;
    const img: any = await new Promise((ok, falha) => {
      const i = new w.Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('imagem'));
      i.src = uri;
    });
    const maior = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    if (!maior) return null;
    const escala = Math.min(1, lado / maior);
    const largura = Math.round((img.naturalWidth || img.width) * escala);
    const altura = Math.round((img.naturalHeight || img.height) * escala);
    const tela = w.document.createElement('canvas');
    tela.width = largura;
    tela.height = altura;
    const ctx = tela.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff'; // fundo branco: imagem com transparência não fica preta
    ctx.fillRect(0, 0, largura, altura);
    ctx.drawImage(img, 0, 0, largura, altura);
    const dados: string = tela.toDataURL('image/jpeg', qualidade);
    const base64 = dados.slice(dados.indexOf(',') + 1);
    if (!base64) return null;
    return { uri: dados, base64, mimeType: 'image/jpeg' };
  } catch {
    return null;
  }
}

/** V252: há câmera no navegador? (para mostrar o botão "Tirar foto") */
export function temCameraWeb(): boolean {
  const n = (globalThis as any).navigator;
  return !!n?.mediaDevices?.getUserMedia;
}

/**
 * V252: abre a câmera no navegador numa tela por cima do app (vídeo ao vivo + Tirar foto / Cancelar / Virar).
 * Devolve a foto em data URL, 'cancelou', ou null quando não há câmera (aí a tela usa o arquivo).
 */
function fotoDaCameraWeb(): Promise<string | 'cancelou' | null> {
  const w = globalThis as any;
  const doc = w.document;
  if (!temCameraWeb() || !doc) return Promise.resolve(null);
  return new Promise((resolver) => {
    let fluxo: any = null;
    let frente = false;
    const fundo = doc.createElement('div');
    fundo.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#000;display:flex;flex-direction:column;align-items:center;justify-content:center;';
    const video = doc.createElement('video');
    video.setAttribute('playsinline', 'true');
    video.setAttribute('autoplay', 'true');
    video.muted = true;
    video.style.cssText = 'max-width:100%;max-height:calc(100% - 110px);object-fit:contain;';
    const barra = doc.createElement('div');
    barra.style.cssText = 'position:absolute;bottom:0;left:0;right:0;height:100px;display:flex;align-items:center;justify-content:space-around;background:rgba(0,0,0,.6);';
    const botao = (texto: string, cor: string) => {
      const b = doc.createElement('button');
      b.textContent = texto;
      b.style.cssText = `font-size:18px;font-weight:700;padding:14px 22px;border-radius:30px;border:0;color:#fff;background:${cor};cursor:pointer;`;
      barra.appendChild(b);
      return b;
    };
    const cancelar = botao('Cancelar', '#666');
    const tirar = botao('📷 Tirar foto', '#2E7D32');
    const virar = botao('↺ Virar', '#666');
    fundo.appendChild(video);
    fundo.appendChild(barra);
    const parar = () => fluxo?.getTracks?.().forEach((t: any) => t.stop());
    const fechar = (r: string | 'cancelou' | null) => {
      parar();
      fundo.remove();
      resolver(r);
    };
    const ligar = async () => {
      parar();
      try {
        fluxo = await w.navigator.mediaDevices.getUserMedia({ video: { facingMode: frente ? 'user' : { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        video.srcObject = fluxo;
        await video.play().catch(() => undefined);
      } catch {
        fechar(null); // sem câmera ou sem permissão: segue pelo arquivo
      }
    };
    cancelar.onclick = () => fechar('cancelou');
    virar.onclick = () => { frente = !frente; ligar(); };
    tirar.onclick = () => {
      const lw = video.videoWidth;
      const lh = video.videoHeight;
      if (!lw || !lh) return;
      const tela = doc.createElement('canvas');
      tela.width = lw;
      tela.height = lh;
      tela.getContext('2d')?.drawImage(video, 0, 0, lw, lh);
      fechar(tela.toDataURL('image/jpeg', 0.85));
    };
    doc.body.appendChild(fundo);
    ligar();
  });
}
