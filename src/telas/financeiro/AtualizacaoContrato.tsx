import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Campo from '../../componentes/Campo';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoData from '../../componentes/CampoData';
import Botao from '../../componentes/Botao';
import Escolha from '../../componentes/Escolha';
import { supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarMoeda, formatarNumero, lerNumero, moedaParaCampo, numeroParaCampo } from '../../lib/formatos';
import { diasEntre } from '../../lib/reproducao';
import { r2 } from '../../lib/financiamentos';
import { INDICES, OPCOES_ORDEM, ROTULO_INDICE, atualizarSaldo, indiceAcumulado, indiceFlutuante, jurosDesdePadrao, type Acumulado, type CodigoIndice, type OrdemCm } from '../../lib/indices';
import { cores, tam } from '../../tema';

type Props = {
  /** o financiamento, como vem do banco */
  f: any;
  /** principal em aberto */
  principal: number;
  /** vencimento da última parcela paga e da primeira em aberto */
  ultimaPaga: string | null;
  primeiraAberta: string | null;
  /** quantas parcelas em aberto (para as cotas da carência) */
  abertas: number;
  /** V210: parcelas em aberto (vencimento e valor ainda devido), para a mora */
  parcelas: { id: string; numero: number; vencimento: string; valor: number; principal: number; temPagamento: boolean }[];
  aoFechar: () => void;
  /** depois de guardar o indexador no contrato */
  aoGuardar: () => void;
};

type Resultado = {
  ate: string;
  jurosDesde: string;
  cmDesde: string | null;
  indice: string | null;
  perc: number;
  acumulado: Acumulado | null;
  manual: boolean;
  ordem: OrdemCm;
  cotas: number;
  cm: number;
  juros: number;
  total: number;
  dias: number;
  /** total pela outra forma de cálculo, para comparar */
  totalOutro: number | null;
  /** V210: parcelas vencidas até a data (mora) */
  vencidas: Vencida[];
  cmMoraIndice: string | null;
  cmMoraAviso: string | null;
};
type Vencida = { numero: number; vencimento: string; valor: number; dias: number; cm: number };
type Chave = 'principal' | 'cotas' | 'cm' | 'juros' | 'jurosPagar' | 'cmPagar' | 'multa' | 'jurosMora' | 'cmMora';
const ROTULO_CHAVE: Record<Chave, string> = {
  principal: 'Valor do principal',
  cotas: 'Juros da carência a pagar (cotas)',
  cm: 'Correção monetária devida',
  juros: 'Juros devidos',
  jurosPagar: 'Juros a pagar',
  cmPagar: 'Correção monetária a pagar',
  multa: 'Multa de mora',
  jurosMora: 'Juros de mora',
  cmMora: 'Correção monetária da mora',
};
const multaDe = (v: Vencida[], perc: number) => r2(v.reduce((t, x) => t + x.valor, 0) * (perc / 100));
// juros de mora simples, pro rata dia (mês de 30 dias), sobre cada parcela vencida
const jurosMoraDe = (v: Vencida[], perc: number) => r2(v.reduce((t, x) => t + x.valor * (perc / 100) * (x.dias / 30), 0));

/**
 * Atualização do contrato até uma data: principal em aberto + correção monetária + juros ainda não pagos.
 * É só informação: nada é gravado nas parcelas nem no contas a pagar.
 */
