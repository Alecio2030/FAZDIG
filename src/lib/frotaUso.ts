// V229: Frota › Uso de veículos e máquinas (uso próprio, cedido a terceiro, serviço de terceiro e particular).
import { consulta, supabase } from './supabase';
import { formatarMoeda, formatarNumero } from './formatos';

export type TipoUso = 'proprio' | 'cedido' | 'terceiro' | 'particular';

export const TIPOS_USO: { valor: TipoUso; rotulo: string; explica: string }[] = [
  { valor: 'proprio', rotulo: 'Uso próprio', explica: 'Bem da fazenda no serviço da fazenda. Só registra (km/horas por centro de custo): o combustível e a manutenção já estão na fazenda.' },
  { valor: 'cedido', rotulo: 'Cedido a terceiro', explica: 'Bem da fazenda emprestado ou alugado. A cobrança é ressarcimento: vai ao Contas a receber, a crédito das contas de combustível e manutenção do bem. Sem cobrança, só registra.' },
  { valor: 'terceiro', rotulo: 'Serviço de terceiro', explica: 'Máquina ou veículo de outro trabalhando para a fazenda: despesa no centro de custo e Contas a pagar.' },
  { valor: 'particular', rotulo: 'Particular', explica: 'Bem da fazenda em uso particular. Ressarcido: Contas a receber, a crédito das contas de combustível e manutenção. Não ressarcido (empréstimo a amigo ou funcionário): só registro, sem lançamento.' },
];
export const ROTULO_TIPO_USO: Record<string, string> = Object.fromEntries(TIPOS_USO.map((t) => [t.valor, t.rotulo]));

export const NIVEIS_TANQUE = ['reserva', '1/4', '1/2', '3/4', 'cheio'].map((v) => ({ valor: v, rotulo: v === 'reserva' ? 'Reserva' : v === 'cheio' ? 'Cheio' : v }));

/** Formas de cobrar. A de km ou hora segue o medidor do bem. */
export function opcoesCobranca(tipo: TipoUso, medidor: string): { valor: string; rotulo: string }[] {
  const porUso = medidor === 'horas' ? { valor: 'hora', rotulo: 'Por hora' } : medidor === 'km' ? { valor: 'km', rotulo: 'Por km' } : null;
  if (tipo === 'particular')
    return [
      { valor: 'combustivel', rotulo: 'Só o combustível' },
      ...(porUso ? [{ valor: porUso.valor, rotulo: `Custo total ${medidor === 'horas' ? 'por hora' : 'por km'}` }] : []),
      { valor: 'fechado', rotulo: 'Valor fechado' },
    ];
  return [
    ...(tipo === 'cedido' ? [{ valor: 'sem', rotulo: 'Sem cobrança' }, { valor: 'combustivel', rotulo: 'Só o combustível' }] : []),
    ...(porUso ? [porUso] : []),
    { valor: 'diaria', rotulo: 'Por diária' },
    { valor: 'fechado', rotulo: 'Valor fechado' },
  ];
}

export type CustoUnitario = {
  medidor: string;
  rodado: number | null;
  fonte: string;
  combustivel: number | null;
  manutencao: number | null;
  depreciacao: number | null;
  total: number;
};

/** Custo do bem por km ou por hora: combustível, manutenção e depreciação (12 meses). */
export async function custoUnitario(veiculoId: string): Promise<CustoUnitario | null> {
  const d = await consulta<any>(supabase.rpc('frota_custo_unitario', { p_veiculo: veiculoId }));
  if (!d) return null;
  const N = (v: any) => (v == null ? null : Number(v));
  return { ...d, rodado: N(d.rodado), combustivel: N(d.combustivel), manutencao: N(d.manutencao), depreciacao: N(d.depreciacao), total: Number(d.total ?? 0) };
}

export function textoCusto(c: CustoUnitario | null): string | null {
  if (!c || !(c.total > 0)) return null;
  const u = c.medidor === 'horas' ? 'h' : 'km';
  const p = [
    c.combustivel ? `combustível ${formatarNumero(c.combustivel, 2)}` : null,
    c.manutencao ? `manutenção ${formatarNumero(c.manutencao, 2)}` : null,
    c.depreciacao ? `depreciação ${formatarNumero(c.depreciacao, 2)}` : null,
  ].filter(Boolean);
  return `Custo do bem: ${formatarMoeda(c.total)} por ${u} (${p.join(' + ')})${c.fonte === 'cadastro' ? ', pelo cadastro do Imobilizado' : ', pelos últimos 12 meses'}.`;
}

// ---------- data e hora (o banco guarda com fuso; a tela mostra no horário de Brasília) ----------
const FUSO = 'America/Sao_Paulo';

/** dd/mm/aaaa e hh:mm agora, no horário de Brasília. */
export function agoraBR(): { data: string; hora: string } {
  return partesBR(new Date().toISOString());
}

/** timestamptz do banco -> { data: dd/mm/aaaa, hora: hh:mm } no horário de Brasília. */
export function partesBR(iso: string | null | undefined): { data: string; hora: string } {
  if (!iso) return { data: '', hora: '' };
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { data: `${p.day}/${p.month}/${p.year}`, hora: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

/** dd/mm/aaaa + hh:mm (Brasília) -> texto que o banco entende. */
export function paraTimestamp(data: string, hora: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data);
  if (!m) return null;
  const h = /^\d{2}:\d{2}$/.test(hora) ? hora : '00:00';
  return `${m[3]}-${m[2]}-${m[1]}T${h}:00-03:00`;
}

/** Dias corridos entre a saída e o retorno, contando o primeiro (mínimo 1). */
export function diasEntre(ini: string | null, fim: string | null): number | null {
  if (!ini || !fim) return null;
  const a = Date.parse(ini.slice(0, 10));
  const b = Date.parse(fim.slice(0, 10));
  if (isNaN(a) || isNaN(b) || b < a) return null;
  return Math.round((b - a) / 86400000) + 1;
}

/** Último preço usado para o mesmo bem (ou terceiro) e a mesma forma de cobrar, para sugerir. */
export async function ultimoPreco(fazendaId: string, cobranca: string, veiculoId: string | null, pessoaId: string | null, bemTerceiro: string | null): Promise<number | null> {
  let q = supabase.from('frota_usos').select('preco').eq('fazenda_id', fazendaId).eq('cobranca', cobranca).not('preco', 'is', null).order('inicio_em', { ascending: false }).limit(1);
  if (veiculoId) q = q.eq('veiculo_id', veiculoId);
  else if (pessoaId) {
    q = q.eq('pessoa_id', pessoaId);
    if (bemTerceiro) q = q.ilike('bem_terceiro', bemTerceiro);
  } else return null;
  const d = await consulta<any[]>(q);
  return d[0]?.preco != null ? Number(d[0].preco) : null;
}
