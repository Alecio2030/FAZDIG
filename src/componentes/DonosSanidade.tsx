import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Campo from './Campo';
import CampoData from './CampoData';
import CampoPessoaBusca from './CampoPessoaBusca';
import Escolha from './Escolha';
import Secao from './Secao';
import { formatarMoeda, formatarNumero } from '../lib/formatos';
import { donoVazio, modoPadrao, percCobrado, type DonoTratado, type ModoCobranca } from '../lib/sanidadeDonos';
import { cores, tam } from '../tema';

type Props = {
  donos: DonoTratado[];
  aoMudar: (d: DonoTratado[]) => void;
  cabecas: number;
  /** um animal só: um dono só */
  umAnimal?: boolean;
  /** custo previsto da aplicação (nulo = algum remédio sem preço) */
  custo: number | null;
  vencimento: string;
  aoMudarVencimento: (v: string) => void;
  erro?: string | null;
};

/** V290 · De quem são os animais tratados: próprio vai para os custos; de parceiro, para o contas a receber. */
export default function DonosSanidade({ donos, aoMudar, cabecas, umAnimal, custo, vencimento, aoMudarVencimento, erro }: Props) {
  const mudar = (chave: string, m: Partial<DonoTratado>) => aoMudar(donos.map((d) => (d.chave === chave ? { ...d, ...m } : d)));
  const soma = donos.reduce((s, d) => s + Number(d.cabecas || 0), 0);
  const cobra = donos.some((d) => percCobrado(d) > 0);
  return (
    <View style={{ gap: 12 }}>
      <Secao titulo="Propriedade dos animais" />
      {donos.map((d) => {
        const n = donos.length === 1 ? cabecas : Number(d.cabecas || 0);
        const parte = custo != null && cabecas > 0 ? (custo * n) / cabecas : null;
        const pc = percCobrado(d);
        const temParte = d.perc != null && d.perc > 0 && d.perc < 100;
        const opcoes: { valor: ModoCobranca; rotulo: string }[] = [
          ...(temParte ? [{ valor: 'parte' as const, rotulo: `A parte dele (${formatarNumero(d.perc!, 2).replace(/,00$/, '')}%)` }] : []),
          { valor: 'tudo', rotulo: 'Tudo (100%)' },
          ...(d.parceria ? [{ valor: 'acerto' as const, rotulo: 'Só no acerto final' }] : []),
          { valor: 'custo', rotulo: 'Não cobrar' },
        ];
        return (
          <View key={d.chave} style={estilos.cartao}>
            <View style={estilos.entre}>
              <View style={{ flex: 1 }}>
                <Escolha
                  opcoes={[
                    { valor: 'proprio', rotulo: 'Próprio' },
                    { valor: 'parceiro', rotulo: 'De parceiro' },
                  ]}
                  valor={[d.parceiro ? 'parceiro' : 'proprio']}
                  aoMudar={(v) => mudar(d.chave, { parceiro: v[0] === 'parceiro', pessoa: null, nome: null, parceria: null, parceriaNumero: null, perc: null, modo: 'tudo' })}
                />
              </View>
              {donos.length > 1 && (
                <Pressable onPress={() => aoMudar(donos.filter((x) => x.chave !== d.chave))} hitSlop={10} accessibilityRole="button">
                  <Text style={estilos.remover}>Tirar</Text>
                </Pressable>
              )}
            </View>
            {d.parceiro && (
              <CampoPessoaBusca
                rotulo="Parceiro *"
                tipoNovo="parceiro"
                valorId={d.pessoa}
                aoMudar={(id) => {
                  // trocou a pessoa: a parceria e o % são da anterior (o sistema acha a parceria ao gravar)
                  if (id !== d.pessoa) mudar(d.chave, { pessoa: id, nome: null, parceria: null, parceriaNumero: null, perc: null, modo: modoPadrao(null) });
                }}
              />
            )}
            {donos.length > 1 && <Campo rotulo="Cabeças tratadas *" value={d.cabecas} onChangeText={(t) => mudar(d.chave, { cabecas: t.replace(/\D/g, '').slice(0, 5) })} keyboardType="number-pad" />}
            {d.parceiro && <Escolha rotulo={`Cobrar do parceiro${d.parceriaNumero ? ` (parceria nº ${d.parceriaNumero})` : ''}`} opcoes={opcoes} valor={[d.modo]} aoMudar={(v) => mudar(d.chave, { modo: v[0] as ModoCobranca })} />}
            <Text style={estilos.destino}>
              {pc > 0
                ? `A receber do parceiro${parte != null ? `: ${formatarMoeda((parte * pc) / 100)}` : ''}${pc < 100 ? ` · o resto${parte != null ? ` (${formatarMoeda((parte * (100 - pc)) / 100)})` : ''} é custo da fazenda` : ''}`
                : d.parceiro && d.modo === 'acerto'
                  ? `Entra no acerto final da parceria${parte != null ? `: ${formatarMoeda(parte)}` : ''}`
                  : `Vai para os custos da fazenda${parte != null ? `: ${formatarMoeda(parte)}` : ''}`}
            </Text>
          </View>
        );
      })}
      {donos.length > 1 && soma !== cabecas && (
        <Text style={estilos.erro}>
          A soma dá {formatarNumero(soma)} e foram tratadas {formatarNumero(cabecas)} cabeças.
        </Text>
      )}
      {!umAnimal && (
        <Text style={estilos.link} accessibilityRole="button" onPress={() => aoMudar([...donos, { ...donoVazio(), parceiro: true }])}>
          + Outro proprietário no mesmo lote
        </Text>
      )}
      {cobra && <CampoData rotulo="Vencimento da cobrança *" valor={vencimento} aoMudar={aoMudarVencimento} />}
      {custo == null && <Text style={estilos.nota}>Há remédio sem preço de compra: o custo e a cobrança ficam pendentes até o valor da compra ser lançado.</Text>}
      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  cartao: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 10 },
  entre: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  remover: { fontSize: tam.pequeno + 1, color: cores.erro, fontWeight: '700', padding: 8 },
  destino: { fontSize: tam.pequeno + 1, fontWeight: '700', color: cores.primariaEscura },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700', paddingVertical: 6 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  erro: { fontSize: tam.pequeno, color: cores.erro, fontWeight: '700' },
});
