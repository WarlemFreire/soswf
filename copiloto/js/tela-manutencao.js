// tela-manutencao.js — o prontuário do carro na mão do motorista.
//
// Duas portas. Na tela Agora, um cartão que SÓ aparece quando há algo a fazer:
// sintoma em sistema de segurança, item vencido ou perto de vencer. Nos
// Ajustes, a entrada fixa para o prontuário inteiro.
//
// O odômetro não é pedido aqui: ele já é digitado na abertura e no fechamento
// de cada jornada, e é dele que o plano vence.

import { el, abrirFolha, chips } from "./ui.js";
import * as P from "./prontuario.js";
import * as M from "./manutencao.js";
import { pedirNumero } from "./tela-financeiro.js";
import { vibrar, mostrarToast } from "./feedback.js";
import { entregarArquivo } from "./plataforma.js";

const NOME_ESTADO = {
  [M.ESTADO.VENCIDO]: "Vencido",
  [M.ESTADO.ATENCAO]: "Perto",
  [M.ESTADO.PENDENTE]: "Pendente",
  [M.ESTADO.SEM_HISTORICO]: "Sem registro",
  [M.ESTADO.OK]: "Em dia",
};

const FONTE_ODO = { jornada: "da jornada", leitura: "de leitura avulsa", "serviço": "do último serviço lançado" };

const fmtKm = (n) => (n == null ? "—" : `${Math.round(n).toLocaleString("pt-BR")} km`);
const fmtData = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

/* ------------------------------------------------------- cartão da Agora */

/**
 * O cartão da tela principal. Lê do cache (a Agora redesenha a cada segundo).
 * Sem alerta, não existe: cartão vazio é ruído para quem só quer rodar.
 * `soCritico`: com a jornada aberta, só o que é de segurança.
 */
export function cartaoManutencaoAgora({ soCritico = false } = {}) {
  const r = P.resumoEmCache();
  if (!r || !M.temAlerta(r.alertas)) return null;
  const a = soCritico
    ? { ...r.alertas, vencidos: [], atencao: [], sintomas: [] }
    : r.alertas;
  if (soCritico && !a.criticos.length) return null;

  const linhas = [
    ...a.criticos.map((s) =>
      el("li", { class: "man-agora__linha man-agora__linha--critico" },
        `${M.sistema(s.sistema).nome}: ${s.descricao || "sintoma relatado"} — inspecione antes de rodar`)),
    ...a.vencidos.map((s) =>
      el("li", { class: "man-agora__linha man-agora__linha--vencido" }, `${s.item.nome}: ${M.descreverPrazo(s)}`)),
    ...a.atencao.slice(0, 3).map((s) =>
      el("li", { class: "man-agora__linha" }, `${s.item.nome}: ${M.descreverPrazo(s)}`)),
    a.sintomas.length
      ? el("li", { class: "man-agora__linha" },
          `${a.sintomas.length} ${a.sintomas.length === 1 ? "sintoma aberto" : "sintomas abertos"}`)
      : null,
  ].filter(Boolean);

  return el(
    "button",
    {
      type: "button",
      class: `cartao man-agora ${a.criticos.length ? "man-agora--critico" : ""}`.trim(),
      onClick: () => abrirManutencao(),
    },
    el("div", { class: "man-agora__titulo" }, a.criticos.length ? "⚠ Manutenção: segurança" : "Manutenção"),
    el("ul", { class: "man-agora__lista" }, ...linhas),
  );
}

/* ------------------------------------------------------------ prontuário */

export async function abrirManutencao() {
  const corpo = el("div", { class: "man" });
  const pintar = (r) => corpo.replaceChildren(...conteudo(r));
  pintar(P.resumoEmCache() ?? (await P.carregar()));

  // Tudo que muda o prontuário dispara o evento; a folha se redesenha sozinha.
  const aoMudar = (ev) => pintar(ev.detail);
  document.addEventListener(P.EVENTO, aoMudar);

  abrirFolha({
    titulo: "Manutenção",
    classe: "folha--alta",
    conteudo: corpo,
    aoFechar: () => document.removeEventListener(P.EVENTO, aoMudar),
  });
}

