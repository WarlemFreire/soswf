// retrato-jornada.js — o que o app manda ao lado nativo sobre a jornada aberta.
//
// Puro: recebe o estado, devolve um objeto plano. O nativo usa isto para a
// notificação permanente (tempo ativo e saldo) e para a vigia da jornada
// esquecida, que roda num alarme do Android com o app fechado.

import * as M from "./metrics.js";
import { MOTIVOS_PAUSA } from "./config.js";

/** Teve ganho: algum saldo de plataforma lido ou um avulso com valor. */
function registroComGanho(r) {
  return Object.keys(r.saldos || {}).length > 0 || (r.avulso && r.avulso.valor > 0);
}

export function retratoDaJornada({ jornada, registros, pausas, saldoDia, escala = 1, movimentoEm = 0, agora = Date.now() }) {
  if (!jornada || jornada.horaFim) return { aberta: false };
  const daJornada = M.registrosValidos(registros || []).filter((r) => r.jornadaId === jornada.id);
  const comGanho = daJornada.filter(registroComGanho);
  const pausasDaJornada = (pausas || []).filter((p) => p.jornadaId === jornada.id);
  const aberta = M.pausaAberta(pausasDaJornada);
  const retomadas = pausasDaJornada.filter((p) => p.horaFim).map((p) => p.horaFim);
  const motivo = aberta ? MOTIVOS_PAUSA.find((m) => m.id === aberta.motivo) : null;
  return {
    aberta: true,
    jornadaId: jornada.id,
    inicio: jornada.horaInicio,
    ultimoGanho: comGanho.length ? comGanho[comGanho.length - 1].timestamp : 0,
    ultimaRetomada: retomadas.length ? Math.max(...retomadas) : 0,
    pausaInicio: aberta ? aberta.horaInicio : 0,
    pausaMotivo: aberta ? (motivo?.nome || aberta.motivo || "") : "",
    ativoMs: M.msAtivo(jornada, pausasDaJornada, agora),
    saldoDia: Number(saldoDia) || 0,
    // 1 na vida real; 60 no modo de simulação (1 min = 1 h), para testar parado.
    escala: escala === 60 ? 60 : 1,
    // Último deslocamento real pelo GPS (0 sem rastreio): o Android pergunta se
    // a corrida acabou quando o carro fica parado "em corrida".
    movimentoEm: Number(movimentoEm) || 0,
  };
}

/** Assinatura sem o tempo: só reenviar ao nativo quando algo mudou de fato. */
export function assinaturaDoRetrato(r) {
  if (!r.aberta) return "fechada";
  // O movimento entra de 2 em 2 min: cada ponto do GPS não precisa virar retrato.
  return [r.jornadaId, r.ultimoGanho, r.ultimaRetomada, r.pausaInicio, r.pausaMotivo, r.saldoDia, r.escala,
    Math.floor((r.movimentoEm || 0) / 120000)].join("|");
}
