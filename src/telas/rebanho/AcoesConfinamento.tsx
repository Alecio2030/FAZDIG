import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Aviso from '../../componentes/Aviso';
import Botao from '../../componentes/Botao';
import Campo from '../../componentes/Campo';
import CampoData from '../../componentes/CampoData';
import CampoManga from '../../componentes/CampoManga';
import Escolha from '../../componentes/Escolha';
import SeletorAnimais from '../../componentes/SeletorAnimais';
import SeletorLista, { type ItemLista } from '../../componentes/SeletorLista';
import { consulta, supabase, traduzirErro } from '../../lib/supabase';
import { dataValida, doBanco, hojeBR, paraBanco } from '../../lib/datas';
import { formatarNumero } from '../../lib/formatos';
import { codigoDoLote } from '../../lib/lotes';
import { perguntar } from '../../lib/perguntar';
import { DIAS_ADAPTACAO, FASES_CONF, textoFase, textoSexoLote, type FaseConf } from '../../lib/confinamento';
import { cores, tam } from '../../tema';

type Props = {
  fazendaId: string;
  lote: { id: string; sexo: string | null; mangaId: string | null; fase: FaseConf | null; adaptacaoEm: string | null; dias: number | null; fechadoEm: string | null; parceria: boolean; donoId: string | null; codigo: string };
  cabecas: number;
  sigla?: string | null;
  /** terminou: relê o lote e mostra o aviso */
  aoConcluir: (aviso: string) => void;
};

const QUAIS = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'escolher', rotulo: 'Escolher pelo brinco' },
  { valor: 'quantidade', rotulo: 'Por quantidade' },
];

