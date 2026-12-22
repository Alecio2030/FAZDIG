import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Lista from './Lista';
import { formatarMoeda } from '../lib/formatos';
import { cores, tam } from '../tema';

export type ItemMarcar = { id: string; titulo: string; linhas: (string | null | undefined)[]; valor: number; selo?: string };
type Props = {
  itens: ItemMarcar[];
  marcados: string[];
  aoMarcar: (ids: string[]) => void;
  aoAbrir: (id: string) => void;
  /** sem o quadrinho: quem só acompanha */
  soVer?: boolean;
};

/** V294 · Relação com quadrinho para marcar. Tocar no nome marca; "Abrir" mostra o título. */
export default function ListaMarcar({ itens, marcados, aoMarcar, aoAbrir, soVer }: Props) {
  const todos = itens.length > 0 && itens.every((i) => marcados.includes(i.id));
  const trocar = (id: string) => (soVer ? aoAbrir(id) : aoMarcar(marcados.includes(id) ? marcados.filter((x) => x !== id) : [...marcados, id]));
  const alternarTodos = () => {
    const ids = itens.map((i) => i.id);
    aoMarcar(todos ? marcados.filter((x) => !ids.includes(x)) : [...new Set([...marcados, ...ids])]);
  };
  return (
    <View style={{ gap: 6 }}>
      {!soVer && (
        <Pressable onPress={alternarTodos} style={estilos.todos} accessibilityRole="checkbox" accessibilityState={{ checked: todos }}>
          <Ionicons name={todos ? 'checkbox' : 'square-outline'} size={26} color={cores.primaria} />
          <Text style={estilos.todosTexto}>{todos ? 'Desmarcar todos' : `Marcar todos (${itens.length})`}</Text>
        </Pressable>
      )}
      <Lista>
        {itens.map((i) => {
          const marcado = marcados.includes(i.id);
          return (
            <View key={i.id} style={[estilos.item, marcado && !soVer && { backgroundColor: '#F4F8F1' }]}>
              <Pressable onPress={() => trocar(i.id)} style={estilos.corpo} accessibilityRole={soVer ? 'button' : 'checkbox'} accessibilityState={soVer ? undefined : { checked: marcado }} accessibilityLabel={`${i.titulo}, ${formatarMoeda(i.valor)}`}>
                {!soVer && <Ionicons name={marcado ? 'checkbox' : 'square-outline'} size={26} color={cores.primaria} />}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={estilos.titulo}>{i.titulo}</Text>
                  {(i.linhas.filter(Boolean) as string[]).map((l, k) => (
                    <Text key={k} style={estilos.detalhe}>{l}</Text>
                  ))}
                  {i.selo ? <Text style={estilos.selo}>{i.selo}</Text> : null}
                </View>
              </Pressable>
              <View style={estilos.direita}>
                <Text style={estilos.valor}>{formatarMoeda(i.valor)}</Text>
                <Text style={estilos.abrir} onPress={() => aoAbrir(i.id)} accessibilityRole="link">Abrir ›</Text>
              </View>
            </View>
          );
        })}
      </Lista>
    </View>
  );
}

const estilos = StyleSheet.create({
  todos: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingHorizontal: 12 },
  todosTexto: { fontSize: tam.texto, fontWeight: '700', color: cores.primaria },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: cores.cartao },
  corpo: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  titulo: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
  detalhe: { fontSize: tam.pequeno, color: cores.textoSuave },
  selo: { fontSize: tam.pequeno, fontWeight: '700', color: cores.primaria },
  direita: { alignItems: 'flex-end', gap: 6 },
  valor: { fontSize: tam.texto, fontWeight: '700', color: cores.cafe },
  abrir: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria, paddingVertical: 4 },
});
