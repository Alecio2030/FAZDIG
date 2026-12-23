import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoCep from '../../componentes/CampoCep';
import CampoMoeda from '../../componentes/CampoMoeda';
import CampoPessoaBusca from '../../componentes/CampoPessoaBusca';
import Escolha from '../../componentes/Escolha';
import Secao from '../../componentes/Secao';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase } from '../../lib/supabase';
import { palpiteNcm } from '../../lib/ncm';
import { CSOSN, CST_ICMS, FRETE, chamarNfe } from '../../lib/nfe';
import { formatarMoeda, lerNumero, mascaraCep, mascaraCpfCnpj, moedaParaCampo, numeroParaCampo, somenteDigitos } from '../../lib/formatos';
import type { NavPilha, PilhaParams } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

/** V237: operações da NF-e sem venda (as regras ficam em Mais › Nota fiscal (NF-e) › Operações fiscais). */
const OPERACOES = [
  { valor: 'transferencia', rotulo: 'Transferência entre fazendas' },
  { valor: 'remessa_apascentamento', rotulo: 'Remessa para apascentamento' },
  { valor: 'retorno_apascentamento', rotulo: 'Retorno (devolução) de apascentamento' },
  { valor: 'remessa_leilao', rotulo: 'Remessa para leilão/exposição' },
  { valor: 'devolucao', rotulo: 'Devolução de compra' },
  { valor: 'outras_saidas', rotulo: 'Outras saídas' },
];
const GRUPOS = [
  { valor: 'bovinos', rotulo: 'Bovinos' },
  { valor: 'bubalinos', rotulo: 'Bubalinos' },
  { valor: 'cafe', rotulo: 'Café' },
  { valor: 'insumos', rotulo: 'Insumos' },
  { valor: 'outros', rotulo: 'Outros' },
];
/** Faixas de idade do Estoque de gado (as mesmas da GTA). */
const FAIXAS: Record<'M' | 'F', { valor: string; rotulo: string }[]> = {
  M: [
    { valor: '0', rotulo: '0 a 12' },
    { valor: '13', rotulo: '13 a 24' },
    { valor: '25', rotulo: '25 a 36' },
    { valor: '37', rotulo: '+36' },
  ],
  F: [
    { valor: '0', rotulo: '0 a 2' },
    { valor: '3', rotulo: '3 a 8' },
    { valor: '9', rotulo: '9 a 12' },
    { valor: '13', rotulo: '13 a 24' },
    { valor: '25', rotulo: '25 a 36' },
    { valor: '37', rotulo: '+36' },
  ],
};
const rotuloFaixa = (sexo: 'M' | 'F', de: string) => {
  const r = FAIXAS[sexo].find((x) => x.valor === de)?.rotulo ?? '';
  return r === '+36' ? 'acima de 36 meses' : `${r} meses`;
};

type Regra = {
  natureza: string; ncm: string; cfop: string; cst_icms: string; aliquota_icms: number; reducao_bc: number;
  cst_pis: string; cst_cofins: string; perc_tributos: number; observacao: string;
};
type ItemTela = {
  codigo: string; descricao: string; ncm: string; cfop: string; unidade: string; quantidade: string; valor: string;
  cst_icms: string; aliquota: string; reducao: string; cst_pis: string; cst_cofins: string; info: string;
  sexo: '' | 'M' | 'F'; faixa: string; buscando: boolean;
};
type Produto = { descricao: string; codigo: string; ncm: string; unidade: string; grupo: string };
const DEST_VAZIO = { doc: '', nome: '', ie: '', email: '', telefone: '', logradouro: '', numero: '', complemento: '', bairro: '', cep: '', municipio: '', uf: '' };

/**
 * V237: NF-e sem venda — transferência entre fazendas, remessa e retorno de apascentamento, remessa para leilão,
 * devolução de compra e outras saídas. A tributação (natureza, CFOP, CST) vem das Operações fiscais e pode ser
 * conferida e mudada item por item antes de enviar.
 */
