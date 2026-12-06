// atualizacao.js — "Buscar atualizações" (só no APK).
//
// Atualizar por cima mantém o IndexedDB, isto é, o histórico inteiro. Isso só
// funciona porque os APKs publicados saem assinados com a mesma chave fixa; o
// trabalho de verdade está no AtualizacaoPlugin. Aqui é a tela.
//
// A consulta só acontece quando o motorista toca no botão: uma leitura pública
// da lista de versões do repositório. Nada é enviado.

import { el, abrirFolha } from "./ui.js";
import { cfg } from "./config.js";
import { nativo } from "./plataforma.js";
import { mostrarToast, vibrar } from "./feedback.js";

function plugin() {
  return globalThis.Capacitor?.Plugins?.Atualizacao ?? null;
}

let ouvindo = false;

export function secaoAtualizacao({ secao, interruptor }) {
  if (!nativo() || !plugin()) return null;
  if (!ouvindo) {
    ouvindo = true;
    plugin().addListener("instalacao", ({ mensagem, ok }) =>
      mostrarToast({ titulo: mensagem, tom: ok ? "ok" : "alerta", duracao: 12000 })
    );
  }
  const instalada = el("p", { class: "folha__ajuda" }, "Versão instalada: …");
  plugin().instalada().then((v) => {
    instalada.textContent = `Versão instalada: ${v.versao} · build ${v.build} · ${v.sabor === "completo" ? "Copiloto+" : "Copiloto"}`;
  }).catch(() => {});

  return secao("Atualização e testes", [
    instalada,
    el("p", { class: "folha__ajuda" },
      "Atualizar por cima mantém todo o seu histórico. Mesmo assim, exporte um backup de vez em quando."),
    interruptor("Receber versões de teste", "canalTeste"),
    interruptor("Simular jornada esquecida (1 min = 1 h)", "simularVigia"),
    el("p", { class: "folha__ajuda" },
      "Para testar parado: abra uma jornada e espere. Em 1 min vem \"Ainda trabalhando?\"; " +
      "sem resposta, a jornada fecha em ~4 min. Desligue depois do teste."),
    el("div", { class: "config__botoes" },
      el("button", { type: "button", class: "botao botao--secundario", onClick: buscar }, "Buscar atualizações")),
  ]);
}

async function buscar() {
  vibrar();
  mostrarToast({ titulo: "Procurando atualizações…", duracao: 4000 });
  let r;
  try { r = await plugin().verificar({ canalTeste: !!cfg("canalTeste") }); }
  catch { mostrarToast({ titulo: "Não deu para consultar", tom: "alerta" }); return; }
  if (r.estado === "erro") { mostrarToast({ titulo: r.mensagem || "Falha na consulta", tom: "alerta" }); return; }
  if (r.estado === "atualizado") {
    mostrarToast({ titulo: "Você já está na versão mais nova", detalhe: `${r.versao} · build ${r.build}` });
    return;
  }
  let folha;
  const atualizar = el("button", {
    type: "button",
    class: "botao botao--primario botao--gigante",
    onClick: async () => {
      folha.fechar();
      await instalar(r);
    },
  }, "ATUALIZAR");
  folha = abrirFolha({
    titulo: `Nova versão ${r.novaVersao}`,
    conteudo: [
      el("p", { class: "folha__ajuda" }, `Instalada: ${r.versao} (build ${r.build}). Nova: build ${r.novoBuild}${r.teste ? " · versão de teste" : ""}.`),
      el("p", { class: "folha__ajuda" }, "O Android vai pedir confirmação para instalar. Seus dados continuam."),
      atualizar,
    ],
  });
}

async function instalar(r) {
  const p = plugin();
  const { pode } = await p.podeInstalar();
  if (!pode) {
    mostrarToast({
      titulo: "Libere a instalação uma vez",
      detalhe: "Em \"Instalar apps desconhecidos\", permita o Copiloto e toque em Atualizar de novo.",
      tom: "alerta",
      duracao: 12000,
    });
    await p.abrirPermissao();
    return;
  }
  mostrarToast({ titulo: "Baixando a atualização…", duracao: 30000 });
  try {
    await p.instalar({ url: r.url, tamanho: r.tamanho });
  } catch (erro) {
    mostrarToast({ titulo: "Não deu para atualizar", detalhe: erro?.message || "", tom: "alerta" });
  }
}

