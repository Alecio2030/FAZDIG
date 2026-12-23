// V296 · Contagem de bovinos por foto: a IA marca um ponto em cada animal e a pessoa confere em cima da foto.
import { supabase } from './supabase';

/** Posição na foto, de 0 a 1 (esquerda → direita, alto → embaixo). */
export type Ponto = { x: number; y: number };
export type LeituraContagem = { pontos: Ponto[]; avisos: string[] };

export async function contarNaFoto(base64: string, formato: string): Promise<LeituraContagem | { erro: string }> {
  const { data: d, error } = await supabase.functions.invoke('contar-gado', { body: { imagem: base64, formato } });
  if (error) {
    let msg = 'Sem resposta da contagem por foto. Confira o sinal da internet.';
    try {
      const j = await (error as any).context?.json();
      if (j?.erro) msg = j.erro;
    } catch {
      /* mantém a mensagem padrão */
    }
    return { erro: msg };
  }
  return lerResposta(d?.dados);
}

/** Puro: limpa a resposta da IA (pontos fora da foto e repetidos no mesmo lugar não contam). */
export function lerResposta(r: any): LeituraContagem | { erro: string } {
  if (!Array.isArray(r?.animais)) return { erro: 'Não consegui contar nesta foto. Tire outra.' };
  const pontos: Ponto[] = [];
  for (const a of r.animais) {
    const x = Number(Array.isArray(a) ? a[0] : a?.x) / 1000;
    const y = Number(Array.isArray(a) ? a[1] : a?.y) / 1000;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) continue;
    if (pontos.some((p) => Math.hypot(p.x - x, p.y - y) < 0.004)) continue;
    pontos.push({ x, y });
  }
  const avisos = (Array.isArray(r.duvidas) ? r.duvidas : []).map(String).slice(0, 5);
  if (r.qualidade === 'ruim') avisos.unshift('Foto difícil de contar: confira com cuidado ou tire outra, mais de perto e de um lugar mais alto.');
  return { pontos, avisos };
}

/** Puro: toque em cima de um ponto tira; toque fora põe um novo. `raio` e o tamanho em pontos da tela. */
export function tocarNaFoto(pontos: Ponto[], px: number, py: number, largura: number, altura: number, raio: number): Ponto[] {
  let perto = -1;
  let menor = raio;
  pontos.forEach((p, i) => {
    const d = Math.hypot(p.x * largura - px, p.y * altura - py);
    if (d <= menor) {
      menor = d;
      perto = i;
    }
  });
  return perto >= 0 ? pontos.filter((_, i) => i !== perto) : [...pontos, { x: px / largura, y: py / altura }];
}
