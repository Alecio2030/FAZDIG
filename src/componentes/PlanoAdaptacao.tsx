import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Campo from './Campo';
import Escolha from './Escolha';
import SeletorLista, { type ItemLista } from './SeletorLista';
import { formatarNumero, lerNumero, numeroParaCampo } from '../lib/formatos';
import { BASES, MODELOS, kgDaFase, type Fase, type PlanoAdaptacao } from '../lib/adaptacao';
import { cores, tam } from '../tema';

type Textos = { ate: string; conc: string; vol: string }[];
const paraTextos = (f: Fase[]): Textos => f.map((x) => ({ ate: String(x.ate), conc: numeroParaCampo(x.conc), vol: numeroParaCampo(x.vol) }));
const igual = (a: Fase[], t: Textos) =>
  a.length === t.length && a.every((f, i) => f.ate === Number(t[i].ate) && f.conc === (lerNumero(t[i].conc) ?? 0) && f.vol === (lerNumero(t[i].vol) ?? 0));

type Props = {
  plano: PlanoAdaptacao;
  aoMudar: (p: PlanoAdaptacao) => void;
  /** a dieta final tem volumoso? (null = cadastro do alimento: mostra todas as opções) */
  temVolumoso: boolean | null;
  /** planos dos fabricantes dos insumos da dieta */
  doFabricante?: { rotulo: string; plano: PlanoAdaptacao }[];
  carregarVolumosos?: () => Promise<ItemLista[]>;
  /** prévia em kg por cabeça para o peso informado */
  previa?: { peso: number | null; msConc: number | null; msVol: number | null; kgFinal: number | null } | null;
  erro?: string | null;
};

