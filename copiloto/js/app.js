// app.js — inicializacao, tema, navegacao e o lembrete de pausa longa.

import { carregarConfig, cfg, salvarConfig } from "./config.js";
import { rotinaModelo } from "./rotina.js";
import * as store from "./store.js";
import { trocarTela } from "./ui.js";
import { iniciarNavegacao, ligarTelas, empilharTela } from "./navegacao.js";
import { montarAgora } from "./tela-agora.js";
import { montarHistorico } from "./tela-historico.js";
import { montarRotina } from "./tela-rotina.js";
import { montarAnalise } from "./tela-analise.js";
import { montarFinanceiro } from "./tela-financeiro.js";
import { montarConfig } from "./tela-config.js";
import { montarTopbar, atualizarTopbar } from "./topbar.js";
import { religarAoVoltar, manterTelaLigada } from "./geo.js";
import { mostrarToast, vibrar, falar } from "./feedback.js";
import { formatarDuracao, MINUTO } from "./metrics.js";
import { nativo } from "./plataforma.js";
import * as semaforo from "./semaforo.js";
import * as jornadaNativa from "./jornada-nativa.js";
import * as prontuario from "./prontuario.js";
import { aplicarCarga } from "./prontuario-carga.js";
import * as nuvem from "./nuvem.js";

const TELAS = {
  agora: () => {},
  historico: () => montarHistorico(document.getElementById("tela-historico")),
  rotina: () => montarRotina(document.getElementById("tela-rotina")),
  analise: () => montarAnalise(document.getElementById("tela-analise")),
  financeiro: () => montarFinanceiro(document.getElementById("tela-financeiro")),
  config: () => montarConfig(document.getElementById("tela-config")),
};

/**
 * O plano combinado (16 h, R$ 500, 9h–3h, todos os dias) entra uma vez só.
 * O que já estava na rotina fica guardado em `rotinaAnterior`, e o toast
 * permite voltar.
 */
async function aplicarPlanoCombinado() {
  if (cfg("planoCombinadoAplicado")) return;
  const anterior = cfg("rotina");
  await salvarConfig("rotinaAnterior", anterior ?? null);
  await salvarConfig("rotina", rotinaModelo());
  await salvarConfig("planoCombinadoAplicado", true);
  setTimeout(() => mostrarToast({
    titulo: "Plano combinado na Rotina",
    detalhe: "16 h por dia, R$ 500, das 9h às 3h. Ajuste na aba Rotina.",
    duracao: 9000,
    aoDesfazer: async () => {
      await salvarConfig("rotina", anterior ?? null);
      store.notificar();
    },
  }), 1200);
}

async function iniciar() {
  await carregarConfig();
  await aplicarPlanoCombinado();
  aplicarTema();
  document.addEventListener("copiloto:tema", aplicarTema);
  // O tema automatico vira sozinho às 18h sem precisar recarregar.
  setInterval(aplicarTema, 60000);

  montarAgora(document.getElementById("tela-agora"));
  montarTopbar(document.getElementById("topbar"));
  document.addEventListener("copiloto:config", atualizarTopbar);
  await store.carregarJornadaAberta();
  // O prontuário vence pelo odômetro das jornadas: fechar uma jornada (ou
  // qualquer mudança no store) recalcula, sem segurar a abertura do app.
  prontuario
    .carregar()
    .then(() => aplicarCarga())
    .then((r) => {
      if (!r) return;
      mostrarToast({
        titulo: "Prontuário do carro atualizado",
        detalhe: `${r.servicos} serviços e ${r.plano} pendências. Ajustes › Manutenção do carro.`,
        duracao: 9000,
      });
    })
    .catch((erro) => console.warn("prontuário:", erro.message));
  store.assinar(() => prontuario.recarregarEmBreve());
  // Depois da jornada: o semáforo precisa da referência de aceite já carregada
  // para mandar cortes verdadeiros, e não zeros, ao serviço.
  if (cfg("semaforoLigado")) semaforo.iniciar();
  // Notificação da jornada e vigia da jornada esquecida (só no APK).
  jornadaNativa.iniciar();
  // Cópia principal na nuvem: sobe a fila e desce o que mudou em outro aparelho.
  nuvem.iniciar();
  document.addEventListener("copiloto:nuvem", async (e) => {
    await carregarConfig();
    await store.carregarJornadaAberta();
    store.notificar();
    const n = e.detail?.recebidos || 0;
    if (n >= 50) mostrarToast({ titulo: "Dados baixados da nuvem", detalhe: `${n} itens atualizados neste aparelho.`, duracao: 7000 });
  });

  let aberta = "agora";
  const abrirTela = (id, { doHistorico = false } = {}) => {
    if (!doHistorico && id === aberta) return;
    // Só a ida empilha; a volta pelo botão do sistema já está desempilhando.
    if (!doHistorico) empilharTela(id);
    aberta = id;
    trocarTela(id);
    TELAS[id]?.();
  };

  ligarTelas({ trocar: abrirTela, atual: () => aberta });
  iniciarNavegacao();

  for (const aba of document.querySelectorAll(".rodape__item")) {
    aba.addEventListener("click", () => {
      abrirTela(aba.dataset.tela);
      if (navigator.vibrate && cfg("vibrar")) navigator.vibrate(8);
    });
  }

  religarAoVoltar(() => cfg("manterTelaLigada") && !!store.jornadaAtiva());
  if (cfg("manterTelaLigada") && store.jornadaAtiva()) manterTelaLigada();

  vigiarPausa();
  registrarServiceWorker();
}

/* --------------------------------------------------------------- tema */

function aplicarTema() {
  const escolha = cfg("tema");
  const hora = new Date().getHours();
  const noturnoAutomatico = hora >= cfg("horaModoNoturno") || hora < 6;
  const escuro = escolha === "escuro" || (escolha === "auto" && noturnoAutomatico);
  document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", escuro ? "#0b0f14" : "#f4f6fa");
}

/* -------------------------------------------------------- pausa longa */

let pausaAvisada = null;

function vigiarPausa() {
  setInterval(() => {
    const pausa = store.pausaEmCurso();
    if (!pausa) {
      pausaAvisada = null;
      return;
    }
    const limite = cfg("alertaPausaMin") * MINUTO;
    if (pausaAvisada === pausa.id || Date.now() - pausa.horaInicio < limite) return;

    pausaAvisada = pausa.id;
    const decorrido = formatarDuracao(Date.now() - pausa.horaInicio);
    vibrar([30, 80, 30]);
    mostrarToast({
      titulo: `Parado há ${decorrido}`,
      detalhe: "O relógio está parado — nada está sendo contado.",
      tom: "alerta",
      duracao: 12000,
    });
    falar(`Você está parado há ${decorrido}.`);
  }, 30000);
}

/* ----------------------------------------------------- service worker */

function registrarServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  // Dentro do APK os arquivos ja estao no aparelho. Um service worker
  // cache-first aqui nao adiciona offline nenhum e cria um jeito de servir
  // arquivo velho depois de atualizar o app.
  if (nativo()) return;
  // iniciar() é async: quando chegamos aqui o evento `load` normalmente já
  // passou, e um listener registrado depois nunca dispararia.
  const registrar = () =>
    navigator.serviceWorker.register("./sw.js").catch((erro) => {
      // Sem service worker o app ainda funciona online; só perde o offline.
      console.warn("Service worker não registrado:", erro.message);
    });
  if (document.readyState === "complete") registrar();
  else window.addEventListener("load", registrar, { once: true });
}

iniciar();
