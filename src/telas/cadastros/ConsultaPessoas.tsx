import React, { useCallback, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Busca from '../../componentes/Busca';
import Escolha from '../../componentes/Escolha';
import Linha from '../../componentes/Linha';
import Resumo from '../../componentes/Resumo';
import ResultadoBusca from '../../componentes/ResultadoBusca';
import { consulta, supabase } from '../../lib/supabase';
import { somenteDigitos } from '../../lib/formatos';
import { limparBusca, padraoDigitos, useBusca } from '../../lib/useBusca';
import { ROTULO_TIPO_PESSOA, TIPOS_PESSOA } from '../../lib/pessoas';
import type { NavPilha } from '../../navegacao/rotas';

const MAXIMO = 20;

/** Consultar pessoas pelo nome, nome fantasia ou CPF/CNPJ. Não lista o cadastro inteiro. */
export default function ConsultaPessoas() {
  const navegacao = useNavigation<NavPilha>();
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState<string[]>(['todos']);
  const [total, setTotal] = useState<number | null>(null);
  const termo = limparBusca(busca);

  useFocusEffect(
    useCallback(() => {
      supabase.from('pessoas').select('id', { count: 'exact', head: true }).then(({ count }) => setTotal(count ?? 0));
    }, []),
  );

  const buscar = useCallback(
    async (t: string) => {
      const partes = [`nome.ilike.*${t}*`, `nome_fantasia.ilike.*${t}*`];
      const dig = somenteDigitos(t);
      if (dig.length >= 3) partes.push(`cpf_cnpj.ilike.${padraoDigitos(dig)}`);
      let q = supabase
        .from('pessoas')
        .select('id, nome, nome_fantasia, tipos, cpf_cnpj, rg_ie, celular, telefone, email, logradouro, numero, complemento, bairro, cep, municipio, uf, ativo, agencia, agencia_local, banco_numero')
        .or(partes.join(','))
        .order('nome')
        .limit(MAXIMO + 1);
      if (tipo[0] !== 'todos') q = q.contains('tipos', [tipo[0]]);
      // V284: só os dados cadastrais; o que cada fornecedor vendeu fica em Compras e no Cadastro de insumos
      return consulta<any[]>(q);
    },
    [tipo],
  );
  const { achados, buscando, erro } = useBusca(termo, buscar, { listarTudo: true });

  return (
    <>
      {total !== null && <Resumo esquerda={total === 1 ? '1 empresa ou pessoa cadastrada' : `${total} empresas e pessoas cadastradas`} />}
      <Busca valor={busca} aoMudar={setBusca} dica="Nome, nome fantasia ou CPF/CNPJ" />
      <Escolha opcoes={[{ valor: 'todos', rotulo: 'Todos' }, ...TIPOS_PESSOA]} valor={tipo} aoMudar={setTipo} />
      <ResultadoBusca
        termo={termo}
        achados={achados}
        buscando={buscando}
        erro={erro}
        maximo={MAXIMO}
        dica="Digite o nome ou o CPF/CNPJ. Os botões acima filtram pelo tipo. Tocando no resultado, abre o cadastro."
        refinar="do nome"
        item={(p: any) => (
          <Linha
            key={p.id}
            titulo={p.nome}
            inativo={!p.ativo}
            linhas={[
              p.nome_fantasia ? `Nome fantasia: ${p.nome_fantasia}` : null,
              (p.tipos ?? []).map((t: string) => ROTULO_TIPO_PESSOA[t] ?? t).join(', ') || null,
              (p.tipos ?? []).includes('banco') ? [p.banco_numero ? `banco ${p.banco_numero}` : null, p.agencia ? `ag. ${p.agencia}` : null, p.agencia_local].filter(Boolean).join('   ') || null : null,
              [p.cpf_cnpj ? `CPF/CNPJ: ${p.cpf_cnpj}` : null, p.rg_ie ? `RG/IE: ${p.rg_ie}` : null].filter(Boolean).join('   ') || null,
              [p.celular, p.telefone, p.email].filter(Boolean).join('   ') || null,
              [[p.logradouro, p.numero, p.complemento].filter(Boolean).join(', '), p.bairro, [p.municipio, p.uf?.trim()].filter(Boolean).join('/'), p.cep ? `CEP ${p.cep}` : null].filter(Boolean).join(' · ') || null,
            ]}
            onPress={() => navegacao.navigate('PessoaForm', { id: p.id })}
          />
        )}
      />
    </>
  );
}
