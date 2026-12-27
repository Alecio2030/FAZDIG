// Usuários e acessos: perfis, níveis e o agrupamento por pessoa da lista que vem do banco.

export const PERFIS = [
  { valor: 'gerente', rotulo: 'Gerente' },
  { valor: 'escritorio', rotulo: 'Escritório' },
  { valor: 'funcionario', rotulo: 'Funcionário' },
  { valor: 'vaqueiro', rotulo: 'Vaqueiro' },
  { valor: 'admin', rotulo: 'Administrador' },
];

/** V184: o Vaqueiro entra só no Modo Vaqueiro (consulta e lançamentos do campo, funciona sem sinal). */
export const eVaqueiro = (perfil: string | null | undefined) => perfil === 'vaqueiro';

/** Só o administrador do sistema vê e usa: cadastra o Produtor (dono), que depois libera os demais. */
export const PERFIS_ADMIN_SISTEMA = [{ valor: 'dono', rotulo: 'Produtor (dono)' }, ...PERFIS];

/** Dono (o produtor) ou Administrador: vê e faz tudo, libera acessos e faz a cópia de segurança. */
export function eDono(perfil: string | null | undefined): boolean {
  return perfil === 'dono' || perfil === 'admin';
}
// ---------- V250: acessos por operação ----------
/** Cada operação: 'abre' (lança, altera e consulta) ou 'consulta' (só a aba Consultar). Sem a chave = não abre. */
export type NivelOperacao = 'abre' | 'consulta';
export type MapaAcessos = Record<string, NivelOperacao>;

/** Operações do App de Campo (antigo Modo Vaqueiro). Aqui só abre ou não abre. */
export const OPERACOES_CAMPO: { chave: string; titulo: string }[] = [
  { chave: 'contagem', titulo: 'Contagem' },
  { chave: 'vistoria', titulo: 'Vistoria das mangas' },
  { chave: 'trato', titulo: 'Trato do dia' },
  { chave: 'chuva', titulo: 'Chuva' },
  { chave: 'pesagem', titulo: 'Pesagem' },
  { chave: 'transferencia', titulo: 'Transferência' },
  { chave: 'sanidade', titulo: 'Sanidade' },
  { chave: 'nascimento', titulo: 'Nascimento' },
  { chave: 'morte', titulo: 'Morte' },
  { chave: 'sumido', titulo: 'Sumido / Achado' },
  { chave: 'cio', titulo: 'Cio' },
  { chave: 'tarefas', titulo: 'Tarefas' },
  { chave: 'lotes', titulo: 'Lotes (consulta)' },
  { chave: 'animais', titulo: 'Animais (consulta)' },
  { chave: 'mangas', titulo: 'Mangas (consulta)' },
];

/** Sugestões para o nome do perfil (o nome é livre). */
export const SUGESTOES_PERFIL = ['Gerente', 'Capataz', 'Vaqueiro', 'Veterinário', 'Agrônomo', 'Escritório', 'Tratorista', 'Retireiro', 'Motorista'];

type ComAcessos = { perfil?: string | null; modulos?: string[] | null; acessos?: MapaAcessos | null; financeiro?: boolean } | null | undefined;

/**
 * Como a pessoa abre a operação "aba.chave": 'abre', 'consulta' ou null (não abre).
 * Produtor e Administrador abrem tudo. Cadastro sem a marcação por operação (anterior à V250) segue a regra antiga, por aba.
 */
export function nivelOperacao(acesso: ComAcessos, aba: string, chave: string): NivelOperacao | null {
  if (!acesso) return 'abre';
  if (eDono(acesso.perfil)) return 'abre';
  if (acesso.acessos && typeof acesso.acessos === 'object') return acesso.acessos[`${aba}.${chave}`] ?? null;
  if (aba === 'campo') return eVaqueiro(acesso.perfil) ? 'abre' : null;
  if (aba === 'financeiro') return acesso.financeiro === false ? null : 'abre';
  return !acesso.modulos || acesso.modulos.includes(aba) ? 'abre' : null;
}