function conteudo(r) {
  return [
    blocoOdometro(r),
    blocoSintomas(r),
    blocoPlano(r),
    blocoHistorico(r),
    blocoArquivos(),
  ];
}

function blocoOdometro(r) {
  const o = r.odometro;
  return el("div", { class: "man__odo" },
    el("span", { class: "man__odo-rotulo" }, "Odômetro"),
    el("strong", { class: "man__odo-valor" }, o ? fmtKm(o.km) : "sem leitura"),
    el("span", { class: "man__odo-fonte" },
      o ? `${FONTE_ODO[o.fonte] ?? o.fonte}${o.data ? ` de ${fmtData(o.data)}` : ""}`
        : "Abra uma jornada com o odômetro para o plano vencer por km."),
  );
}

/* --------------------------------------------------------------- sintomas */

function blocoSintomas(r) {
  const abertos = r.sintomas.filter((s) => !s.resolvido);
  return el("section", { class: "man__secao" },
    el("h3", { class: "secao__titulo" }, "Sintomas abertos"),
    abertos.length
      ? el("div", { class: "man__lista" }, ...abertos.map((s) => linhaSintoma(s)))
      : el("p", { class: "folha__ajuda" }, "Nenhum. Barulho, cheiro, luz ou comportamento novo: registre na hora."),
    el("button", { type: "button", class: "botao botao--primario man__acao", onClick: () => abrirSintoma(r) },
      "Registrar sintoma"),
  );
}

function linhaSintoma(s) {
  const critico = M.sistema(s.sistema).critico;
  return el("button", {
    type: "button",
    class: `man__item ${critico ? "man__item--critico" : ""}`.trim(),
    onClick: () => abrirSintomaExistente(s),
  },
    el("div", { class: "man__item-topo" },
      el("strong", {}, M.sistema(s.sistema).nome),
      el("span", { class: "man__selo" }, critico ? "Antes de rodar" : "Acompanhar")),
    el("div", { class: "man__item-texto" }, s.descricao || "—"),
    el("small", { class: "man__item-nota" }, `${fmtData(s.data)}${s.km ? ` · ${fmtKm(s.km)}` : ""}`),
  );
}

/** Novo sintoma: sistema, o que está acontecendo e, ao salvar, o cruzamento. */
function abrirSintoma(r) {
  let escolhido = null;
  const descricao = el("textarea", {
    class: "man__texto",
    rows: 3,
    placeholder: "O que acontece, quando e de que lado. Ex.: ronco grave ao frear, frente direita",
  });
  const aviso = el("div", { class: "man__aviso" });

  const pintarAviso = () => {
    if (!escolhido) return aviso.replaceChildren();
    const u = M.urgenciaDoSintoma(escolhido);
    aviso.className = `man__aviso ${u.nivel === "critico" ? "man__aviso--critico" : ""}`.trim();
    aviso.replaceChildren(el("strong", {}, u.texto), ...cruzamento(escolhido, r));
  };

  abrirFolha({
    titulo: "Registrar sintoma",
    conteudo: [
      chips(M.SISTEMAS.map((s) => ({ id: s.id, nome: s.nome })), {
        classe: "chips--man",
        aoEscolher: (id) => {
          escolhido = id;
          pintarAviso();
        },
      }),
      descricao,
      aviso,
    ],
    rodape: (folha) => [
      el("button", {
        type: "button",
        class: "botao botao--primario botao--gigante",
        onClick: async () => {
          if (!escolhido) {
            mostrarToast({ titulo: "Escolha o sistema", detalhe: "É ele que decide a urgência.", tom: "alerta" });
            return;
          }
          const s = await P.relatarSintoma({
            sistema: escolhido,
            descricao: descricao.value.trim(),
            km: r.odometro?.km ?? null,
          });
          vibrar();
          folha.fechar();
          const u = M.urgenciaDoSintoma(s.sistema);
          mostrarToast({
            titulo: "Sintoma registrado",
            detalhe: u.texto,
            tom: u.nivel === "critico" ? "alerta" : "ok",
            duracao: u.nivel === "critico" ? 10000 : undefined,
          });
        },
      }, "Salvar"),
    ],
  });
}