/** Escada de adaptação: modelos prontos (editáveis) e as fases em % do peso vivo. */
export default function PlanoAdaptacao({ plano, aoMudar, temVolumoso, doFabricante = [], carregarVolumosos, previa, erro }: Props) {
  const [textos, setTextos] = useState<Textos>(paraTextos(plano.fases));
  useEffect(() => {
    if (!igual(plano.fases, textos)) setTextos(paraTextos(plano.fases));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(plano.fases)]);

  const mudarTextos = (t: Textos) => {
    setTextos(t);
    aoMudar({
      ...plano,
      modelo: 'proprio',
      fases: t
        .map((x) => ({ ate: Math.round(Number(x.ate.replace(/\D/g, '')) || 0), conc: lerNumero(x.conc) ?? 0, vol: lerNumero(x.vol) ?? 0 }))
        .filter((f) => f.ate > 0 || t.length === 1),
    });
  };
  const setCampo = (i: number, k: 'ate' | 'conc' | 'vol', v: string) => mudarTextos(textos.map((x, j) => (j === i ? { ...x, [k]: k === 'ate' ? v.replace(/\D/g, '').slice(0, 2) : v } : x)));
  const novaFase = () => {
    const ult = textos[textos.length - 1];
    const ate = ult ? (Number(ult.ate) || 0) + 4 : 4;
    mudarTextos([...textos, { ate: String(ate), conc: ult?.conc ?? '', vol: ult?.vol ?? '' }]);
  };

  // origem do volumoso: com volumoso na dieta, ele mesmo; sem volumoso, outro alimento ou o pasto
  const fontes =
    temVolumoso === true
      ? [{ valor: 'dieta', rotulo: 'Os volumosos da própria dieta' }]
      : [
          ...(temVolumoso === null ? [{ valor: 'dieta', rotulo: 'Os volumosos da dieta' }] : []),
          { valor: 'alimento', rotulo: 'Outro volumoso (vai no trato)' },
          { valor: 'pasto', rotulo: 'Pasto/piquete (não vai no trato)' },
        ];
  useEffect(() => {
    if (!plano.ativo || temVolumoso === null) return;
    if (temVolumoso && plano.volumoso !== 'dieta') aoMudar({ ...plano, volumoso: 'dieta' });
    if (!temVolumoso && plano.volumoso === 'dieta') aoMudar({ ...plano, volumoso: 'alimento' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [temVolumoso, plano.ativo]);

  const opcoesModelo = [
    ...doFabricante.map((f, i) => ({ valor: `fab${i}`, rotulo: f.rotulo })),
    ...MODELOS.map((m) => ({ valor: m.valor, rotulo: m.rotulo })),
    { valor: 'proprio', rotulo: 'Montar o meu' },
  ];
  function escolherModelo(v: string) {
    if (v.startsWith('fab')) {
      const f = doFabricante[Number(v.slice(3))];
      if (f) aoMudar({ ...f.plano, ativo: true, modelo: v, volumoso: temVolumoso ? 'dieta' : f.plano.volumoso === 'dieta' ? 'alimento' : f.plano.volumoso });
      return;
    }
    const m = MODELOS.find((x) => x.valor === v);
    if (m) {
      aoMudar({ ...plano, ...m.plano, ativo: true, volumoso: temVolumoso ? 'dieta' : m.plano.volumoso === 'dieta' ? 'alimento' : m.plano.volumoso, volumosoId: plano.volumosoId, volumosoNome: plano.volumosoNome });
      return;
    }
    aoMudar({ ...plano, ativo: true, modelo: 'proprio', fases: plano.fases.length ? plano.fases : [{ ate: 5, conc: 1, vol: 1 }] });
  }
  const modeloAtual = plano.modelo && opcoesModelo.some((o) => o.valor === plano.modelo) ? plano.modelo : 'proprio';
  const detalheModelo = MODELOS.find((m) => m.valor === plano.modelo)?.detalhe;

  return (
    <View style={{ gap: 10 }}>
      <Escolha
        opcoes={[
          { valor: 'nao', rotulo: 'Sem adaptação' },
          { valor: 'sim', rotulo: 'Com adaptação' },
        ]}
        valor={[plano.ativo ? 'sim' : 'nao']}
        aoMudar={(v) => {
          if (!v[0]) return;
          if (v[0] === 'nao') return aoMudar({ ...plano, ativo: false });
          if (plano.fases.length) return aoMudar({ ...plano, ativo: true });
          escolherModelo(doFabricante.length ? 'fab0' : temVolumoso === false ? 'sem_volumoso' : 'escada_volumoso');
        }}
      />
      {plano.ativo && (
        <>
          <Escolha rotulo="Modelo (todos editáveis)" opcoes={opcoesModelo} valor={[modeloAtual]} aoMudar={(v) => v[0] && escolherModelo(v[0])} />
          {detalheModelo && <Text style={estilos.nota}>{detalheModelo}</Text>}

          <Escolha rotulo="Volumoso na adaptação" opcoes={fontes} valor={[plano.volumoso]} aoMudar={(v) => v[0] && aoMudar({ ...plano, volumoso: v[0] as PlanoAdaptacao['volumoso'] })} />
          {plano.volumoso === 'alimento' && carregarVolumosos && (
            <SeletorLista
              rotulo="Qual volumoso"
              valorId={plano.volumosoId ?? null}
              aoMudar={async (idv) => {
                const l = idv ? (await carregarVolumosos()).find((x) => x.id === idv) : null;
                aoMudar({ ...plano, volumosoId: idv, volumosoNome: l?.titulo ?? null });
              }}
              carregar={carregarVolumosos}
              permitirLimpar
              dicaBusca="Feno, silagem, bagaço..."
            />
          )}
          {plano.volumoso === 'alimento' && !carregarVolumosos && <Text style={estilos.nota}>Volumoso que não seja do piquete (feno, silagem, bagaço de cana...). Na dieta, escolhe-se qual.</Text>}
          {plano.volumoso === 'pasto' && <Text style={estilos.nota}>O pasto é o volumoso: no trato só vai o concentrado. Considere 1 ha para cada 25 a 30 animais e avalie a oferta de forragem do piquete.</Text>}

          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Escolha rotulo="Concentrado em % do PV" opcoes={BASES} valor={[plano.baseConc]} aoMudar={(v) => v[0] && aoMudar({ ...plano, baseConc: v[0] as 'mn' | 'ms' })} />
            </View>
          </View>
          {plano.volumoso !== 'pasto' && (
            <Escolha rotulo="Volumoso em % do PV" opcoes={BASES} valor={[plano.baseVol]} aoMudar={(v) => v[0] && aoMudar({ ...plano, baseVol: v[0] as 'mn' | 'ms' })} />
          )}

          <View style={estilos.caixa}>
            <View style={estilos.tabLinha}>
              <Text style={[estilos.th, { width: 72 }]}>Até o dia</Text>
              <Text style={[estilos.th, { flex: 1 }]}>Concentrado % PV</Text>
              {plano.volumoso !== 'pasto' && <Text style={[estilos.th, { flex: 1 }]}>Volumoso % PV</Text>}
              <View style={{ width: 26 }} />
            </View>
            {textos.map((t, i) => {
              const de = i === 0 ? 1 : (Number(textos[i - 1].ate) || 0) + 1;
              const f = plano.fases[i];
              const kg = previa?.peso && f ? kgDaFase(f, plano, previa.peso, previa.msConc, previa.msVol) : null;
              return (
                <View key={i} style={{ gap: 2 }}>
                  <View style={estilos.tabLinha}>
                    <View style={{ width: 72 }}>
                      <Campo rotulo="" value={t.ate} onChangeText={(v) => setCampo(i, 'ate', v)} keyboardType="number-pad" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Campo rotulo="" value={t.conc} onChangeText={(v) => setCampo(i, 'conc', v)} keyboardType="decimal-pad" placeholder="%" />
                    </View>
                    {plano.volumoso !== 'pasto' && (
                      <View style={{ flex: 1 }}>
                        <Campo rotulo="" value={t.vol} onChangeText={(v) => setCampo(i, 'vol', v)} keyboardType="decimal-pad" placeholder="%" />
                      </View>
                    )}
                    <Pressable onPress={() => mudarTextos(textos.filter((_, j) => j !== i))} hitSlop={10} accessibilityLabel="Tirar a fase">
                      <Ionicons name="close-circle" size={22} color={cores.textoSuave} />
                    </Pressable>
                  </View>
                  <Text style={estilos.nota}>
                    Dias {de} a {t.ate || '?'}
                    {kg && (kg.conc != null || kg.vol != null)
                      ? ` · por cabeça: ${kg.conc != null ? `${formatarNumero(kg.conc, 2)} kg de concentrado` : 'concentrado ?'}${kg.vol != null && f!.vol > 0 ? ` + ${formatarNumero(kg.vol, 2)} kg de volumoso` : ''} (como vai no cocho)`
                      : ''}
                  </Text>
                </View>
              );
            })}
            <Text style={estilos.link} onPress={novaFase}>
              + Acrescentar fase
            </Text>
            {plano.fases.length > 0 && (
              <Text style={estilos.nota}>
                Do dia {plano.fases[plano.fases.length - 1].ate + 1} em diante: a dieta completa
                {previa?.kgFinal ? ` (${formatarNumero(previa.kgFinal, 2)} kg/cab)` : ''}, acompanhando o peso do lote e a leitura de cocho.
              </Text>
            )}
          </View>
          {erro && <Text style={estilos.erro}>{erro}</Text>}
          <Text style={estilos.nota}>
            Concentrado = tudo o que não é volumoso (grãos, mistura, núcleo, ração e mineral), dividido na proporção da dieta final. O dia 1 é o 1º dia do lote nesta dieta. A leitura de cocho também ajusta o trato na adaptação.
          </Text>
        </>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 12 },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  tabLinha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  th: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  erro: { fontSize: tam.pequeno, color: cores.erro },
});