export default function NotaFiscalAvulsa() {
  const navegacao = useNavigation<NavPilha>();
  const { params } = useRoute<RouteProp<PilhaParams, 'NotaFiscalAvulsa'>>();
  const { fazendaAtiva, fazendas } = useSessao();
  const fid = fazendaAtiva?.id;
  const [carregando, setCarregando] = useState(!!params?.notaId || !!params?.transferenciaId);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimoErro, setUltimoErro] = useState<string | null>(null);
  const [ambiente, setAmbiente] = useState<number>(2);
  const [crt, setCrt] = useState<number>(3);
  const [enviando, setEnviando] = useState(false);
  const [notaId, setNotaId] = useState<string | null>(params?.notaId ?? null);
  // nota rejeitada reaberta: o texto complementar já está completo e a 1ª leitura da regra não mexe no que foi conferido
  const [infoPronta, setInfoPronta] = useState(false);
  const manterConferido = useRef(false);
  const rascunho = useRef(`${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`);

  const [operacao, setOperacao] = useState(params?.transferenciaId ? 'transferencia' : 'remessa_apascentamento');
  // V297: NF-e de uma transferência lançada: autorizada, o nº entra sozinho nela (gatilho nfe_na_transferencia)
  const [transfId, setTransfId] = useState<string | null>(params?.transferenciaId ?? null);
  const [numTransf, setNumTransf] = useState<number | null>(null);
  const [bem, setBem] = useState(false);
  const [grupo, setGrupo] = useState('bovinos');
  const [natureza, setNatureza] = useState('');
  const [destFazenda, setDestFazenda] = useState<string | null>(null);
  const [pessoaId, setPessoaId] = useState<string | null>(null);
  const [fatLista, setFatLista] = useState<any[]>([]);
  const [fatId, setFatId] = useState<string>('cadastro');
  const [pessoa, setPessoa] = useState<any>(null);
  const [dest, setDest] = useState(DEST_VAZIO);
  const [refs, setRefs] = useState('');
  const [regra, setRegra] = useState<Regra | null>(null);
  const [regraErro, setRegraErro] = useState<string | null>(null);
  const [buscandoRegra, setBuscandoRegra] = useState(false);
  const [itens, setItens] = useState<ItemTela[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [gta, setGta] = useState({ numero: '', serie: '', uf: '' });
  const [frete, setFrete] = useState('9');
  const [transp, setTransp] = useState({ nome: '', doc: '', uf: '', placa: '', uf_placa: '' });
  const [vol, setVol] = useState({ quantidade: '', especie: '', peso_bruto: '', peso_liquido: '' });
  const [info, setInfo] = useState('');
  const [sanitaria, setSanitaria] = useState('');

  const gado = grupo === 'bovinos' || grupo === 'bubalinos';
  const outrasFazendas = useMemo(() => fazendas.filter((f) => f.tipo === 'fazenda' && f.id !== fid), [fazendas, fid]);

  // produtos cadastrados (produção e insumos) para sugerir descrição, código, NCM e unidade
  useEffect(() => {
    (async () => {
      try {
        const [pp, ins] = await Promise.all([
          consulta<any[]>(supabase.from('produtos_producao').select('descricao, grupo, ncm, unidade').eq('ativo', true).order('descricao')),
          consulta<any[]>(supabase.from('insumos').select('nome, codigo, ncm, unidade').eq('ativo', true).order('nome')),
        ]);
        setProdutos([
          ...pp.map((p) => ({ descricao: p.descricao, codigo: '', ncm: p.ncm ?? '', unidade: p.unidade ?? 'UN', grupo: p.grupo })),
          ...ins.map((p) => ({ descricao: p.nome, codigo: p.codigo ? String(p.codigo) : '', ncm: p.ncm ?? '', unidade: p.unidade ?? 'UN', grupo: 'insumos' })),
        ]);
      } catch {
        /* sem sugestões: digita tudo */
      }
    })();
  }, []);

  // corrigir uma nota rejeitada: volta com o que foi conferido
  useEffect(() => {
    if (!params?.notaId) return;
    (async () => {
      const r = await chamarNfe<any>({ acao: 'previa_avulsa', nota_id: params.notaId });
      setCarregando(false);
      if ('erro' in r && r.erro) return setErro(r.erro);
      const res = r as any;
      if (res.situacao === 'autorizada') return navegacao.replace('NotaFiscalDetalhe', { id: res.nota_id });
      setAmbiente(res.ambiente);
      setCrt(res.crt === 1 ? 1 : 3);
      setUltimoErro(res.ultimo_erro);
      const c = res.conferencia;
      if (!c) return;
      if (c.rascunho) rascunho.current = c.rascunho;
      manterConferido.current = true;
      setInfoPronta(true);
      setTransfId(c.transferencia_id ?? null);
      setOperacao(c.operacao);
      setGrupo(c.grupo);
      setNatureza(c.natureza ?? '');
      setDest({ ...DEST_VAZIO, ...c.dest, doc: mascaraCpfCnpj(c.dest?.doc ?? ''), cep: mascaraCep(c.dest?.cep ?? '') });
      setRefs((c.referencias ?? []).join('\n'));
      setItens(
        (c.itens ?? []).map((it: any) => ({
          codigo: it.codigo ?? '', descricao: it.descricao ?? '', ncm: it.ncm ?? '', cfop: it.cfop ?? '', unidade: it.unidade ?? 'UN',
          quantidade: numeroParaCampo(it.quantidade), valor: moedaParaCampo(it.valor_total), cst_icms: it.cst_icms ?? '',
          aliquota: numeroParaCampo(it.aliquota_icms), reducao: numeroParaCampo(it.reducao_bc), cst_pis: it.cst_pis ?? '08', cst_cofins: it.cst_cofins ?? '08',
          info: it.info ?? '', sexo: '', faixa: '', buscando: false,
        })),
      );
      if (c.gta) setGta({ numero: c.gta.numero ?? '', serie: c.gta.serie ?? '', uf: c.gta.uf ?? '' });
      setFrete(c.transporte?.modalidade ?? '9');
      const tp = c.transporte?.transportadora ?? {};
      setTransp({ nome: tp.nome ?? '', doc: tp.doc ? mascaraCpfCnpj(tp.doc) : '', uf: tp.uf ?? '', placa: c.transporte?.placa ?? '', uf_placa: c.transporte?.uf_placa ?? '' });
      const v = c.transporte?.volumes ?? {};
      setVol({ quantidade: numeroParaCampo(v.quantidade), especie: v.especie ?? '', peso_bruto: numeroParaCampo(v.peso_bruto), peso_liquido: numeroParaCampo(v.peso_liquido) });
      setInfo(c.info_complementar ?? '');
    })();
  }, [params?.notaId, navegacao]);

  // V297: já vem com o que foi transferido, pelo custo do estoque ou pelo valor contábil do bem
  useEffect(() => {
    if (!params?.transferenciaId) return;
    (async () => {
      try {
        const x = await consulta<any>(
          supabase
            .from('transferencias')
            .select('*, itens:transferencia_itens ( quantidade, valor, insumo:insumos ( nome, codigo, ncm, unidade ) ), gado:transferencia_gado ( ordem, quantidade, sexo, faixa_de, brincos, raca:racas ( nome ) ), bem:imobilizados ( nome, codigo_patrimonial )')
            .eq('id', params.transferenciaId!)
            .single(),
        );
        const um = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
        setNumTransf(x.numero);
        setDestFazenda(x.para_fazenda_id);
        rascunho.current = `transf-${x.id}`;
        const vazio = { ncm: '', cfop: '', cst_icms: '41', aliquota: '', reducao: '', cst_pis: '49', cst_cofins: '49', info: '', sexo: '' as const, faixa: '', buscando: false };
        if (x.tipo === 'gado') {
          setGrupo('bovinos');
          const l = [...(x.gado as any[])].sort((a, b) => a.ordem - b.ordem);
          const cab = l.reduce((s, g) => s + g.quantidade, 0);
          let resto = Math.round(Number(x.valor ?? 0) * 100);
          setItens(
            l.map((g, i) => {
              const sexo = String(g.sexo).trim() as 'M' | 'F';
              const v = i === l.length - 1 ? resto : Math.round((Number(x.valor ?? 0) * 100 * g.quantidade) / cab);
              resto -= v;
              return {
                ...vazio, codigo: `BOV-${sexo}${g.faixa_de}`, unidade: 'CAB', quantidade: String(g.quantidade), valor: v > 0 ? moedaParaCampo(v / 100) : '', sexo, faixa: String(g.faixa_de),
                descricao: `Bovinos ${sexo === 'M' ? 'machos' : 'fêmeas'} de ${rotuloFaixa(sexo, String(g.faixa_de))}, ${um(g.raca)?.nome ?? ''}`.slice(0, 120),
                info: g.brincos ? `Identificação: ${g.brincos}`.slice(0, 480) : '',
              };
            }),
          );
          const gs = ((x.gtas as any[]) ?? []).filter((g) => g.numero);
          if (gs.length === 1) setGta({ numero: gs[0].numero, serie: gs[0].serie ?? '', uf: gs[0].uf ?? '' });
          else if (gs.length) setGta({ numero: gs.map((g, i) => `${i ? 'nº ' : ''}${g.numero}${g.serie ? ` série ${g.serie}` : ''}${g.uf ? `/${g.uf}` : ''}`).join('; '), serie: '', uf: '' });
        } else if (x.tipo === 'estoque') {
          setGrupo('insumos');
          setItens(
            (x.itens as any[]).map((i) => {
              const p = um(i.insumo) ?? {};
              return { ...vazio, codigo: p.codigo ? String(p.codigo) : '', descricao: p.nome ?? '', ncm: somenteDigitos(p.ncm ?? '') || palpiteNcm(p.nome ?? ''), unidade: String(p.unidade ?? 'UN').toUpperCase().slice(0, 6), quantidade: numeroParaCampo(i.quantidade), valor: Number(i.valor) > 0 ? moedaParaCampo(i.valor) : '' };
            }),
          );
        } else {
          const b = um(x.bem) ?? {};
          setGrupo('outros');
          setBem(true);
          setItens([{ ...vazio, codigo: b.codigo_patrimonial ?? '', descricao: String(b.nome ?? '').slice(0, 120), ncm: palpiteNcm(b.nome ?? ''), unidade: 'UN', quantidade: '1', valor: Number(x.valor) > 0 ? moedaParaCampo(x.valor) : '' }]);
        }
      } catch (e: any) {
        setErro(String(e?.message ?? e));
      }
      setCarregando(false);
    })();
  }, [params?.transferenciaId]);

  // transferência: o destinatário é outra fazenda do Grupo (dados fiscais do cadastro dela)
  useEffect(() => {
    if (operacao !== 'transferencia' || !destFazenda) return;
    (async () => {
      const { data: f } = await supabase
        .from('fazendas')
        .select('nome, razao_social, cpf_cnpj, inscricao_estadual, logradouro, numero, complemento, bairro, cep, municipio, uf')
        .eq('id', destFazenda)
        .maybeSingle();
      if (!f) return;
      setDest({
        ...DEST_VAZIO,
        doc: mascaraCpfCnpj(f.cpf_cnpj ?? ''), nome: f.razao_social || f.nome, ie: f.inscricao_estadual ?? '',
        logradouro: f.logradouro || f.nome, numero: f.numero ?? '', complemento: f.complemento ?? '', bairro: f.bairro || 'Zona Rural',
        cep: mascaraCep(f.cep ?? ''), municipio: f.municipio ?? '', uf: (f.uf ?? '').toUpperCase(),
      });
      setSanitaria('');
    })();
  }, [operacao, destFazenda]);

  // as outras operações: o destinatário vem do cadastro de Pessoas (e da fazenda dele, se tiver mais de uma)
  useEffect(() => {
    if (operacao === 'transferencia' || !pessoaId) return;
    (async () => {
      const [{ data: p }, { data: fl }] = await Promise.all([
        supabase.from('pessoas').select('nome, tipo_pessoa, cpf_cnpj, rg_ie, email, telefone, celular, logradouro, numero, complemento, bairro, cep, municipio, uf').eq('id', pessoaId).maybeSingle(),
        supabase.from('pessoas_faturamento').select('*').eq('pessoa_id', pessoaId).order('created_at'),
      ]);
      setPessoa(p);
      setFatLista(fl ?? []);
      setFatId(fl?.length ? fl[0].id : 'cadastro');
    })();
  }, [operacao, pessoaId]);
  useEffect(() => {
    if (operacao === 'transferencia' || !pessoa) return;
    const fat = fatLista.find((x) => x.id === fatId) ?? null;
    const end = fat ?? pessoa;
    setDest({
      ...DEST_VAZIO,
      doc: mascaraCpfCnpj(pessoa.cpf_cnpj ?? ''), nome: pessoa.nome ?? '',
      ie: fat?.inscricao_estadual || (pessoa.tipo_pessoa === 'J' ? pessoa.rg_ie ?? '' : ''),
      email: pessoa.email ?? '', telefone: pessoa.celular || pessoa.telefone || '',
      logradouro: end.logradouro ?? '', numero: end.numero ?? '', complemento: end.complemento ?? '', bairro: end.bairro ?? '',
      cep: mascaraCep(end.cep ?? ''), municipio: end.municipio ?? '', uf: String(end.uf ?? '').toUpperCase(),
    });
    const s = String(fat?.inscricao_sanitaria ?? '').trim();
    setSanitaria(s ? `Destino: ${fat?.nome_fazenda?.trim() ? `${fat.nome_fazenda.trim()}, ` : ''}inscrição no órgão de defesa sanitária nº ${s}.` : '');
  }, [operacao, pessoa, fatLista, fatId]);

  // tributação das Operações fiscais (operação, produto, UF e condição do destinatário)
  const docDig = somenteDigitos(dest.doc);
  useEffect(() => {
    if (!fid || carregando) return;
    const h = setTimeout(async () => {
      setBuscandoRegra(true);
      const r = await chamarNfe<any>({ acao: 'regra_avulsa', fazenda_id: fid, operacao, grupo, uf: dest.uf, doc: docDig, ie: dest.ie });
      setBuscandoRegra(false);
      if ('erro' in r && r.erro) {
        setRegra(null);
        return setRegraErro(r.erro);
      }
      const g = r as any;
      setRegraErro(null);
      setAmbiente(g.ambiente);
      setCrt(g.crt === 1 ? 1 : 3);
      setRegra(g);
      if (manterConferido.current) {
        manterConferido.current = false;
        return;
      }
      // bem do imobilizado: CFOP 5552/6552 (transferência de bem do ativo), e não o de mercadoria
      setNatureza(bem ? 'Transferência de bem do ativo imobilizado' : g.natureza);
      // os itens já lançados passam para a regra nova (o NCM só se estiver vazio)
      setItens((l) => l.map((it) => ({ ...it, ...tributos(g), ...(bem ? { cfop: `${String(g.cfop ?? '5').slice(0, 1)}552` } : {}), ncm: it.ncm || (bem ? '' : g.ncm) })));
    }, 500);
    return () => clearTimeout(h);
  }, [fid, operacao, grupo, dest.uf, docDig, dest.ie, carregando, bem]);

  const tributos = (g: Regra | null) => ({
    cfop: g?.cfop ?? '', cst_icms: g?.cst_icms ?? (crt === 1 ? '400' : '41'), aliquota: numeroParaCampo(g?.aliquota_icms ?? ''), reducao: numeroParaCampo(g?.reducao_bc ?? ''),
    cst_pis: g?.cst_pis ?? '08', cst_cofins: g?.cst_cofins ?? '08',
  });
  function novoItem() {
    const un = gado ? 'CAB' : grupo === 'cafe' ? 'SC' : 'UN';
    setItens((l) => [
      ...l,
      { codigo: '', descricao: grupo === 'cafe' ? 'Café cru em grão' : '', ncm: regra?.ncm ?? '', unidade: un, quantidade: '', valor: '', info: '', sexo: '', faixa: '', buscando: false, ...tributos(regra) },
    ]);
  }
  const mudarItem = (i: number, m: Partial<ItemTela>) => setItens((l) => l.map((x, k) => (k === i ? { ...x, ...m } : x)));
  /** gado: sexo + faixa montam a descrição e o código */
  function gadoItem(i: number, sexo: 'M' | 'F', faixa: string) {
    const nome = grupo === 'bubalinos' ? 'Bubalinos' : 'Bovinos';
    const descricao = faixa ? `${nome} ${sexo === 'M' ? 'machos' : 'fêmeas'} de ${rotuloFaixa(sexo, faixa)}` : `${nome} ${sexo === 'M' ? 'machos' : 'fêmeas'}`;
    mudarItem(i, { sexo, faixa, descricao, codigo: `${grupo === 'bubalinos' ? 'BUB' : 'BOV'}-${sexo}${faixa}`, unidade: 'CAB' });
  }
  const sugestoes = (t: string) => {
    const q = t.trim().toLowerCase();
    if (q.length < 2) return [];
    const doGrupo = produtos.filter((p) => (grupo === 'insumos' ? p.grupo === 'insumos' : grupo === 'outros' ? true : p.grupo === grupo || p.grupo === 'outros'));
    return doGrupo.filter((p) => p.descricao.toLowerCase().includes(q)).slice(0, 6);
  };

  const valores = itens.map((it) => lerNumero(it.valor) ?? 0);
  const total = valores.reduce((t, v) => t + v, 0);
  const obsRegra = regra?.observacao
    ? regra.observacao
        .replace(/\{VALOR_TRIBUTOS\}/g, formatarMoeda((total * (regra.perc_tributos || 0)) / 100).replace(/^R\$\s?/, ''))
        .replace(/\{PERC_TRIBUTOS\}/g, (regra.perc_tributos || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }))
        .trim()
    : '';

  async function emitir() {
    setErro(null);
    if (!fid) return setErro('Abra o sistema numa fazenda.');
    if (!itens.length) return setErro('Inclua pelo menos um produto.');
    if (operacao === 'transferencia' && !transfId) return setErro('A transferência é lançada em Mais › Transferências, e a nota sai de lá já preenchida.');
    if (valores.some((v) => !(v > 0))) return setErro('Informe o valor de cada item (o custo saiu zerado: o estoque está sem custo informado).');
    if (gado && ambiente === 1 && !gta.numero.trim()) return setErro('Informe o número da GTA: a nota do gado sai com a GTA.');
    const chaves = refs.split(/[^0-9]+/).filter((x) => x.length > 0);
    const textoInfo = infoPronta ? info.trim() : [obsRegra, sanitaria, info.trim()].filter(Boolean).join(' ');
    const nota = {
      transferencia_id: transfId,
      operacao,
      grupo,
      rascunho: rascunho.current,
      referencias: chaves,
      natureza: natureza.trim(),
      dest: { ...dest, doc: somenteDigitos(dest.doc), cep: somenteDigitos(dest.cep), uf: dest.uf.toUpperCase() },
      itens: itens.map((it) => {
        const q = lerNumero(it.quantidade) ?? 0;
        const un = (it.unidade || 'UN').toUpperCase().slice(0, 6);
        const cafe = grupo === 'cafe' && un === 'SC';
        return {
          codigo: it.codigo.trim() || (gado ? (grupo === 'bubalinos' ? 'BUB' : 'BOV') : grupo === 'cafe' ? 'CAFE' : 'PROD'),
          descricao: it.descricao.trim(), ncm: somenteDigitos(it.ncm), cfop: somenteDigitos(it.cfop), unidade: un,
          quantidade: q, valor_total: lerNumero(it.valor) ?? 0,
          unidade_trib: gado ? 'UN' : cafe ? 'KG' : un, quantidade_trib: cafe ? Math.round(q * 60 * 10000) / 10000 : q,
          cst_icms: it.cst_icms, aliquota_icms: lerNumero(it.aliquota) ?? 0, reducao_bc: lerNumero(it.reducao) ?? 0,
          cst_pis: somenteDigitos(it.cst_pis).padStart(2, '0'), cst_cofins: somenteDigitos(it.cst_cofins).padStart(2, '0'), info: it.info.trim() || null,
        };
      }),
      transporte: {
        modalidade: frete,
        transportadora: frete !== '9' && (transp.nome.trim() || somenteDigitos(transp.doc)) ? { nome: transp.nome.trim(), doc: somenteDigitos(transp.doc), uf: transp.uf.toUpperCase() } : null,
        placa: frete !== '9' ? transp.placa : '',
        uf_placa: frete !== '9' ? transp.uf_placa.toUpperCase() : '',
        volumes: { quantidade: lerNumero(vol.quantidade), especie: vol.especie.trim() || null, peso_bruto: lerNumero(vol.peso_bruto), peso_liquido: lerNumero(vol.peso_liquido) },
      },
      pagamento: { indicador: 0, tipo: '90', descricao: null },
      gta: gado && gta.numero.trim() ? { numero: gta.numero.trim(), serie: gta.serie.trim(), uf: gta.uf.toUpperCase() } : null,
      info_complementar: textoInfo,
    };
    setEnviando(true);
    const r = await chamarNfe<any>({ acao: 'emitir_avulsa', fazenda_id: fid, nota_id: notaId, nota });
    setEnviando(false);
    if ('erro' in r && r.erro) return setErro(r.erro);
    const res = r as any;
    if (res.id) setNotaId(res.id);
    if (res.situacao === 'autorizada') {
      navegacao.replace('NotaFiscalDetalhe', { id: res.id, aviso: `NF-e nº ${res.numero} autorizada pela Sefaz.${transfId && ambiente === 1 ? ' O número já entrou na transferência.' : ''}` });
      return;
    }
    setUltimoErro(`${res.cStat ?? ''} ${res.motivo ?? ''}`.trim());
    setErro(`A Sefaz ${res.situacao === 'denegada' ? 'denegou' : 'rejeitou'} a nota: ${res.motivo ?? ''}${res.situacao === 'rejeitada' ? ' Corrija e toque em Emitir de novo (o número da nota se mantém).' : ''}`);
  }

  if (carregando) {
    return (
      <Tela rolar={false}>
        <ActivityIndicator size="large" color={cores.primaria} style={{ marginTop: 40 }} />
      </Tela>
    );
  }

  const cst = crt === 1 ? CSOSN : CST_ICMS;
  const fatOpcoes = [...fatLista.map((f) => ({ valor: f.id as string, rotulo: `${f.nome_fazenda || 'Fazenda'}${f.inscricao_estadual ? ` (IE ${f.inscricao_estadual})` : ''}` })), { valor: 'cadastro', rotulo: 'Endereço do cadastro' }];
  return (
    <Tela>
      <Aviso
        tipo={ambiente === 1 ? 'info' : 'sucesso'}
        texto={ambiente === 1 ? 'PRODUÇÃO: a nota vale de verdade.' : 'HOMOLOGAÇÃO (teste): a nota não tem valor fiscal. Para valer, passe para produção em Mais › Nota fiscal (NF-e).'}
      />
      {fazendaAtiva ? <Text style={estilos.nota}>Emitente: {fazendaAtiva.nome} (dados fiscais do cadastro da fazenda).</Text> : null}
      {ultimoErro ? <Aviso tipo="erro" texto={`Última resposta da Sefaz: ${ultimoErro}`} /> : null}

      <Secao titulo="Operação" />
      {transfId ? (
        <Aviso tipo="info" texto={`NF-e da transferência${numTransf ? ` nº ${numTransf}` : ''} entre fazendas, pelo custo ${bem ? 'do imobilizado (valor contábil)' : 'do estoque'}. A transferência já está lançada; autorizada a nota, o número entra sozinho.`} />
      ) : (
        <>
          <Escolha
            opcoes={OPERACOES}
            valor={[operacao]}
            aoMudar={(v) => {
              // V297: a transferência é lançada em Transferências (estoque, gado ou bem) e a nota sai de lá
              if (v[0] === 'transferencia') return navegacao.navigate('TransferenciaForm', { aviso: 'Lance aqui a transferência: no fim o sistema emite a NF-e já preenchida.' });
              if (v[0]) setOperacao(v[0]);
            }}
          />
        </>
      )}
      <Escolha rotulo="Produto" opcoes={GRUPOS} valor={[grupo]} aoMudar={(v) => v[0] && setGrupo(v[0])} />

      <Secao titulo="Destinatário" />
      {operacao === 'transferencia' ? (
        transfId ? null : outrasFazendas.length ? (
          <Escolha rotulo="Fazenda de destino" opcoes={outrasFazendas.map((f) => ({ valor: f.id, rotulo: f.nome }))} valor={destFazenda ? [destFazenda] : []} aoMudar={(v) => setDestFazenda(v[0] ?? null)} />
        ) : (
          <Aviso tipo="info" texto="Não há outra fazenda cadastrada para receber a transferência. Preencha o destinatário abaixo." />
        )
      ) : (
        <>
          <CampoPessoaBusca rotulo="Destinatário (do cadastro de Pessoas)" valorId={pessoaId} aoMudar={setPessoaId} tipoNovo="cliente" />
          {fatLista.length > 0 && <Escolha rotulo="Fazenda do destinatário" opcoes={fatOpcoes} valor={[fatId]} aoMudar={(v) => setFatId(v[0] ?? 'cadastro')} />}
        </>
      )}
      <Campo rotulo="CPF ou CNPJ" value={dest.doc} onChangeText={(t) => setDest({ ...dest, doc: mascaraCpfCnpj(t) })} keyboardType="number-pad" />
      <Campo rotulo="Nome / razão social" value={dest.nome} onChangeText={(t) => setDest({ ...dest, nome: t })} />
      <Campo rotulo="Inscrição Estadual" value={dest.ie} onChangeText={(t) => setDest({ ...dest, ie: t })} ajuda='Em branco se não tiver; "ISENTO" se for isento.' />
      <Campo rotulo="Endereço" value={dest.logradouro} onChangeText={(t) => setDest({ ...dest, logradouro: t })} />
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Número" value={dest.numero} onChangeText={(t) => setDest({ ...dest, numero: t })} />
        </View>
        <View style={{ flex: 2 }}>
          <Campo rotulo="Bairro" value={dest.bairro} onChangeText={(t) => setDest({ ...dest, bairro: t })} />
        </View>
      </View>
      <View style={estilos.linha}>
        <View style={{ flex: 2 }}>
          <Campo rotulo="Município" value={dest.municipio} onChangeText={(t) => setDest({ ...dest, municipio: t })} />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="UF" value={dest.uf} onChangeText={(t) => setDest({ ...dest, uf: t.toUpperCase().slice(0, 2) })} autoCapitalize="characters" />
        </View>
      </View>
      <CampoCep
        valor={dest.cep}
        aoMudar={(t) => setDest((d) => ({ ...d, cep: t }))}
        aoAchar={(e) => setDest((d) => ({ ...d, municipio: e.municipio, uf: e.uf, logradouro: d.logradouro || e.logradouro, bairro: d.bairro || e.bairro }))}
        ufAtual={dest.uf}
        cidadeAtual={dest.municipio}
      />

      <Secao titulo="Tributação" />
      {buscandoRegra ? <ActivityIndicator color={cores.primaria} /> : null}
      {regraErro ? <Aviso tipo="info" texto={`${regraErro} Enquanto isso, preencha natureza, CFOP e CST à mão.`} /> : null}
      <Campo rotulo="Natureza da operação" value={natureza} onChangeText={setNatureza} />
      {operacao === 'devolucao' && (
        <Campo
          rotulo="Chave da NF-e devolvida"
          value={refs}
          onChangeText={setRefs}
          keyboardType="number-pad"
          multiline
          ajuda="44 números (está no DANFE da nota de compra). Mais de uma: uma por linha."
        />
      )}

      <Secao titulo="Produtos" />
      {itens.map((it, i) => (
        <View key={i} style={estilos.item}>
          <View style={estilos.linhaTopo}>
            <Text style={estilos.itemTitulo}>Item {i + 1}{valores[i] ? ` · ${formatarMoeda(valores[i])}` : ''}</Text>
            <Botao titulo="Tirar" tipo="texto" onPress={() => setItens((l) => l.filter((_, k) => k !== i))} />
          </View>
          {gado && (
            <>
              <Escolha rotulo="Sexo" opcoes={[{ valor: 'M', rotulo: 'Machos' }, { valor: 'F', rotulo: 'Fêmeas' }]} valor={it.sexo ? [it.sexo] : []} aoMudar={(v) => v[0] && gadoItem(i, v[0] as 'M' | 'F', '')} />
              {it.sexo ? <Escolha rotulo="Idade (meses)" opcoes={FAIXAS[it.sexo]} valor={it.faixa ? [it.faixa] : []} aoMudar={(v) => gadoItem(i, it.sexo as 'M' | 'F', v[0] ?? '')} /> : null}
            </>
          )}
          <Campo rotulo="Descrição" value={it.descricao} onChangeText={(t) => mudarItem(i, { descricao: t, buscando: true })} />
          {it.buscando &&
            sugestoes(it.descricao).map((p, k) => (
              <Pressable
                key={k}
                style={estilos.sugestao}
                onPress={() => mudarItem(i, { descricao: p.descricao, codigo: p.codigo, ncm: somenteDigitos(p.ncm) || it.ncm, unidade: (p.unidade || it.unidade).toUpperCase().slice(0, 6), buscando: false })}
              >
                <Text style={estilos.sugestaoTexto}>{p.descricao}{p.ncm ? `  · NCM ${p.ncm}` : ''}</Text>
              </Pressable>
            ))}
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo={gado ? 'Cabeças' : 'Quantidade'} value={it.quantidade} onChangeText={(t) => mudarItem(i, { quantidade: t })} keyboardType="decimal-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Unidade" value={it.unidade} onChangeText={(t) => mudarItem(i, { unidade: t.toUpperCase().slice(0, 6) })} autoCapitalize="characters" />
            </View>
          </View>
          <CampoMoeda rotulo="Valor total do item" valor={it.valor} aoMudar={(t) => mudarItem(i, { valor: t })} ajuda="Sem venda, vale o custo ou o valor de mercado." />
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="NCM" value={it.ncm} onChangeText={(t) => mudarItem(i, { ncm: somenteDigitos(t).slice(0, 8) })} onBlur={() => !it.ncm && mudarItem(i, { ncm: palpiteNcm(it.descricao) })} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="CFOP" value={it.cfop} onChangeText={(t) => mudarItem(i, { cfop: somenteDigitos(t).slice(0, 4) })} keyboardType="number-pad" />
            </View>
          </View>
          <Escolha rotulo={crt === 1 ? 'CSOSN' : 'CST do ICMS'} opcoes={cst} valor={[it.cst_icms]} aoMudar={(v) => mudarItem(i, { cst_icms: v[0] ?? it.cst_icms })} />
          {['00', '20'].includes(it.cst_icms) && (
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Alíquota do ICMS (%)" value={it.aliquota} onChangeText={(t) => mudarItem(i, { aliquota: t })} keyboardType="decimal-pad" />
              </View>
              {it.cst_icms === '20' && (
                <View style={{ flex: 1 }}>
                  <Campo rotulo="Redução da base (%)" value={it.reducao} onChangeText={(t) => mudarItem(i, { reducao: t })} keyboardType="decimal-pad" />
                </View>
              )}
            </View>
          )}
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="CST do PIS" value={it.cst_pis} onChangeText={(t) => mudarItem(i, { cst_pis: somenteDigitos(t).slice(0, 2) })} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="CST da COFINS" value={it.cst_cofins} onChangeText={(t) => mudarItem(i, { cst_cofins: somenteDigitos(t).slice(0, 2) })} keyboardType="number-pad" />
            </View>
          </View>
          <Campo rotulo="Informação do item (opcional)" value={it.info} onChangeText={(t) => mudarItem(i, { info: t })} />
        </View>
      ))}
      <Botao titulo="Incluir produto" tipo="secundario" onPress={novoItem} />
      {itens.length > 0 && <Text style={estilos.total}>Total da nota: {formatarMoeda(total)}</Text>}

      {gado && (
        <>
          <Secao titulo="GTA (Guia de Trânsito Animal)" />
          <View style={estilos.linha}>
            <View style={{ flex: 2 }}>
              <Campo rotulo="Número da GTA" value={gta.numero} onChangeText={(t) => setGta({ ...gta, numero: t })} />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Série" value={gta.serie} onChangeText={(t) => setGta({ ...gta, serie: t })} autoCapitalize="characters" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="UF" value={gta.uf} onChangeText={(t) => setGta({ ...gta, uf: t.toUpperCase().slice(0, 2) })} autoCapitalize="characters" />
            </View>
          </View>
        </>
      )}

      <Secao titulo="Transporte" />
      <Escolha rotulo="Frete" opcoes={FRETE} valor={[frete]} aoMudar={(v) => setFrete(v[0] ?? '9')} />
      {frete !== '9' && (
        <>
          <Campo rotulo="Transportador (nome)" value={transp.nome} onChangeText={(t) => setTransp({ ...transp, nome: t })} />
          <View style={estilos.linha}>
            <View style={{ flex: 2 }}>
              <Campo rotulo="CPF/CNPJ do transportador" value={transp.doc} onChangeText={(t) => setTransp({ ...transp, doc: mascaraCpfCnpj(t) })} keyboardType="number-pad" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="UF" value={transp.uf} onChangeText={(t) => setTransp({ ...transp, uf: t.toUpperCase().slice(0, 2) })} autoCapitalize="characters" />
            </View>
          </View>
          <View style={estilos.linha}>
            <View style={{ flex: 2 }}>
              <Campo rotulo="Placa do veículo" value={transp.placa} onChangeText={(t) => setTransp({ ...transp, placa: t.toUpperCase() })} autoCapitalize="characters" />
            </View>
            <View style={{ flex: 1 }}>
              <Campo rotulo="UF da placa" value={transp.uf_placa} onChangeText={(t) => setTransp({ ...transp, uf_placa: t.toUpperCase().slice(0, 2) })} autoCapitalize="characters" />
            </View>
          </View>
        </>
      )}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Volumes" value={vol.quantidade} onChangeText={(t) => setVol({ ...vol, quantidade: t })} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 2 }}>
          <Campo rotulo="Espécie" value={vol.especie} onChangeText={(t) => setVol({ ...vol, especie: t })} placeholder={gado ? 'Cabeças' : grupo === 'cafe' ? 'Sacas' : ''} />
        </View>
      </View>
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Peso bruto (kg)" value={vol.peso_bruto} onChangeText={(t) => setVol({ ...vol, peso_bruto: t })} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Peso líquido (kg)" value={vol.peso_liquido} onChangeText={(t) => setVol({ ...vol, peso_liquido: t })} keyboardType="decimal-pad" />
        </View>
      </View>

      <Secao titulo="Informações complementares" />
      {!infoPronta && (obsRegra || sanitaria) ? <Text style={estilos.nota}>Já vai na nota: {[obsRegra, sanitaria].filter(Boolean).join(' ')}</Text> : null}
      <Campo rotulo="Vão impressas no DANFE" value={info} onChangeText={setInfo} multiline style={{ minHeight: 90, textAlignVertical: 'top' }} />

      {erro && <Aviso tipo="erro" texto={erro} />}
      <Botao titulo={ambiente === 1 ? 'Emitir NF-e' : 'Emitir NF-e de teste'} onPress={emitir} carregando={enviando} />
      <Text style={estilos.nota}>Nota sem venda: não mexe no Contas a receber. Se a Sefaz rejeitar, a tela volta com o motivo e o mesmo número de nota.</Text>
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  linha: { flexDirection: 'row', gap: 10 },
  linhaTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  item: { borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao, padding: 12, gap: 8 },
  itemTitulo: { fontSize: tam.texto, fontWeight: '700', color: cores.texto },
  total: { fontSize: tam.subtitulo, fontWeight: '800', color: cores.primariaEscura, textAlign: 'right' },
  sugestao: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8, backgroundColor: '#F3F6F2' },
  sugestaoTexto: { fontSize: tam.pequeno, color: cores.texto },
});