/** A regra 3 na tela: o que o histórico diz sobre esse sistema. */
function cruzamento(idSistema, r) {
  const itens = M.cruzarSintoma(idSistema, r.situacoes, r.odometro);
  if (!itens.length) return [];
  return [
    el("p", { class: "man__cruz-titulo" }, "O que o prontuário diz:"),
    el("ul", { class: "man__cruz" },
      ...itens.map((s) => el("li", {},
        `${s.item.nome}: ${s.ultimo
          ? `último em ${s.ultimo.km ? fmtKm(s.ultimo.km) : fmtData(s.ultimo.data)}` +
            (s.kmDesdeUltimo != null ? `, há ${fmtKm(s.kmDesdeUltimo)}` : "")
          : "nunca registrado"} — ${M.descreverPrazo(s)}`))),
  ];
}

function abrirSintomaExistente(s) {
  const resolucao = el("textarea", { class: "man__texto", rows: 2, placeholder: "O que foi feito (opcional)" });
  abrirFolha({
    titulo: M.sistema(s.sistema).nome,
    conteudo: [
      el("p", {}, s.descricao || "—"),
      el("p", { class: "folha__ajuda" }, `Relatado em ${fmtData(s.data)}${s.km ? ` com ${fmtKm(s.km)}` : ""}.`),
      el("p", { class: `man__aviso ${M.sistema(s.sistema).critico ? "man__aviso--critico" : ""}`.trim() },
        M.urgenciaDoSintoma(s.sistema).texto),
      resolucao,
    ],
    rodape: (folha) => [
      el("button", {
        type: "button",
        class: "botao botao--primario botao--gigante",
        onClick: async () => {
          await P.resolverSintoma(s.id, resolucao.value.trim());
          vibrar(8);
          folha.fechar();
          mostrarToast({
            titulo: "Sintoma resolvido",
            detalhe: "Se trocou peça, lance o serviço no item do plano.",
            aoDesfazer: () => P.restaurar("sintomas", s),
          });
        },
      }, "Marcar como resolvido"),
    ],
  });
}

/* ------------------------------------------------------------------ plano */

function blocoPlano(r) {
  return el("section", { class: "man__secao" },
    el("h3", { class: "secao__titulo" }, "Plano"),
    el("div", { class: "man__lista" }, ...r.situacoes.map((s) => linhaPlano(s, r))),
    el("button", { type: "button", class: "botao botao--secundario man__acao", onClick: () => editarItem(null) },
      "Novo item no plano"),
  );
}

function linhaPlano(s, r) {
  return el("button", {
    type: "button",
    class: `man__item man__item--${s.estado}`,
    onClick: () => abrirItem(s, r),
  },
    el("div", { class: "man__item-topo" },
      el("strong", {}, s.item.nome),
      el("span", { class: "man__selo" }, NOME_ESTADO[s.estado])),
    el("small", { class: "man__item-nota" },
      [
        M.descreverPrazo(s),
        s.ultimo ? `último ${s.ultimo.km ? fmtKm(s.ultimo.km) : fmtData(s.ultimo.data)}` : null,
      ].filter(Boolean).join(" · ")),
  );
}

function intervaloTexto(item) {
  const partes = [];
  if (item.intervaloKm) partes.push(`a cada ${fmtKm(item.intervaloKm)}`);
  if (item.intervaloMeses) partes.push(`${item.intervaloKm ? "ou " : "a cada "}${item.intervaloMeses} meses`);
  return partes.length ? partes.join(" ") : "uma vez (pendência)";
}

function abrirItem(s, r) {
  const doItem = r.servicos.filter((x) => x.itemId === s.item.id);
  abrirFolha({
    titulo: s.item.nome,
    conteudo: [
      el("p", { class: "folha__ajuda" }, `${intervaloTexto(s.item)} · ${M.descreverPrazo(s)}`),
      s.item.obs ? el("p", { class: "folha__ajuda" }, s.item.obs) : null,
      el("h3", { class: "secao__titulo" }, "Feito"),
      doItem.length
        ? el("div", { class: "man__lista" }, ...doItem.map(linhaServico))
        : el("p", { class: "folha__ajuda" }, "Nenhum serviço registrado."),
    ].filter(Boolean),
    rodape: (folha) => [
      el("button", {
        type: "button",
        class: "botao botao--primario botao--gigante",
        onClick: () => {
          folha.fechar();
          lancarServico({ item: s.item, odometro: r.odometro });
        },
      }, "Registrar serviço feito"),
      el("div", { class: "man__pe" },
        el("button", { type: "button", class: "botao botao--secundario", onClick: () => { folha.fechar(); editarItem(s.item); } },
          "Editar"),
        el("button", {
          type: "button",
          class: "botao botao--secundario",
          onClick: async () => {
            const antes = await P.removerItem(s.item.id);
            folha.fechar();
            mostrarToast({
              titulo: "Item removido do plano",
              detalhe: "Os serviços já lançados continuam no histórico.",
              aoDesfazer: () => P.salvarItem(antes),
            });
          },
        }, "Remover"),
      ),
    ],
  });
}

