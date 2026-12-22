import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import CampoData from './CampoData';
import CampoManga from './CampoManga';
import Escolha from './Escolha';
import Secao from './Secao';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../lib/datas';
import { formatarNumero } from '../lib/formatos';
import { perguntar } from '../lib/perguntar';
import { codigoDoLote } from '../lib/lotes';
import { DIAS_ADAPTACAO, FASES_CONF, nomeAnimal, textoMeses, type AnimalConf } from '../lib/confinamento';
import type { Formacao } from '../lib/formacoes';
import { cores, tam } from '../tema';

type Props = {
  fazendaId: string | null | undefined;
  formacoes: Formacao[];
  animais: AnimalConf[];
  /** código do lote pelo id */
  codigo: (id: string | null) => string;
  sigla: string | null;
  soVer?: boolean;
  /** recarrega a tela; o texto é o aviso do que foi feito */
  aoMudar: (aviso?: string) => void | Promise<void>;
};

/** V287 · Lotes Em formação: conferir, tirar animal, trocar o curral, efetivar ou desfazer. */
export default function FormacoesLote({ fazendaId, formacoes, animais, codigo, sigla, soVer, aoMudar }: Props) {
  const [aberto, setAberto] = useState<string | null>(null);
  const [data, setData] = useState(hojeBR());
  const [dias, setDias] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (!formacoes.length) return null;

  async function fazer(acao: () => Promise<string | undefined>) {
    setErro(null);
    setOcupado(true);
    try {
      await aoMudar(await acao());
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const alterar = (f: Formacao, m: Record<string, unknown>) =>
    fazer(async () => {
      await consulta(supabase.rpc('confinamento_formacao_alterar', { p: { id: f.id, ...m } }));
      return undefined;
    });

  async function efetivar(f: Formacao) {
    setErro(null);
    if (!f.mangaId) return setErro('Informe o curral antes de efetivar.');
    if (!dataValida(data)) return setErro('Informe a data em que os animais mudam de lote.');
    const n = f.animais.length;
    if (!(await perguntar(`Efetivar o lote em formação nº ${f.numero}`, `${formatarNumero(n)} ${n === 1 ? 'animal passa' : 'animais passam'} para ${f.destino ? `o lote ${codigo(f.destino)}` : 'um lote novo'} (${f.manga ?? 'curral informado'}) em ${data}. Confirma?`, 'Efetivar', 'Voltar'))) return;
    await fazer(async () => {
      const r = await consulta<any>(supabase.rpc('confinamento_formacao_efetivar', { p_id: f.id, p_data: paraBanco(data) }));
      const l = r.lotes[0];
      return `Lote ${codigoDoLote(l, sigla)} efetivado com ${formatarNumero(l.cabecas)} ${l.cabecas === 1 ? 'animal' : 'animais'}.${l.tem_dieta ? '' : ' Ainda sem dieta com trato automático.'}`;
    });
  }
  async function desfazer(f: Formacao) {
    if (!(await perguntar(`Desfazer o lote em formação nº ${f.numero}`, 'Os animais ficam livres para outros lotes e continuam onde estão.', 'Desfazer', 'Voltar'))) return;
    await fazer(async () => {
      await consulta(supabase.rpc('confinamento_formacao_desfazer', { p_id: f.id }));
      return `Lote em formação nº ${f.numero} desfeito.`;
    });
  }

  return (
    <View style={{ gap: 10 }}>
      <Secao titulo={`Em formação (${formacoes.length})`} />
      <Text style={estilos.nota}>Animais separados: não entram em outro lote até você efetivar ou desfazer. Enquanto isso, continuam no curral em que estão.</Text>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {formacoes.map((f) => {
        const as = animais.filter((a) => f.animais.includes(a.id));
        const pesos = as.map((a) => a.peso).filter((p): p is number => p != null);
        const m = as.filter((a) => a.sexo === 'M').length;
        const ver = aberto === f.id;
        return (
          <View key={f.id} style={estilos.cartao}>
            <Pressable
              onPress={() => {
                setAberto(ver ? null : f.id);
                setDias(String(f.dias ?? DIAS_ADAPTACAO));
                setData(hojeBR());
                setErro(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: ver }}
              style={{ gap: 3 }}
            >
              <View style={estilos.entre}>
                <Text style={estilos.codigo}>Em formação nº {f.numero}</Text>
                <Text style={estilos.cab}>
                  {formatarNumero(as.length)} cab. {ver ? '▴' : '▾'}
                </Text>
              </View>
              <Text style={estilos.texto}>
                {f.manga ?? 'Curral não informado'} · {f.destino ? `vai para o lote ${codigo(f.destino)}` : f.fase === 'adaptacao' ? 'lote novo de Adaptação' : 'lote novo Fechado'}
              </Text>
              <Text style={estilos.nota}>
                Desde {doBanco(f.data)} · {[m ? `${m} M` : null, as.length - m ? `${as.length - m} F` : null].filter(Boolean).join(' e ') || 'sem animais'}
                {pesos.length ? ` · médio ${formatarNumero(pesos.reduce((s, p) => s + p, 0) / pesos.length, 1)} kg (${formatarNumero(Math.min(...pesos))} a ${formatarNumero(Math.max(...pesos))})` : ''}
              </Text>
            </Pressable>
            {ver && (
              <View style={{ gap: 10 }}>
                {!soVer && (
                  <>
                    <CampoManga rotulo="Curral *" fazendaId={fazendaId} valorId={f.mangaId} aoMudar={(v) => { if (v && v !== f.mangaId) alterar(f, { manga: v }); }} />
                    {!f.destino && <Escolha rotulo="O lote novo é de" opcoes={FASES_CONF} valor={[f.fase]} aoMudar={(v) => v[0] !== f.fase && alterar(f, { fase: v[0], dias: v[0] === 'adaptacao' ? f.dias ?? DIAS_ADAPTACAO : null })} />}
                    {!f.destino && f.fase === 'adaptacao' && (
                      <Campo
                        rotulo="Dias de adaptação"
                        value={dias}
                        onChangeText={(t) => setDias(t.replace(/\D/g, '').slice(0, 2))}
                        onBlur={() => {
                          const n = Number(dias);
                          if (n >= 1 && n <= 90) {
                            if (n !== f.dias) alterar(f, { dias: n });
                          } else setDias(String(f.dias ?? DIAS_ADAPTACAO));
                        }}
                        keyboardType="number-pad"
                      />
                    )}
                  </>
                )}
                {as.map((a) => (
                  <View key={a.id} style={estilos.linhaAnimal}>
                    <Text style={estilos.animal}>
                      <Text style={{ fontWeight: '800' }}>{nomeAnimal(a)}</Text> · {a.sexo} · {a.peso != null ? `${formatarNumero(a.peso)} kg` : 'sem peso'} · {textoMeses(a)} m · esc. {a.escore ?? '–'} · {a.raca ?? 'sem raça'} · está no {codigo(a.lote)}
                    </Text>
                    {!soVer && (
                      <Text style={estilos.link} accessibilityRole="button" accessibilityLabel={`Tirar ${nomeAnimal(a)}`} onPress={() => !ocupado && alterar(f, { tirar: [a.id] })}>
                        Tirar
                      </Text>
                    )}
                  </View>
                ))}
                {!soVer && (
                  <>
                    <CampoData rotulo="Data em que mudam de lote *" valor={data} aoMudar={setData} />
                    <Botao titulo="Efetivar este lote" onPress={() => efetivar(f)} carregando={ocupado} desabilitado={!as.length} />
                    <Botao titulo="Desfazer" tipo="perigo" onPress={() => desfazer(f)} desabilitado={ocupado} />
                  </>
                )}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  entre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 2, borderColor: cores.cafe, padding: 12, gap: 10 },
  codigo: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.cafe },
  cab: { fontSize: tam.texto, fontWeight: '800', color: cores.cafe },
  texto: { fontSize: tam.pequeno + 2, color: cores.texto, fontWeight: '600' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  linhaAnimal: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: cores.borda },
  animal: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto, paddingVertical: 8 },
  link: { fontSize: tam.pequeno + 1, color: cores.erro, fontWeight: '700', padding: 8 },
});
