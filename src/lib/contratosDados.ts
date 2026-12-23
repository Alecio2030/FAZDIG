// V288 · Contratos da parceria: leitura no banco, dados para o modelo e envio.
import { Linking, Platform } from 'react-native';
import { consulta, supabase } from './supabase';
import { doBanco, hojeBR } from './datas';
import { formatarMoeda, formatarNumero } from './formatos';
import { faixaDaIdade, type Sexo } from './faixas';
import { mesesEntre } from './rebanho';
import { htmlContrato, juntarBrincos, type CampoContrato } from './contratoParceria';
import type { CondParceria } from '../componentes/ParceriaCondicoes';
import { Alert } from './alerta';
import { enderecoDoSite } from './web';

export type ModeloContrato = { id: string; nome: string; modalidade: 'rendimento' | 'apascentamento'; texto: string; condicoes: Partial<CondParceria> };
export type Contrato = {
  id: string; numero: string; texto: string; situacao: 'emitido' | 'enviado' | 'confirmado' | 'substituido'; token: string; modelo_id: string | null; created_at: string;
  enviado_em: string | null; enviado_para: string | null; aberto_em: string | null; confirmado_em: string | null; confirmado_nome: string | null; confirmado_documento: string | null; confirmado_telefone: string | null; confirmado_ip: string | null;
};
export const SITUACAO_CONTRATO: Record<Contrato['situacao'], string> = { emitido: 'guardado, ainda não enviado', enviado: 'enviado, esperando a confirmação', confirmado: 'confirmado pelo parceiro', substituido: 'substituído' };

export const lerModelos = () => consulta<ModeloContrato[]>(supabase.from('contrato_modelos').select('id, nome, modalidade, texto, condicoes').eq('ativo', true).order('nome'));
export const lerContratos = (parceriaId: string) => consulta<Contrato[]>(supabase.from('parceria_contratos').select('*').eq('parceria_id', parceriaId).order('created_at', { ascending: false }));
export const proximoNumero = (fazendaId: string) => consulta<string>(supabase.rpc('contrato_proximo_numero', { p_fazenda: fazendaId }));

const um = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const documento = (d: string | null | undefined) => {
  const n = (d ?? '').replace(/\D/g, '');
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return d?.trim() || null;
};
const endereco = (e: any) => [[e?.logradouro, e?.numero].filter(Boolean).join(', '), e?.complemento, e?.bairro, e?.municipio && `${e.municipio}${e.uf ? `/${String(e.uf).trim()}` : ''}`, e?.cep && `CEP ${e.cep}`].filter(Boolean).join(', ') || null;
const mais = (dias: number) => {
  const m = Math.round(dias / 30.4375);
  return m >= 1 && Math.abs(dias - m * 30.4375) <= 1.6 ? ` (${m} ${m === 1 ? 'mês' : 'meses'})` : '';
};

export type DadosParceria = { id: string; pessoaId: string; numero: number; contratoNumero: string | null; modalidade: 'rendimento' | 'apascentamento'; situacao: string; parceiro: string; email: string | null; celular: string | null; fazenda: string; campos: Partial<Record<CampoContrato, string | null>> };