/**
 * Lançar um serviço. O km vem preenchido com o odômetro atual e a data com
 * hoje: no caso comum é só confirmar e, se quiser, pôr o custo.
 */
async function lancarServico({ item = null, odometro = null } = {}) {
  const km = await pedirNumero({
    titulo: "Km no painel quando foi feito",
    valorInicial: odometro?.km ?? null,
    modo: "inteiro",
    ajuda: "Já vem com o último odômetro. Corrija se foi feito antes.",
  });
  if (km == null) return;

  const descricao = el("input", { type: "text", class: "man__campo", value: item?.nome ?? "", placeholder: "O que foi feito" });
  const data = el("input", { type: "date", class: "man__campo", value: M.dataISO() });
  const local = el("input", { type: "text", class: "man__campo", placeholder: "Oficina (opcional)" });
  const obs = el("textarea", {
    class: "man__texto",
    rows: 2,
    placeholder: item?.id === "pastilhas" ? "Medidas em mm (pastilhas e discos, os dois lados)" : "Observação (opcional)",
  });
  let custo = null;
  const botaoCusto = el("button", {
    type: "button",
    class: "botao botao--secundario",
    onClick: async () => {
      const n = await pedirNumero({ titulo: "Custo (peça + mão de obra)", valorInicial: custo });
      if (n == null) return;
      custo = n;
      botaoCusto.textContent = `Custo: R$ ${n.toFixed(2).replace(".", ",")}`;
    },
  }, "Informar custo (opcional)");

  abrirFolha({
    titulo: item ? item.nome : "Serviço avulso",
    conteudo: [
      el("p", { class: "folha__ajuda" }, `Com ${fmtKm(km)}.`),
      descricao, data, local, botaoCusto, obs,
    ],
    rodape: (folha) => [
      el("button", {
        type: "button",
        class: "botao botao--primario botao--gigante",
        onClick: async () => {
          const s = await P.lancarServico({
            itemId: item?.id ?? null,
            descricao: descricao.value.trim() || item?.nome || "Serviço",
            data: data.value || M.dataISO(),
            km,
            custo,
            local: local.value.trim(),
            obs: obs.value.trim(),
          });
          vibrar();
          folha.fechar();
          mostrarToast({
            titulo: "Serviço registrado",
            detalhe: `${s.descricao} · ${fmtKm(km)}`,
            aoDesfazer: () => P.apagarServico(s.id),
          });
        },
      }, "Salvar serviço"),
    ],
  });
}

