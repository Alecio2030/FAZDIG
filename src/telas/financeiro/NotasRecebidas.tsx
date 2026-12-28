import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import { dataValida, hojeBR, paraBanco } from '../../lib/datas';
import Escolha from '../../componentes/Escolha';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { formatarMoeda, mascaraCpfCnpj, somenteDigitos } from '../../lib/formatos';
import { perguntar } from '../../lib/perguntar';
import { escolherXmls, importarXmls } from '../../lib/importarXml';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';
import { numeroCompra } from '../../lib/numeroCompra';

// V223: Notas recebidas — NF-e e CT-e emitidas para o CPF/CNPJ da fazenda, buscadas sozinhas na Sefaz (de hora em hora).
// Conferir e lançar a compra (abre Compras já preenchida pelo XML), marcar como conferida ou ignorar,
// e responder à Receita (manifestação do destinatário). Nunca lança nada sozinho.

type Doc = {
  id: string;
  documento: string;
  tipo: 'nfe' | 'cte';
  chave: string;
  fazenda_id: string | null;
  natureza: 'compra' | 'venda' | 'frete' | 'emitida' | 'outra';
  numero: string | null;
  serie: string | null;
  emitente_doc: string | null;
  emitente_nome: string | null;
  data_emissao: string | null;
  valor: number | null;
  situacao_sefaz: 'autorizada' | 'denegada' | 'cancelada';
  completo: boolean;
  manifestacao: string | null;
  manifestacao_erro: string | null;
  situacao: 'nova' | 'lancada' | 'conferida' | 'ignorada';
  compra: { numero: number; fazenda_id: string | null } | { numero: number; fazenda_id: string | null }[] | null;
  observacao: string | null;
};
type Controle = { tipo: string; ultimo_em: string | null; proxima_em: string | null; ultimo_cstat: string | null; ultimo_motivo: string | null };

