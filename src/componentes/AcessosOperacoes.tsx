import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MODULOS } from '../navegacao/modulos';
import { OPERACOES_CAMPO, type MapaAcessos, type NivelOperacao } from '../lib/acessos';
import { cores, tam } from '../tema';

/** V250: abas e operações que o Produtor marca para cada pessoa. */
export type AbaAcesso = { chave: string; titulo: string; ops: { chave: string; titulo: string; financeiro?: boolean }[]; soAbre?: boolean };

/** Operações do Mais que não entram nas caixinhas: a Agenda (sempre), o App de Campo (tem a aba dele) e as do Produtor. */
const FORA_DO_MAIS = ['agenda', 'app_campo'];

export const ABAS_ACESSO: AbaAcesso[] = [
  ...(['pecuario', 'agricola', 'frota', 'financeiro'] as const).map((a) => ({
    chave: a,
    titulo: a === 'pecuario' ? 'Pecuária' : MODULOS[a].titulo,
    ops: MODULOS[a].funcoes.filter((f) => !f.soDono).map((f) => ({ chave: f.chave, titulo: f.titulo, financeiro: a === 'financeiro' })),
  })),
  {
    chave: 'mais',
    titulo: 'Mais',
    ops: MODULOS.mais.funcoes.filter((f) => !f.soDono && !FORA_DO_MAIS.includes(f.chave)).map((f) => ({ chave: f.chave, titulo: f.titulo, financeiro: !!f.soFinanceiro })),
  },
  { chave: 'campo', titulo: 'App de Campo', ops: OPERACOES_CAMPO, soAbre: true },
];

/** Marcou alguma operação que mexe com dinheiro (aba Financeiro, Compras, Vendas, Notas...)? */
export function marcouFinanceiro(m: MapaAcessos): boolean {
  return ABAS_ACESSO.some((a) => a.ops.some((o) => o.financeiro && m[`${a.chave}.${o.chave}`]));
}
/** Abas do sistema (fora o App de Campo) com alguma operação marcada. */
export function abasMarcadas(m: MapaAcessos): string[] {
  return ABAS_ACESSO.filter((a) => a.chave !== 'campo' && a.ops.some((o) => m[`${a.chave}.${o.chave}`])).map((a) => a.chave);
}
/** Só o App de Campo marcado (nada do sistema)? Então a pessoa entra direto no App de Campo. */
export function soCampo(m: MapaAcessos): boolean {
  return abasMarcadas(m).length === 0 && ABAS_ACESSO.find((a) => a.chave === 'campo')!.ops.some((o) => m[`campo.${o.chave}`]);
}

type Props = { valor: MapaAcessos; aoMudar: (m: MapaAcessos) => void };

export default function AcessosOperacoes({ valor, aoMudar }: Props) {
  const [aberta, setAberta] = useState<string | null>(null);

  function marcar(aba: string, op: string, n: NivelOperacao | null) {
    const novo = { ...valor };
    if (n) novo[`${aba}.${op}`] = n;
    else delete novo[`${aba}.${op}`];
    aoMudar(novo);
  }
  function marcarAba(a: AbaAcesso, n: NivelOperacao | null) {
    const novo = { ...valor };
    for (const o of a.ops) {
      if (n) novo[`${a.chave}.${o.chave}`] = n;
      else delete novo[`${a.chave}.${o.chave}`];
    }
    aoMudar(novo);
  }

  return (
    <View style={estilos.caixa}>
      {ABAS_ACESSO.map((a, i) => {
        const n = a.ops.filter((o) => valor[`${a.chave}.${o.chave}`]).length;
        const abrir = aberta === a.chave;
        return (
          <View key={a.chave} style={i > 0 && estilos.divisor}>
            <Pressable onPress={() => setAberta(abrir ? null : a.chave)} style={estilos.cabeca} accessibilityRole="button" accessibilityLabel={`${a.titulo}, ${n} de ${a.ops.length}`}>
              <Ionicons name={abrir ? 'chevron-down' : 'chevron-forward'} size={20} color={cores.primaria} />
              <Text style={estilos.titulo}>{a.titulo}</Text>
              <Text style={[estilos.conta, n > 0 && { color: cores.primaria }]}>{n} de {a.ops.length}</Text>
            </Pressable>
            <View style={estilos.rapidos}>
              <Rapido texto="Nenhuma" onPress={() => marcarAba(a, null)} />
              {!a.soAbre && <Rapido texto="Todas: consulta" onPress={() => marcarAba(a, 'consulta')} />}
              <Rapido texto="Todas: abre" onPress={() => marcarAba(a, 'abre')} />
            </View>
            {abrir &&
              a.ops.map((o) => (
                <View key={o.chave} style={estilos.op}>
                  <Text style={estilos.opTitulo}>{o.titulo}</Text>
                  <Nivel atual={valor[`${a.chave}.${o.chave}`] ?? null} soAbre={a.soAbre} aoMudar={(x) => marcar(a.chave, o.chave, x)} />
                </View>
              ))}
          </View>
        );
      })}
    </View>
  );
}

function Rapido({ texto, onPress }: { texto: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [estilos.rapido, pressed && { opacity: 0.6 }]} accessibilityRole="button">
      <Text style={estilos.rapidoTexto}>{texto}</Text>
    </Pressable>
  );
}

function Nivel({ atual, soAbre, aoMudar }: { atual: NivelOperacao | null; soAbre?: boolean; aoMudar: (n: NivelOperacao | null) => void }) {
  const opcoes: { v: NivelOperacao | null; t: string }[] = soAbre
    ? [{ v: null, t: 'Não abre' }, { v: 'abre', t: 'Abre' }]
    : [{ v: null, t: 'Não abre' }, { v: 'consulta', t: 'Consulta' }, { v: 'abre', t: 'Abre' }];
  return (
    <View style={estilos.nivel}>
      {opcoes.map((o) => {
        const sel = atual === o.v;
        return (
          <Pressable
            key={o.t}
            onPress={() => aoMudar(o.v)}
            accessibilityRole="radio"
            accessibilityState={{ selected: sel }}
            style={[estilos.nivelBotao, sel && (o.v === null ? estilos.selNao : o.v === 'consulta' ? estilos.selConsulta : estilos.selAbre)]}
          >
            <Text style={[estilos.nivelTexto, sel && { color: '#FFFFFF' }]}>{o.t}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 12, paddingVertical: 4 },
  divisor: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cores.borda },
  cabeca: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46 },
  titulo: { flex: 1, fontSize: tam.texto + 1, fontWeight: '800', color: cores.texto },
  conta: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  rapidos: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 8, paddingLeft: 28 },
  rapido: { borderWidth: 1, borderColor: cores.borda, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  rapidoTexto: { fontSize: tam.pequeno, color: cores.primaria, fontWeight: '700' },
  op: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingVertical: 6, paddingLeft: 28 },
  opTitulo: { flex: 1, minWidth: 150, fontSize: tam.texto, color: cores.texto },
  nivel: { flexDirection: 'row', borderWidth: 1, borderColor: cores.borda, borderRadius: 8, overflow: 'hidden' },
  nivelBotao: { paddingHorizontal: 10, paddingVertical: 7, backgroundColor: cores.cartao },
  nivelTexto: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.textoSuave },
  selNao: { backgroundColor: '#8A8F87' },
  selConsulta: { backgroundColor: '#C08A2E' },
  selAbre: { backgroundColor: cores.primaria },
});
