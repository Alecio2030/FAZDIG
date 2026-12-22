import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Alert } from '../lib/alerta';
import { compartilharTexto } from '../lib/web';
import Botao from './Botao';
import Secao from './Secao';
import { formatarMoeda, formatarNumero } from '../lib/formatos';
import { alertas, balanco, eficiencia, textoFicha, type Aptidao, type Item, type Metas } from '../lib/dietas';
import { NUTRIENTES, textoValor, textoCientifico } from '../lib/nutrientes';
import type { MetasNutri } from '../lib/exigencias';
import { cores, tam } from '../tema';

const VERDE = '#2F7D3A';
const AMARELO = '#C08A00';
const VERMELHO = cores.erro;

type Props = {
  itens: Item[];
  metas: Metas;
  cms: number | null;
  pv: number | null;
  aptidao: Aptidao;
  gmd?: number | null;
  leite?: number | null;
  cabecas: number;
  tituloFicha: string;
  data: string;
  /** V175: tratos por dia (a ficha mostra quanto vai em cada trato) */
  tratos?: number;
  /** V221: metas de EE e minerais (mínimo e máximo na MS) */
  metasNutri?: MetasNutri | null;
  /** V222: a dieta tem plano de adaptação? (null = não se aplica) */
  adaptacao?: boolean | null;
};