/** Criar ou editar um item: nome, intervalo em km e em meses, observação. */
function editarItem(item) {
  const novo = !item;
  const estado = item ? { ...item } : { id: null, nome: "", intervaloKm: null, intervaloMeses: null, obs: "" };
  const nome = el("input", { type: "text", class: "man__campo", value: estado.nome, placeholder: "Nome do item" });
  const obs = el("textarea", { class: "man__texto", rows: 2, placeholder: "Observação / fonte do intervalo" });
  obs.value = estado.obs ?? "";

  const botaoNumero = (rotulo, chave, sufixo) => {
    const b = el("button", { type: "button", class: "botao botao--secundario" });
    const texto = () => {
      b.textContent = `${rotulo}: ${estado[chave] ? `${estado[chave].toLocaleString("pt-BR")} ${sufixo}` : "—"}`;
    };
    texto();
    b.addEventListener("click", async () => {
      const n = await pedirNumero({
        titulo: rotulo,
        valorInicial: estado[chave],
        modo: "inteiro",
        ajuda: "Zero tira este limite. Sem km e sem meses, o item vira uma pendência única.",
      });
      if (n == null) return;
      estado[chave] = n > 0 ? n : null;
      texto();
    });
    return b;
  };

  abrirFolha({
    titulo: novo ? "Novo item" : "Editar item",
    conteudo: [
      nome,
      botaoNumero("A cada (km)", "intervaloKm", "km"),
      botaoNumero("A cada (meses)", "intervaloMeses", "meses"),
      obs,
      el("p", { class: "folha__ajuda" }, "Vence pelo que chegar primeiro: km ou meses."),
    ],
    rodape: (folha) => [
      el("button", {
        type: "button",
        class: "botao botao--primario botao--gigante",
        onClick: async () => {
          const n = nome.value.trim();
          if (!n) {
            mostrarToast({ titulo: "Dê um nome ao item", tom: "alerta" });
            return;
          }
          const id = estado.id ?? `item_${Date.now().toString(36)}`;
          await P.salvarItem({ ...estado, id, nome: n, obs: obs.value.trim() });
          vibrar(8);
          folha.fechar();
        },
      }, "Salvar"),
    ],
  });
}

/* -------------------------------------------------------------- histórico */

function linhaServico(s) {
  return el("div", { class: "man__servico" },
    el("div", { class: "man__item-topo" },
      el("span", {}, s.descricao || "—"),
      s.custo != null ? el("span", { class: "man__custo" }, `R$ ${s.custo.toFixed(2).replace(".", ",")}`) : null),
    el("small", { class: "man__item-nota" },
      [s.km ? fmtKm(s.km) : null, fmtData(s.data), s.local].filter(Boolean).join(" · ")),
    s.obs ? el("small", { class: "man__item-nota" }, s.obs) : null,
  );
}

function blocoHistorico(r) {
  const ultimos = r.servicos.slice(0, 15);
  return el("section", { class: "man__secao" },
    el("h3", { class: "secao__titulo" }, "Histórico"),
    ultimos.length
      ? el("div", { class: "man__lista" }, ...ultimos.map(linhaServico))
      : el("p", { class: "folha__ajuda" }, "Nenhum serviço ainda. Importe o CSV do app OBD para trazer o histórico."),
    el("button", {
      type: "button",
      class: "botao botao--secundario man__acao",
      onClick: () => lancarServico({ odometro: r.odometro }),
    }, "Registrar serviço avulso"),
  );
}

/* ---------------------------------------------------------------- arquivos */

function blocoArquivos() {
  const arquivo = el("input", { type: "file", accept: ".csv,text/csv,text/plain", class: "oculto" });
  arquivo.addEventListener("change", async () => {
    const f = arquivo.files?.[0];
    arquivo.value = "";
    if (!f) return;
    try {
      const c = await P.importarCsv(await f.text());
      mostrarToast({
        titulo: "Prontuário importado",
        detalhe:
          `${c.plano} itens do plano, ${c.servicos} serviços, ${c.leituras} leituras` +
          (c.removidos ? `, ${c.removidos} removidos` : "") +
          (c.erros.length ? `. ${c.erros.length} linha(s) ignorada(s): ${c.erros[0]}` : ""),
        tom: c.erros.length ? "alerta" : "ok",
        duracao: 10000,
      });
    } catch (erro) {
      mostrarToast({ titulo: "Não deu para importar", detalhe: erro.message, tom: "alerta" });
    }
  });

  return el("section", { class: "man__secao" },
    el("h3", { class: "secao__titulo" }, "Arquivo"),
    el("p", { class: "folha__ajuda" },
      "O mesmo CSV do app OBD do Etios. Importar não duplica o que já está aqui. " +
      "O prontuário também vai junto no backup do Copiloto."),
    arquivo,
    el("div", { class: "man__pe" },
      el("button", { type: "button", class: "botao botao--secundario", onClick: () => arquivo.click() }, "Importar CSV"),
      el("button", {
        type: "button",
        class: "botao botao--secundario",
        onClick: () => entregarArquivo(`prontuario-${M.dataISO()}.csv`, P.exportarCsv(), "text/csv"),
      }, "Exportar CSV"),
    ),
  );
}
