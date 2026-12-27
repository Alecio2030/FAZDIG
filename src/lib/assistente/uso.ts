// V302 – as operações mais usadas (guardadas no aparelho) e as perguntas que o assistente não soube responder.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../supabase';

const CHAVE = 'assistente_usos';
const COMECO = ['comprar-produto', 'despesa', 'pagar', 'vender-gado', 'pesar', 'vacinar', 'adubar', 'abastecer-tanque', 'nascimento', 'troca-manga'];

async function ler(): Promise<Record<string, number>> {
  try {
    return JSON.parse((await AsyncStorage.getItem(CHAVE)) ?? '{}');
  } catch {
    return {};
  }
}
/** Ids das mais usadas neste aparelho; no começo, as do dia a dia. */
export async function maisUsadas(): Promise<string[]> {
  const u = await ler();
  return [...Object.keys(u).sort((a, b) => u[b] - u[a]), ...COMECO.filter((x) => !u[x])];
}
export async function contarUso(id: string) {
  const u = await ler();
  u[id] = (u[id] ?? 0) + 1;
  await AsyncStorage.setItem(CHAVE, JSON.stringify(u)).catch(() => undefined);
}

/** Guarda o que a pessoa procurou e não achou, para completar o manual. Sem sinal, não faz nada. */
export function anotarNaoAchou(frase: string) {
  const t = frase.trim().slice(0, 200);
  if (t.length < 3) return;
  supabase.rpc('assistente_nao_achou', { p_pergunta: t }).then(() => undefined, () => undefined);
}
export type NaoAchada = { pergunta: string; vezes: number; ultima: string };
export async function lerNaoAchadas(): Promise<NaoAchada[]> {
  const { data, error } = await supabase.rpc('assistente_nao_achadas');
  if (error) throw error;
  return (data ?? []) as NaoAchada[];
}
