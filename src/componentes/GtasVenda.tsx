import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import { LINHAS_GTA } from '../lib/gta';
import { supabase, traduzirErro } from '../lib/supabase';
import { formatarNumero } from '../lib/formatos';
import { cores, tam } from '../tema';

/**
 * V256: várias GTAs na mesma venda (cada carro tem a sua GTA), cada uma com as quantidades por sexo e faixa de idade.
 * Todas são para o comprador da venda e a fazenda dele (mesmo CPF/CNPJ e mesma Inscrição): a NF da venda leva todas.
 */
export type GtaLinha = { chave: string; numero: string; serie: string; uf: string; q: Record<string, string>; auto?: boolean };
export type Quantidades = Record<string, number>;

let cont = 0;
const chave = () => `gta${Date.now()}_${cont++}`;
const num = (t: string | undefined) => Math.max(0, Math.floor(Number(String(t ?? '').replace(/\D/g, '')) || 0));
const ROTULO: Record<string, string> = Object.fromEntries(LINHAS_GTA.map((l) => [l.chave, l.rotulo.replace('Bovino, ', '')]));

export const gtaVazia = (uf = '', serie = ''): GtaLinha => ({ chave: chave(), numero: '', serie, uf, q: {}, auto: true });

export const totalGta = (g: GtaLinha) => Object.values(g.q).reduce((t, v) => t + num(v), 0);

/** Soma do que já foi posto nas GTAs, por faixa. */
function somaGtas(l: GtaLinha[], exceto?: string): Quantidades {
  const s: Quantidades = {};
  for (const g of l) if (g.chave !== exceto) for (const [k, v] of Object.entries(g.q)) s[k] = (s[k] ?? 0) + num(v);
  return s;
}
const paraCampos = (q: Quantidades): Record<string, string> => Object.fromEntries(Object.entries(q).filter(([, v]) => v > 0).map(([k, v]) => [k, String(v)]));

/** Lista para o banco (função salvar_gtas_venda). */
export const gtasParaBanco = (l: GtaLinha[]) =>
  l
    .filter((g) => g.numero.trim() || totalGta(g) > 0)
    .map((g) => ({ numero: g.numero.trim(), serie: g.serie.trim(), uf: g.uf.trim(), quantidades: Object.fromEntries(Object.entries(g.q).map(([k, v]) => [k, num(v)]).filter(([, v]) => (v as number) > 0)) }));

/** Confere as GTAs antes de gravar. faixas = gado da venda por faixa (quando se sabe); total = cabeças da venda. */
export function conferirGtas(l: GtaLinha[], faixas: Quantidades | null, total: number): string | null {
  const usadas = l.filter((g) => g.numero.trim() || totalGta(g) > 0);
  if (!usadas.length) return null;
  const vistos = new Set<string>();
  for (const [i, g] of usadas.entries()) {
    if (!g.numero.trim()) return `GTA ${i + 1}: informe o número.`;
    const k = `${g.numero.trim().toUpperCase()}|${g.serie.trim().toUpperCase()}|${g.uf.trim().toUpperCase()}`;
    if (vistos.has(k)) return `A GTA nº ${g.numero.trim()} está repetida.`;
    vistos.add(k);
    if (usadas.length > 1 && totalGta(g) <= 0) return `GTA nº ${g.numero.trim()}: informe quantos animais vão nela, por sexo e idade.`;
  }
  const soma = somaGtas(usadas);
  const tot = Object.values(soma).reduce((t, v) => t + v, 0);
  if (usadas.length === 1 && tot === 0) return null; // uma GTA só, sem quantidades: leva todo o gado da venda
  if (total > 0 && tot !== total) return `As GTAs somam ${formatarNumero(tot)} ${tot === 1 ? 'cabeça' : 'cabeças'} e a venda tem ${formatarNumero(total)}.`;
  if (faixas) {
    for (const k of new Set([...Object.keys(faixas), ...Object.keys(soma)])) {
      if ((faixas[k] ?? 0) !== (soma[k] ?? 0)) return `${ROTULO[k] ?? k}: a venda tem ${formatarNumero(faixas[k] ?? 0)} e as GTAs, ${formatarNumero(soma[k] ?? 0)}.`;
    }
  }
  return null;
}

