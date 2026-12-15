import { Alert } from './alerta';

/** Pergunta com dois botões e espera a resposta: true = confirmou. */
export function perguntar(titulo: string, mensagem: string, confirmar = 'Confirmar', voltar = 'Alterar'): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      titulo,
      mensagem,
      [
        { text: voltar, style: 'cancel', onPress: () => resolve(false) },
        { text: confirmar, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Sexo definido no lote (V265: sem sexo = lote de confinamento com machos e fêmeas, aceita os dois). */
export async function sexoDoLote(supabase: any, loteId: string): Promise<{ sexo: 'M' | 'F' | null; numero: number | null }> {
  const { data: l } = await supabase.from('lotes').select('sexo, numero').eq('id', loteId).single();
  return { sexo: (l?.sexo?.trim() || null) as 'M' | 'F' | null, numero: l?.numero ?? null };
}