const FILTROS = [
  { valor: 'nova', rotulo: 'A conferir' },
  { valor: 'lancada', rotulo: 'Lançadas' },
  { valor: 'conferida', rotulo: 'Conferidas' },
  { valor: 'ignorada', rotulo: 'Ignoradas' },
  { valor: 'todas', rotulo: 'Todas' },
];
const NATUREZA: Record<string, string> = {
  compra: 'Compra',
  venda: 'Nota de entrada do comprador (venda sua)',
  frete: 'Frete (CT-e)',
  emitida: 'Emitida por você',
  outra: 'Outra',
};
const MANIFESTACAO: Record<string, string> = {
  ciencia: 'Ciência da Operação',
  confirmacao: 'Operação confirmada',
  desconhecimento: 'Desconhecida (recusada)',
  nao_realizada: 'Operação não realizada',
};
const um = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
const dataHora = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() - 3 * 3600 * 1000).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)}`;
};
const dia = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const chaveLegivel = (c: string) => (c.match(/.{1,4}/g) ?? []).join(' ');

/** V254: dd/mm/aaaa de 3 meses atrás (o que a Receita ainda guarda para distribuir) */
function tresMesesAtras(): string {
  const d = new Date();
  d.setMonth(d.getMonth() - 3);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}
function diaSeguinte(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}
type FazDoc = { id: string; nome: string; doc: string; ie: string };
type Emitente = { doc: string; nome: string };

async function chamarDfe(corpo: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('dfe', { body: corpo });
  if (error) {
    let msg = 'Não foi possível falar com o servidor agora. Tente de novo.';
    try {
      const j = await (error as any).context?.json();
      if (j?.erro) msg = j.erro;
    } catch {
      /* mantém a mensagem padrão */
    }
    return { erro: msg };
  }
  return data;
}

export default function NotasRecebidas() {
  const navegacao = useNavigation<NavPilha>();
  const { fazendaAtiva } = useSessao();
  const fid = fazendaAtiva?.id;
  const [docFazenda, setDocFazenda] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<string[]>(['nova']);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [controle, setControle] = useState<Controle[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [trabalhando, setTrabalhando] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  // V254: busca por CPF/CNPJ ou IE, período e fornecedor (um ou todos)
  const [fazendasDoc, setFazendasDoc] = useState<FazDoc[]>([]);
  const [alvo, setAlvo] = useState<string[]>([]);
  const [de, setDe] = useState(tresMesesAtras());
  const [ate, setAte] = useState(hojeBR());
  const [fornModo, setFornModo] = useState<string[]>(['todos']);
  const [fornBusca, setFornBusca] = useState('');
  const [fornecedor, setFornecedor] = useState<Emitente | null>(null);
  const [emitentes, setEmitentes] = useState<Emitente[]>([]);
  const [verResumo, setVerResumo] = useState(false);
  // V255: importar XMLs
  const [importando, setImportando] = useState<string | null>(null);
  const [jaConferidas, setJaConferidas] = useState<string[]>(['nao']);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // as fazendas (com CPF/CNPJ e IE) que a pessoa vê: viram as opções "contra quem"
  useEffect(() => {
    consulta<any[]>(supabase.from('fazendas').select('id, nome, cpf_cnpj, inscricao_estadual, tipo').order('nome'))
      .then((l) => {
        const fz = l.filter((x) => x.tipo !== 'particular' && somenteDigitos(x.cpf_cnpj ?? '')).map((x) => ({ id: x.id, nome: x.nome, doc: somenteDigitos(x.cpf_cnpj), ie: somenteDigitos(x.inscricao_estadual ?? '') }));
        setFazendasDoc(fz);
        if (fid && !alvo.length) setAlvo([fz.some((x) => x.id === fid) ? `faz:${fid}` : fz[0] ? `doc:${fz[0].doc}` : '']);
      })
      .catch(() => setFazendasDoc([]));
  }, [fid]);

  const opcoesAlvo = useMemo(() => {
    const docs = [...new Set(fazendasDoc.map((f) => f.doc))];
    return docs.flatMap((d) => {
      const fz = fazendasDoc.filter((f) => f.doc === d);
      return [
        { valor: `doc:${d}`, rotulo: `${d.length === 11 ? 'CPF' : 'CNPJ'} ${mascaraCpfCnpj(d)} (todas as inscrições)` },
        ...fz.map((f) => ({ valor: `faz:${f.id}`, rotulo: `IE ${f.ie || 'sem IE'} · ${f.nome}` })),
      ];
    });
  }, [fazendasDoc]);

  const alvoAtual = alvo[0] ?? '';
  const docAlvo = alvoAtual.startsWith('doc:') ? alvoAtual.slice(4) : fazendasDoc.find((f) => `faz:${f.id}` === alvoAtual)?.doc ?? null;
  const fazAlvo = alvoAtual.startsWith('faz:') ? alvoAtual.slice(4) : null;

  // fornecedores (emitentes) que já mandaram nota contra este CPF/CNPJ ou IE
  useEffect(() => {
    if (!docAlvo && !fazAlvo) return setEmitentes([]);
    let q = supabase.from('dfe_documentos').select('emitente_doc, emitente_nome').limit(10000);
    q = fazAlvo ? q.eq('fazenda_id', fazAlvo) : q.eq('documento', docAlvo!);
    consulta<any[]>(q)
      .then((l) => {
        const m = new Map<string, Emitente>();
        for (const x of l) if (x.emitente_doc && !m.has(x.emitente_doc)) m.set(x.emitente_doc, { doc: x.emitente_doc, nome: x.emitente_nome ?? '' });
        setEmitentes([...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')));
      })
      .catch(() => setEmitentes([]));
  }, [docAlvo, fazAlvo]);

  const carregar = useCallback(async () => {
    if (!fid) return;
    setErro(null);
    if (!dataValida(de) || !dataValida(ate)) return;
    if (!docAlvo && !fazAlvo) return;
    try {
      const doc = docAlvo ?? '';
      setDocFazenda(doc || null);
      setDocs(null);
      let q = supabase
        .from('dfe_documentos')
        .select('id, documento, tipo, chave, fazenda_id, natureza, numero, serie, emitente_doc, emitente_nome, data_emissao, valor, situacao_sefaz, completo, manifestacao, manifestacao_erro, situacao, observacao, compra:compras ( numero, fazenda_id )')
        .order('data_emissao', { ascending: false })
        .gte('data_emissao', paraBanco(de)!)
        .lt('data_emissao', diaSeguinte(paraBanco(ate)!))
        .limit(3000);
      // V254: contra o CPF/CNPJ (todas as inscrições) ou contra uma inscrição (a fazenda)
      q = fazAlvo ? q.eq('fazenda_id', fazAlvo) : q.eq('documento', doc);
      if (fornModo[0] === 'um' && fornecedor) q = q.eq('emitente_doc', fornecedor.doc);
      const lista = await consulta<any[]>(q);
      setDocs(lista.map((d) => ({ ...d, valor: d.valor != null ? Number(d.valor) : null })));
      if (doc) setControle(await consulta<Controle[]>(supabase.from('dfe_controle').select('tipo, ultimo_em, proxima_em, ultimo_cstat, ultimo_motivo').eq('documento', doc)));
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [fid, docAlvo, fazAlvo, de, ate, fornModo[0], fornecedor?.doc]);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  async function buscarAgora() {
    if (!fid) return;
    setErro(null);
    setAviso(null);
    setBuscando(true);
    const ids = fazAlvo ? [fazAlvo] : fazendasDoc.filter((f) => f.doc === docAlvo).map((f) => f.id);
    const r = await chamarDfe({ acao: 'buscar', fazenda_ids: ids.length ? ids : [fid] });
    setBuscando(false);
    if (r?.erro) return setErro(r.erro);
    const partes: string[] = [];
    for (const it of r?.interessados ?? []) {
      for (const x of it.resultados ?? []) partes.push(`${x.tipo === 'cte' ? 'CT-e' : 'NF-e'}: ${x.mensagem}`);
      if (it.ciencias) partes.push(`Ciência da Operação feita em ${it.ciencias} nota(s): o XML completo vem na próxima busca.`);
    }
    setAviso(partes.join(' · ') || 'Busca feita.');
    carregar();
  }

  async function importar() {
    setErro(null);
    setAviso(null);
    try {
      setImportando('Abrindo os arquivos…');
      const r = await escolherXmls();
      if (!r) return setImportando(null);
      if (!r.xmls.length) {
        setImportando(null);
        return setErro('Nenhum XML de NF-e ou CT-e nos arquivos escolhidos. Escolha os .xml ou o .zip que a contabilidade exportou.');
      }
      setImportando(`Importando ${r.xmls.length} XML…`);
      const t = await importarXmls(r.xmls, jaConferidas[0] === 'sim', (feitos) => setImportando(`Importando… ${feitos} de ${r.xmls.length}`));
      setImportando(null);
      const partes = [
        `${t.novas} nota(s) nova(s)`,
        t.atualizadas ? `${t.atualizadas} já estavam no sistema` : null,
        t.canceladas ? `${t.canceladas} cancelamento(s) aplicado(s)` : null,
        t.fora ? `${t.fora} de outro CPF/CNPJ (não são das fazendas, ficaram de fora)` : null,
        t.invalidos ? `${t.invalidos} arquivo(s) que não são NF-e/CT-e` : null,
      ].filter(Boolean);
      if (t.erros.length) setErro(`Parou no meio: ${t.erros[0]} (o que já foi importado ficou gravado; pode importar de novo, não duplica).`);
      setAviso(`Importação: ${partes.join(' · ')}.`);
      carregar();
    } catch (e: any) {
      setImportando(null);
      setErro(`Não foi possível ler os arquivos: ${String(e?.message ?? e)}`);
    }
  }

  async function mudarSituacao(d: Doc, situacao: Doc['situacao']) {
    setTrabalhando(d.id);
    const { error } = await supabase.from('dfe_documentos').update({ situacao, updated_at: new Date().toISOString() }).eq('id', d.id);
    setTrabalhando(null);
    if (error) return setErro(traduzirErro(error));
    carregar();
  }

  async function escolherFazenda(d: Doc, f: string | null) {
    if (!f) return;
    const { error } = await supabase.from('dfe_documentos').update({ fazenda_id: f }).eq('id', d.id);
    if (error) return setErro(traduzirErro(error));
    carregar();
  }

  async function manifestar(d: Doc, tipo: 'ciencia' | 'confirmacao' | 'desconhecimento' | 'nao_realizada') {
    setErro(null);
    setAviso(null);
    const textos: Record<string, string> = {
      ciencia: 'Registrar na Receita a Ciência da Operação desta nota? (só informa que você sabe dela; libera o XML completo)',
      confirmacao: 'Confirmar na Receita que esta operação aconteceu (a mercadoria ou o serviço foi recebido)?',
      desconhecimento: 'Informar à Receita que você DESCONHECE esta nota (não fez esta compra)? Não dá para desfazer.',
      nao_realizada: 'Informar à Receita que a operação NÃO FOI REALIZADA (ex.: mercadoria devolvida ou recusada)? Não dá para desfazer.',
    };
    if (tipo === 'nao_realizada' && motivo.trim().length < 15) return setErro('Escreva o motivo (pelo menos 15 letras) antes de tocar em "Operação não realizada".');
    if (!(await perguntar('Resposta à Receita', textos[tipo], 'Enviar', 'Cancelar'))) return;
    setTrabalhando(d.id);
    const r = await chamarDfe({ acao: 'manifestar', id: d.id, tipo, justificativa: tipo === 'nao_realizada' ? motivo.trim() : null });
    setTrabalhando(null);
    if (r?.erro) return setErro(r.erro);
    setMotivo('');
    setAviso(`Registrado na Receita: ${MANIFESTACAO[tipo]}.`);
    carregar();
  }

  const carregarFazendasDoDoc = async (): Promise<ItemLista[]> => {
    const d = await consulta<any[]>(supabase.from('fazendas').select('id, nome, cpf_cnpj, inscricao_estadual').order('nome'));
    return d.filter((f) => somenteDigitos(f.cpf_cnpj ?? '') === docFazenda).map((f) => ({ id: f.id, titulo: f.nome, detalhe: f.inscricao_estadual ? `IE ${f.inscricao_estadual}` : null }));
  };

  if (!fid) {
    return (
      <Tela>
        <Aviso tipo="info" texto="Abra o sistema numa fazenda para ver as notas recebidas." />
      </Tela>
    );
  }

  const mostrados = (docs ?? []).filter((d) => filtro[0] === 'todas' || d.situacao === filtro[0]);
  const ativas = mostrados.filter((d) => d.situacao_sefaz === 'autorizada');
  const totalValor = ativas.reduce((s, d) => s + (d.valor ?? 0), 0);
  const resumo = (() => {
    const m = new Map<string, { nome: string; doc: string; qtd: number; valor: number }>();
    for (const d of ativas) {
      const k = d.emitente_doc ?? d.emitente_nome ?? '?';
      const x = m.get(k) ?? { nome: d.emitente_nome ?? 'Emitente', doc: d.emitente_doc ?? '', qtd: 0, valor: 0 };
      x.qtd += 1;
      x.valor += d.valor ?? 0;
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.valor - a.valor);
  })();
  const tFor = fornBusca.trim().toUpperCase();
  const tForNum = somenteDigitos(fornBusca);
  const sugestoesFor = tFor.length >= 2 ? emitentes.filter((e) => e.nome.toUpperCase().includes(tFor) || (tForNum.length >= 3 && e.doc.includes(tForNum))).slice(0, 8) : [];
  const contagem = (s: string) => (docs ?? []).filter((d) => d.situacao === s).length;
  const ctrl = (t: string) => controle.find((c) => c.tipo === t);
  const linhaCtrl = (t: string, rotulo: string) => {
    const c = ctrl(t);
    if (!c?.ultimo_em) return `${rotulo}: ainda não buscou.`;
    const ok = c.ultimo_cstat === '137' || c.ultimo_cstat === '138';
    return `${rotulo}: última busca ${dataHora(c.ultimo_em)}${ok ? ' (ok)' : c.ultimo_motivo ? ` — ${c.ultimo_motivo}` : ''}${c.proxima_em ? ` · próxima a partir de ${dataHora(c.proxima_em).slice(11)}` : ''}`;
  };

  return (
    <Tela>
      {erro && <Aviso tipo="erro" texto={erro} />}
      {aviso && <Aviso tipo="sucesso" texto={aviso} />}

      <Text style={estilos.nota}>
        O sistema busca sozinho, de hora em hora, as NF-e e os CT-e emitidos para {docFazenda ? mascaraCpfCnpj(docFazenda) : 'o CPF/CNPJ desta fazenda'} (a Receita guarda os
        últimos 3 meses; o que já veio fica guardado aqui para sempre). A Receita entrega tudo o que foi emitido contra o CPF/CNPJ: a pesquisa abaixo separa por inscrição, período e fornecedor. Nada é lançado sem você conferir.
      </Text>
      {docFazenda ? (
        <View style={estilos.caixa}>
          <Text style={estilos.nota}>{linhaCtrl('nfe', 'NF-e')}</Text>
          <Text style={estilos.nota}>{linhaCtrl('cte', 'CT-e')}</Text>
        </View>
      ) : (
        <Aviso tipo="info" texto="Esta fazenda está sem CPF/CNPJ no cadastro (Mais › Fazendas): sem ele a Receita não tem o que buscar." />
      )}
      <Botao titulo="Buscar agora na Receita" tipo="secundario" onPress={buscarAgora} carregando={buscando} />

      <Secao titulo="Importar XMLs (notas antigas)" />
      <Text style={estilos.nota}>
        Para as notas que a Receita já não entrega (mais de 3 meses) ou que outro programa já baixou: escolha os XML ou o ZIP exportado pela contabilidade ou baixado do portal da
        SEFAZ. Pode escolher vários de uma vez. Cada nota vai para a fazenda pela Inscrição Estadual; a mesma nota não entra duas vezes.
      </Text>
      <Escolha
        rotulo="As notas importadas entram como"
        opcoes={[
          { valor: 'nao', rotulo: 'A conferir' },
          { valor: 'sim', rotulo: 'Já conferidas (só histórico)' },
        ]}
        valor={jaConferidas}
        aoMudar={(v) => v[0] && setJaConferidas(v)}
      />
      {importando && <Text style={estilos.forn}>{importando}</Text>}
      <Botao titulo="Importar XMLs" onPress={importar} carregando={!!importando} />

      <Secao titulo="Pesquisar as notas" />
      {opcoesAlvo.length > 0 && <Escolha rotulo="Emitidas contra" opcoes={opcoesAlvo} valor={alvo} aoMudar={(v) => v[0] && setAlvo(v)} />}
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="De" valor={de} aoMudar={setDe} erro={de && !dataValida(de) ? 'Data inválida' : null} />
        </View>
        <View style={{ flex: 1 }}>
          <CampoData rotulo="Até" valor={ate} aoMudar={setAte} erro={ate && !dataValida(ate) ? 'Data inválida' : null} />
        </View>
      </View>
      <Escolha
        rotulo="Fornecedor"
        opcoes={[
          { valor: 'todos', rotulo: `Todos os fornecedores${emitentes.length ? ` (${emitentes.length})` : ''}` },
          { valor: 'um', rotulo: 'Um fornecedor' },
        ]}
        valor={fornModo}
        aoMudar={(v) => {
          if (!v[0]) return;
          setFornModo(v);
          if (v[0] === 'todos') setFornecedor(null);
        }}
      />
      {fornModo[0] === 'um' &&
        (fornecedor ? (
          <View style={estilos.caixa}>
            <Text style={estilos.forn}>{fornecedor.nome}</Text>
            <Text style={estilos.nota}>{mascaraCpfCnpj(fornecedor.doc)}</Text>
            <Text style={estilos.link} onPress={() => setFornecedor(null)}>
              Trocar o fornecedor
            </Text>
          </View>
        ) : (
          <>
            <Campo rotulo="Nome ou CPF/CNPJ do fornecedor" value={fornBusca} onChangeText={setFornBusca} placeholder="Digite 2 letras" />
            {sugestoesFor.map((e) => (
              <Text
                key={e.doc}
                style={estilos.sugestao}
                onPress={() => {
                  setFornecedor(e);
                  setFornBusca('');
                }}
              >
                {e.nome} · {mascaraCpfCnpj(e.doc)}
              </Text>
            ))}
            {tFor.length >= 2 && !sugestoesFor.length && <Text style={estilos.nota}>Nenhum fornecedor com "{fornBusca}" nas notas deste CPF/CNPJ.</Text>}
          </>
        ))}
      {docs && (
        <View style={estilos.caixa}>
          <Text style={estilos.forn}>
            {ativas.length} {ativas.length === 1 ? 'nota' : 'notas'} no período · {formatarMoeda(totalValor)}
          </Text>
          {mostrados.length > ativas.length && <Text style={estilos.nota}>Fora do total: {mostrados.length - ativas.length} cancelada(s) ou denegada(s).</Text>}
          {fornModo[0] === 'todos' && resumo.length > 1 && (
            <>
              <Text style={estilos.link} onPress={() => setVerResumo((x) => !x)}>
                {verResumo ? 'Fechar o total por fornecedor' : `Ver o total por fornecedor (${resumo.length})`}
              </Text>
              {verResumo &&
                resumo.map((r) => (
                  <Text
                    key={r.doc || r.nome}
                    style={estilos.sugestao}
                    onPress={() => {
                      if (!r.doc) return;
                      setFornModo(['um']);
                      setFornecedor({ doc: r.doc, nome: r.nome });
                    }}
                  >
                    {r.nome}: {r.qtd} {r.qtd === 1 ? 'nota' : 'notas'} · {formatarMoeda(r.valor)}
                  </Text>
                ))}
            </>
          )}
        </View>
      )}

      <Escolha
        opcoes={FILTROS.map((f) => ({ ...f, rotulo: f.valor === 'todas' ? f.rotulo : `${f.rotulo} (${contagem(f.valor)})` }))}
        valor={filtro}
        aoMudar={(v) => v[0] && setFiltro(v)}
      />

      {docs === null ? (
        <ActivityIndicator color={cores.primaria} style={{ marginTop: 16 }} />
      ) : mostrados.length === 0 ? (
        <Text style={estilos.nota}>Nenhuma nota aqui.</Text>
      ) : (
        <Lista>
          {mostrados.map((d) => {
            const sel = aberto === d.id;
            const compra = um(d.compra);
            const cancelada = d.situacao_sefaz === 'cancelada';
            const podeLancar = d.completo && !cancelada && (d.natureza === 'compra' || d.natureza === 'frete') && d.situacao !== 'lancada';
            return (
              <Linha
                key={d.id}
                titulo={`${d.tipo === 'cte' ? 'CT-e' : 'NF-e'} ${d.numero ?? ''} · ${d.emitente_nome ?? 'Emitente'}`}
                linhas={[
                  `${dia(d.data_emissao)} · ${NATUREZA[d.natureza] ?? d.natureza}`,
                  cancelada ? '🛑 CANCELADA pelo emitente' : d.situacao_sefaz === 'denegada' ? '🛑 Denegada' : null,
                  !d.completo && d.tipo === 'nfe' ? 'Só o resumo por enquanto: o XML completo vem na próxima busca, depois da Ciência da Operação.' : null,
                  d.situacao === 'lancada' ? `Lançada${compra ? ` na compra nº ${numeroCompra(compra.numero, compra.fazenda_id)}` : ''}` : null,
                  d.manifestacao ? `Receita: ${MANIFESTACAO[d.manifestacao] ?? d.manifestacao}` : d.manifestacao_erro ? `Receita recusou a Ciência: ${d.manifestacao_erro}` : null,
                  !d.fazenda_id ? '⚠️ Escolha de qual fazenda é (mesmo CPF/CNPJ em mais de uma)' : null,
                ]}
                direita={d.valor != null ? formatarMoeda(d.valor) : undefined}
                onPress={() => {
                  setAberto(sel ? null : d.id);
                  setMotivo('');
                }}
                extra={
                  sel ? (
                    <View style={estilos.acoes}>
                      <Text style={estilos.nota}>
                        Emitente {d.emitente_doc ? mascaraCpfCnpj(d.emitente_doc) : ''} · série {d.serie ?? '–'}
                      </Text>
                      <Text style={estilos.chave} selectable>
                        {chaveLegivel(d.chave)}
                      </Text>
                      {!d.fazenda_id && <SeletorLista rotulo="De qual fazenda é esta nota" valorId={null} aoMudar={(f) => escolherFazenda(d, f)} carregar={carregarFazendasDoDoc} />}
                      {podeLancar && d.fazenda_id === fid && (
                        <Botao titulo={d.natureza === 'frete' ? 'Conferir e lançar o frete' : 'Conferir e lançar a compra'} onPress={() => navegacao.push('CompraForm', { dfeId: d.id })} />
                      )}
                      {podeLancar && d.fazenda_id && d.fazenda_id !== fid && <Text style={estilos.nota}>Esta nota é de outra fazenda: abra o sistema nela para lançar.</Text>}
                      {d.natureza === 'venda' && (
                        <Text style={estilos.nota}>
                          Nota de entrada emitida por quem comprou de você (frigorífico, cooperativa, comprador de café...). Confira com a venda em Mais › Vendas e marque como conferida.
                        </Text>
                      )}
                      {d.situacao === 'nova' && <Botao titulo="Marcar como conferida" tipo="secundario" onPress={() => mudarSituacao(d, 'conferida')} carregando={trabalhando === d.id} />}
                      {d.situacao === 'nova' && <Botao titulo="Ignorar" tipo="secundario" onPress={() => mudarSituacao(d, 'ignorada')} />}
                      {(d.situacao === 'ignorada' || d.situacao === 'conferida') && <Botao titulo="Voltar para a conferir" tipo="secundario" onPress={() => mudarSituacao(d, 'nova')} />}

                      {d.tipo === 'nfe' && d.natureza !== 'emitida' && !cancelada && (
                        <>
                          <Secao titulo="Resposta à Receita" />
                          {(!d.manifestacao || d.manifestacao_erro) && (
                            <Botao titulo="Ciência da Operação" tipo="secundario" onPress={() => manifestar(d, 'ciencia')} carregando={trabalhando === d.id} />
                          )}
                          {d.manifestacao !== 'confirmacao' && d.manifestacao !== 'desconhecimento' && d.manifestacao !== 'nao_realizada' && (
                            <>
                              <Botao titulo="Confirmar a operação" tipo="secundario" onPress={() => manifestar(d, 'confirmacao')} />
                              <Botao titulo="Desconheço esta nota" tipo="perigo" onPress={() => manifestar(d, 'desconhecimento')} />
                              <Campo rotulo="Motivo (para Operação não realizada)" value={motivo} onChangeText={setMotivo} placeholder="Ex.: mercadoria devolvida, pedido cancelado" />
                              <Botao titulo="Operação não realizada" tipo="perigo" onPress={() => manifestar(d, 'nao_realizada')} />
                            </>
                          )}
                          <Text style={estilos.nota}>
                            A Ciência é automática. Confirmar, Desconhecer ou Não realizada são respostas definitivas à Receita: use quando a nota estiver certa ou quando não for sua.
                          </Text>
                        </>
                      )}
                    </View>
                  ) : undefined
                }
              />
            );
          })}
        </Lista>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
  caixa: { backgroundColor: cores.cartao, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, padding: 10, gap: 4 },
  acoes: { gap: 8, marginTop: 8 },
  chave: { fontSize: tam.pequeno, color: cores.texto, fontFamily: 'monospace' },
  linha: { flexDirection: 'row', gap: 12 },
  forn: { fontSize: tam.texto, fontWeight: '800', color: cores.texto },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '700' },
  sugestao: { fontSize: tam.pequeno + 1, color: cores.primariaEscura, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: cores.borda },
});
