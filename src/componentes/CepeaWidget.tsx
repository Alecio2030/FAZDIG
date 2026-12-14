import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import WebView from './VisorWeb';
import { cores, tam } from '../tema';

/**
 * V264: quadro oficial de cotações do CEPEA (widget de www.cepea.esalq.com.br/br/widget.aspx, código passado pelo dono).
 * A política do CEPEA libera o conteúdo em widget; por isso os preços só aparecem no quadro deles e não entram em
 * nenhum cálculo do sistema (estoque a mercado, relações de troca).
 */
const SCRIPT_CEPEA =
  'https://www.cepea.org.br/br/widgetproduto.js.php?fonte=arial&tamanho=10&largura=400px&corfundo=dbd6b2&cortexto=333333&corlinha=ede7bf' +
  '&id_indicador%5B%5D=54&id_indicador%5B%5D=91&id_indicador%5B%5D=53&id_indicador%5B%5D=3&id_indicador%5B%5D=2&id_indicador%5B%5D=23&id_indicador%5B%5D=24';

const HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;padding:0;background:#ffffff;overflow-x:auto}</style></head>
<body><script type="text/javascript" src="${SCRIPT_CEPEA}"></script></body></html>`;

export default function CepeaWidget() {
  return (
    <>
      <Text style={estilos.subtitulo}>Indicadores CEPEA/Esalq</Text>
      <View style={estilos.quadro}>
        <WebView source={{ html: HTML, baseUrl: 'https://fazendadigital.app/' }} originWhitelist={['*']} javaScriptEnabled style={{ flex: 1, backgroundColor: 'transparent' }} />
      </View>
      <Text style={estilos.nota}>Quadro oficial do CEPEA, como eles publicam. Esses preços aparecem só aqui: pela regra do CEPEA, não entram nos cálculos do sistema.</Text>
    </>
  );
}

const estilos = StyleSheet.create({
  subtitulo: { fontSize: tam.texto, fontWeight: '800', color: cores.primariaEscura, marginTop: 4 },
  quadro: { height: 340, borderRadius: tam.raio, borderWidth: 1, borderColor: cores.borda, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  nota: { fontSize: tam.pequeno, color: cores.textoSuave, lineHeight: 19 },
});
