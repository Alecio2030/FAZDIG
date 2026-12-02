import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Alert } from '../lib/alerta';
import Aviso from './Aviso';
import Botao from './Botao';
import Campo from './Campo';
import Escolha from './Escolha';
import { consulta, supabase, traduzirErro } from '../lib/supabase';
import { CSOSN, CST_ICMS } from '../lib/nfe';
import { lerNumero, numeroParaCampo, somenteDigitos } from '../lib/formatos';
import { cores, tam } from '../tema';

type Operacao = {
  id: string;
  operacao: string;
  grupo: string;
  destino: 'interna' | 'interestadual';
  uf_destino: string | null;
  cliente: string;
  natureza: string;
  cfop: string;
  cst_icms: string;
  aliquota_icms: number;
  reducao_bc: number;
  cst_pis: string;
  cst_cofins: string;
  perc_tributos: number;
  observacao: string | null;
  ativo: boolean;
};

export const OPERACOES = [
  { valor: 'venda_producao', rotulo: 'Venda da produção' },
  { valor: 'venda_mercadoria', rotulo: 'Venda de insumo/mercadoria' },
  { valor: 'remessa_apascentamento', rotulo: 'Remessa para apascentamento' },
  { valor: 'retorno_apascentamento', rotulo: 'Retorno de apascentamento' },
  { valor: 'transferencia', rotulo: 'Transferência entre fazendas' },
  { valor: 'remessa_leilao', rotulo: 'Remessa para leilão/exposição' },
  { valor: 'devolucao', rotulo: 'Devolução' },
];
const GRUPOS = [
  { valor: 'bovinos', rotulo: 'Bovinos' },
  { valor: 'bubalinos', rotulo: 'Bubalinos' },
  { valor: 'cafe', rotulo: 'Café' },
  { valor: 'insumos', rotulo: 'Insumos' },
  { valor: 'outros', rotulo: 'Outros' },
  { valor: 'todos', rotulo: 'Todos' },
];
const DESTINOS = [
  { valor: 'interna', rotulo: 'Dentro do estado' },
  { valor: 'interestadual', rotulo: 'Outro estado' },
];
const CLIENTES = [
  { valor: 'contribuinte', rotulo: 'Contribuinte (CNPJ com IE)' },
  { valor: 'produtor', rotulo: 'Produtor rural (CPF com IE)' },
  { valor: 'nao_contribuinte', rotulo: 'Não contribuinte (sem IE)' },
  { valor: 'todos', rotulo: 'Qualquer cliente' },
];
const rotulo = (lista: { valor: string; rotulo: string }[], v: string) => lista.find((x) => x.valor === v)?.rotulo ?? v;

const VAZIO: Record<string, string> = {
  operacao: 'venda_producao', grupo: 'bovinos', destino: 'interna', uf_destino: '', cliente: 'todos', natureza: 'Venda de produção do estabelecimento',
  cfop: '', cst_icms: '51', aliquota_icms: '', reducao_bc: '', cst_pis: '08', cst_cofins: '08', perc_tributos: '', observacao: '',
};

/**
 * V225: Operações fiscais — a regra que a NF-e usa, escolhida sozinha pela operação, produto, destino (ou uma UF)
 * e condição do cliente. A mais específica vence. A observação vai nas informações complementares e aceita
 * {VALOR_TRIBUTOS} e {PERC_TRIBUTOS} (valor aproximado dos tributos, calculado sobre os produtos da nota).
 */
