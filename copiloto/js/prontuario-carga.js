// Registros do carro que o motorista pediu para já virem no app, em vez de
// digitar. Entram uma vez por versão da carga (config `prontuarioCarga`) e
// passam pela mesma mescla do CSV: serviço igual não duplica, item do plano
// com o mesmo id é substituído.
//
// Só o que foi feito, km e data. Sem valores pagos nem oficinas.

import * as prontuario from "./prontuario.js";
import { cfg, salvarConfig } from "./config.js";

// 1: pendências de dez/2026 e serviços citados na conversa.
// 2: histórico completo do prontuário (Drive, 19/11/2026) + o que veio depois.
// 3: módulo da bomba aberto em 23/12 (furo + emenda na tampa; trocar completo).
export const VERSAO_CARGA = 3;

const CSV = `tipo,id,nome,data,km,intervalo_km,intervalo_meses,custo,local,obs,ref_km_app
plano,discos_dianteiros,Freio dianteiro: medir discos e revisar pinça direita,,,,,,,A pastilha direita caiu em 15/12/2026 com 9.856 km de uso; só as pastilhas foram trocadas. Medir espessura e empeno dos discos (trocar em par) e ver pistão e pinos da pinça direita,
plano,chapa_protetora,Chapa protetora do disco esquerdo (raspando),,,,,,,Barulho de raspado do lado esquerdo,
plano,flange_bomba,Módulo da bomba de combustível: trocar completo (furo + emenda na tampa),,,,,,,"Aberto em 23/12/2026: a tomada original estragou e alguém furou a tampa para passar o fio e ligou direto, com emenda em fita isolante em cima do tanque (risco de incêndio). O furo explica o vazamento só com o tanque cheio. Base das saídas de combustível parece trincada; crosta de combustível seco em toda a tampa. Códigos: Toyota 77020-0D270 / Bosch 0 580 314 597. Trocar o módulo completo e o conector (rabicho) da tomada; não tapar o furo nem reaproveitar a emenda. Até trocar, não completar o tanque",
plano,boia_combustivel,Boia do combustível (sensor de nível),,,,,,,Marca mais do que tem e desce em degraus. Vem junto no módulo completo 77020-0D270: resolve na troca do módulo (confirmar na compra),
plano,gnv_flauta,GNV: flauta / bico B (falha no cilindro 4),,,,,,,Software do mecânico acusou o bico B (vai para o cilindro 2); o OBD mostra falhas no cilindro 4. Medir a resistência dos bicos A–D e testar chicote cruzado antes de comprar a flauta,
plano,farol_direito,Farol direito: fusível queimou 2x e há tensão com tudo desligado,,,,,,,"Com chave e farol desligados, medir tensão nos dois pinos do conector (deve dar 0 V) e o consumo da bateria em repouso (< 50 mA). Comparar com o esquerdo. LED só com resistor de carga e depois de achar a causa; LED em farol halógeno não é homologado",
plano,farol_milha,Farol de milha: lente e lâmpada,,,,,,,Lente velha (eletricista). Conferir o tipo da lâmpada na antiga e comparar com o preço do conjunto completo,
plano,assobio_lenta,Assobio agudo em marcha lenta (some ao acelerar),,,,,,,Correia e esticador são novos. Ver se acontece só no GNV e com o ar desligado; borrifar água na correia e nas polias,
plano,termostatica,Válvula termostática: reinstalar,,,,,,,Retirada na troca do radiador e não recolocada. Sem ela o motor roda frio na estrada (73–74 °C medidos),
plano,conector_bobina4,Conector da bobina do cilindro 4,,,,,,,"Provisório em 19/11; peça encomendada. Depois do reparo, ler falhas no etanol e no GNV separadamente",
plano,vela_cil2,Vela do cilindro 2 (provisória),,,,,,,"Denso SC20HR11 fora da aplicação. Trocar por NGK DILKAR7Q8D ou Denso FC20HR-G8, folga 0,8 mm, 18 Nm",
plano,ponteiras_bracos,Ponteiras de direção + braços axiais (2 lados) + alinhamento,,,,,,,Do laudo original (folga). A oficina condicionou a garantia do amortecedor que estourou. Confirmar se foi feito,
plano,escapamento,Furo no escapamento (base do cano de saída),,,,,,,Confirmado por foto. Pode afetar a sonda traseira e o P0420. Em 02/12 relatado como resolvido: confirmar e registrar,
plano,terminais_bateria,Terminais da bateria e aterramento da ECU,,,,,,,P1603/P1604/P1605 repetidos sem gatilho comum apontam para causa elétrica: ver aperto/corrosão e o terra motor-chassi,
plano,tampa_valvulas,Possível vazamento na tampa de válvulas,,,,,,,Óleo com poeira nas bobinas: junta ou trinca,
plano,homocineticas,"Semieixo, retentor da tulipa e coifas",,,,,,,Do laudo original (vazamentos e contra-balanço); sem confirmação de reparo,
plano,compressao_valvulas,Compressão (e folga de válvulas se cair),,,,,,,Compressão relatada ~180 psi nos 4. GNV desgasta sede de válvula: repetir a cada 30.000 km,
plano,camera_re,Câmera de ré: instalar,,,,,,,Comprada; falta passar fiação. Em 02/12 relatado como resolvido: confirmar,
servico,filtro_ar,Filtro de ar,,103000,,,,,Junto com o filtro de cabine,
servico,filtro_cabine,Filtro de cabine,,103000,,,,,,
servico,,Tampa do reservatório de expansão,,103000,,,,,A antiga deixava entrar ar,
servico,,Limpeza do sensor MAF (Denso 22204-0V010),,103762,,,,,P0102/P0113 sumiram e o rateio acabou,
servico,oleo,Óleo do motor + filtro de óleo,2026-08-07,104064,,,,,,
servico,,Suspensão: molas dianteiras + kit + 2 amortecedores remanufaturados (mola Tigre),2026-08-13,105000,,,,,Garantia de 6 meses nos amortecedores; um estourou depois,
servico,alinhamento,Alinhamento e cambagem,2026-08-13,105000,,,,,Junto com a suspensão,
servico,,Sangria do freio com máquina,2026-08-13,105000,,,,,Resolveu o freio mole da sangria caseira. Não está claro se todo o fluido foi trocado,
servico,,Polia/embreagem do compressor do A/C,,,,,,,Estava quebrada rodando solta,
servico,,Sangria ativa do arrefecimento (ar preso),,108649,,,,,Mais de 3 L de aditivo; temperatura normalizou,
servico,,Par de pneus novos no eixo traseiro (195/70 R14 Doublestar),,,,,,,,
servico,pastilhas,Pastilhas dianteiras,,111144,,,,,Troca anterior (só pastilhas),
servico,oleo,Óleo e filtro,,113215,,,,,,
servico,correia,Correia de acessórios + tensionador,,113215,,,,,Braçadeira de mangueira frouxa anotada,
servico,,Velas Denso SC20HR11 (fora da aplicação),,113710,,,,,Depois três foram trocadas por NGK da aplicação; a do cilindro 2 segue provisória,
servico,,Limpeza do MAF e do filtro de ar + tomada de bobina,2026-10-09,114791,,,,,,
servico,,Radiador substituído após superaquecimento,,,,,,,"Termostática retirada e não recolocada; 2 L de fluido pronto + água, proporção não anotada",
servico,filtro_ar,Filtro de ar,,118909,,,,,Junto com o filtro de combustível,
servico,,Filtro de combustível líquido,,118909,,,,,Lançado no mesmo km do filtro de ar a pedido do proprietário,
servico,gnv_filtro,"GNV: válvula de abastecimento + filtro do gás, revisão e limpeza",,,,,,,"Novembro/2026, sem odômetro.",
servico,,Bobina de ignição Magneti Marelli,2026-11-16,,,,,,,
servico,filtro_cabine,Filtro de cabine + higienização do A/C (aerossol),2026-11-16,,,,,,,
servico,oleo,Troca de óleo e filtro,,121000,,,,,Data não anotada,
servico,pastilhas,Pastilhas dianteiras dos dois lados (a direita caiu),2026-12-15,,,,,,Data aproximada: entre 15 e 21/12. Discos não foram trocados,
servico,,Retrovisor consertado,2026-12-21,125329,,,,,,
servico,,Luz traseira consertada,2026-12-21,125329,,,,,,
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
