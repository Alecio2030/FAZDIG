import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from './Campo';
import CampoData from './CampoData';
import Escolha from './Escolha';
import { dataValida, doBanco, hojeBanco, paraBanco } from '../lib/datas';
import { idadeTexto, mesAno, mesesAtras, mesesEntre } from '../lib/rebanho';
import { FAIXAS_IDADE, chaveFaixa, faixaDaIdade, faixaPorChave, mesesDaFaixa, nomeSexo, type Sexo } from '../lib/faixas';
import { cores, tam } from '../tema';

export type ValorNascimento = { modo: 'exata' | 'idade' | 'faixa'; data: string; meses: string; faixa?: string; /** V267: faixa e data já gravadas: sem trocar a faixa, a data não muda */ gravado?: { de: string; iso: string } };

export const NASCIMENTO_VAZIO: ValorNascimento = { modo: 'idade', data: '', meses: '' };
/** V162: entradas de gado começam pela faixa de idade (como vem na GTA e na nota). */
export const NASCIMENTO_FAIXA: ValorNascimento = { modo: 'faixa', data: '', meses: '', faixa: '' };

/** Converte o que foi digitado para gravar: data (aaaa-mm-dd) e se é aproximada. */
export function lerNascimento(v: ValorNascimento, baseIso: string): { iso: string | null; aprox: boolean; erro?: string } {
  if (v.modo === 'exata') {
    if (!v.data) return { iso: null, aprox: false };
    if (!dataValida(v.data)) return { iso: null, aprox: false, erro: 'Data inválida.' };
    const iso = paraBanco(v.data)!;
    if (iso > hojeBanco()) return { iso: null, aprox: false, erro: 'O nascimento não pode ser no futuro.' };
    return { iso, aprox: false };
  }
  if (v.modo === 'faixa') {
    const f = faixaPorChave(v.faixa);
    if (!f) return { iso: null, aprox: true };
    if (v.gravado && v.gravado.de === String(f.de)) return { iso: v.gravado.iso, aprox: true };
    return { iso: mesesAtras(baseIso, mesesDaFaixa(f)), aprox: true };
  }
  if (!v.meses.trim()) return { iso: null, aprox: false };
  const n = Number(v.meses);
  if (!Number.isInteger(n) || n < 0 || n > 360) return { iso: null, aprox: true, erro: 'Informe a idade em meses (número inteiro).' };
  return { iso: mesesAtras(baseIso, n), aprox: true };
}

/** Monta o campo a partir do que está no banco. */
export function nascimentoDoBanco(iso: string | null, aprox: boolean, baseIso: string): ValorNascimento {
  if (!iso) return NASCIMENTO_VAZIO;
  // V267: acima de 36 meses, volta pela faixa da GTA, como foi informado
  if (aprox && mesesEntre(iso, baseIso) > 36) return { modo: 'faixa', data: '', meses: '', faixa: 'F37', gravado: { de: '37', iso } };
  if (aprox) return { modo: 'idade', data: '', meses: String(Math.max(0, mesesEntre(iso, baseIso))) };
  return { modo: 'exata', data: doBanco(iso), meses: '' };
}

type Props = {
  rotulo?: string;
  valor: ValorNascimento;
  aoMudar: (v: ValorNascimento) => void;
  /** data de entrada/abertura (aaaa-mm-dd) a partir da qual a idade é contada */
  baseIso: string;
  erro?: string | null;
  rotuloMeses?: string;
  /** V162: com o sexo, aparece a opção "Pela faixa" (as faixas da GTA mudam com o sexo) */
  sexo?: Sexo | null;
  /** V266: lote de machos e fêmeas: uma faixa só para os dois */
  misto?: boolean;
};

/** Nascimento por data exata ou pela idade em meses (vira um mês de referência). */
export default function CampoNascimento({ rotulo = 'Nascimento', valor, aoMudar, baseIso, erro, rotuloMeses = 'Idade na entrada, em meses', sexo, misto }: Props) {
  const lido = lerNascimento(valor, baseIso);
  const idadeHoje = lido.iso ? idadeTexto(lido.iso) : null;
  // trocou o sexo: a faixa escolhida (que é de um sexo) deixa de valer
  useEffect(() => {
    if (valor.modo !== 'faixa' || !valor.faixa || !sexo || valor.faixa[0] === sexo) return;
    const mesma = `${sexo}${valor.faixa.slice(1)}`; // V266: a mesma faixa existe no outro sexo: mantém
    aoMudar({ ...valor, faixa: faixaPorChave(mesma) ? mesma : '' });
  }, [sexo, valor, aoMudar]);
  const mesesHoje = lido.iso ? Math.max(0, mesesEntre(lido.iso, hojeBanco())) : null;
  const maisDe36 = lido.aprox && mesesHoje !== null && mesesHoje > 36;
  const faixaHoje = sexo && mesesHoje !== null ? faixaDaIdade(sexo, mesesHoje) : null;

  return (
    <View style={{ gap: 10 }}>
      <Escolha
        rotulo={rotulo}
        opcoes={[
          { valor: 'faixa', rotulo: 'Pela faixa (GTA)' },
          { valor: 'idade', rotulo: 'Pela idade (meses)' },
          { valor: 'exata', rotulo: 'Data exata' },
        ]}
        valor={[valor.modo]}
        aoMudar={(v) => aoMudar({ ...valor, modo: v[0] as ValorNascimento['modo'] })}
      />
      {valor.modo === 'faixa' ? (
        sexo || misto ? (
          <Escolha
            rotulo={`Faixa de idade na entrada (${sexo ? nomeSexo(sexo).toLowerCase() : 'machos e fêmeas'})`}
            opcoes={FAIXAS_IDADE[sexo ?? 'F'].map((f) => ({ valor: chaveFaixa(f), rotulo: f.rotulo }))}
            valor={valor.faixa ? [sexo ? valor.faixa : `F${valor.faixa.slice(1)}`] : []}
            aoMudar={(v) => aoMudar({ ...valor, faixa: v[0] })}
            erro={erro}
          />
        ) : (
          <Text style={[estilos.nota, { color: erro ? cores.erro : cores.textoSuave }]}>Escolha o sexo para ver as faixas de idade.</Text>
        )
      ) : valor.modo === 'exata' ? (
        <CampoData rotulo="Data de nascimento" valor={valor.data} aoMudar={(d) => aoMudar({ ...valor, data: d })} erro={erro ?? lido.erro} />
      ) : (
        <Campo
          rotulo={rotuloMeses}
          value={valor.meses}
          onChangeText={(t) => aoMudar({ ...valor, meses: t.replace(/\D/g, '').slice(0, 3) })}
          keyboardType="number-pad"
          placeholder="Ex.: 11"
          erro={erro ?? lido.erro}
        />
      )}
      {lido.iso && !lido.erro && (
        <Text style={estilos.nota}>
          {lido.aprox && !maisDe36 ? `Mês de referência: ${mesAno(lido.iso)}. ` : ''}
          {maisDe36 ? 'Idade hoje: + 36 meses.' : idadeHoje ? `Idade hoje: ${idadeHoje}${lido.aprox ? ' (aprox.)' : ''}.` : ''}
          {lido.aprox && !maisDe36 ? ' A idade evolui sozinha a cada mês.' : ''}
          {faixaHoje && !maisDe36 ? ` Faixa hoje: ${faixaHoje.rotulo}.` : ''}
        </Text>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '600', lineHeight: 21 },
});
