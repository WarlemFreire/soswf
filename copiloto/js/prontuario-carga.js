// Registros do carro que o motorista pediu para já virem no app, em vez de
// digitar. Entram uma vez por versão da carga (config `prontuarioCarga`) e
// passam pela mesma mescla do CSV: serviço igual não duplica, item do plano
// com o mesmo id é substituído.
//
// Só o que foi feito, km e data. Sem valores pagos nem oficinas.

import * as prontuario from "./prontuario.js";
import { cfg, salvarConfig } from "./config.js";

export const VERSAO_CARGA = 1;

const CSV = `tipo,id,nome,data,km,intervalo_km,intervalo_meses,custo,local,obs,ref_km_app
plano,discos_dianteiros,"Freio dianteiro: medir discos e revisar pinça direita",,,,,,,"A pastilha direita caiu em 15/12/2026 com 9.856 km de uso; só as pastilhas foram trocadas. Medir espessura e empeno dos discos (trocar em par) e ver pistão e pinos da pinça direita",
plano,chapa_protetora,"Chapa protetora do disco esquerdo (raspando)",,,,,,,"Barulho de raspado do lado esquerdo",
plano,flange_bomba,"Tanque: flange da bomba ou mangueira do suspiro",,,,,,,"Vaza por baixo do tanque ao completar e a bomba desarma no 1º estágio. Hipóteses: vedação/flange da bomba ou suspiro entupido (opinião do mecânico). Testar o suspiro antes de comprar",
plano,boia_combustivel,"Boia do combustível (sensor de nível)",,,,,,,"Marca mais do que tem e desce em degraus. Trocar junto com a flange, aproveitando o tanque aberto",
plano,gnv_flauta,"GNV: flauta / bico B (falha no cilindro 4)",,,,,,,"Software do mecânico acusou o bico B (vai para o cilindro 2); o OBD mostra falhas no cilindro 4. Medir a resistência dos bicos A–D e testar chicote cruzado antes de comprar a flauta",
plano,farol_direito,"Farol direito: fusível queimou 2x e há tensão com tudo desligado",,,,,,,"Com chave e farol desligados, medir tensão nos dois pinos do conector (deve dar 0 V) e o consumo da bateria em repouso (< 50 mA). Comparar com o esquerdo. LED só com resistor de carga e depois de achar a causa; LED em farol halógeno não é homologado",
plano,farol_milha,"Farol de milha: lente e lâmpada",,,,,,,"Lente velha (eletricista). Conferir o tipo da lâmpada na antiga e comparar com o preço do conjunto completo",
plano,assobio_lenta,"Assobio agudo em marcha lenta (some ao acelerar)",,,,,,,"Correia e esticador são novos. Ver se acontece só no GNV e com o ar desligado; borrifar água na correia e nas polias",
servico,pastilhas,"Pastilhas dianteiras",,111144,,,,,"Troca anterior (só pastilhas)",
servico,oleo,"Troca de óleo e filtro",,121000,,,,,"Data não anotada",
servico,pastilhas,"Pastilhas dianteiras dos dois lados (a direita caiu)",2026-12-15,,,,,,"Data aproximada: entre 15 e 21/12. Discos não foram trocados",
servico,,"Retrovisor consertado",2026-12-21,125329,,,,,,
servico,,"Luz traseira consertada",2026-12-21,125329,,,,,,
odometro,,,2026-12-21,125329,,,,,,
`;

const SINTOMAS = [
  {
    sistema: "freio",
    descricao:
      "Discos dianteiros não medidos depois que a pastilha direita caiu (15/12). " +
      "Só as pastilhas foram trocadas: medir os discos e ver a pinça direita",
  },
  {
    sistema: "vazamento",
    descricao: "Combustível vaza por baixo do tanque ao completar (bomba desarma no 1º estágio)",
  },
];

/** Aplica a carga se esta versão ainda não entrou. Devolve o que entrou, ou null. */
export async function aplicarCarga() {
  if ((cfg("prontuarioCarga") ?? 0) >= VERSAO_CARGA) return null;
  const r = await prontuario.importarCsv(CSV);
  const abertos = (prontuario.resumoEmCache()?.sintomas ?? []).filter((s) => !s.resolvido);
  for (const s of SINTOMAS) {
    if (abertos.some((a) => a.descricao === s.descricao)) continue;
    await prontuario.relatarSintoma(s);
  }
  await salvarConfig("prontuarioCarga", VERSAO_CARGA);
  return r;
}

export const CSV_CARGA = CSV;
