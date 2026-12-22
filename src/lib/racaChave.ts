// Textos iguais escritos de jeitos diferentes. Puro (sem Expo nem Supabase): usado também na formação de lotes.
export const chaveTexto = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** V267: chave da raça: "Cruzada", "cruzadda" e "Cruzado" são a mesma (a mesma regra está no banco: raca_chave). */
export const chaveRaca = (t: string) => chaveTexto(t).replace(/([b-df-hj-np-tv-z])\1+/g, '$1').replace(/[oa]s?$/, '');