/** Tudo da parceria que entra no contrato. */
export async function lerDadosContrato(parceriaId: string): Promise<DadosParceria> {
  const p = await consulta<any>(supabase.from('parcerias').select('*, pessoa:pessoas ( * ), fazenda:fazendas ( * )').eq('id', parceriaId).single());
  const movs = await consulta<any[]>(
    supabase
      .from('movimentacoes')
      .select('id, itens:movimentacao_itens ( peso_kg, animal:animais ( brinco, numero_interno, sexo, data_nascimento, raca:racas ( nome ) ) )')
      .eq('tipo', 'entrada_parceria')
      .or(`parceria_id.eq.${parceriaId}${p.mov_entrada_id ? `,id.eq.${p.mov_entrada_id}` : ''}`),
  );
  const pes = um<any>(p.pessoa);
  let faz = um<any>(p.fazenda);
  // V297: a parceria pode ter mudado de fazenda com o gado; o contrato continua o da fazenda onde ele entrou (sem aditivo)
  if (p.fazenda_entrada_id && p.fazenda_entrada_id !== p.fazenda_id) {
    faz = (await consulta<any[]>(supabase.from('fazendas').select('*').eq('id', p.fazenda_entrada_id)))[0] ?? faz;
  }
  const animais = movs.flatMap((m) => {
    const its = (m.itens ?? []) as any[];
    // sem peso individual, o sistema guarda a média do item em todos
    const media = its.length > 1 && new Set(its.map((i) => Number(i.peso_kg ?? 0))).size === 1;
    return its.map((i) => {
      const a = um<any>(i.animal) ?? {};
      const sexo = String(a.sexo ?? '').trim() as Sexo;
      return {
        brinco: (a.brinco ?? '').trim() as string,
        numero: a.numero_interno as number,
        sexo,
        idade: a.data_nascimento && (sexo === 'M' || sexo === 'F') ? faixaDaIdade(sexo, Math.max(0, mesesEntre(a.data_nascimento, p.data_entrada))).rotulo : '',
        raca: um<any>(a.raca)?.nome ?? '',
        peso: i.peso_kg != null ? Number(i.peso_kg) : null,
        media,
      };
    });
  });
  animais.sort((a, b) => a.brinco.localeCompare(b.brinco, 'pt-BR', { numeric: true }) || a.numero - b.numero);
  const grupos = new Map<string, number>();
  for (const a of animais) {
    const k = [a.sexo === 'M' ? 'macho(s)' : 'fêmea(s)', a.idade, a.raca].filter(Boolean).join(', ');
    grupos.set(k, (grupos.get(k) ?? 0) + 1);
  }
  const comBrinco = animais.filter((a) => a.brinco).map((a) => a.brinco);
  const semBrinco = animais.length - comBrinco.length;
  const temMedia = animais.some((a) => a.media && a.peso != null);
  const relacao = [
    `Brinco | Sexo | Idade | Raça | Peso de entrada${temMedia ? ' (média)' : ''}`,
    ...animais.map((a) => [a.brinco || `nº ${a.numero} do sistema`, a.sexo === 'M' ? 'Macho' : 'Fêmea', a.idade || '-', a.raca || '-', a.peso != null ? `${formatarNumero(a.peso, 2)} kg` : '-'].join(' | ')),
  ].join('\n');
  const pc = (v: unknown) => (v == null ? null : `${formatarNumero(Number(v), 2).replace(/,00$/, '')}%`);
  const dias = p.data_prevista ? Math.round((Date.parse(p.data_prevista) - Date.parse(p.data_entrada)) / 86400000) : null;
  const pesoTotal = p.peso_entrada_kg != null ? Number(p.peso_entrada_kg) : null;
  return {
    id: p.id,
    pessoaId: p.pessoa_id,
    numero: p.numero,
    contratoNumero: p.contrato_numero,
    modalidade: p.modalidade,
    situacao: p.situacao,
    parceiro: pes?.nome ?? 'Parceiro',
    email: pes?.email?.trim() || null,
    celular: pes?.celular?.trim() || pes?.telefone?.trim() || null,
    fazenda: faz?.razao_social?.trim() || faz?.nome || 'Fazenda',
    campos: {
      'Nº DO CONTRATO': p.contrato_numero,
      PARCEIRO: pes?.nome,
      'CPF/CNPJ DO PARCEIRO': documento(pes?.cpf_cnpj),
      'ENDEREÇO DO PARCEIRO': endereco(pes),
      FAZENDA: faz?.nome,
      'RAZÃO SOCIAL DA FAZENDA': faz?.razao_social?.trim() || faz?.nome,
      'CPF/CNPJ DA FAZENDA': documento(faz?.cpf_cnpj),
      'INSCRIÇÃO DA FAZENDA': faz?.inscricao_estadual,
      'ENDEREÇO DA FAZENDA': endereco(faz),
      CIDADE: faz?.municipio,
      UF: faz?.uf,
      'DATA DE ENTRADA': doBanco(p.data_entrada),
      'DATA DO ACERTO': p.data_prevista ? doBanco(p.data_prevista) : null,
      PRAZO: dias ? `${formatarNumero(dias)} dias${mais(dias)}` : null,
      QUANTIDADE: formatarNumero(p.cabecas_entrada),
      'DESCRIÇÃO DOS ANIMAIS': [...grupos].map(([k, n]) => `${formatarNumero(n)} ${k.replace('(s)', n === 1 ? '' : 's')}`).join('; '),
      BRINCOS: comBrinco.length ? juntarBrincos(comBrinco) + (semBrinco ? ` (${formatarNumero(semBrinco)} sem brinco, identificados pelo nº do sistema)` : '') : 'sem brinco, animais identificados pelo nº do sistema',
      'RELAÇÃO DOS ANIMAIS': relacao,
      'PESO TOTAL': pesoTotal != null ? formatarNumero(pesoTotal, 2) : null,
      'PESO MÉDIO': pesoTotal != null ? formatarNumero(pesoTotal / Math.max(1, p.cabecas_entrada), 2) : null,
      '% GANHO FAZENDA': pc(p.perc_fazenda),
      '% GANHO PARCEIRO': pc(p.perc_parceiro),
      '% CUSTO FAZENDA': pc(p.perc_dieta_fazenda),
      '% CUSTO PARCEIRO': pc(p.perc_dieta_parceiro),
      'QUEM PAGA OS CUSTOS': p.custos_pagos_por === 'fazenda' ? 'a FAZENDA' : p.custos_pagos_por === 'parceiro' ? (p.modalidade === 'apascentamento' ? 'o PROPRIETÁRIO' : 'o PARCEIRO') : null,
      IMPOSTO:
        p.tem_imposto === true
          ? `Sobre o valor total apurado na liquidação incide imposto de ${formatarNumero(Number(p.imposto_perc ?? 0), 2)}%, dividido entre as partes no acerto final. Quem pagar é reembolsado da parte do outro.`
          : p.tem_imposto === false ? 'Não há imposto previsto na liquidação. Se vier a existir, será dividido entre as partes no acerto final.' : null,
      'VALOR POR CABEÇA': p.preco_cab_mes != null ? `R$ ${formatarMoeda(Number(p.preco_cab_mes)).replace(/^R\$\s*/, '')}` : null,
      'DATA DE HOJE': hojeBR(),
    },
  };
}

