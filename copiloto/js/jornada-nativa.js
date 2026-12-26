// jornada-nativa.js — liga o app à notificação da jornada e à vigia da jornada
// esquecida, que vivem no lado nativo (JornadaPlugin).
//
// Na web não faz nada: notificação com o app fechado só existe no APK.
//
// O nativo nunca grava no banco. Ele devolve PENDÊNCIAS -- o botão tocado numa
// notificação e o encerramento por inatividade -- e quem aplica é este módulo,
// quando o app abre ou volta para a frente.

import * as store from "./store.js";
import { nativo } from "./plataforma.js";
import { cfg } from "./config.js";
import { retratoDaJornada, assinaturaDoRetrato } from "./retrato-jornada.js";
import { mostrarToast, vibrar } from "./feedback.js";
import { abrirRegistro } from "./tela-registro.js";
import { abrirFechamento } from "./tela-fechamento.js";
import { escolherPausa } from "./tela-agora.js";
import * as P from "./plano-dia.js";
import * as TX from "./taxas-hora.js";
import * as rastreio from "./rastreio.js";

const REENVIO_MS = 5 * 60 * 1000;
let ultimaAssinatura = null;
let ultimoEnvio = 0;
let pediuPermissao = false;
let ultimosAvisos = null;

function plugin() {
  return globalThis.Capacitor?.Plugins?.Jornada ?? null;
}

export function iniciar() {
  if (!nativo() || !plugin()) return;
  store.assinar(() => {
    sincronizar();
    sincronizarAvisos();
  });
  // O tempo ativo o nativo conta sozinho; o reenvio periódico só corrige deriva.
  setInterval(() => {
    sincronizar();
    sincronizarAvisos();
  }, 60 * 1000);
  plugin().addListener("pendencia", () => aplicarPendencias());
  globalThis.Capacitor?.Plugins?.App?.addListener?.("appStateChange", ({ isActive }) => {
    if (isActive) {
      aplicarPendencias();
      // Pode ter voltado da tela de permissão: o botão flutuante aparece agora.
      ligarBolha(cfg("bolhaFlutuante") !== false);
    }
  });
  ligarBolha(cfg("bolhaFlutuante") !== false);
  sincronizar(true);
  sincronizarAvisos();
  aplicarPendencias();
}

async function sincronizar(forcar = false) {
  const p = plugin();
  if (!p) return;
  const estado = store.snapshot();
  const retrato = retratoDaJornada({
    jornada: store.jornadaAtiva(),
    registros: estado.registros,
    pausas: estado.pausas,
    saldoDia: store.saldoDoDia(),
    escala: cfg("simularVigia") ? 60 : 1,
    movimentoEm: rastreio.ultimoMovimento(),
  });
  const assinatura = assinaturaDoRetrato(retrato);
  const agora = Date.now();
  if (!forcar && assinatura === ultimaAssinatura && agora - ultimoEnvio < REENVIO_MS) return;
  ultimaAssinatura = assinatura;
  ultimoEnvio = agora;
  if (retrato.aberta && !pediuPermissao) {
    pediuPermissao = true;
    try { await p.permissao(); } catch { /* sem permissão, o app segue igual */ }
    avisarPermissaoDaBolha();
  }
  try { await p.atualizar(retrato); } catch { /* nativo indisponível: nada a fazer */ }
}

/**
 * Manda ao Android os horários do plano (pausas e fins de turno) para os avisos
 * saírem com o app fechado. Só reenvia quando algo mudou.
 */