/** A pessoa abre alguma operação desta aba? */
export function abreAlgoNaAba(acesso: ComAcessos, aba: string, chaves: string[]): boolean {
  return chaves.some((c) => nivelOperacao(acesso, aba, c) !== null);
}

/** Partes do sistema que o Produtor marca para cada pessoa (V127). O Financeiro continua na chave "Vê o Financeiro". */
export const MODULOS_SISTEMA = [
  { valor: 'pecuario', rotulo: 'Pecuária' },
  { valor: 'agricola', rotulo: 'Agrícola' },
  { valor: 'frota', rotulo: 'Frota' },
  { valor: 'mais', rotulo: 'Mais (cadastros)' },
];
export const TODOS_MODULOS = MODULOS_SISTEMA.map((m) => m.valor);

/** A pessoa abre este módulo na fazenda? Sem a marcação gravada (cadastros antigos), abre todos. Dono e administrador abrem tudo. */
export function podeModulo(acesso: { perfil?: string | null; modulos?: string[] | null } | null | undefined, modulo: string): boolean {
  if (!acesso) return true;
  if (eDono(acesso.perfil)) return true;
  return !acesso.modulos || acesso.modulos.includes(modulo);
}

export const NIVEIS = [
  { valor: 'completo', rotulo: 'Completo' },
  { valor: 'lancamento', rotulo: 'Só lançamentos' },
];
export const ROTULO_PERFIL: Record<string, string> = { dono: 'Produtor (dono)', admin: 'Administrador', gerente: 'Gerente', escritorio: 'Escritório', funcionario: 'Funcionário', vaqueiro: 'App de Campo' };
export const ROTULO_NIVEL: Record<string, string> = { completo: 'acesso completo', lancamento: 'só lançamentos' };

export type LinhaAcesso = {
  email: string;
  nome: string | null;
  perfil: string;
  nivel: string;
  ativo: boolean;
  /** vê o Financeiro (só vem do banco a partir da V122) */
  financeiro?: boolean | null;
  /** módulos do sistema que abre (V127); null = todos */
  modulos?: string[] | null;
  /** V250 */
  cargo?: string | null;
  acessos?: MapaAcessos | null;
  fazenda_id: string;
  fazenda: string;
  situacao: 'conta' | 'convite';
  sou_eu: boolean;
  /** V259: é o Produtor Master do Grupo / foi excluído (some da lista, continua na Auditoria) */
  master?: boolean | null;
  excluido?: boolean | null;
};

export type Pessoa = {
  email: string;
  nome: string | null;
  perfil: string;
  nivel: string;
  financeiro: boolean;
  /** módulos do sistema que abre; null = todos (cadastro anterior à V127) */
  modulos: string[] | null;
  /** V250: nome do perfil e acesso por operação (null = cadastro antigo) */
  cargo: string | null;
  acessos: MapaAcessos | null;
  fazendaIds: string[];
  fazendas: string[];
  /** conta: já entrou no app; convite: liberado, falta criar a conta; bloqueado: sem nenhuma fazenda ativa */
  situacao: 'conta' | 'convite' | 'bloqueado';
  souEu: boolean;
  /** V259 */
  master: boolean;
  excluido: boolean;
};