type Props = {
  gtas: GtaLinha[];
  setGtas: (f: (l: GtaLinha[]) => GtaLinha[]) => void;
  /** gado da venda por faixa (M0, M13, F0, F3...); null = não se sabe a faixa de todo o gado */
  faixas: Quantidades | null;
  /** cabeças da venda */
  total: number;
  ufPadrao?: string;
  /** "Fulano · CPF · Fazenda X (Inscrição)": para quem vão todas as GTAs */
  destino?: string | null;
  erro?: string | null;
};

/** Editor das GTAs da venda: um quadro por GTA (carro) com nº, série, UF e a grade de idades. */
export default function GtasVenda({ gtas, setGtas, faixas, total, ufPadrao, destino, erro }: Props) {
  const conhecidas = faixas && Object.values(faixas).reduce((t, v) => t + v, 0) === total && total > 0;
  const [todas, setTodas] = useState(false);
  const linhas = LINHAS_GTA.filter((l) => todas || !conhecidas || (faixas?.[l.chave] ?? 0) > 0);

  // uma GTA só: leva todo o gado da venda, até a pessoa mexer nas quantidades
  const chaveFaixas = JSON.stringify(faixas ?? {});
  useEffect(() => {
    if (!faixas) return;
    setGtas((l) => (l.length === 1 && l[0].auto ? [{ ...l[0], q: paraCampos(faixas) }] : l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveFaixas, gtas.length]);

  const mudar = (k: string, m: Partial<GtaLinha>) => setGtas((l) => l.map((g) => (g.chave === k ? { ...g, ...m } : g)));
  function outra() {
    setGtas((l) => {
      const ult = l[l.length - 1];
      const nova = gtaVazia(ult?.uf || ufPadrao || '', ult?.serie ?? '');
      // a nova GTA já vem com o que falta (o gado da venda menos o que está nas outras)
      if (faixas) {
        const s = somaGtas(l);
        const falta: Quantidades = {};
        for (const [k, v] of Object.entries(faixas)) if (v - (s[k] ?? 0) > 0) falta[k] = v - (s[k] ?? 0);
        nova.q = paraCampos(falta);
      }
      nova.auto = false;
      return [...l.map((g) => ({ ...g, auto: false })), nova];
    });
  }
  const soma = somaGtas(gtas);
  const totGtas = Object.values(soma).reduce((t, v) => t + v, 0);

  return (
    <View style={{ gap: 10 }}>
      {destino ? <Text style={estilos.destino}>Todas as GTAs desta venda são para: {destino}</Text> : null}
      {gtas.map((g, i) => (
        <View key={g.chave} style={estilos.cartao}>
          <View style={estilos.topo}>
            <Text style={estilos.titulo}>GTA {i + 1}{gtas.length > 1 ? ` · carro ${i + 1}` : ''}</Text>
            {gtas.length > 1 && (
              <Pressable onPress={() => setGtas((l) => l.filter((x) => x.chave !== g.chave))} hitSlop={10} accessibilityLabel={`Tirar a GTA ${i + 1}`}>
                <Ionicons name="trash-outline" size={20} color={cores.erro} />
              </Pressable>
            )}
          </View>
          <View style={estilos.linha}>
            <View style={{ flex: 2 }}>
              <Campo rotulo="Número da GTA" value={g.numero} onChangeText={(t) => mudar(g.chave, { numero: t.replace(/[^0-9A-Za-z-]/g, '').slice(0, 20) })} autoCapitalize="characters" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Série" value={g.serie} onChangeText={(t) => mudar(g.chave, { serie: t.toUpperCase().slice(0, 5) })} autoCapitalize="characters" />
            </View>
            <View style={{ width: 70 }}>
              <Campo rotulo="UF" value={g.uf} onChangeText={(t) => mudar(g.chave, { uf: t.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) })} autoCapitalize="characters" />
            </View>
          </View>
          <Text style={estilos.sub}>Animais nesta GTA, por idade</Text>
          {linhas.map((l) => (
            <View key={l.chave} style={estilos.faixa}>
              <Text style={estilos.faixaRot}>{ROTULO[l.chave]}</Text>
              <View style={{ width: 90 }}>
                <Campo
                  rotulo=""
                  value={g.q[l.chave] ?? ''}
                  onChangeText={(t) => mudar(g.chave, { q: { ...g.q, [l.chave]: t.replace(/\D/g, '').slice(0, 5) }, auto: false })}
                  keyboardType="number-pad"
                  placeholder="0"
                />
              </View>
            </View>
          ))}
          <Text style={estilos.totalGta}>Total nesta GTA: {formatarNumero(totalGta(g))} cab.</Text>
        </View>
      ))}
      {conhecidas && (
        <Text style={estilos.link} onPress={() => setTodas((x) => !x)}>
          {todas ? 'Mostrar só as idades da venda' : 'Mostrar todas as idades'}
        </Text>
      )}
      <Botao titulo="+ Outra GTA (outro carro)" tipo="secundario" onPress={outra} />

      {gtas.length > 1 || totGtas > 0 ? (
        <View style={estilos.conf}>
          <Text style={estilos.confTitulo}>Conferência: venda × GTAs</Text>
          {LINHAS_GTA.filter((l) => (faixas?.[l.chave] ?? 0) > 0 || (soma[l.chave] ?? 0) > 0).map((l) => {
            const ok = !faixas || (faixas[l.chave] ?? 0) === (soma[l.chave] ?? 0);
            return (
              <View key={l.chave} style={estilos.confLinha}>
                <Text style={estilos.confTexto}>{ROTULO[l.chave]}</Text>
                <Text style={[estilos.confNum, { color: ok ? cores.sucesso : cores.erro }]}>
                  {faixas ? `${formatarNumero(faixas[l.chave] ?? 0)} × ` : ''}
                  {formatarNumero(soma[l.chave] ?? 0)}
                </Text>
              </View>
            );
          })}
          <View style={estilos.confLinha}>
            <Text style={[estilos.confTexto, { fontWeight: '800' }]}>Total</Text>
            <Text style={[estilos.confNum, { color: totGtas === total ? cores.sucesso : cores.erro }]}>
              {formatarNumero(total)} × {formatarNumero(totGtas)}
            </Text>
          </View>
        </View>
      ) : null}
      {erro ? <Aviso tipo="erro" texto={erro} /> : null}
    </View>
  );
}

/** Quantidades de uma GTA em texto curto: "10 machos 13 a 24 meses, 5 fêmeas 0 a 2 meses". */
export const textoQuantidades = (q: Quantidades) =>
  LINHAS_GTA.filter((l) => (q[l.chave] ?? 0) > 0)
    .map((l) => `${formatarNumero(q[l.chave])} ${ROTULO[l.chave].replace('macho,', 'machos').replace('fêmea,', 'fêmeas')}`)
    .join(', ');

type GtaGravada = { numero: string; serie: string | null; uf: string | null; quantidades: Quantidades };

/** Consulta da venda: as GTAs gravadas e a opção de informar ou corrigir (venda ainda sem NF-e autorizada). */
export function GtasVendaGravadas({ vendaId, ufPadrao, destino, podeAlterar, aoGravar }: { vendaId: string; ufPadrao?: string; destino?: string | null; podeAlterar: boolean; aoGravar?: () => void }) {
  const [lista, setLista] = useState<GtaGravada[] | null>(null);
  const [faixas, setFaixas] = useState<Quantidades | null>(null);
  const [aberto, setAberto] = useState(false);
  const [gtas, setGtas] = useState<GtaLinha[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  async function carregar() {
    const [g, f] = await Promise.all([
      supabase.from('venda_gtas').select('numero, serie, uf, quantidades').eq('venda_id', vendaId).order('ordem'),
      supabase.rpc('venda_chaves_gado', { p_venda: vendaId }),
    ]);
    const l = ((g.data ?? []) as any[]).map((x) => ({ ...x, quantidades: x.quantidades ?? {} })) as GtaGravada[];
    setLista(l);
    const fx = (f.data ?? {}) as Quantidades;
    setFaixas(Object.keys(fx).length ? fx : null);
    return l;
  }
  useEffect(() => {
    carregar().then((l) => !l.length && setAberto(podeAlterar));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendaId]);

  function abrir() {
    const l = lista ?? [];
    setGtas(
      l.length
        ? l.map((x) => ({ chave: `${x.numero}${x.serie ?? ''}`, numero: x.numero, serie: x.serie ?? '', uf: x.uf ?? '', q: paraCampos(x.quantidades), auto: false }))
        : [gtaVazia(ufPadrao ?? '')],
    );
    setErro(null);
    setAviso(null);
    setAberto(true);
  }
  useEffect(() => {
    if (aberto && !gtas.length) abrir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const total = faixas ? Object.values(faixas).reduce((t, v) => t + v, 0) : 0;
  async function gravar() {
    setErro(null);
    const e = conferirGtas(gtas, faixas, total);
    if (e) return setErro(e);
    setGravando(true);
    const { data, error } = await supabase.rpc('salvar_gtas_venda', { p_venda: vendaId, p_gtas: gtasParaBanco(gtas) });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    const d = data as { gtas: number; diferenca: string | null };
    setAviso(d?.diferenca ? `GTAs gravadas, mas não batem com o gado da venda: ${d.diferenca}.` : `${d?.gtas ?? 0} ${d?.gtas === 1 ? 'GTA gravada' : 'GTAs gravadas'}.`);
    setAberto(false);
    await carregar();
    aoGravar?.();
  }

  if (!lista) return null;
  return (
    <View style={{ gap: 8 }}>
      {aviso ? <Aviso tipo="info" texto={aviso} /> : null}
      {!aberto && (
        <>
          {lista.length ? (
            lista.map((g, i) => (
              <View key={i} style={estilos.gravada}>
                <Text style={estilos.gravadaNum}>
                  GTA nº {g.numero}
                  {g.serie ? ` série ${g.serie}` : ''}
                  {g.uf ? `/${g.uf}` : ''}
                </Text>
                <Text style={estilos.gravadaTexto}>{textoQuantidades(g.quantidades) || 'todo o gado da venda'}</Text>
              </View>
            ))
          ) : (
            <Aviso tipo="info" texto="Venda sem GTA: o gado só pode ser transportado com a GTA (e com a nota fiscal, no estado em que ela for obrigatória)." />
          )}
          {podeAlterar && (
            <Text style={estilos.link} onPress={abrir}>
              {lista.length ? 'Corrigir ou acrescentar GTAs' : 'Informar as GTAs'}
            </Text>
          )}
        </>
      )}
      {aberto && (
        <>
          <GtasVenda gtas={gtas} setGtas={(f) => setGtas(f)} faixas={faixas} total={total} ufPadrao={ufPadrao} destino={destino} erro={erro} />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Botao titulo="Gravar as GTAs" onPress={gravar} carregando={gravando} />
            </View>
            {lista.length > 0 && (
              <View style={{ flex: 1 }}>
                <Botao titulo="Cancelar" tipo="secundario" onPress={() => setAberto(false)} />
              </View>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  destino: { fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600' },
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  topo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  sub: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  faixa: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  faixaRot: { flex: 1, fontSize: tam.pequeno + 1, color: cores.texto },
  totalGta: { fontSize: tam.pequeno + 1, fontWeight: '800', color: cores.texto, textAlign: 'right' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  conf: { gap: 4, padding: 10, borderRadius: tam.raio, backgroundColor: cores.fundo, borderWidth: 1, borderColor: cores.borda },
  confTitulo: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  confLinha: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  confTexto: { fontSize: tam.pequeno + 1, color: cores.texto },
  confNum: { fontSize: tam.pequeno + 1, fontWeight: '800' },
  gravada: { padding: 10, borderRadius: tam.raio, backgroundColor: cores.fundo, borderWidth: 1, borderColor: cores.borda, gap: 2 },
  gravadaNum: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  gravadaTexto: { fontSize: tam.pequeno + 1, color: cores.textoSuave },
});