async function sincronizarAvisos() {
  const p = plugin();
  if (!p?.agendarPlano) return;
  let carga = { marcos: [], metaDia: 0, chave: "", rua: [], pausas: [] };
  const rotina = cfg("rotina");
  if (rotina) {
    const taxas = TX.taxasEmCache() ?? (await TX.lerTaxas().catch(() => null));
    carga = P.avisosParaAgendar(rotina, Date.now(), {
      desde: store.jornadaAtiva()?.horaInicio ?? null,
      metaPadrao: Number(cfg("metaIdeal")) || 0,
      taxaPorHora: taxas?.porHora ?? [],
      taxaPadrao: taxas?.padrao ?? 0,
    });
    // Sem os avisos do plano, os marcos não vão; meta e blocos seguem para o alerta de espera.
    if (cfg("avisosPlano") === false) carga.marcos = [];
  }
  carga.esperaLigada = cfg("esperaAlerta") !== false;
  carga.esperaPasso = Number(cfg("esperaPasso")) || 10;
  const assinatura = JSON.stringify(carga);
  if (assinatura === ultimosAvisos) return;
  ultimosAvisos = assinatura;
  try { await p.agendarPlano(carga); } catch { /* nativo antigo sem o método */ }
}

/** Jornada aberta sem a permissão do botão flutuante: avisa uma vez, com o atalho. */
async function avisarPermissaoDaBolha() {
  if (cfg("bolhaFlutuante") === false) return;
  const e = await estadoDaBolha();
  if (!e || e.permitido) return;
  mostrarToast({
    titulo: "Botão flutuante desligado",
    detalhe: "Permita \"Sobrepor a outros apps\" para ter Em corrida / Livre por cima da Uber e da 99.",
    duracao: 15000,
    tom: "alerta",
    rotuloDoBotao: "PERMITIR",
    aoDesfazer: () => abrirPermissaoBolha(),
  });
}

/** Botão flutuante: liga/desliga no nativo. Devolve {permitido, ligada} ou null na web. */
export async function ligarBolha(ligada, reexibir = false) {
  const p = plugin();
  if (!p?.bolha) return null;
  try { return await p.bolha({ ligada, reexibir }); } catch { return null; }
}

export async function estadoDaBolha() {
  const p = plugin();
  if (!p?.bolhaEstado) return null;
  try { return await p.bolhaEstado(); } catch { return null; }
}

export async function abrirPermissaoBolha() {
  try { await plugin()?.abrirPermissaoBolha?.(); } catch { /* nativo antigo */ }
}

async function aplicarPendencias() {
  const p = plugin();
  if (!p) return;
  let pendencia;
  try { pendencia = await p.pendencias(); } catch { return; }
  if (!pendencia) return;

  const jornada = store.jornadaAtiva();
  if (pendencia.encerrarEm && jornada && jornada.id === pendencia.encerrarJornadaId) {
    // Três perguntas sem resposta: fecha no horário presumido (último ganho, ou
    // início da pausa esquecida), não agora -- senão o tempo parado entra no R$/h.
    const fim = Math.max(jornada.horaInicio, Math.min(Date.now(), pendencia.encerrarEm));
    const fechada = await store.fecharJornada({ horaFim: fim });
    const hora = new Date(fim).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    vibrar([30, 80, 30]);
    mostrarToast({
      titulo: `Jornada encerrada às ${hora} por inatividade`,
      detalhe: "Três perguntas sem resposta. Toque em desfazer para reabrir.",
      tom: "alerta",
      duracao: 20000,
      aoDesfazer: fechada ? async () => { await store.reabrirJornada(fechada.id); } : undefined,
    });
    return;
  }

  if (!pendencia.acao || !store.jornadaAtiva()) return;
  switch (pendencia.acao) {
    case "pausar":
      if (!store.pausaEmCurso()) escolherPausa();
      break;
    case "retomar":
      if (store.pausaEmCurso()) await store.encerrarPausa();
      break;
    case "registrar":
      abrirRegistro();
      break;
    case "encerrar":
      abrirFechamento();
      break;
    case "continuar":
      // Depois de reiniciar o celular: o GPS só volta com o app aberto.
      await store.ligarRastreio().catch(() => {});
      sincronizar(true);
      break;
    default:
      break;
  }
}