/** Junta as linhas (uma por fazenda) numa pessoa por e-mail. */
export function agruparPorPessoa(linhas: LinhaAcesso[]): Pessoa[] {
  const mapa = new Map<string, LinhaAcesso[]>();
  for (const l of linhas) {
    const chave = (l.email ?? '').toLowerCase();
    mapa.set(chave, [...(mapa.get(chave) ?? []), l]);
  }
  const pessoas: Pessoa[] = [];
  for (const [email, ls] of mapa) {
    const ativas = ls.filter((l) => l.ativo);
    const base = ativas[0] ?? ls[0];
    pessoas.push({
      email,
      nome: ls.find((l) => l.nome)?.nome ?? null,
      perfil: ls.some((l) => l.perfil === 'dono') ? 'dono' : base.perfil,
      nivel: base.nivel,
      financeiro: ls.some((l) => l.perfil === 'dono' || l.perfil === 'admin') || (base.financeiro ?? base.perfil === 'escritorio'),
      modulos: base.modulos ?? null,
      cargo: base.cargo ?? null,
      acessos: base.acessos && typeof base.acessos === 'object' ? base.acessos : null,
      fazendaIds: ativas.map((l) => l.fazenda_id),
      fazendas: ativas.map((l) => l.fazenda).sort((a, b) => a.localeCompare(b)),
      situacao: ativas.length === 0 ? 'bloqueado' : ls.every((l) => l.situacao === 'convite') ? 'convite' : 'conta',
      souEu: ls.some((l) => l.sou_eu),
      master: ls.some((l) => l.master === true),
      excluido: ls.every((l) => l.excluido === true),
    });
  }
  return pessoas.sort((a, b) => (a.nome ?? a.email).localeCompare(b.nome ?? b.email));
}

export function situacaoTexto(p: Pessoa): string {
  if (p.souEu) return 'Você';
  if (p.excluido) return 'Acesso excluído';
  if (p.situacao === 'convite') return 'Aguardando criar a conta no app';
  if (p.situacao === 'bloqueado') return 'Acesso bloqueado';
  return 'Com acesso';
}

// ---------- V259: níveis de acesso ----------
/**
 * sistema: o Master do sistema (cadastra o Produtor Master);
 * master: o Produtor Master do Grupo (cadastra todos; bloqueia e exclui todos);
 * produtor: pode tudo (cadastra Produtor, Administrador e Usuário; bloqueia e exclui Administradores e Usuários);
 * admin: cadastra e altera os Usuários; usuario: acessos marcados nas abas.
 */
export type Papel = 'sistema' | 'master' | 'produtor' | 'admin' | 'usuario';

export const ROTULO_PAPEL: Record<Papel, string> = {
  sistema: 'Master do sistema',
  master: 'Produtor Master',
  produtor: 'Produtor',
  admin: 'Administrador',
  usuario: 'Usuário',
};

export function papelDaPessoa(p: Pessoa): Papel {
  if (p.master) return 'master';
  if (p.perfil === 'dono') return 'produtor';
  if (p.perfil === 'admin') return 'admin';
  return 'usuario';
}

/** Quem pode alterar o acesso de quem (a mesma regra do banco, função pode_mexer_acesso). */
export function podeMexer(eu: Papel | null, alvo: Papel | null): boolean {
  if (eu === 'sistema') return alvo !== 'sistema';
  if (eu === 'master') return alvo === null || alvo === 'produtor' || alvo === 'admin' || alvo === 'usuario';
  if (eu === 'produtor') return alvo === null || alvo === 'admin' || alvo === 'usuario';
  if (eu === 'admin') return alvo === null || alvo === 'usuario';
  return false;
}

/** Bloquear e excluir: só o Master do sistema, o Produtor Master e os Produtores. */
export const podeBloquear = (eu: Papel | null) => eu === 'sistema' || eu === 'master' || eu === 'produtor';

/** Tipos que cada um cadastra. */
export function tiposQueCadastra(eu: Papel | null): { valor: string; rotulo: string }[] {
  const t: { valor: string; rotulo: string }[] = [];
  if (eu === 'sistema') t.push({ valor: 'master', rotulo: 'Produtor Master' });
  if (eu === 'sistema' || eu === 'master' || eu === 'produtor') t.push({ valor: 'dono', rotulo: 'Produtor' }, { valor: 'admin', rotulo: 'Administrador' });
  t.push({ valor: 'usuario', rotulo: 'Usuário' });
  return t;
}

/** V137: funções que só existem nas fazendas (fora do Administrativo e do Particular). */
export const FORA_ADM = ['vendas', 'notas', 'notas_recebidas'];
export const FORA_PARTICULAR = ['vendas', 'notas', 'notas_recebidas', 'imobilizado', 'plano', 'tipos', 'transferencias'];