/** Balanço da dieta (exigido x fornecido), custos, alertas e a ficha do trato. Só mostra; não altera nada. */
export default function PainelDieta(p: Props) {
  const b = balanco(p.itens);
  const lista = alertas(b, { metas: p.metas, cms: p.cms, pv: p.pv, aptidao: p.aptidao, metasNutri: p.metasNutri, adaptacao: p.adaptacao });
  const efic = eficiencia(b, { aptidao: p.aptidao, gmd: p.gmd, leite: p.leite });
  const cab = Math.max(p.cabecas, 0);

  if (b.kgMn <= 0) {
    return <Text style={estilos.nota}>Informe os kg de cada alimento para ver o balanço da dieta.</Text>;
  }

  async function compartilhar() {
    const r = await compartilharTexto(textoFicha({ titulo: p.tituloFicha, data: p.data, cabecas: cab, itens: p.itens, b, tratos: p.tratos }));
    if (r === 'copiado') Alert.alert('Ficha copiada', 'O texto da ficha foi copiado. Cole no WhatsApp, no e-mail ou onde quiser.');
  }

  return (
    <View style={{ gap: 12 }}>
      <Secao titulo="Balanço da dieta" />

      <View style={estilos.cards}>
        <Card rotulo="Valor da dieta por kg" valor={b.custoCab > 0 ? formatarMoeda(b.custoCab / b.kgMn) : 'sem preço'} detalhe="como vai no cocho" />
        <Card rotulo="Custo/cab/dia" valor={formatarMoeda(b.custoCab)} />
        <Card rotulo="Custo do lote/dia" valor={cab ? formatarMoeda(b.custoCab * cab) : '–'} />
        <Card rotulo="Consumo (MS)" valor={`${formatarNumero(b.kgMs, 2)} kg`} detalhe={p.cms ? `estimado ${formatarNumero(p.cms, 2)} kg` : undefined} />
        <Card rotulo="Volumoso" valor={`${formatarNumero(b.volumosoPerc, 0)}% da MS`} detalhe={`concentrado ${formatarNumero(100 - b.volumosoPerc, 0)}%`} />
      </View>
      {b.custoKgMs != null && <Text style={estilos.nota}>Custo por kg de MS: {formatarMoeda(b.custoKgMs)}</Text>}
      {efic && <Text style={estilos.nota}>Eficiência alimentar estimada: {efic}</Text>}

      <View style={estilos.caixa}>
        <Text style={estilos.caixaTitulo}>Exigido x Fornecido (% da MS)</Text>
        <Barra rotulo="Proteína (PB)" fornecido={b.pb} meta={p.metas.pb} modo="alvo" />
        <Barra rotulo="Energia (NDT)" fornecido={b.ndt} meta={p.metas.ndt} modo="alvo" />
        <Barra rotulo="Fibra (FDN) mínima" fornecido={b.fdn} meta={p.metas.fdnMin} modo="minimo" />
        {p.cms ? <Barra rotulo="Consumo de MS (kg)" fornecido={b.kgMs} meta={p.cms} modo="alvo" casas={2} sufixo=" kg" /> : null}
      </View>

      {/* V221: gordura e minerais */}
      <View style={estilos.caixa}>
        <Text style={estilos.caixaTitulo}>Gordura e minerais (na MS)</Text>
        <View style={estilos.linhaFicha}>
          <Text style={[estilos.th, { flex: 1 }]}>Nutriente</Text>
          <Text style={[estilos.th, estilos.num]}>Fornecido</Text>
          <Text style={[estilos.th, estilos.num]}>Mín.</Text>
          <Text style={[estilos.th, estilos.num]}>Máx.</Text>
        </View>
        {NUTRIENTES.filter((n) => n.chave === 'ee' || n.grupo === 'macro' || n.grupo === 'micro')
          .filter((n) => !['cr', 'fe', 'fluor'].includes(n.chave) || b.nut[n.chave] != null)
          .map((n) => {
          const v = b.nut[n.chave];
          const m = p.metasNutri?.[n.chave];
          const baixo = v != null && m?.min != null && v < m.min * 0.97;
          const alto = v != null && m?.max != null && v > m.max;
          const cor = v == null ? cores.textoSuave : alto || (baixo && n.grupo !== 'micro') ? VERMELHO : baixo ? AMARELO : VERDE;
          const un = n.unidade === '%' ? '%' : '';
          return (
            <View key={n.chave} style={estilos.linhaFicha}>
              <Text style={[estilos.td, { flex: 1 }]}>
                {n.nome} ({n.rotulo}){n.unidade === 'mg/kg' ? ' mg/kg' : ''}
              </Text>
              <Text style={[estilos.td, estilos.num, { color: cor, fontWeight: '700' }]}>{v == null ? 'sem dado' : `${formatarNumero(v, n.casas)}${un}`}</Text>
              <Text style={[estilos.td, estilos.num]}>{m?.min != null ? formatarNumero(m.min, n.casas) : '–'}</Text>
              <Text style={[estilos.td, estilos.num]}>{m?.max != null ? formatarNumero(m.max, n.casas) : '–'}</Text>
            </View>
          );
        })}
        {b.nut.ca != null && b.nut.p != null && b.nut.p > 0 && (
          <Text style={estilos.nota}>Relação cálcio:fósforo: {formatarNumero(b.nut.ca / b.nut.p, 1)}:1 (o usual é de 1,5:1 a 2,5:1)</Text>
        )}
      </View>

      {/* V222: fibras, cinzas, NNP, vitaminas e aditivos — só o que algum alimento da dieta traz */}
      {(() => {
        const lin = NUTRIENTES.filter((n) => (n.grupo === 'composicao' || n.grupo === 'vitamina' || n.grupo === 'aditivo') && b.nut[n.chave] != null && (b.nut[n.chave] ?? 0) > 0);
        if (!lin.length) return null;
        return (
          <View style={estilos.caixa}>
            <Text style={estilos.caixaTitulo}>Fibras, NNP, vitaminas e aditivos</Text>
            <View style={estilos.linhaFicha}>
              <Text style={[estilos.th, { flex: 1 }]}>Item</Text>
              <Text style={[estilos.th, estilos.num]}>Na MS</Text>
              <Text style={[estilos.th, estilos.num]}>Por cab./dia</Text>
              <Text style={[estilos.th, estilos.num]}>Limite</Text>
            </View>
            {lin.map((n) => {
              const v = b.nut[n.chave]!;
              const m = p.metasNutri?.[n.chave];
              const alto = m?.max != null && v > m.max;
              const baixo = m?.min != null && v < m.min * 0.97;
              const cor = alto ? VERMELHO : baixo ? AMARELO : m ? VERDE : cores.texto;
              // por cabeça: % → g; mg/kg → mg; UI/kg → UI; UFC/kg → UFC
              const dia = n.unidade === '%' ? `${formatarNumero(v * b.kgMs * 10, 0)} g` : n.unidade === 'UFC/kg' ? textoCientifico(v * b.kgMs) : `${formatarNumero(v * b.kgMs, n.unidade === 'UI/kg' ? 0 : 1)} ${n.unidade === 'UI/kg' ? 'UI' : 'mg'}`;
              const lim = m?.max != null ? `máx. ${textoValor(n, m.max)}` : m?.min != null ? `mín. ${textoValor(n, m.min)}` : '–';
              return (
                <View key={n.chave} style={estilos.linhaFicha}>
                  <Text style={[estilos.td, { flex: 1 }]}>
                    {n.nome}
                    {n.unidade !== '%' ? ` (${n.unidade})` : ''}
                  </Text>
                  <Text style={[estilos.td, estilos.num, { color: cor, fontWeight: '700' }]}>{`${textoValor(n, v)}${n.unidade === '%' ? '%' : ''}`}</Text>
                  <Text style={[estilos.td, estilos.num]}>{dia}</Text>
                  <Text style={[estilos.td, estilos.num]}>{lim}</Text>
                </View>
              );
            })}
            <Text style={estilos.nota}>Só aparecem os itens que algum alimento da dieta traz no cadastro (rótulo ou análise). NNP = proteína equivalente vinda da ureia.</Text>
          </View>
        );
      })()}

      {lista.length === 0 ? (
        <View style={[estilos.alerta, { borderLeftColor: VERDE }]}>
          <Text style={[estilos.alertaTexto, { color: VERDE }]}>Dieta dentro das metas informadas.</Text>
        </View>
      ) : (
        lista.map((a, i) => (
          <View key={i} style={[estilos.alerta, { borderLeftColor: a.nivel === 'vermelho' ? VERMELHO : AMARELO }]}>
            <Text style={[estilos.alertaTexto, { color: a.nivel === 'vermelho' ? VERMELHO : AMARELO }]}>
              {a.nivel === 'vermelho' ? '🛑 ' : '⚠️ '}
              {a.texto}
            </Text>
          </View>
        ))
      )}

      <Secao titulo="Ficha do trato" />
      <View style={estilos.caixa}>
        <View style={estilos.linhaFicha}>
          <Text style={[estilos.th, { flex: 1 }]}>Alimento</Text>
          <Text style={[estilos.th, estilos.num]}>kg/cab</Text>
          <Text style={[estilos.th, estilos.num]}>{cab ? `${formatarNumero(cab)} cab.` : 'lote'}</Text>
        </View>
        {p.itens
          .filter((i) => i.kg_mn > 0)
          .map((i) => (
            <View key={i.chave} style={estilos.linhaFicha}>
              <Text style={[estilos.td, { flex: 1 }]}>{i.nome}</Text>
              <Text style={[estilos.td, estilos.num]}>{formatarNumero(i.kg_mn, 2)}</Text>
              <Text style={[estilos.td, estilos.num]}>{cab ? formatarNumero(i.kg_mn * cab, 1) : '–'}</Text>
            </View>
          ))}
        <View style={[estilos.linhaFicha, { borderTopWidth: 1, borderTopColor: cores.borda }]}>
          <Text style={[estilos.th, { flex: 1 }]}>Total (matéria natural)</Text>
          <Text style={[estilos.th, estilos.num]}>{formatarNumero(b.kgMn, 2)}</Text>
          <Text style={[estilos.th, estilos.num]}>{cab ? formatarNumero(b.kgMn * cab, 1) : '–'}</Text>
        </View>
      </View>
      <Botao titulo="Enviar ficha do trato (WhatsApp…)" tipo="secundario" onPress={compartilhar} />
    </View>
  );
}

