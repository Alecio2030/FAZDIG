import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import { LINHAS_GTA, lerGta, partesNumeroGta } from '../lib/gta';
import { supabase, traduzirErro } from '../lib/supabase';
import { formatarNumero, mascaraCpfCnpj, somenteDigitos } from '../lib/formatos';
import { escolherImagem } from '../lib/fotos';
import { abrirFotoDocumento } from '../lib/documentos';
import { cores, tam } from '../tema';

/**
 * V256: várias GTAs na mesma venda (cada carro tem a sua GTA), cada uma com as quantidades por sexo e faixa de idade.
 * Todas são para o comprador da venda e a fazenda dele (mesmo CPF/CNPJ e mesma Inscrição): a NF da venda leva todas.
 */
export type GtaLinha = { chave: string; numero: string; serie: string; uf: string; q: Record<string, string>; auto?: boolean; /** V256: foto da GTA (só em venda com NF) */ arquivo?: string | null };
/** Para quem a GTA tem de ser: o comprador da venda e a fazenda dele. */
export type CompradorGta = { doc: string; codigo: string; nome?: string };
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
    .map((g) => ({ numero: g.numero.trim(), serie: g.serie.trim(), uf: g.uf.trim(), arquivo: g.arquivo ?? null, quantidades: Object.fromEntries(Object.entries(g.q).map(([k, v]) => [k, num(v)]).filter(([, v]) => (v as number) > 0)) }));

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

/** Botões de foto: câmera e galeria. */
export function BotoesFoto({ rotulo, aoEscolher, lendo }: { rotulo: string; aoEscolher: (camera: boolean) => void; lendo?: boolean }) {
  return (
    <View style={estilos.linha}>
      <View style={{ flex: 1 }}>
        <Botao titulo={`📷 ${rotulo}`} tipo="secundario" onPress={() => aoEscolher(true)} carregando={lendo} />
      </View>
      <View style={{ flex: 1 }}>
        <Botao titulo="Galeria / arquivo" tipo="secundario" onPress={() => aoEscolher(false)} desabilitado={lendo} />
      </View>
    </View>
  );
}

/**
 * V256: lê a foto da GTA (IA, função ler-gta) e confere se é para o comprador da venda e a fazenda dele.
 * As fêmeas de 0 a 12 meses (uma linha no papel) são repartidas em 0-2, 3-8 e 9-12 pelo que a venda ainda tem dessas idades.
 */
export async function lerFotoGta(camera: boolean, comprador: CompradorGta | null, falta: Quantidades | null): Promise<{ erro: string } | { linha: Partial<GtaLinha>; aviso: string | null } | null> {
  const r = await escolherImagem(camera, { quality: 0.8, ladoWeb: 2400 });
  if ('negado' in r) return { erro: 'Sem permissão para usar a câmera ou as fotos. Libere nas configurações do aparelho.' };
  if (!r.foto) return null;
  const res = await lerGta(r.foto.base64, r.foto.mimeType);
  if ('erro' in res) return { erro: res.erro };
  const g = res.dados ?? {};
  if (g.legivel === false || !g.numero) return { erro: 'Não deu para ler a GTA. Tire a foto de novo, com o papel inteiro e bem iluminado.' };
  if (g.situacao && /CANCEL/i.test(String(g.situacao))) return { erro: `A GTA ${g.numero} está CANCELADA: não entra na venda.` };
  // na mesma NF só GTAs para o mesmo comprador (CPF/CNPJ) e a mesma fazenda dele (Código do Estabelecimento)
  const docLido = somenteDigitos(g.destino?.doc ?? '');
  const codLido = somenteDigitos(g.destino?.codigo ?? '');
  if (comprador?.doc && docLido && docLido !== somenteDigitos(comprador.doc))
    return { erro: `A GTA ${g.numero} é para o CPF/CNPJ ${mascaraCpfCnpj(docLido)}, e o comprador desta venda é ${mascaraCpfCnpj(comprador.doc)}. Na mesma NF só entram GTAs do mesmo comprador.` };
  if (comprador?.codigo && codLido && codLido !== somenteDigitos(comprador.codigo))
    return { erro: `A GTA ${g.numero} é para outra fazenda (Código do Estabelecimento ${codLido}). Na mesma NF só entram GTAs para a mesma fazenda do comprador.` };
  const partes = partesNumeroGta(String(g.numero));
  const q: Record<string, string> = {};
  const lidas = (g.quantidades ?? {}) as Record<string, number>;
  for (const [k, v] of Object.entries(lidas)) {
    const n = Math.max(0, Math.floor(Number(v) || 0));
    if (!n) continue;
    if (k === 'F0') {
      let resto = n;
      for (const fk of ['F0', 'F3', 'F9']) {
        const usar = Math.min(resto, falta?.[fk] ?? 0);
        if (usar > 0) q[fk] = String(Number(q[fk] ?? 0) + usar);
        resto -= usar;
      }
      if (resto > 0) q.F0 = String(Number(q.F0 ?? 0) + resto);
    } else q[k] = String(n);
  }
  const avisos: string[] = [];
  if (!docLido) avisos.push('o CPF/CNPJ do destino não foi lido: confira se a GTA é para o comprador');
  if (Array.isArray(g.nao_lido) && g.nao_lido.length) avisos.push(`não deu para ler: ${g.nao_lido.join(', ')}`);
  if (lidas.F0 > 0) avisos.push('as fêmeas de 0 a 12 meses foram repartidas em 0-2, 3-8 e 9-12 pelo gado da venda: confira');
  return {
    linha: { numero: partes?.numero ?? String(g.numero).replace(/[^0-9A-Za-z-]/g, ''), serie: partes?.serie ?? '', uf: partes?.uf ?? '', q, auto: false, arquivo: res.arquivo },
    aviso: avisos.length ? `GTA ${g.numero} lida (${avisos.join('; ')}).` : null,
  };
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
  /** V257: a foto da GTA vale em toda venda de gado (a NF da venda é emitida aqui ou fora); false esconde os botões */
  podeFoto?: boolean;
  comprador?: CompradorGta | null;
};