export async function salvarContrato(p: { parceria: string; numero: string; modelo: string | null; texto: string; novaVersao?: boolean }) {
  return consulta<{ id: string; numero: string }>(supabase.rpc('contrato_salvar', { p: { parceria: p.parceria, numero: p.numero, modelo: p.modelo, texto: p.texto, nova_versao: !!p.novaVersao } }));
}

const SITE = 'https://fazendadigitalcaipira.netlify.app';
export function linkContrato(token: string) {
  const o = enderecoDoSite();
  return `${o && o.startsWith('https://') ? o : SITE}/contrato.html#${token}`;
}
export const mensagemContrato = (d: { parceiro: string; fazenda: string }, c: Contrato) =>
  `Olá, ${d.parceiro}.\n\nSegue o contrato de parceria nº ${c.numero} com ${d.fazenda}.\n\nAbra o link abaixo, digite o seu telefone com DDD (o do nosso cadastro), leia e, estando de acordo, confirme no fim da página:\n${linkContrato(c.token)}\n\nSe houver algo a corrigir, responda esta mensagem.`;

/** Abre o programa de e-mail (ou o WhatsApp) da pessoa já com a mensagem. Tem de ser chamado direto no toque. */
export function abrirEnvio(url: string) {
  const w = globalThis as any;
  if (Platform.OS === 'web' && url.startsWith('mailto:')) w.location.href = url;
  else if (Platform.OS === 'web') w.open(url, '_blank');
  else Linking.openURL(url).catch(() => Alert.alert('Enviar', 'Não consegui abrir o aplicativo. Use "Copiar a mensagem".'));
}

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
export const textoConfirmacao = (c: Contrato) => (c.confirmado_em ? `Confirmado pela internet por ${c.confirmado_nome}, CPF/CNPJ ${documento(c.confirmado_documento)}${c.confirmado_telefone ? `, telefone ${c.confirmado_telefone}` : ''}, em ${dataHora(c.confirmado_em)}${c.confirmado_ip ? ` (IP ${c.confirmado_ip})` : ''}.` : null);
export const quando = dataHora;

export function imprimirContrato(c: Contrato) {
  const w = globalThis as any;
  if (Platform.OS !== 'web' || !w.document) {
    abrirEnvio(linkContrato(c.token));
    return;
  }
  const q = w.document.createElement('iframe');
  q.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  w.document.body.appendChild(q);
  const doc = q.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(htmlContrato(`Contrato ${c.numero.replace(/\//g, '-')}`, c.texto, textoConfirmacao(c)));
  doc.close();
  setTimeout(() => {
    q.contentWindow?.focus();
    q.contentWindow?.print();
    setTimeout(() => q.remove(), 60000);
  }, 300);
}