/** V265 · Fase do confinamento (Adaptação → Fechado) e transferências entre lotes e mangas/currais. */
export default function AcoesConfinamento({ fazendaId, lote, cabecas, sigla, aoConcluir }: Props) {
  const [painel, setPainel] = useState<'fechar' | 'curral' | 'lote' | null>(null);
  const [data, setData] = useState(hojeBR());
  const [manga, setManga] = useState<string | null>(null);
  const [quais, setQuais] = useState<string[]>(['todos']);
  const [animais, setAnimais] = useState<string[]>([]);
  const [qtd, setQtd] = useState('');
  const [sexo, setSexo] = useState<string[]>([]);
  const [destino, setDestino] = useState<string[]>(['existente']);
  const [loteDest, setLoteDest] = useState<string | null>(null);
  const [faseNova, setFaseNova] = useState<string[]>(['fechado']);
  const [dias, setDias] = useState(String(DIAS_ADAPTACAO));
  const [descricao, setDescricao] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => setPainel(null), [lote.id]);

  function abrir(p: typeof painel, parte?: boolean) {
    setErro(null);
    setData(hojeBR());
    setManga(null);
    setQuais([parte ? 'escolher' : 'todos']);
    setAnimais([]);
    setQtd('');
    setSexo([]);
    setLoteDest(null);
    setDestino([parte ? 'novo' : 'existente']);
    setFaseNova(['fechado']);
    setDescricao('');
    setPainel(painel === p && !parte ? null : p);
  }

  const carregarLotes = useCallback(async (): Promise<ItemLista[]> => {
    const ls = await consulta<any[]>(
      supabase
        .from('lotes')
        .select('id, numero, prefixo, descricao, sexo, finalidade, conf_fase, conf_adaptacao_em, conf_adaptacao_dias, conf_fechado_em, proprietario, pessoa_terceiro_id, manga:areas!lotes_manga_id_fkey ( nome )')
        .eq('fazenda_id', fazendaId)
        .eq('situacao', 'ativo')
        .neq('id', lote.id)
        .order('numero'),
    );
    return ls
      .filter((l) => (l.proprietario === 'terceiro' ? l.pessoa_terceiro_id : null) === lote.donoId) // gado de donos diferentes não se junta
      .map((l) => {
        const m = Array.isArray(l.manga) ? l.manga[0] : l.manga;
        return {
          id: l.id,
          titulo: codigoDoLote(l, sigla) + (l.descricao ? ` – ${l.descricao}` : ''),
          detalhe: [textoSexoLote(l.sexo), textoFase(l), m?.nome].filter(Boolean).join(' · '),
        };
      });
  }, [fazendaId, lote.id, lote.donoId, sigla]);

  async function rodar(f: () => Promise<string>) {
    setErro(null);
    if (!dataValida(data)) return setErro('Informe a data.');
    setSalvando(true);
    try {
      const aviso = await f();
      setPainel(null);
      aoConcluir(aviso);
    } catch (e) {
      setErro(traduzirErro(e));
    } finally {
      setSalvando(false);
    }
  }

  const fechar = () =>
    rodar(async () => {
      await consulta(supabase.rpc('confinamento_mudar_fase', { p: { lote: lote.id, fase: 'fechado', data: paraBanco(data), manga } }));
      return `Lote ${lote.codigo} passou para Fechado em ${data}. Dieta, pesagens${lote.parceria ? ' e parceria' : ''} continuam nele. Confira se a dieta já é a final.`;
    });

  async function voltarAdaptacao() {
    if (!(await perguntar('Voltar para Adaptação', `O lote ${lote.codigo} volta para a fase de Adaptação, com a data de início que já tinha. Usar só para corrigir engano.`, 'Voltar para Adaptação', 'Cancelar'))) return;
    rodar(async () => {
      await consulta(supabase.rpc('confinamento_mudar_fase', { p: { lote: lote.id, fase: 'adaptacao' } }));
      return `Lote ${lote.codigo} voltou para Adaptação.`;
    });
  }

  function trocarCurral() {
    if (!manga) return setErro('Escolha a manga ou o curral de destino.');
    rodar(async () => {
      await consulta(supabase.rpc('lancar_movimentacao', { p: { tipo: 'transferencia_manga', fazenda: fazendaId, data: paraBanco(data), lote_origem: lote.id, manga_destino: manga } }));
      return `Lote ${lote.codigo} transferido de manga/curral em ${data}.`;
    });
  }

  function transferir() {
    const n = Number(qtd);
    if (quais[0] === 'escolher' && !animais.length) return setErro('Marque pelo menos um animal.');
    if (quais[0] === 'quantidade' && (!n || n > cabecas)) return setErro(`Informe de 1 a ${formatarNumero(cabecas)} cabeças.`);
    if (destino[0] === 'existente' && !loteDest) return setErro('Escolha o lote de destino.');
    if (destino[0] === 'novo' && faseNova[0] === 'adaptacao' && !(Number(dias) >= 1 && Number(dias) <= 90)) return setErro('Dias de adaptação: de 1 a 90.');
    rodar(async () => {
      const r = await consulta<any>(
        supabase.rpc('confinamento_transferir', {
          p: {
            lote: lote.id,
            data: paraBanco(data),
            todos: quais[0] === 'todos',
            animais: quais[0] === 'escolher' ? animais : [],
            quantidade: quais[0] === 'quantidade' ? n : null,
            sexo: quais[0] === 'quantidade' ? sexo[0] ?? null : null,
            destino: destino[0] === 'existente' ? loteDest : null,
            novo: destino[0] === 'novo' ? { fase: faseNova[0], dias: faseNova[0] === 'adaptacao' ? Number(dias) : null, descricao: descricao.trim() || null } : null,
            manga,
          },
        }),
      );
      const cod = codigoDoLote(r, sigla);
      return (
        `${formatarNumero(r.cabecas)} ${r.cabecas === 1 ? 'animal transferido' : 'animais transferidos'} para o lote ${cod}${r.novo ? ' (aberto agora)' : ''}.` +
        (r.origem_vazia ? ` O lote ${lote.codigo} ficou vazio e foi extinto sozinho.` : '') +
        (r.tem_dieta ? '' : ` O lote ${cod} ainda não tem dieta com trato automático: informe em Pecuário › Dietas.`)
      );
    });
  }

  const linhaBotoes = (titulo: string, acao: () => void) => (
    <View style={estilos.linha}>
      <View style={{ flex: 1 }}>
        <Botao titulo={titulo} onPress={acao} carregando={salvando} />
      </View>
      <View style={{ flex: 1 }}>
        <Botao titulo="Cancelar" tipo="secundario" onPress={() => setPainel(null)} />
      </View>
    </View>
  );

  return (
    <View style={estilos.caixa}>
      {erro && <Aviso tipo="erro" texto={erro} />}

      {lote.fase === 'adaptacao' && <Botao titulo="Passar para lote Fechado" onPress={() => abrir('fechar')} />}
      {painel === 'fechar' && (
        <View style={estilos.painel}>
          <Text style={estilos.nota}>
            O lote inteiro muda de fase e continua com o mesmo número{lote.adaptacaoEm ? ` (em adaptação desde ${doBanco(lote.adaptacaoEm)})` : ''}: dieta, pesagens{lote.parceria ? ', parceria' : ''} e custos seguem nele.
          </Text>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
          <CampoManga rotulo="Mudar também de manga/curral (opcional)" fazendaId={fazendaId} valorId={manga} aoMudar={setManga} />
          {linhaBotoes('Passar para Fechado', fechar)}
          {cabecas > 1 && (
            <Text style={estilos.link} onPress={() => abrir('lote', true)}>
              Só parte dos animais vai para Fechado
            </Text>
          )}
        </View>
      )}

      {cabecas > 0 && (
        <View style={estilos.linha}>
          <View style={{ flex: 1 }}>
            <Botao titulo="Trocar de manga/curral" tipo="secundario" onPress={() => abrir('curral')} />
          </View>
          <View style={{ flex: 1 }}>
            <Botao titulo="Transferir para outro lote" tipo="secundario" onPress={() => abrir('lote')} />
          </View>
        </View>
      )}

      {painel === 'curral' && (
        <View style={estilos.painel}>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
          <CampoManga rotulo="Para a manga/curral *" fazendaId={fazendaId} valorId={manga} aoMudar={setManga} />
          <Text style={estilos.nota}>Vai o lote inteiro. Para mudar só alguns animais, use Transferir para outro lote e informe o curral.</Text>
          {linhaBotoes('Transferir', trocarCurral)}
        </View>
      )}

      {painel === 'lote' && (
        <View style={estilos.painel}>
          <CampoData rotulo="Data *" valor={data} aoMudar={setData} />
          <Escolha rotulo="Quais animais" opcoes={QUAIS} valor={quais} aoMudar={setQuais} />
          {quais[0] === 'escolher' && <SeletorAnimais loteId={lote.id} valor={animais} aoMudar={setAnimais} />}
          {quais[0] === 'quantidade' && (
            <>
              <Campo rotulo="Cabeças *" value={qtd} onChangeText={(t) => setQtd(t.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" ajuda="O sistema escolhe primeiro os sem brinco." />
              {!lote.sexo && (
                <Escolha
                  rotulo="Sexo"
                  opcoes={[
                    { valor: 'M', rotulo: 'Machos' },
                    { valor: 'F', rotulo: 'Fêmeas' },
                  ]}
                  valor={sexo}
                  aoMudar={(v) => setSexo(sexo[0] === v[0] ? [] : v)}
                />
              )}
            </>
          )}
          <Escolha
            rotulo="Para"
            opcoes={[
              { valor: 'existente', rotulo: 'Lote já aberto' },
              { valor: 'novo', rotulo: 'Lote novo' },
            ]}
            valor={destino}
            aoMudar={setDestino}
          />
          {destino[0] === 'existente' ? (
            <SeletorLista rotulo="Lote de destino *" valorId={loteDest} aoMudar={setLoteDest} carregar={carregarLotes} vazio="Nenhum outro lote do mesmo dono aberto nesta fazenda. Use Lote novo." />
          ) : (
            <>
              <Escolha rotulo="O lote novo é de" opcoes={FASES_CONF} valor={faseNova} aoMudar={setFaseNova} />
              {faseNova[0] === 'adaptacao' && <Campo rotulo="Dias de adaptação" value={dias} onChangeText={(t) => setDias(t.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" />}
              <Campo rotulo="Descrição" value={descricao} onChangeText={setDescricao} autoCapitalize="sentences" placeholder="Opcional" />
            </>
          )}
          <CampoManga rotulo={destino[0] === 'novo' ? 'Manga/curral do lote novo' : 'Mudar o lote de destino de manga/curral (opcional)'} fazendaId={fazendaId} valorId={manga} aoMudar={setManga} />
          {lote.parceria && (
            <Aviso tipo="info" texto="Lote de parceria: depois da transferência, a dieta e os medicamentos do lote de destino não entram sozinhos no acerto desta parceria. Se vai o lote todo, prefira Passar para Fechado ou Trocar de manga/curral, que mantêm o mesmo lote." />
          )}
          {linhaBotoes('Transferir', transferir)}
        </View>
      )}

      {lote.fase === 'fechado' && lote.adaptacaoEm && (
        <Text style={estilos.link} onPress={voltarAdaptacao}>
          Foi engano? Voltar para Adaptação
        </Text>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { gap: 10 },
  painel: { gap: 10, padding: 12, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao },
  linha: { flexDirection: 'row', gap: 10 },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave },
  link: { fontSize: tam.pequeno + 1, color: cores.primaria, fontWeight: '600', paddingVertical: 4 },
});