/** Editor das GTAs da venda: um quadro por GTA (carro) com nº, série, UF e a grade de idades. */
export default function GtasVenda({ gtas, setGtas, faixas, total, ufPadrao, destino, erro, podeFoto = true, comprador }: Props) {
  const [lendo, setLendo] = useState<string | null>(null);
  const [avisoFoto, setAvisoFoto] = useState<{ chave: string; texto: string; erro: boolean } | null>(null);
  async function fotografar(g: GtaLinha, camera: boolean) {
    setAvisoFoto(null);
    // o que a venda ainda tem sem GTA (para repartir as fêmeas de 0 a 12)
    let falta: Quantidades | null = null;
    if (faixas) {
      const s = somaGtas(gtas, g.chave);
      falta = Object.fromEntries(Object.entries(faixas).map(([k, v]) => [k, Math.max(0, v - (s[k] ?? 0))]));
    }
    setLendo(g.chave);
    const r = await lerFotoGta(camera, comprador ?? null, falta);
    setLendo(null);
    if (!r) return;
    if ('erro' in r) return setAvisoFoto({ chave: g.chave, texto: r.erro, erro: true });
    setGtas((l) => l.map((x) => (x.chave === g.chave ? { ...x, ...r.linha, uf: r.linha.uf || x.uf } : x)));
    setAvisoFoto({ chave: g.chave, texto: r.aviso ?? 'GTA lida. Confira os dados antes de gravar.', erro: false });
  }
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

  // V257: foto de uma GTA de cada vez: preenche o quadro vazio ou abre o quadro do carro seguinte
  async function fotografarNova(camera: boolean) {
    setAvisoFoto(null);
    let falta: Quantidades | null = null;
    if (faixas) {
      const s = somaGtas(gtas.filter((g) => g.numero.trim()));
      falta = Object.fromEntries(Object.entries(faixas).map(([k, v]) => [k, Math.max(0, v - (s[k] ?? 0))]));
    }
    setLendo('nova');
    const r = await lerFotoGta(camera, comprador ?? null, falta);
    setLendo(null);
    if (!r) return;
    if ('erro' in r) return setAvisoFoto({ chave: 'nova', texto: r.erro, erro: true });
    const linha = r.linha;
    if (gtas.some((g) => g.numero.trim() && g.numero.trim().toUpperCase() === String(linha.numero ?? '').toUpperCase() && (g.serie || '') === (linha.serie || '')))
      return setAvisoFoto({ chave: 'nova', texto: `A GTA ${linha.numero} já está nesta venda.`, erro: true });
    // um quadro vazio (ou que só trazia o gado todo da venda) recebe a GTA lida, com as idades dela
    const vazia = gtas.findIndex((g) => !g.numero.trim() && !g.arquivo);
    const pos = vazia >= 0 ? vazia + 1 : gtas.length + 1;
    setGtas((l) =>
      vazia >= 0 && vazia < l.length
        ? l.map((g, i) => (i === vazia ? { ...g, ...linha, uf: linha.uf || g.uf, auto: false } : { ...g, auto: false }))
        : [...l.map((g) => ({ ...g, auto: false })), { ...gtaVazia(linha.uf || ufPadrao || ''), ...linha, auto: false }],
    );
    setAvisoFoto({ chave: 'nova', texto: `${r.aviso ?? `GTA ${linha.numero} lida.`} Ficou no quadro GTA ${pos}. Confira as idades; para o próximo carro, tire a foto da outra GTA.`, erro: false });
  }

  return (
    <View style={{ gap: 10 }}>
      {destino ? <Text style={estilos.destino}>Todas as GTAs desta venda são para: {destino}</Text> : null}
      {podeFoto ? (
        <View style={{ gap: 6 }}>
          <Text style={estilos.sub}>Fotografe uma GTA de cada vez (uma por carro): cada foto vira um quadro abaixo.</Text>
          <BotoesFoto rotulo={gtas.some((g) => g.numero.trim()) ? 'Foto de outra GTA' : 'Foto da GTA'} aoEscolher={fotografarNova} lendo={lendo === 'nova'} />
          {lendo === 'nova' ? <Text style={estilos.nota}>A IA está lendo a GTA… (uns 20 segundos)</Text> : null}
          {avisoFoto?.chave === 'nova' ? <Aviso tipo={avisoFoto.erro ? 'erro' : 'info'} texto={avisoFoto.texto} /> : null}
        </View>
      ) : null}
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
          {podeFoto ? (
            <BotoesFoto rotulo={g.arquivo ? 'Fotografar de novo' : 'Foto desta GTA'} aoEscolher={(c) => fotografar(g, c)} lendo={lendo === g.chave} />
          ) : null}
          {lendo === g.chave ? <Text style={estilos.nota}>A IA está lendo a GTA… (uns 20 segundos)</Text> : null}
          {avisoFoto?.chave === g.chave ? <Aviso tipo={avisoFoto.erro ? 'erro' : 'info'} texto={avisoFoto.texto} /> : null}
          {g.arquivo ? (
            <Text style={estilos.link} onPress={() => abrirFotoDocumento(g.arquivo!)}>
              Ver a foto da GTA
            </Text>
          ) : null}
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

type GtaGravada = { numero: string; serie: string | null; uf: string | null; quantidades: Quantidades; arquivo: string | null };

/** Consulta da venda: as GTAs gravadas e a opção de informar ou corrigir (venda ainda sem NF-e autorizada). */
export function GtasVendaGravadas({ vendaId, ufPadrao, destino, podeAlterar, aoGravar, comprador }: { vendaId: string; ufPadrao?: string; destino?: string | null; podeAlterar: boolean; aoGravar?: () => void; comprador?: CompradorGta | null }) {
  const [lista, setLista] = useState<GtaGravada[] | null>(null);
  const [faixas, setFaixas] = useState<Quantidades | null>(null);
  const [aberto, setAberto] = useState(false);
  const [gtas, setGtas] = useState<GtaLinha[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  async function carregar() {
    const [g, f] = await Promise.all([
      supabase.from('venda_gtas').select('numero, serie, uf, quantidades, arquivo').eq('venda_id', vendaId).order('ordem'),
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
        ? l.map((x) => ({ chave: `${x.numero}${x.serie ?? ''}`, numero: x.numero, serie: x.serie ?? '', uf: x.uf ?? '', q: paraCampos(x.quantidades), auto: false, arquivo: x.arquivo }))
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
                {g.arquivo ? (
                  <Text style={estilos.link} onPress={() => abrirFotoDocumento(g.arquivo!)}>
                    Ver a foto
                  </Text>
                ) : null}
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
          <GtasVenda gtas={gtas} setGtas={(f) => setGtas(f)} faixas={faixas} total={total} ufPadrao={ufPadrao} destino={destino} erro={erro} comprador={comprador} />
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
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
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
