import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import { escolherImagem, type Foto } from '../lib/fotos';
import { contarNaFoto, tocarNaFoto, type Ponto } from '../lib/contarFoto';
import { formatarNumero } from '../lib/formatos';
import { traduzirErro } from '../lib/supabase';
import { cores, tam } from '../tema';

type FotoContada = { id: number; foto: Foto; proporcao: number; pontos: Ponto[]; avisos: string[]; contando: boolean; erro: string | null };
export type ResultadoFoto = { total: number; femeas: number | null; fotos: Foto[] };
type Props = {
  aoUsar: (r: ResultadoFoto) => void;
  /** lote com machos e fêmeas: a foto não separa, a pessoa informa quantas são fêmeas */
  separarSexo?: boolean;
  /** abre já aberto (sem o botão) */
  aberto?: boolean;
  aoFechar?: () => void;
};
let seq = 0;
const PONTO = 20;

/** V296 · Conta bovinos pela câmera ou por fotos. Cada animal recebe um ponto; tocar tira ou põe. Nada é gravado sem "Usar". */
export default function ContarFoto({ aoUsar, separarSexo, aberto = false, aoFechar }: Props) {
  const [aberta, setAberta] = useState(aberto);
  const [fotos, setFotos] = useState<FotoContada[]>([]);
  const [femeas, setFemeas] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const contando = fotos.some((f) => f.contando);
  const total = fotos.reduce((s, f) => s + f.pontos.length, 0);
  const falhou = fotos.some((f) => f.erro);
  const mudar = (id: number, x: Partial<FotoContada>) => setFotos((l) => l.map((f) => (f.id === id ? { ...f, ...x } : f)));

  async function contar(id: number, foto: Foto) {
    mudar(id, { contando: true, erro: null });
    const r = await contarNaFoto(foto.base64, foto.mimeType).catch((e) => ({ erro: traduzirErro(e) }));
    if ('erro' in r) mudar(id, { contando: false, erro: r.erro });
    else mudar(id, { contando: false, pontos: r.pontos, avisos: r.avisos });
  }
  async function pegar(camera: boolean) {
    setErro(null);
    try {
      const r = await escolherImagem(camera, { quality: 0.7, ladoWeb: 2400 });
      if ('negado' in r) return setErro('Sem permissão para a câmera ou as fotos. Libere nos Ajustes do celular.');
      const foto = r.foto;
      if (!foto) return;
      const proporcao = await new Promise<number>((ok) => Image.getSize(foto.uri, (l, a) => ok(l && a ? l / a : 4 / 3), () => ok(4 / 3)));
      const id = ++seq;
      setFotos((l) => [...l, { id, foto, proporcao, pontos: [], avisos: [], contando: true, erro: null }]);
      contar(id, foto);
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }
  function fechar() {
    setFotos([]);
    setFemeas('');
    setErro(null);
    setAberta(false);
    aoFechar?.();
  }
  function usar() {
    const f = femeas.trim() ? Number(femeas) : null;
    if (separarSexo && (f == null || f > total)) return setErro(f == null ? 'Informe quantas são fêmeas (0 se não houver).' : `São ${total} cabeças: as fêmeas não podem passar disso.`);
    aoUsar({ total, femeas: separarSexo ? f : null, fotos: fotos.map((x) => x.foto) });
    fechar();
  }

  if (!aberta) return <Botao titulo="📷 Contar por foto" tipo="secundario" onPress={() => setAberta(true)} />;
  return (
    <View style={estilos.quadro}>
      <Text style={estilos.titulo}>Contar por foto</Text>
      <Text style={estilos.nota}>Fotografe de um lugar alto, com o gado espalhado. Lote grande: várias fotos, com cada animal em uma foto só. Precisa de internet.</Text>
      {fotos.map((f, i) => (
        <FotoComPontos
          key={f.id}
          n={i + 1}
          f={f}
          aoMudar={(pontos) => mudar(f.id, { pontos })}
          aoTirar={() => setFotos((l) => l.filter((x) => x.id !== f.id))}
          aoRepetir={() => contar(f.id, f.foto)}
        />
      ))}
      {!contando && (
        <View style={estilos.botoes}>
          <View style={estilos.metade}>
            <Botao titulo={fotos.length ? '📷 Outra foto' : '📷 Tirar foto'} tipo={fotos.length ? 'secundario' : 'primario'} onPress={() => pegar(true)} />
          </View>
          <View style={estilos.metade}>
            <Botao titulo="🖼 Galeria" tipo="secundario" onPress={() => pegar(false)} />
          </View>
        </View>
      )}
      {fotos.length > 0 && !contando && (
        <>
          <Text style={estilos.total}>
            {formatarNumero(total)} {total === 1 ? 'cabeça' : 'cabeças'}
            {fotos.length > 1 ? ` em ${fotos.length} fotos` : ''}
          </Text>
          {separarSexo && (
            <Campo
              rotulo="Quantas são fêmeas? *"
              value={femeas}
              onChangeText={(t) => setFemeas(t.replace(/\D/g, '').slice(0, 5))}
              keyboardType="number-pad"
              ajuda={femeas.trim() && Number(femeas) <= total ? `Machos: ${formatarNumero(total - Number(femeas))}` : 'A foto não separa machos de fêmeas.'}
            />
          )}
        </>
      )}
      {erro && <Aviso tipo="erro" texto={erro} />}
      {fotos.length > 0 && !contando && (falhou ? <Text style={estilos.nota}>Uma foto não foi contada: conte de novo, marque os animais nela ou tire essa foto da lista.</Text> : null)}
      {total > 0 && !contando && <Botao titulo={`Usar ${formatarNumero(total)} ${total === 1 ? 'cabeça' : 'cabeças'}`} onPress={usar} />}
      <Botao titulo="Cancelar" tipo="texto" onPress={fechar} />
    </View>
  );
}

function FotoComPontos({ n, f, aoMudar, aoTirar, aoRepetir }: { n: number; f: FotoContada; aoMudar: (p: Ponto[]) => void; aoTirar: () => void; aoRepetir: () => void }) {
  const [largura, setLargura] = useState(0);
  const [zoom, setZoom] = useState(1);
  const l = largura * zoom;
  const a = l / f.proporcao;
  return (
    <View style={{ gap: 6 }} onLayout={(e) => setLargura(e.nativeEvent.layout.width)}>
      <Text style={estilos.nome}>
        Foto {n}
        {f.contando ? ' · contando… (pode levar até 1 minuto)' : f.erro ? '' : ` · ${formatarNumero(f.pontos.length)} cab.`}
      </Text>
      {l > 0 && (
        <ScrollView horizontal scrollEnabled={zoom > 1}>
          <Pressable
            disabled={f.contando}
            accessibilityLabel={`Foto ${n}: toque para pôr ou tirar um animal`}
            onPress={(e) => {
              const ev = e.nativeEvent as any; // no navegador o toque vem em offsetX/offsetY
              const x = ev.offsetX ?? ev.locationX;
              const y = ev.offsetY ?? ev.locationY;
              if (Number.isFinite(x) && Number.isFinite(y)) aoMudar(tocarNaFoto(f.pontos, x, y, l, a, PONTO * 0.7));
            }}
            style={{ width: l, height: a }}
          >
            <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
              <Image source={{ uri: f.foto.uri }} style={{ width: l, height: a, opacity: f.contando ? 0.5 : 1 }} resizeMode="stretch" />
              {f.pontos.map((p, i) => (
                <View key={i} style={[estilos.ponto, { left: p.x * l - PONTO / 2, top: p.y * a - PONTO / 2 }]}>
                  <Text style={estilos.pontoTexto}>{i + 1}</Text>
                </View>
              ))}
            </View>
          </Pressable>
        </ScrollView>
      )}
      {f.erro && <Aviso tipo="erro" texto={f.erro} />}
      {f.avisos.map((t, i) => (
        <Text key={i} style={[estilos.nota, { color: cores.erro }]}>{t}</Text>
      ))}
      {!f.contando && (
        <>
          <Text style={estilos.nota}>Faltou um animal? Toque nele. Marcou errado? Toque no ponto para tirar.</Text>
          <View style={estilos.links}>
            <Text style={estilos.link} accessibilityRole="button" onPress={() => setZoom((z) => (z === 1 ? 2.5 : 1))}>{zoom === 1 ? '🔍 Ampliar' : 'Ver inteira'}</Text>
            {f.erro && <Text style={estilos.link} accessibilityRole="button" onPress={aoRepetir}>Contar de novo</Text>}
            <Text style={estilos.link} accessibilityRole="button" onPress={aoTirar}>Tirar esta foto</Text>
          </View>
        </>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  quadro: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.primaria, padding: 12, gap: 10 },
  titulo: { fontSize: tam.texto + 1, fontWeight: '800', color: cores.primariaEscura },
  nome: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  total: { fontSize: 28, fontWeight: '800', color: cores.primariaEscura, textAlign: 'center' },
  botoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metade: { flex: 1, minWidth: 130 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  link: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primaria, paddingVertical: 8 },
  ponto: { position: 'absolute', width: PONTO, height: PONTO, borderRadius: PONTO / 2, backgroundColor: '#C62828', borderWidth: 1.5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pontoTexto: { color: '#fff', fontSize: 9, fontWeight: '800' },
});
