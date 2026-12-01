import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Tela from '../../componentes/Tela';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import Escolha from '../../componentes/Escolha';
import Linha from '../../componentes/Linha';
import Lista from '../../componentes/Lista';
import Secao from '../../componentes/Secao';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { useSessao } from '../../contexto/SessaoContext';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { formatarMoeda, mascaraCpfCnpj, somenteDigitos } from '../../lib/formatos';
import { perguntar } from '../../lib/perguntar';
import type { NavPilha } from '../../navegacao/rotas';
import { cores, tam } from '../../tema';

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
  compra: { numero: number } | { numero: number }[] | null;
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
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!fid) return;
    setErro(null);
    try {
      const { data: f } = await supabase.from('fazendas').select('cpf_cnpj').eq('id', fid).maybeSingle();
      const doc = somenteDigitos((f as any)?.cpf_cnpj ?? '');
      setDocFazenda(doc || null);
      let q = supabase
        .from('dfe_documentos')
        .select('id, documento, tipo, chave, fazenda_id, natureza, numero, serie, emitente_doc, emitente_nome, data_emissao, valor, situacao_sefaz, completo, manifestacao, manifestacao_erro, situacao, observacao, compra:compras ( numero )')
        .order('data_emissao', { ascending: false })
        .limit(300);
      // desta fazenda e as do mesmo CPF/CNPJ que ainda não têm fazenda
      q = doc ? q.or(`fazenda_id.eq.${fid},and(fazenda_id.is.null,documento.eq.${doc})`) : q.eq('fazenda_id', fid);
      const lista = await consulta<any[]>(q);
      setDocs(lista.map((d) => ({ ...d, valor: d.valor != null ? Number(d.valor) : null })));
      if (doc) setControle(await consulta<Controle[]>(supabase.from('dfe_controle').select('tipo, ultimo_em, proxima_em, ultimo_cstat, ultimo_motivo').eq('documento', doc)));
    } catch (e) {
      setErro(traduzirErro(e));
    }
  }, [fid]);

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
    const r = await chamarDfe({ acao: 'buscar', fazenda_ids: [fid] });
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
        últimos 3 meses). Nada é lançado sem você conferir.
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
                  d.situacao === 'lancada' ? `Lançada${compra ? ` na compra nº ${compra.numero}` : ''}` : null,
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
});