export default function OperacoesFiscais({ simples }: { simples: boolean }) {
  const [lista, setLista] = useState<Operacao[] | null>(null);
  const [aberta, setAberta] = useState<string | null>(null); // id ou 'nova'
  const [f, setF] = useState<Record<string, string>>(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setLista(await consulta<Operacao[]>(supabase.from('nfe_operacoes').select('*').order('operacao').order('grupo').order('destino').order('cliente')));
    } catch (e: any) {
      setErro(/nfe_operacoes/i.test(String(e?.message ?? '')) ? 'Falta atualizar o banco: rode o arquivo "V225-banco.sql" no Supabase.' : traduzirErro(e));
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  function abrir(r: Operacao | null) {
    setErro(null);
    setAviso(null);
    const k = r?.id ?? 'nova';
    if (aberta === k) return setAberta(null);
    setAberta(k);
    setF(
      r
        ? {
            operacao: r.operacao, grupo: r.grupo, destino: r.destino, uf_destino: r.uf_destino ?? '', cliente: r.cliente, natureza: r.natureza, cfop: r.cfop, cst_icms: r.cst_icms,
            aliquota_icms: numeroParaCampo(r.aliquota_icms), reducao_bc: numeroParaCampo(r.reducao_bc), cst_pis: r.cst_pis, cst_cofins: r.cst_cofins,
            perc_tributos: numeroParaCampo(r.perc_tributos), observacao: r.observacao ?? '',
          }
        : { ...VAZIO, cst_icms: simples ? '102' : '51' },
    );
  }

  async function gravar(id: string | null) {
    setErro(null);
    const cfop = somenteDigitos(f.cfop);
    const uf = f.uf_destino.trim().toUpperCase();
    if (!/^[1-7]\d{3}$/.test(cfop)) return setErro('CFOP: 4 números.');
    if (f.destino === 'interna' && cfop[0] !== '5') return setErro('Dentro do estado o CFOP começa com 5.');
    if (f.destino === 'interestadual' && cfop[0] !== '6') return setErro('Para outro estado o CFOP começa com 6.');
    if (uf && (f.destino !== 'interestadual' || !/^[A-Z]{2}$/.test(uf))) return setErro('UF específica só para "Outro estado", com 2 letras (ex.: MG).');
    if (!f.natureza.trim()) return setErro('Informe a natureza da operação.');
    const dados = {
      operacao: f.operacao, grupo: f.grupo, destino: f.destino, uf_destino: uf || null, cliente: f.cliente, natureza: f.natureza.trim(), cfop, cst_icms: f.cst_icms,
      aliquota_icms: ['00', '20'].includes(f.cst_icms) ? lerNumero(f.aliquota_icms) ?? 0 : 0,
      reducao_bc: f.cst_icms === '20' ? lerNumero(f.reducao_bc) ?? 0 : 0,
      cst_pis: somenteDigitos(f.cst_pis) || '08', cst_cofins: somenteDigitos(f.cst_cofins) || '08',
      perc_tributos: lerNumero(f.perc_tributos) ?? 0, observacao: f.observacao.trim() || null, updated_at: new Date().toISOString(),
    };
    setGravando(true);
    const { data, error } = id ? await supabase.from('nfe_operacoes').update(dados).eq('id', id).select('id') : await supabase.from('nfe_operacoes').insert(dados).select('id');
    setGravando(false);
    if (error) return setErro(/duplicate|nfe_operacoes_chave/i.test(error.message) ? 'Já existe uma regra para esta mesma combinação. Abra a que existe e altere.' : traduzirErro(error));
    if (!data?.length) return setErro('Não gravou: só o Produtor ou o Administrador alteram as operações fiscais.');
    setAberta(null);
    setAviso('Operação fiscal gravada.');
    carregar();
  }

  function excluir(r: Operacao) {
    Alert.alert('Excluir regra', `Excluir a regra "${rotulo(OPERACOES, r.operacao)} · ${rotulo(GRUPOS, r.grupo)} · CFOP ${r.cfop}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('nfe_operacoes').delete().eq('id', r.id);
          if (error) return setErro(traduzirErro(error));
          setAberta(null);
          setAviso('Regra excluída.');
          carregar();
        },
      },
    ]);
  }

  const formulario = (id: string | null, r: Operacao | null) => (
    <View style={{ gap: 8, marginTop: 8 }}>
      <Escolha rotulo="Operação" opcoes={OPERACOES} valor={[f.operacao]} aoMudar={(v) => setF({ ...f, operacao: v[0] ?? f.operacao })} />
      <Escolha rotulo="Produto" opcoes={GRUPOS} valor={[f.grupo]} aoMudar={(v) => setF({ ...f, grupo: v[0] ?? f.grupo })} />
      <Escolha rotulo="Destino" opcoes={DESTINOS} valor={[f.destino]} aoMudar={(v) => setF({ ...f, destino: v[0] ?? f.destino, uf_destino: v[0] === 'interna' ? '' : f.uf_destino })} />
      {f.destino === 'interestadual' && (
        <Campo rotulo="Só para a UF (opcional)" value={f.uf_destino} onChangeText={(t) => setF({ ...f, uf_destino: t.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() })} autoCapitalize="characters" ajuda="Deixe vazio para valer em qualquer outro estado." />
      )}
      <Escolha rotulo="Condição do cliente" opcoes={CLIENTES} valor={[f.cliente]} aoMudar={(v) => setF({ ...f, cliente: v[0] ?? f.cliente })} />
      <Campo rotulo="Natureza da operação" value={f.natureza} onChangeText={(t) => setF({ ...f, natureza: t })} />
      <Campo rotulo="CFOP" value={f.cfop} onChangeText={(t) => setF({ ...f, cfop: somenteDigitos(t).slice(0, 4) })} keyboardType="number-pad" />
      <Escolha rotulo={simples ? 'CSOSN' : 'CST do ICMS'} opcoes={simples ? CSOSN : CST_ICMS} valor={[f.cst_icms]} aoMudar={(v) => setF({ ...f, cst_icms: v[0] ?? f.cst_icms })} />
      {['00', '20'].includes(f.cst_icms) && (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Campo rotulo="Alíquota (%)" value={f.aliquota_icms} onChangeText={(t) => setF({ ...f, aliquota_icms: t })} keyboardType="decimal-pad" />
          </View>
          {f.cst_icms === '20' && (
            <View style={{ flex: 1 }}>
              <Campo rotulo="Redução da base (%)" value={f.reducao_bc} onChangeText={(t) => setF({ ...f, reducao_bc: t })} keyboardType="decimal-pad" />
            </View>
          )}
        </View>
      )}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="CST do PIS" value={f.cst_pis} onChangeText={(t) => setF({ ...f, cst_pis: somenteDigitos(t).slice(0, 2) })} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="CST da COFINS" value={f.cst_cofins} onChangeText={(t) => setF({ ...f, cst_cofins: somenteDigitos(t).slice(0, 2) })} keyboardType="number-pad" />
        </View>
      </View>
      <Campo rotulo="Tributos aproximados (% IBPT)" value={f.perc_tributos} onChangeText={(t) => setF({ ...f, perc_tributos: t })} keyboardType="decimal-pad" ajuda="O sistema calcula o valor sobre os produtos da nota." />
      <Campo
        rotulo="Observação (informações complementares)"
        value={f.observacao}
        onChangeText={(t) => setF({ ...f, observacao: t })}
        multiline
        ajuda="Use {VALOR_TRIBUTOS} e {PERC_TRIBUTOS} para o sistema pôr os valores. A GTA, a venda e o Funrural entram sozinhos."
      />
      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo="Gravar" onPress={() => gravar(id)} carregando={gravando} />
      {r && <Botao titulo="Excluir esta regra" tipo="secundario" onPress={() => excluir(r)} />}
    </View>
  );

  if (!lista) return erro ? <Aviso tipo="erro" texto={erro} /> : null;
  return (
    <View style={{ gap: 8 }}>
      <Text style={estilos.nota}>
        Na hora da nota o sistema escolhe sozinho a regra pela operação, produto, destino e condição do cliente (a mais específica vence). Confira com a contabilidade. Toque para alterar.
      </Text>
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}
      {lista.map((r) => (
        <View key={r.id} style={estilos.caixa}>
          <Pressable onPress={() => abrir(r)} accessibilityRole="button">
            <Text style={estilos.titulo}>
              {rotulo(OPERACOES, r.operacao)} · {rotulo(GRUPOS, r.grupo)}
            </Text>
            <Text style={estilos.nota}>
              {r.destino === 'interna' ? 'Dentro do estado' : r.uf_destino ? `Para ${r.uf_destino}` : 'Outro estado'} · {rotulo(CLIENTES, r.cliente)}
            </Text>
            <Text style={estilos.nota}>
              CFOP {r.cfop} · CST {r.cst_icms}
              {Number(r.aliquota_icms) ? ` · ${numeroParaCampo(r.aliquota_icms)}%` : ''}
              {Number(r.perc_tributos) ? ` · tributos ${numeroParaCampo(r.perc_tributos)}%` : ''}
            </Text>
          </Pressable>
          {aberta === r.id && formulario(r.id, r)}
        </View>
      ))}
      <View style={estilos.caixa}>
        <Pressable onPress={() => abrir(null)} accessibilityRole="button">
          <Text style={[estilos.titulo, { color: cores.primaria }]}>+ Nova operação fiscal</Text>
        </Pressable>
        {aberta === 'nova' && formulario(null, null)}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  caixa: { borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao, padding: 12 },
  titulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  linha: { flexDirection: 'row', gap: 10 },
});