function Card({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <View style={estilos.card}>
      <Text style={estilos.cardRotulo}>{rotulo}</Text>
      <Text style={estilos.cardValor}>{valor}</Text>
      {detalhe ? <Text style={estilos.cardDetalhe}>{detalhe}</Text> : null}
    </View>
  );
}

/** Barra de atendimento: "alvo" = verde perto da meta; "minimo" = verde a partir da meta. */
function Barra({ rotulo, fornecido, meta, modo, casas = 1, sufixo = '%' }: { rotulo: string; fornecido: number; meta: number; modo: 'alvo' | 'minimo'; casas?: number; sufixo?: string }) {
  const r = meta > 0 ? fornecido / meta : 0;
  const cor =
    modo === 'minimo'
      ? r >= 1 ? VERDE : r >= 0.9 ? AMARELO : VERMELHO
      : r >= 0.97 && r <= 1.1 ? VERDE : r >= 0.9 && r <= 1.25 ? AMARELO : VERMELHO;
  const largura = `${Math.min(r / 1.5, 1) * 100}%` as const;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={estilos.barraRotulo}>{rotulo}</Text>
        <Text style={[estilos.barraValor, { color: cor }]}>
          {formatarNumero(fornecido, casas)}{sufixo} <Text style={estilos.barraMeta}>/ {modo === 'minimo' ? 'mín. ' : ''}{formatarNumero(meta, casas)}{sufixo}</Text>
        </Text>
      </View>
      <View style={estilos.trilho}>
        <View style={[estilos.preenche, { width: largura, backgroundColor: cor }]} />
        <View style={estilos.marcaMeta} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { flexGrow: 1, flexBasis: '46%', backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 2 },
  cardRotulo: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  cardValor: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura },
  cardDetalhe: { fontSize: tam.pequeno - 1, color: cores.textoSuave },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 12 },
  caixaTitulo: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.texto },
  barraRotulo: { fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600' },
  barraValor: { fontSize: tam.pequeno + 1, fontWeight: '800' },
  barraMeta: { fontSize: tam.pequeno, color: cores.textoSuave, fontWeight: '600' },
  trilho: { height: 12, borderRadius: 6, backgroundColor: cores.fundo, overflow: 'hidden' },
  preenche: { height: 12, borderRadius: 6 },
  // a meta fica em 2/3 da barra (100% de 150%)
  marcaMeta: { position: 'absolute', left: '66.6%', top: 0, bottom: 0, width: 2, backgroundColor: cores.texto },
  alerta: { borderLeftWidth: 4, borderRadius: 6, padding: 10, backgroundColor: cores.cartao },
  alertaTexto: { fontSize: tam.pequeno + 1, lineHeight: 20, fontWeight: '600' },
  linhaFicha: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  th: { fontSize: tam.pequeno, fontWeight: '700', color: cores.textoSuave },
  td: { fontSize: tam.pequeno + 1, color: cores.texto },
  num: { width: 80, textAlign: 'right' },
});
