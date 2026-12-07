// taxas-hora.js — o R$/h que ele já faz em cada hora do relógio, medido nos
// trechos entre checkpoints (pausas incluídas). Usado pela projeção da rotina e
// pela divisão da meta do dia entre os blocos (plano-dia.js).
//
// Lê o banco inteiro, então guarda o resultado por alguns minutos: a tela
// principal repinta a cada segundo e não pode reler o histórico toda vez.

import { db } from "./db.js";
import { cfg } from "./config.js";
import * as A from "./analise.js";
import * as M from "./metrics.js";

/** Abaixo disso a hora do relógio tem histórico curto demais para virar taxa. */
export const MINIMO_PARA_TAXA_MS = 60 * 60 * 1000;
/** Abaixo disso o histórico inteiro é curto demais para virar média geral. */
export const MINIMO_GERAL_MS = 3 * 60 * 60 * 1000;
const VALIDADE_MS = 10 * 60 * 1000;

let cache = null;
let lidoEm = 0;

export async function lerTaxas({ forcar = false } = {}) {
  if (!forcar && cache && Date.now() - lidoEm < VALIDADE_MS) return cache;
  const jornadas = await db.todos("jornadas");
  const registros = await db.todos("registros");
  cache = calcularTaxas(jornadas, registros, cfg("faixaHora")?.ideal ?? 0);
  lidoEm = Date.now();
  return cache;
}

/** O último resultado lido, sem esperar o banco. Null antes da primeira leitura. */
export function taxasEmCache() {
  return cache;
}

export function calcularTaxas(jornadas, registros, semente = 0) {
  const horas = A.porHoraDosTrechos(jornadas, registros);
  const porHora = horas.map((h) => (h.ms >= MINIMO_PARA_TAXA_MS ? h.reaisPorHora : null));
  const valor = horas.reduce((s, h) => s + h.valor, 0);
  const ms = horas.reduce((s, h) => s + h.ms, 0);
  // Uma jornada recém-aberta com um saldo lançado dá R$ 60 em 2 minutos, ou
  // R$ 1.800/h. Média geral só com horas de verdade por trás.
  const geral = ms >= MINIMO_GERAL_MS ? valor / (ms / M.HORA) : null;
  return {
    porHora,
    padrao: geral && geral > 0 ? geral : semente,
    medida: geral != null && geral > 0,
  };
}
