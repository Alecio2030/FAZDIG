// V236: impressão de relações (pelo navegador do computador). A tela do app rola dentro de uma caixa,
// por isso o Ctrl+P do navegador só pega a primeira folha: aqui a relação é montada numa página própria,
// com todas as linhas, e vai direto para a janela de impressão (dá para escolher "Salvar como PDF").
import { Platform } from 'react-native';
import { Alert } from './alerta';
import { doBanco, hojeBanco } from './datas';
import { formatarMoeda } from './formatos';
import { origemTitulo, saldoTitulo, um, type TipoTitulo, type Titulo } from './titulos';
import { comSigla } from './numeroCompra';
import { linhasImpressao, type GrupoNotas } from './notasTitulos';

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export type Coluna = { titulo: string; direita?: boolean };

/** Imprime uma tabela simples: título, subtítulo, colunas, linhas e quadro de totais. */
export function imprimirTabela(p: { titulo: string; subtitulo?: string; colunas: Coluna[]; linhas: (string | number | null)[][]; /** V307: relação dividida: o título da seção uma vez e as linhas dela */ secoes?: { titulo: string; linhas: (string | number | null)[][] }[]; paisagem?: boolean; totais?: [string, string][]; rodape?: string }) {
  const w = globalThis as any; // sem os tipos do navegador no projeto (igual a lib/web.ts)
  if (Platform.OS !== 'web' || !w.document) {
    Alert.alert('Imprimir', 'A impressão é feita pelo computador: abra o sistema no navegador do PC e toque em Imprimir.');
    return;
  }
  const agora = new Date();
  const corpo = (ls: (string | number | null)[][]) => ls.map((l) => `<tr>${l.map((v, i: number) => `<td${p.colunas[i]?.direita ? ' class="d"' : ''}>${esc(v)}</td>`).join('')}</tr>`).join('');
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(p.titulo)}</title>
<style>
  @page { size: A4${p.paisagem ? ' landscape' : ''}; margin: 12mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #222; margin: 0; }
  h1 { font-size: 14pt; margin: 0 0 2px; }
  .sub { color: #555; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; border-bottom: 1.5px solid #333; padding: 4px 5px; font-size: 9.5pt; }
  td { border-bottom: 1px solid #ddd; padding: 3px 5px; vertical-align: top; }
  .d { text-align: right; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  .sec td { font-weight: bold; font-size: 11.5pt; border-bottom: 1.5px solid #333; padding-top: 12px; }
  thead { display: table-header-group; }
  .tot { margin-top: 10px; display: flex; gap: 24px; justify-content: flex-end; font-weight: bold; }
  .tot span { color: #555; font-weight: normal; margin-right: 6px; }
  .rod { margin-top: 10px; color: #777; font-size: 8.5pt; }
</style></head><body>
<h1>${esc(p.titulo)}</h1>
<div class="sub">${esc(p.subtitulo ?? '')}${p.subtitulo ? ' · ' : ''}Impresso em ${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
<table><thead><tr>${p.colunas.map((c) => `<th${c.direita ? ' class="d"' : ''}>${esc(c.titulo)}</th>`).join('')}</tr></thead>
<tbody>${corpo(p.linhas)}${(p.secoes ?? []).map((s) => `<tr class="sec"><td colspan="${p.colunas.length}">${esc(s.titulo)}</td></tr>${corpo(s.linhas)}`).join('')}</tbody></table>
${p.totais?.length ? `<div class="tot">${p.totais.map(([r, v]) => `<div><span>${esc(r)}</span>${esc(v)}</div>`).join('')}</div>` : ''}
${p.rodape ? `<div class="rod">${esc(p.rodape)}</div>` : ''}
</body></html>`;
  // página própria num quadro escondido: imprime todas as folhas, sem depender de janela nova (bloqueio de pop-up)
  const quadro = w.document.createElement('iframe');
  quadro.style.position = 'fixed';
  quadro.style.right = '0';
  quadro.style.bottom = '0';
  quadro.style.width = '0';
  quadro.style.height = '0';
  quadro.style.border = '0';
  w.document.body.appendChild(quadro);
  const doc = quadro.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    quadro.contentWindow?.focus();
    quadro.contentWindow?.print();
    setTimeout(() => quadro.remove(), 60000);
  }, 300);
}

/** Imprime uma relação de títulos do Contas a pagar / a receber, com os totais em aberto. */
export function imprimirTitulos(titulo: string, titulos: Titulo[], tipo: TipoTitulo, subtitulo?: string) {
  const r = tipo === 'receber';
  const hoje = hojeBanco();
  const abertos = titulos.filter((t) => t.situacao === 'aberto' || t.situacao === 'parcial');
  const vencido = abertos.filter((t) => t.data_vencimento < hoje).reduce((s, t) => s + saldoTitulo(t), 0);
  const total = abertos.reduce((s, t) => s + saldoTitulo(t), 0);
  const pagos = titulos.filter((t) => t.situacao === 'pago');
  const situacao = (t: Titulo) =>
    t.situacao === 'pago' ? (r ? 'Recebido' : 'Pago') : t.situacao === 'parcial' ? (r ? 'Recebido em parte' : 'Pago em parte') : t.situacao === 'cancelado' ? 'Cancelado' : t.data_vencimento < hoje ? 'Vencido' : 'Em aberto';
  imprimirTabela({
    titulo,
    subtitulo: subtitulo ?? (r ? 'Contas a receber' : 'Contas a pagar'),
    colunas: [
      { titulo: r ? 'Cliente' : 'Fornecedor' },
      { titulo: 'Nº' },
      { titulo: 'Descrição / documento' },
      { titulo: 'Origem' },
      { titulo: 'Vencimento' },
      { titulo: 'Valor', direita: true },
      { titulo: 'Saldo', direita: true },
      { titulo: 'Situação' },
    ],
    linhas: titulos.map((t) => [
      um(t.pessoa)?.nome ?? '—',
      t.numero,
      [comSigla(t.descricao, { id: t.fazenda_id }), t.documento ? `Doc. ${t.documento}` : null].filter(Boolean).join(' · '),
      origemTitulo(t),
      doBanco(t.data_vencimento),
      formatarMoeda(Number(t.valor)),
      formatarMoeda(t.situacao === 'pago' || t.situacao === 'cancelado' ? 0 : saldoTitulo(t)),
      situacao(t),
    ]),
    totais: [
      ['Vencidos:', formatarMoeda(vencido)],
      ['A vencer:', formatarMoeda(total - vencido)],
      [`Total em aberto (${abertos.length}):`, formatarMoeda(total)],
      ...(pagos.length ? ([[`${r ? 'Já recebidos' : 'Já pagos'} (${pagos.length}):`, formatarMoeda(pagos.reduce((s, t) => s + Number(t.valor), 0))]] as [string, string][]) : []),
    ],
  });
}

/** V307: contas pelo fornecedor (ou cliente): o nome uma vez no cabeçalho; por nota: compra, NF, data, valor e as parcelas. */
export function imprimirNotas(grupos: GrupoNotas[], tipo: TipoTitulo, subtitulo?: string) {
  const r = tipo === 'receber';
  const um1 = grupos.length === 1 ? grupos[0] : null;
  const soma = (c: 'aberto' | 'vencido' | 'pago') => grupos.reduce((s, g) => s + g[c], 0);
  imprimirTabela({
    titulo: um1 ? um1.nome : `${r ? 'Contas a receber por cliente' : 'Contas a pagar por fornecedor'}`,
    subtitulo: subtitulo ?? (r ? 'Contas a receber' : 'Contas a pagar'),
    paisagem: true,
    colunas: [
      { titulo: r ? 'Nº da venda' : 'Nº da compra' },
      { titulo: 'Nº da NF' },
      { titulo: 'Data da NF' },
      { titulo: 'Valor da NF', direita: true },
      { titulo: 'Parcela' },
      { titulo: 'Vencimento' },
      { titulo: 'Valor da parcela', direita: true },
      { titulo: r ? 'Recebimento' : 'Pagamento' },
    ],
    linhas: um1 ? linhasImpressao(um1) : [],
    secoes: um1 ? undefined : grupos.map((g) => ({ titulo: `${g.nome} · em aberto ${formatarMoeda(g.aberto)}`, linhas: linhasImpressao(g) })),
    totais: [
      [r ? 'Recebido:' : 'Pago:', formatarMoeda(soma('pago'))],
      ['Vencidos:', formatarMoeda(soma('vencido'))],
      ['A vencer:', formatarMoeda(soma('aberto') - soma('vencido'))],
      ['Total em aberto:', formatarMoeda(soma('aberto'))],
    ],
  });
}