export default function AtualizacaoContrato({ f, principal, ultimaPaga, primeiraAberta, abertas, parcelas, aoFechar, aoGuardar }: Props) {
  const [ate, setAte] = useState(hojeBR());
  const [indice, setIndice] = useState<string[]>([f.indexador_codigo ?? 'nenhum']);
  const [perc, setPerc] = useState(numeroParaCampo(f.indexador_perc ?? 100) || '100');
  const [ordem, setOrdem] = useState<string[]>([f.cm_ordem ?? 'corrigido']);
  const [variacao, setVariacao] = useState('');
  const [manual, setManual] = useState(false);
  // datas de início: o sistema sugere; se a pessoa mexer, vale o que ela pôs
  const [jurosDesde, setJurosDesde] = useState('');
  const [cmDesde, setCmDesde] = useState('');
  const [mexeuJuros, setMexeuJuros] = useState(false);
  const [mexeuCm, setMexeuCm] = useState(false);
  const [calculando, setCalculando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [res, setRes] = useState<Resultado | null>(null);
  const [guardado, setGuardado] = useState<string | null>(null);
  // V210: mora (parcelas vencidas até a data) e valores que a pessoa pode corrigir
  const [multaPerc, setMultaPerc] = useState(numeroParaCampo(f.multa_mora_perc ?? 2) || '2');
  const [jurosMoraPerc, setJurosMoraPerc] = useState(numeroParaCampo(f.juros_mora_perc ?? 1) || '1');
  const [cmMora, setCmMora] = useState<string[]>([f.cm_mora_codigo ?? (f.indexador_codigo ? 'nenhum' : 'ipca')]);
  const [valores, setValores] = useState<Record<Chave, string>>({ principal: '', cotas: '', cm: '', juros: '', jurosPagar: '', cmPagar: '', multa: '', jurosMora: '', cmMora: '' });
  const [calculados, setCalculados] = useState<Record<Chave, string> | null>(null);
  // V211: parcela que recebe os juros e a correção a pagar
  const [parcelaSel, setParcelaSel] = useState<string[]>([]);
  const [gravando, setGravando] = useState(false);
  const [gravado, setGravado] = useState<string | null>(null);

  const cod = indice[0] === 'nenhum' ? null : (indice[0] as CodigoIndice);
  const ateIso = dataValida(ate) ? paraBanco(ate) : null;
  const emAndamento = Number(f.pago_principal) > 0 || Number(f.pago_juros) > 0;
  const cotas = f.juros_carencia === 'fixos' && f.sistema === 'sac' ? r2(Number(f.carencia_cota ?? 0) * abertas) : 0;

  const jurosPadrao = useMemo(
    () =>
      ateIso
        ? jurosDesdePadrao({
            liberacao: f.data_liberacao,
            ate: ateIso,
            ultimaPaga,
            primeiraAberta,
            emAndamento,
            jurosCarencia: f.juros_carencia,
            sistema: f.sistema,
            periodicidade: f.periodicidade,
            periodicidadeDias: Number(f.periodicidade_dias) || 30,
          })
        : null,
    [ateIso, f, ultimaPaga, primeiraAberta, emAndamento],
  );
  useEffect(() => {
    if (!mexeuJuros && jurosPadrao) setJurosDesde(doBanco(jurosPadrao));
  }, [jurosPadrao, mexeuJuros]);
  // correção: CDI e Selic acompanham os juros (do último pagamento); os índices de preço e a TR corrigem o saldo desde a liberação
  const jurosIso = dataValida(jurosDesde) ? paraBanco(jurosDesde) : null;
  useEffect(() => {
    if (mexeuCm || !cod) return;
    setCmDesde(indiceFlutuante(cod) ? (jurosIso ? doBanco(jurosIso) : '') : doBanco(f.data_liberacao));
  }, [cod, jurosIso, mexeuCm, f.data_liberacao]);

  const pedeManual = cod === 'outro' || manual;
  const mudouMora =
    Number(f.multa_mora_perc ?? 2) !== (lerNumero(multaPerc) ?? 0) ||
    Number(f.juros_mora_perc ?? 1) !== (lerNumero(jurosMoraPerc) ?? 0) ||
    (f.cm_mora_codigo ?? (f.indexador_codigo ? 'nenhum' : 'ipca')) !== cmMora[0];
  const mudou = mudouMora || (f.indexador_codigo ?? 'nenhum') !== indice[0] || (cod ? Number(f.indexador_perc ?? 100) !== (lerNumero(perc) ?? 100) || (f.cm_ordem ?? 'corrigido') !== ordem[0] : false);
  const temVencida = !!ateIso && parcelas.some((x) => x.vencimento < ateIso && x.valor > 0.005);

  async function calcular() {
    setErro(null);
    setRes(null);
    if (!ateIso) return setErro('Informe a data até quando atualizar.');
    const jIso = dataValida(jurosDesde) ? paraBanco(jurosDesde)! : null;
    if (!jIso) return setErro('Informe de quando contam os juros.');
    const p = lerNumero(perc) ?? 100;
    if (cod && !(p > 0)) return setErro('Informe o percentual do indexador (100 = o índice cheio).');
    const cIso = cod ? (dataValida(cmDesde) ? paraBanco(cmDesde)! : null) : null;
    if (cod && !cIso) return setErro('Informe de quando conta a correção monetária.');

    let fator = 1;
    let acumulado: Acumulado | null = null;
    if (cod) {
      if (pedeManual) {
        const v = lerNumero(variacao);
        if (v == null) return setErro('Informe a variação do índice no período, em %.');
        fator = 1 + (v / 100) * (p / 100);
      } else {
        setCalculando(true);
        try {
          acumulado = await indiceAcumulado(cod, cIso!, ateIso, p);
          fator = acumulado.fator;
        } catch (e) {
          setCalculando(false);
          setManual(true);
          return setErro(`${traduzirErro(e) || 'Não foi possível buscar o índice.'} Abriu o campo para informar a variação à mão.`);
        }
        setCalculando(false);
      }
    }
    const dados = { principal, cotas, taxaAnual: Number(f.taxa_anual), jurosTipo: f.juros_tipo, baseDias: Number(f.base_dias), jurosDesde: jIso, ate: ateIso, fatorCm: fator };
    const o = ordem[0] as OrdemCm;
    const r = atualizarSaldo({ ...dados, ordem: o });
    const outro = cod && Math.abs(fator - 1) > 1e-9 ? atualizarSaldo({ ...dados, ordem: o === 'corrigido' ? 'separado' : 'corrigido' }).total : null;
    // mora: cada parcela vencida até a data, com multa, juros de mora e correção desde o vencimento
    const cmM = cmMora[0] === 'nenhum' ? null : (cmMora[0] as CodigoIndice);
    let cmMoraAviso: string | null = null;
    const vencidas: Vencida[] = [];
    for (const x of parcelas.filter((y) => y.vencimento < ateIso && y.valor > 0.005).sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1))) {
      let cmx = 0;
      if (cmM && !cmMoraAviso) {
        setCalculando(true);
        try {
          const ac = await indiceAcumulado(cmM, x.vencimento, ateIso, 100);
          cmx = r2(x.valor * (ac.fator - 1));
          if (ac.aviso) cmMoraAviso = ac.aviso;
        } catch (e) {
          cmMoraAviso = `${traduzirErro(e) || 'Não foi possível buscar o índice.'} A correção da mora ficou zerada: informe o valor à mão.`;
        }
      }
      vencidas.push({ numero: x.numero, vencimento: x.vencimento, valor: x.valor, dias: Math.max(0, diasEntre(x.vencimento, ateIso)), cm: cmx });
    }
    setCalculando(false);
    const novos: Record<Chave, string> = {
      principal: moedaParaCampo(principal),
      cotas: cotas > 0 ? moedaParaCampo(cotas) : '',
      cm: cod ? moedaParaCampo(r.cm) : '',
      juros: moedaParaCampo(r.juros),
      jurosPagar: '',
      cmPagar: '',
      multa: vencidas.length ? moedaParaCampo(multaDe(vencidas, lerNumero(multaPerc) ?? 0)) : '',
      jurosMora: vencidas.length ? moedaParaCampo(jurosMoraDe(vencidas, lerNumero(jurosMoraPerc) ?? 0)) : '',
      cmMora: vencidas.length && cmM ? moedaParaCampo(r2(vencidas.reduce((t, v) => t + v.cm, 0))) : '',
    };
    setValores(novos);
    setCalculados(novos);
    setRes({ ate: ateIso, jurosDesde: jIso, cmDesde: cIso, indice: cod, perc: p, acumulado, manual: pedeManual, ordem: o, cotas, cm: r.cm, juros: r.juros, total: r.total, dias: r.dias, totalOutro: outro, vencidas, cmMoraIndice: cmM, cmMoraAviso });
  }

  /** muda o percentual da multa ou dos juros de mora: refaz só aquela linha */
  function mudaMultaPerc(t: string) {
    setMultaPerc(t);
    if (res?.vencidas.length) setValores((v) => ({ ...v, multa: moedaParaCampo(multaDe(res.vencidas, lerNumero(t) ?? 0)) }));
  }
  function mudaJurosMoraPerc(t: string) {
    setJurosMoraPerc(t);
    if (res?.vencidas.length) setValores((v) => ({ ...v, jurosMora: moedaParaCampo(jurosMoraDe(res.vencidas, lerNumero(t) ?? 0)) }));
  }
  const muda = (k: Chave, t: string) => setValores((v) => ({ ...v, [k]: t }));
  const num = (k: Chave) => lerNumero(valores[k]) ?? 0;
  // total devido: o que o sistema calculou (juros e correção devidos)
  const totalNormal = r2(num('principal') + num('cotas') + num('cm') + num('juros'));
  // V211: juros e correção a pagar (informados) vão para a parcela; o principal da parcela baixa a dívida
  const jurosPagar = num('jurosPagar');
  const cmPagar = num('cmPagar');
  const temAPagar = valores.jurosPagar.trim() !== '' || valores.cmPagar.trim() !== '';
  const livres = parcelas.filter((x) => !x.temPagamento).sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
  const parcela = livres.find((x) => x.id === parcelaSel[0]) ?? livres[0] ?? null;
  const aPagar = parcela ? r2(parcela.principal + jurosPagar + cmPagar) : 0;
  const totalMora = r2(num('multa') + num('jurosMora') + num('cmMora'));
  const totalGeral = r2(totalNormal + totalMora);
  const alterados = calculados ? (Object.keys(valores) as Chave[]).filter((k) => k !== 'jurosPagar' && k !== 'cmPagar').filter((k) => (lerNumero(valores[k]) ?? 0) !== (lerNumero(calculados[k]) ?? 0)) : [];

  async function gravarNaParcela() {
    if (!parcela) return;
    setErro(null);
    setGravado(null);
    setGravando(true);
    const { data, error } = await supabase.rpc('ajustar_parcela_financiamento', { p: { id: parcela.id, vencimento: parcela.vencimento, juros: jurosPagar, vm: cmPagar } });
    setGravando(false);
    if (error) return setErro(traduzirErro(error));
    setGravado(`Parcela ${parcela.numero} gravada: a pagar ${formatarMoeda(Number((data as any)?.valor ?? aPagar))}. O título no contas a pagar já está com esse valor.`);
    aoGuardar();
  }

  async function guardar() {
    setErro(null);
    const p = lerNumero(perc) ?? 100;
    const { error } = await supabase
      .from('financiamentos')
      .update({
        indexador_codigo: cod,
        indexador: cod ? (cod === 'outro' ? f.indexador || 'Outro' : ROTULO_INDICE[cod]) : null,
        indexador_perc: cod ? p : 100,
        cm_ordem: ordem[0],
        multa_mora_perc: lerNumero(multaPerc) ?? 0,
        juros_mora_perc: lerNumero(jurosMoraPerc) ?? 0,
        cm_mora_codigo: cmMora[0],
      })
      .eq('id', f.id);
    if (error) return setErro(traduzirErro(error));
    setGuardado('Indexador e mora guardados no contrato: das próximas vezes já vem assim.');
    aoGuardar();
  }

  const limpar = () => {
    setRes(null);
    setCalculados(null);
    setGuardado(null);
  };

  return (
    <View style={estilos.caixa}>
      <Text style={estilos.titulo}>Atualizar o contrato até uma data</Text>
      <Text style={estilos.nota}>Só informação: mostra quanto está a dívida na data. Nada é gravado nas parcelas nem no contas a pagar.</Text>
      <CampoData rotulo="Atualizar até" valor={ate} aoMudar={(v) => { setAte(v); limpar(); }} />
      <Escolha
        rotulo="Correção monetária (indexador)"
        opcoes={[{ valor: 'nenhum', rotulo: 'Sem correção' }, ...INDICES.map((i) => ({ valor: i.valor, rotulo: i.rotulo }))]}
        valor={indice}
        aoMudar={(v) => { setIndice(v); setManual(false); limpar(); }}
      />
      {cod && (
        <>
          <View style={estilos.linha}>
            <View style={{ width: 130 }}>
              <Campo rotulo="% do indexador" value={perc} onChangeText={(t) => { setPerc(t); limpar(); }} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <CampoData rotulo="Correção desde" valor={cmDesde} aoMudar={(v) => { setCmDesde(v); setMexeuCm(true); limpar(); }} />
            </View>
          </View>
          <Text style={estilos.nota}>
            100 = o índice cheio (ex.: 100% do CDI); 120 = 120% do índice.{' '}
            {indiceFlutuante(cod) ? 'CDI e Selic contam do último pagamento, junto com os juros.' : 'A correção do saldo conta desde a liberação; mude a data se o banco já cobrou parte dela.'}
          </Text>
          <Escolha rotulo="Forma de cálculo" opcoes={OPCOES_ORDEM} valor={ordem} aoMudar={(v) => { setOrdem(v); limpar(); }} />
          <Text style={estilos.nota}>
            {ordem[0] === 'corrigido' ? 'Primeiro corrige o saldo; os juros são calculados sobre o saldo já corrigido (o usual nos bancos).' : 'Correção e juros calculados, cada um, sobre o saldo original.'}
          </Text>
          {pedeManual ? (
            <Campo rotulo="Variação do índice no período (%)" value={variacao} onChangeText={(t) => { setVariacao(t); limpar(); }} keyboardType="decimal-pad" ajuda={cod === 'outro' ? 'Este indexador não tem busca automática: informe a variação acumulada do período.' : 'Informe a variação acumulada do período (sem o percentual do indexador, que o sistema aplica).'} />
          ) : (
            <Text style={estilos.nota}>O {ROTULO_INDICE[cod]} é buscado na hora no Banco Central (gratuito).</Text>
          )}
          {manual && cod !== 'outro' && (
            <Text style={estilos.link} onPress={() => { setManual(false); limpar(); }}>
              Tentar de novo a busca automática
            </Text>
          )}
        </>
      )}
      <CampoData rotulo="Juros desde" valor={jurosDesde} aoMudar={(v) => { setJurosDesde(v); setMexeuJuros(true); limpar(); }} />
      <Text style={estilos.nota}>
        {ultimaPaga ? 'Sugerido: o vencimento da última parcela paga.' : 'Sugerido pelo contrato: de quando os juros ainda não foram pagos.'} Pode mudar.
      </Text>
      {temVencida && (
        <View style={estilos.moraCaixa}>
          <Text style={estilos.resTitulo}>Mora: há parcela vencida antes de {ate}</Text>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Multa (%)" value={multaPerc} onChangeText={mudaMultaPerc} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Juros de mora (% ao mês)" value={jurosMoraPerc} onChangeText={mudaJurosMoraPerc} keyboardType="decimal-pad" />
            </View>
          </View>
          <Escolha
            rotulo="Correção monetária da parcela vencida"
            opcoes={[{ valor: 'nenhum', rotulo: 'Sem correção' }, ...INDICES.filter((i) => i.serie).map((i) => ({ valor: i.valor, rotulo: i.rotulo }))]}
            valor={cmMora}
            aoMudar={(v) => { if (v.length) { setCmMora(v); limpar(); } }}
          />
          <Text style={estilos.nota}>
            Usual: multa de 2% e juros de mora de 1% ao mês, sobre a parcela vencida, dos dias de atraso. Confira na cédula (no crédito rural os juros de mora costumam ser só 1% ao ano: informe 0,0833).{' '}
            {cmMora[0] === 'nenhum'
              ? cod
                ? 'Sem correção na mora porque o saldo já é corrigido acima pelo indexador do contrato.'
                : 'Sem correção da parcela vencida.'
              : `A parcela vencida é corrigida pelo ${ROTULO_INDICE[cmMora[0]]} do vencimento até a data${cod ? ' (atenção: o saldo já é corrigido acima pelo indexador; só use se a cédula manda corrigir também a parcela em atraso)' : ' (o IPCA é a correção da lei quando o contrato não diz outra)'}.`}
          </Text>
        </View>
      )}
      {erro && <Text style={estilos.erro}>{erro}</Text>}
      <Botao titulo="Calcular" onPress={calcular} carregando={calculando} />

      {res && (
        <View style={estilos.resultado}>
          <Text style={estilos.resTitulo}>Cálculo até {doBanco(res.ate)}</Text>
          <Text style={estilos.nota}>Juros e correção devidos: o sistema calcula. A pagar: informe o que o {f.tipo === 'emprestimo' ? 'credor' : 'banco'} cobra; vai para a parcela. Principal e mora também podem ser corrigidos à mão.</Text>
          <CampoMoeda rotulo={ROTULO_CHAVE.principal} valor={valores.principal} aoMudar={(t) => muda('principal', t)} ajuda="Principal em aberto no contrato." />
          {(res.cotas > 0 || valores.cotas !== '') && <CampoMoeda rotulo={ROTULO_CHAVE.cotas} valor={valores.cotas} aoMudar={(t) => muda('cotas', t)} />}
          <View style={estilos.parLinha}>
            <View style={estilos.devido}>
              <Text style={estilos.itemRotulo}>{ROTULO_CHAVE.juros}</Text>
              <Text style={estilos.itemValor}>{formatarMoeda(res.juros)}</Text>
              <Text style={estilos.nota}>{res.dias > 0 ? `${formatarNumero(res.dias)} dias, de ${doBanco(res.jurosDesde)} a ${doBanco(res.ate)} · ${formatarNumero(Number(f.taxa_anual), 4)}% a.a.` : 'Sem dias a contar até esta data.'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <CampoMoeda rotulo={ROTULO_CHAVE.jurosPagar} valor={valores.jurosPagar} aoMudar={(t) => { muda('jurosPagar', t); setGravado(null); }} placeholder={f.tipo === 'emprestimo' ? 'o que o credor cobra' : 'o que o banco cobra'} />
            </View>
          </View>
          <View style={estilos.parLinha}>
            <View style={estilos.devido}>
              <Text style={estilos.itemRotulo}>{ROTULO_CHAVE.cm}{res.indice ? ` · ${ROTULO_INDICE[res.indice]}${res.perc !== 100 ? ` ${formatarNumero(res.perc, Number.isInteger(res.perc) ? 0 : 2)}%` : ''}` : ''}</Text>
              <Text style={estilos.itemValor}>{formatarMoeda(res.cm)}</Text>
              <Text style={estilos.nota}>{res.indice ? `${res.manual ? `variação informada, desde ${doBanco(res.cmDesde)}` : res.acumulado?.descricao ?? ''} · ${formatarNumero(r2((principal + res.cotas > 0 ? res.cm / (principal + res.cotas) : 0) * 100), 2)}%` : 'Contrato sem indexador.'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <CampoMoeda rotulo={ROTULO_CHAVE.cmPagar} valor={valores.cmPagar} aoMudar={(t) => { muda('cmPagar', t); setGravado(null); }} placeholder={f.tipo === 'emprestimo' ? 'o que o credor cobra' : 'o que o banco cobra'} />
            </View>
          </View>
          {res.acumulado?.aviso ? <Text style={estilos.erro}>{res.acumulado.aviso}</Text> : null}
          <View style={estilos.subtotal}>
            <Text style={estilos.itemRotulo}>Subtotal devido</Text>
            <Text style={estilos.itemValor}>{formatarMoeda(totalNormal)}</Text>
          </View>

          {res.vencidas.length > 0 && (
            <>
              <Text style={[estilos.resTitulo, { color: cores.erro, marginTop: 6 }]}>Após o vencimento (mora)</Text>
              {res.vencidas.map((v) => (
                <Text key={`${v.numero}-${v.vencimento}`} style={estilos.nota}>
                  Parcela {v.numero} · venceu {doBanco(v.vencimento)} · {formatarMoeda(v.valor)} · {formatarNumero(v.dias)} {v.dias === 1 ? 'dia' : 'dias'} de atraso
                </Text>
              ))}
              <CampoMoeda rotulo={`${ROTULO_CHAVE.multa} · ${multaPerc || '0'}%`} valor={valores.multa} aoMudar={(t) => muda('multa', t)} />
              <CampoMoeda rotulo={`${ROTULO_CHAVE.jurosMora} · ${jurosMoraPerc || '0'}% ao mês`} valor={valores.jurosMora} aoMudar={(t) => muda('jurosMora', t)} ajuda="Simples, proporcional aos dias de atraso de cada parcela." />
              <CampoMoeda
                rotulo={`${ROTULO_CHAVE.cmMora}${res.cmMoraIndice ? ` · ${ROTULO_INDICE[res.cmMoraIndice]}` : ''}`}
                valor={valores.cmMora}
                aoMudar={(t) => muda('cmMora', t)}
                ajuda={res.cmMoraIndice ? 'Do vencimento de cada parcela até a data.' : 'Sem correção escolhida para a mora. Se o banco cobrou, informe aqui.'}
              />
              {res.cmMoraAviso ? <Text style={estilos.erro}>{res.cmMoraAviso}</Text> : null}
              <View style={estilos.subtotal}>
                <Text style={estilos.itemRotulo}>Subtotal da mora</Text>
                <Text style={estilos.itemValor}>{formatarMoeda(totalMora)}</Text>
              </View>
            </>
          )}

          <View style={estilos.totalLinha}>
            <Text style={estilos.totalRotulo}>TOTAL DEVIDO</Text>
            <Text style={estilos.totalValor}>{formatarMoeda(totalGeral)}</Text>
          </View>
          {temAPagar && (
            <View style={estilos.aPagarCaixa}>
              <Text style={estilos.resTitulo}>Parcela A PAGAR</Text>
              {livres.length === 0 ? (
                <Text style={estilos.erro}>Não há parcela em aberto sem pagamento para receber estes juros (estorne o pagamento parcial em Contas a pagar).</Text>
              ) : (
                <>
                  {livres.length > 1 && (
                    <Escolha
                      rotulo="Em qual parcela"
                      opcoes={livres.slice(0, 12).map((x) => ({ valor: x.id, rotulo: `${x.numero} · ${doBanco(x.vencimento)}` }))}
                      valor={[parcela!.id]}
                      aoMudar={(v) => { if (v.length) { setParcelaSel(v); setGravado(null); } }}
                    />
                  )}
                  <View style={estilos.item}>
                    <Text style={[estilos.itemRotulo, { flex: 1 }]}>Principal da parcela {parcela!.numero} (baixa a dívida)</Text>
                    <Text style={estilos.itemValor}>{formatarMoeda(parcela!.principal)}</Text>
                  </View>
                  <View style={estilos.item}>
                    <Text style={[estilos.itemRotulo, { flex: 1 }]}>+ Juros a pagar (despesa)</Text>
                    <Text style={estilos.itemValor}>{formatarMoeda(jurosPagar)}</Text>
                  </View>
                  <View style={estilos.item}>
                    <Text style={[estilos.itemRotulo, { flex: 1 }]}>+ Correção monetária a pagar (despesa)</Text>
                    <Text style={estilos.itemValor}>{formatarMoeda(cmPagar)}</Text>
                  </View>
                  <View style={estilos.totalLinha}>
                    <Text style={estilos.totalRotulo}>A PAGAR</Text>
                    <Text style={estilos.totalValor}>{formatarMoeda(aPagar)}</Text>
                  </View>
                  <Text style={estilos.nota}>
                    Grava na parcela {parcela!.numero} (vence {doBanco(parcela!.vencimento)}) e o título no contas a pagar passa a {formatarMoeda(aPagar)}. No pagamento, os juros e a correção vão para a despesa e o principal baixa a dívida.
                    {totalMora > 0 ? ' A multa e os juros de mora entram na baixa, nos campos Multa e Juros.' : ''}
                  </Text>
                  {gravado ? <Text style={estilos.ok}>{gravado}</Text> : <Botao titulo={`Gravar na parcela ${parcela!.numero}: a pagar ${formatarMoeda(aPagar)}`} onPress={gravarNaParcela} carregando={gravando} />}
                </>
              )}
            </View>
          )}
          {alterados.length > 0 && (
            <Text style={estilos.nota}>
              Alterado à mão: {alterados.map((k) => ROTULO_CHAVE[k].toLowerCase()).join(', ')}.{' '}
              <Text style={estilos.link} onPress={() => calculados && setValores({ ...calculados, jurosPagar: valores.jurosPagar, cmPagar: valores.cmPagar })}>
                Voltar aos valores calculados
              </Text>
            </Text>
          )}
          {res.totalOutro != null && (
            <Text style={estilos.nota}>
              Pela outra forma ({res.ordem === 'corrigido' ? 'correção e juros separados' : 'juros sobre o saldo corrigido'}) o total sem mora seria {formatarMoeda(res.totalOutro)}: diferença de {formatarMoeda(Math.abs(r2(res.total - res.totalOutro)))}.
            </Text>
          )}
          <Text style={estilos.nota}>Só informação: nada é gravado nas parcelas. Para quitar, vale o valor que o {f.tipo === 'emprestimo' ? 'credor' : 'banco'} informar.</Text>
        </View>
      )}
      {guardado && <Text style={estilos.ok}>{guardado}</Text>}
      {mudou && !guardado && (
        <Text style={estilos.link} onPress={guardar}>
          Guardar o indexador, a forma de cálculo e a mora no contrato
        </Text>
      )}
      <Botao titulo="Fechar" tipo="texto" onPress={aoFechar} />
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 12, gap: 10 },
  titulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  linha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  erro: { fontSize: tam.pequeno + 1, color: cores.erro, lineHeight: 20 },
  ok: { fontSize: tam.pequeno + 1, color: cores.cafe, fontWeight: '700' },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600' },
  resultado: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 12, gap: 8 },
  resTitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura },
  item: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: cores.borda },
  itemRotulo: { fontSize: tam.pequeno + 1, color: cores.texto, fontWeight: '600' },
  itemValor: { fontSize: tam.texto, color: cores.texto, fontWeight: '700' },
  subtotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, borderTopWidth: 1, borderTopColor: cores.borda },
  parLinha: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  devido: { flex: 1, gap: 2, paddingTop: 2 },
  aPagarCaixa: { backgroundColor: cores.infoFundo, borderRadius: tam.raio, padding: 10, gap: 8, marginTop: 6 },
  moraCaixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 8 },
  totalLinha: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  totalRotulo: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  totalValor: { fontSize: tam.subtitulo + 2, fontWeight: '800', color: cores.cafe },
});
