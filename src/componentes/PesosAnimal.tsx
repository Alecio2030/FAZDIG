import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import CampoData from './CampoData';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../lib/datas';
import { formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { gmd, textoGmd } from '../lib/pesagens';
import { perguntar } from '../lib/perguntar';
import type { NavPilha } from '../navegacao/rotas';
import { cores, tam } from '../tema';

type Peso = { id: string; data: string; peso_kg: number; origem: string; pesagem: { id: string; numero: number } | null };
const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);

/**
 * Todos os pesos guardados do animal (cadastro e pesagens), do mais novo para o mais antigo, com o ganho entre eles.
 * V269: inclui, altera (data e peso) e exclui aqui mesmo. O que veio da aba Pesagem muda também na pesagem.
 */
export default function PesosAnimal({ animalId, aoMudar }: { animalId: string; aoMudar?: (ultimo: { kg: number | null; data: string | null }) => void }) {
  const navegacao = useNavigation<NavPilha>();
  const [pesos, setPesos] = useState<Peso[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | 'novo' | null>(null);
  const [data, setData] = useState('');
  const [peso, setPeso] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(
    () =>
      consulta<any[]>(
        supabase
          .from('animal_pesos')
          .select('id, data, peso_kg, origem, item:pesagem_itens ( pesagem:pesagens ( id, numero ) )')
          .eq('animal_id', animalId)
          .order('data', { ascending: false })
          .order('created_at', { ascending: false }),
      )
        .then((d) => setPesos(d.map((x) => ({ id: x.id, data: x.data, peso_kg: Number(x.peso_kg), origem: x.origem, pesagem: um(um(x.item)?.pesagem) }))))
        .catch((e) => setErro(traduzirErro(e))),
    [animalId],
  );
  useEffect(() => {
    carregar();
  }, [carregar]);

  function abrir(p: Peso | null) {
    setErro(null);
    setAviso(null);
    setEditando(p ? p.id : 'novo');
    setData(p ? doBanco(p.data) : hojeBR());
    setPeso(p ? numeroParaCampo(p.peso_kg) : '');
  }

  async function enviar(corpo: Record<string, any>, feito: string) {
    setSalvando(true);
    setErro(null);
    try {
      const r = await consulta<any>(supabase.rpc('animal_peso', { p: { animal: animalId, ...corpo } }));
      setEditando(null);
      setAviso(`${feito}${r?.lotes ? ' A média da pesagem do lote foi refeita.' : ''}`);
      aoMudar?.({ kg: r?.peso != null ? Number(r.peso) : null, data: r?.data ?? null });
      await carregar();
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(false);
    }
  }

  function gravar() {
    if (!dataValida(data)) return setErro('Informe a data da pesagem.');
    const kg = lerNumero(peso);
    if (kg == null || kg <= 0) return setErro('Informe o peso em kg.');
    const novo = editando === 'novo';
    enviar({ acao: novo ? 'incluir' : 'alterar', id: novo ? null : editando, data: paraBanco(data), peso: kg }, novo ? 'Pesagem incluída.' : 'Pesagem alterada.');
  }

  async function excluir(p: Peso) {
    setAviso(null);
    if (!(await perguntar('Excluir pesagem', `Excluir o peso de ${formatarNumero(p.peso_kg, 1)} kg, de ${doBanco(p.data)}? Não dá para desfazer.`, 'Excluir', 'Cancelar'))) return;
    enviar({ acao: 'excluir', id: p.id }, 'Pesagem excluída.');
  }

  if (!pesos) return erro ? <Aviso tipo="erro" texto={erro} /> : <ActivityIndicator color={cores.primaria} />;

  const primeiro = pesos[pesos.length - 1];
  const ultimo = pesos[0];
  const geral = pesos.length > 1 ? textoGmd(gmd(primeiro.peso_kg, primeiro.data, ultimo.peso_kg, ultimo.data)) : null;

  const formulario = (
    <View style={estilos.form}>
      <Text style={estilos.formTitulo}>{editando === 'novo' ? 'Nova pesagem' : 'Alterar a pesagem'}</Text>
      <View style={estilos.campos}>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Peso (kg) *" value={peso} onChangeText={setPeso} keyboardType="decimal-pad" placeholder="kg" accessibilityLabel="Peso da pesagem" />
        </View>
      </View>
      {erro && <Aviso tipo="erro" texto={erro} />}
      <View style={estilos.campos}>
        <View style={{ flex: 1 }}>
          <Botao titulo="Gravar" onPress={gravar} carregando={salvando} />
        </View>
        <View style={{ flex: 1 }}>
          <Botao titulo="Cancelar" tipo="secundario" onPress={() => { setEditando(null); setErro(null); }} />
        </View>
      </View>
    </View>
  );

  return (
    <View style={{ gap: 8 }}>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {erro && !editando && <Aviso tipo="erro" texto={erro} />}
      {!pesos.length ? (
        <Text style={estilos.nota}>Nenhum peso guardado ainda.</Text>
      ) : (
        <View style={estilos.cartao}>
          {pesos.map((p, i) => {
            const anterior = pesos[i + 1];
            const g = anterior ? textoGmd(gmd(anterior.peso_kg, anterior.data, p.peso_kg, p.data)) : null;
            const daAba = p.origem === 'pesagem';
            if (editando === p.id) return <React.Fragment key={p.id}>{formulario}</React.Fragment>;
            return (
              <View key={p.id} style={[estilos.linha, i > 0 && estilos.divisa]}>
                <View style={{ flex: 1 }}>
                  <Text style={estilos.data}>{doBanco(p.data)}</Text>
                  {daAba ? (
                    <Text style={[estilos.nota, p.pesagem && { color: cores.primaria, fontWeight: '600' }]} onPress={p.pesagem ? () => navegacao.navigate('PesagemDetalhe', { id: p.pesagem!.id }) : undefined}>
                      {p.pesagem ? `Pesagem nº ${p.pesagem.numero} (abrir)` : 'Pesagem'}
                    </Text>
                  ) : null}
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={estilos.peso}>{formatarNumero(p.peso_kg, 1)} kg</Text>
                  {g ? <Text style={estilos.nota}>{g}</Text> : null}
                </View>
                <Pressable style={estilos.icone} onPress={() => abrir(p)} disabled={salvando} accessibilityRole="button" accessibilityLabel={`Alterar a pesagem de ${doBanco(p.data)}`}>
                  <Ionicons name="create-outline" size={22} color={cores.primaria} />
                </Pressable>
                <Pressable style={estilos.icone} onPress={() => excluir(p)} disabled={salvando} accessibilityRole="button" accessibilityLabel={`Excluir a pesagem de ${doBanco(p.data)}`}>
                  <Ionicons name="trash-outline" size={22} color={cores.erro} />
                </Pressable>
              </View>
            );
          })}
          {geral && (
            <Text style={estilos.total}>
              {pesos.length} pesos · do primeiro ao último: {geral}
            </Text>
          )}
        </View>
      )}
      {editando === 'novo' ? formulario : !editando && <Botao titulo="+ Incluir pesagem" tipo="secundario" onPress={() => abrir(null)} />}
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: tam.espaco, paddingVertical: 6 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  divisa: { borderTopWidth: 1, borderTopColor: cores.borda },
  data: { fontSize: tam.texto, fontWeight: '600', color: cores.texto },
  peso: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  total: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura, paddingVertical: 8, borderTopWidth: 1, borderTopColor: cores.borda },
  icone: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 10, padding: 12, marginVertical: 6, borderRadius: tam.raio, borderWidth: 2, borderColor: cores.primaria, backgroundColor: cores.cartao },
  formTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  campos: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
});
