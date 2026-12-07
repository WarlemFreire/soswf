// tela-rotina.js — o plano da semana, editado como uma agenda.
//
// O desenho anterior (grade da semana + linha do tempo de arrastar) era difícil
// de programar no celular: arrasto curto, blocos pequenos, horários soltos que
// precisavam casar um a um. Aqui o dia é uma LISTA em sequência. Cada bloco tem
// uma duração com − e +, e mexer nela empurra o que vem depois. Escolhe-se o dia
// numa faixa de sete botões, e o dia aparece aberto na própria tela.
//
// O dinheiro mora junto: meta do dia em cima, e em cada turno a meta, o caixa
// ao fim e quanto ele exige por hora (plano-dia.js).

import { el, limpar, abrirFolha, chips } from "./ui.js";
import { cfg, salvarConfig } from "./config.js";
import * as R from "./rotina.js";
import * as M from "./metrics.js";
import { lerTaxas } from "./taxas-hora.js";
import * as P from "./plano-dia.js";
import { vibrar, mostrarToast } from "./feedback.js";

const PASSO = 15;

let raizAtual = null;
let taxas = { porHora: [], padrao: 0, medida: false };
let diaAberto = null;
// Ler e configurar são telas diferentes: lendo, o dia é uma tabela sem botão
// nenhum; editando, aparecem os − e + e as ações.
let editando = false;

export async function montarRotina(raiz) {
  raizAtual = raiz;
  if (diaAberto == null) diaAberto = R.planoVigente(rotinaAtual(), Date.now()).dia;
  taxas = await lerTaxas({ forcar: true });
  desenhar();
}

function rotinaAtual() {
  return R.normalizar(cfg("rotina") || R.rotinaVazia());
}

async function salvar(rotina) {
  await salvarConfig("rotina", R.normalizar(rotina));
  desenhar();
}

async function salvarDia(dia, blocos) {
  const rotina = rotinaAtual();
  rotina.dias[dia] = blocos;
  await salvar(rotina);
}

const reais = (v) => `R$ ${M.formatarReais(v, { comCentavos: false })}`;
const reaisHora = (v) => `R$ ${v.toFixed(2).replace(".", ",")}/h`;
const hora = (min) => R.formatarMinutos(min);

function metaPadrao() {
  return Number(cfg("metaIdeal")) || 0;
}

function planoDe(rotina, dia) {
  const meta = P.metaDoDia(rotina, dia, metaPadrao());
  return P.planoDoDia(rotina.dias[dia], { meta, taxaPorHora: taxas.porHora, taxaPadrao: taxas.padrao });
}

function desenhar() {
  if (!raizAtual) return;
  limpar(raizAtual);
  const rotina = rotinaAtual();
  const semana = R.resumoDaSemana(rotina);
  const projecao = R.projecao(rotina, { taxaPorHora: taxas.porHora, taxaPadrao: taxas.padrao });

  raizAtual.append(
    seletorDeDias(rotina),
    editorDoDia(rotina, R.DIAS[diaAberto]),
    blocoSemana(rotina, semana, projecao),
  );
  const alertas = R.avisos(rotina);
  if (alertas.length) raizAtual.append(blocoAvisos(alertas));
}

/* -------------------------------------------------------- os sete dias */

function seletorDeDias(rotina) {
  const hoje = new Date().getDay();
  return el("nav", { class: "dias", "aria-label": "Dia da semana" },
    ...R.DIAS.map((d) => {
      const resumo = R.resumoDoDia(rotina.dias[d.id]);
      const meta = P.metaDoDia(rotina, d.id, metaPadrao());
      return el("button", {
        type: "button",
        class: [
          "dias__dia",
          d.id === diaAberto ? "dias__dia--aberto" : "",
          resumo.trabalho ? "" : "dias__dia--folga",
          d.id === hoje ? "dias__dia--hoje" : "",
        ].filter(Boolean).join(" "),
        "aria-pressed": String(d.id === diaAberto),
        onClick: () => {
          diaAberto = d.id;
          editando = false;
          vibrar(8);
          desenhar();
        },
      },
        el("span", { class: "dias__nome" }, d.curto),
        el("strong", { class: "dias__horas" }, resumo.trabalho ? R.formatarDuracao(resumo.trabalho) : "folga"),
        el("span", { class: "dias__meta" }, resumo.trabalho && meta ? M.formatarReais(meta, { comCentavos: false }) : "—"));
    }));
}

/* ----------------------------------------------------------- o dia */

function editorDoDia(rotina, dia) {
  const blocos = rotina.dias[dia.id];
  const resumo = R.resumoDoDia(blocos);
  const caixa = el("section", { class: "agenda" });

  caixa.append(el("h2", { class: "agenda__titulo" }, el("span", {}, dia.nome),
    resumo.vazio ? null : el("span", { class: "agenda__faixa" }, `${hora(resumo.inicio)} → ${hora(resumo.fim)}`)));

  if (resumo.vazio) {
    caixa.append(
      el("p", { class: "agenda__vazio" }, "Folga. Monte o dia com o modelo combinado ou bloco a bloco."),
      el("button", {
        type: "button",
        class: "botao botao--primario agenda__largo",
        onClick: async () => {
          const r = rotinaAtual();
          r.dias[dia.id] = R.diaModelo(`${dia.id}-${Date.now()}-`);
          r.metas = { ...(r.metas || {}), [dia.id]: R.META_MODELO };
          await salvar(r);
          vibrar(20);
        },
      }, "Usar o plano combinado", el("small", {}, `16h rodando · ${reais(R.META_MODELO)} · 09:00 → 03:00`)),
      el("div", { class: "agenda__acoes" },
        el("button", { type: "button", class: "botao botao--secundario", onClick: () => acrescentar(dia, "trabalho", 240) }, "🚕 + Turno"),
        el("button", { type: "button", class: "botao botao--secundario", onClick: () => copiarDe(dia) }, "Copiar de outro dia")),
    );
    return caixa;
  }

  const plano = planoDe(rotina, dia.id);
  const propria = rotina.metas?.[dia.id] != null;

  if (!editando) {
    caixa.append(...leituraDoDia(dia, blocos, plano, resumo, propria).filter(Boolean));
    return caixa;
  }

  // Meta do dia e começo do dia: as duas alavancas grandes, em cima.
  caixa.append(
    linhaStepper("Meta do dia", reais(plano.meta),
      () => gravarMeta(dia, plano.meta - 10), () => gravarMeta(dia, plano.meta + 10)),
    linhaStepper("Começa às", hora(resumo.inicio),
      () => mover(dia, blocos, -PASSO), () => mover(dia, blocos, PASSO)),
    el("p", { class: "agenda__nota" },
      `${R.formatarDuracao(resumo.trabalho)} rodando · ${R.formatarDuracao(resumo.pausa)} de pausa · exige ${reaisHora(plano.exigeHora)}` +
      (taxas.medida && plano.previsto > 0 ? ` · no seu ritmo, ${reais(plano.previsto)}` : "") +
      (propria ? "" : " · meta dos Ajustes")),
  );
  if (plano.excesso > 0) {
    caixa.append(el("p", { class: "agenda__nota agenda__nota--alerta" },
      `As metas digitadas nos turnos passam ${reais(plano.excesso)} da meta do dia.`));
  }

  // A agenda: um item por bloco, na ordem do dia.
  const porId = new Map(plano.itens.map((i) => [i.id, i]));
  const lista = el("ol", { class: "agenda__lista" });
  let anterior = null;
  for (const b of blocos) {
    if (anterior && b.inicio > anterior.fim) {
      lista.append(el("li", { class: "agenda__vao" }, `livre · ${R.formatarDuracao(b.inicio - anterior.fim)}`));
    }
    lista.append(itemDaAgenda(dia, blocos, b, porId.get(b.id)));
    anterior = b;
  }
  caixa.append(lista);

  caixa.append(
    el("p", { class: "agenda__nota" }, "Toque num bloco para trocar o tipo, a meta, remover ou descer. O − e + mudam a duração e empurram o resto."),
    el("div", { class: "agenda__acoes" },
      el("button", { type: "button", class: "botao botao--secundario", onClick: () => acrescentar(dia, "trabalho", 240) }, "🚕 + Turno"),
      el("button", { type: "button", class: "botao botao--secundario", onClick: () => acrescentar(dia, "descanso", 30) }, "☕ + Pausa")),
    el("div", { class: "agenda__acoes agenda__acoes--discretas" },
      el("button", { type: "button", class: "botao botao--texto", onClick: () => copiarDia(dia) }, "Copiar para outros dias"),
      el("button", {
        type: "button",
        class: "botao botao--texto",
        onClick: async () => {
          const antes = rotinaAtual();
          await salvarDia(dia.id, []);
          mostrarToast({ titulo: `${dia.nome} virou folga`, aoDesfazer: () => salvar(antes) });
        },
      }, "Marcar folga"),
    ),
    el("button", {
      type: "button",
      class: "botao botao--primario agenda__largo",
      onClick: () => { editando = false; vibrar(8); desenhar(); },
    }, "Pronto"),
  );
  return caixa;
}

/**
 * O dia para LER: meta grande, uma linha por bloco, sem botão no meio. Cada
 * turno mostra três números — meta, caixa ao fim, R$/h — em colunas fixas,
 * para o olho correr de cima a baixo. Pausa é uma linha fina.
 */
function leituraDoDia(dia, blocos, plano, resumo, propria) {
  const porId = new Map(plano.itens.map((i) => [i.id, i]));
  const linhas = [];
  let anterior = null;
  for (const b of blocos) {
    if (anterior && b.inicio > anterior.fim) {
      linhas.push(el("tr", { class: "plano-tab__pausa" },
        el("td", {}, `${hora(anterior.fim)}`), el("td", { colspan: "3" }, `livre · ${R.formatarDuracao(b.inicio - anterior.fim)}`)));
    }
    const tipo = R.tipoDe(b.tipo);
    const dur = R.formatarDuracao(b.fim - b.inicio);
    const i = porId.get(b.id);
    if (i) {
      linhas.push(el("tr", { class: "plano-tab__turno" },
        el("td", { class: "plano-tab__hora" }, hora(b.inicio), el("small", {}, hora(b.fim))),
        el("td", {}, el("strong", {}, `Turno ${i.numero}`), el("small", {}, dur)),
        el("td", { class: "plano-tab__num" }, el("strong", {}, reais(i.meta)), el("small", {}, `${Math.round(i.exigeHora)}/h`)),
        el("td", { class: "plano-tab__num" }, el("strong", {}, reais(i.caixaFim)))));
    } else {
      linhas.push(el("tr", { class: "plano-tab__pausa" },
        el("td", {}, hora(b.inicio)),
        el("td", { colspan: "3" }, `${tipo.icone} ${tipo.nome} · ${dur}`)));
    }
    anterior = b;
  }

  return [
    el("div", { class: "plano-cab" },
      el("div", {},
        el("span", { class: "plano-cab__rotulo" }, propria ? "Meta do dia" : "Meta do dia (Ajustes)"),
        el("strong", { class: "plano-cab__meta" }, reais(plano.meta))),
      el("div", { class: "plano-cab__lado" },
        el("span", {}, `${R.formatarDuracao(resumo.trabalho)} rodando`),
        el("span", {}, `${R.formatarDuracao(resumo.pausa)} de pausa`))),
    el("p", { class: "agenda__nota" },
      `Precisa de ${reaisHora(plano.exigeHora)} em média.` +
      (taxas.medida && plano.previsto > 0 ? ` No seu ritmo de sempre, este dia dá ${reais(plano.previsto)}.` : "")),
    plano.excesso > 0
      ? el("p", { class: "agenda__nota agenda__nota--alerta" }, `As metas digitadas nos turnos passam ${reais(plano.excesso)} da meta do dia.`)
      : null,
    el("table", { class: "plano-tab" },
      el("thead", {}, el("tr", {},
        el("th", {}, "Hora"), el("th", {}, "Bloco"), el("th", { class: "plano-tab__num" }, "Meta"), el("th", { class: "plano-tab__num" }, "Caixa"))),
      el("tbody", {}, ...linhas)),
    el("p", { class: "agenda__nota" }, "Meta = quanto fazer no turno (e R$/h que isso pede). Caixa = quanto ter no bolso ao fim dele."),
    el("div", { class: "agenda__acoes" },
      el("button", { type: "button", class: "botao botao--primario", onClick: () => { editando = true; vibrar(8); desenhar(); } }, "✏️ Editar"),
      el("button", { type: "button", class: "botao botao--secundario", onClick: () => copiarDia(dia) }, "Copiar para…")),
  ];
}

function linhaStepper(rotulo, valor, menos, mais) {
  return el("div", { class: "agenda__linha" },
    el("span", { class: "agenda__rotulo" }, rotulo),
    el("div", { class: "campo__stepper" },
      el("button", { type: "button", class: "stepper", onClick: menos, "aria-label": `${rotulo}: menos` }, "−"),
      el("span", { class: "campo__valor" }, valor),
      el("button", { type: "button", class: "stepper", onClick: mais, "aria-label": `${rotulo}: mais` }, "+")));
}

function mover(dia, blocos, delta) {
  const novo = R.deslocarDia(blocos, delta);
  if (novo === blocos) {
    mostrarToast({ titulo: "Não dá para mover mais", tom: "alerta" });
    return;
  }
  vibrar(8);
  salvarDia(dia.id, novo);
}

function itemDaAgenda(dia, blocos, bloco, item) {
  const tipo = R.tipoDe(bloco.tipo);
  const duracao = bloco.fim - bloco.inicio;
  const rodar = R.ehTrabalho(bloco);

  const mudar = (delta) => {
    const novo = R.mudarDuracao(blocos, bloco.id, delta);
    if (novo === blocos) {
      mostrarToast({ titulo: delta < 0 ? "Mínimo de 15 min" : "Passaria do meio-dia seguinte", tom: "alerta" });
      return;
    }
    vibrar(8);
    salvarDia(dia.id, novo);
  };

  return el("li", { class: `agenda__item agenda__item--${rodar ? "rodar" : "pausa"} agenda__item--${tipo.id}` },
    el("button", {
      type: "button",
      class: "agenda__corpo",
      onClick: () => editarBloco(dia, bloco, item),
      "aria-label": `${rodar ? `Turno ${item?.numero}` : tipo.nome}, ${hora(bloco.inicio)} a ${hora(bloco.fim)}. Toque para editar.`,
    },
      el("span", { class: "agenda__hora" }, hora(bloco.inicio), el("small", {}, hora(bloco.fim))),
      el("span", { class: "agenda__texto" },
        el("strong", {}, `${tipo.icone} ${rodar ? `Turno ${item?.numero ?? ""}` : tipo.nome}`),
        rodar && item ? el("small", {}, `meta ${reais(item.meta)}${item.manual ? " (sua)" : ""}`) : null)),
    el("div", { class: "agenda__duracao" },
      el("button", { type: "button", class: "stepper stepper--mini", onClick: () => mudar(-PASSO), "aria-label": "15 minutos a menos" }, "−"),
      el("span", {}, R.formatarDuracao(duracao)),
      el("button", { type: "button", class: "stepper stepper--mini", onClick: () => mudar(PASSO), "aria-label": "15 minutos a mais" }, "+")),
  );
}

async function gravarMeta(dia, valor) {
  const r = rotinaAtual();
  r.metas = { ...(r.metas || {}), [dia.id]: Math.max(0, valor) };
  vibrar(8);
  await salvar(r);
}

async function acrescentar(dia, tipo, minutos) {
  const blocos = rotinaAtual().dias[dia.id];
  const novo = R.acrescentar(blocos, tipo, minutos, { id: `${dia.id}-${Date.now()}` });
  if (novo === blocos) {
    mostrarToast({ titulo: "Não cabe", detalhe: "O dia já vai até o meio-dia seguinte.", tom: "alerta" });
    return;
  }
  vibrar(20);
  await salvarDia(dia.id, novo);
}

/* ------------------------------------------------------ editar um bloco */

function editarBloco(dia, bloco, item) {
  let tipo = bloco.tipo;
  let manual = bloco.meta != null;
  let meta = manual ? bloco.meta : item?.meta ?? 0;
  const corpo = el("div", { class: "edicao" });

  const pintar = () => {
    limpar(corpo);
    const rodar = tipo === "trabalho";
    corpo.append(
      el("p", { class: "folha__ajuda" },
        `${hora(bloco.inicio)} → ${hora(bloco.fim)} · ${R.formatarDuracao(bloco.fim - bloco.inicio)}. A duração muda no − e + da agenda.`),
      chips(R.TIPOS.map((t) => ({ id: t.id, nome: t.nome, icone: t.icone })), {
        selecionado: tipo,
        classe: "chips--tipos",
        aoEscolher: (id) => { tipo = id; pintar(); },
      }),
      rodar
        ? el("div", { class: "edicao__meta" },
            el("span", { class: "campo__rotulo" }, "Meta do turno"),
            el("div", { class: "campo__opcoes" },
              el("button", { type: "button", class: `chip ${!manual ? "chip--ativo" : ""}`.trim(), onClick: () => { manual = false; pintar(); } }, "Pelo histórico"),
              el("button", { type: "button", class: `chip ${manual ? "chip--ativo" : ""}`.trim(), onClick: () => { manual = true; pintar(); } }, "À mão")),
            manual
              ? linhaStepper("Valor", reais(meta), () => { meta = Math.max(0, meta - 5); pintar(); }, () => { meta += 5; pintar(); })
              : el("p", { class: "folha__ajuda" }, item
                  ? `${reais(item.meta)}: a parte da meta do dia que o seu ritmo neste horário justifica.`
                  : "Calculada ao salvar."))
        : null,
    );
  };
  pintar();

  const folha = abrirFolha({
    titulo: R.ehTrabalho(bloco) ? `Turno ${item?.numero ?? ""}` : R.tipoDe(bloco.tipo).nome,
    conteudo: corpo,
    rodape: [
      el("button", {
        type: "button",
        class: "botao botao--perigo",
        onClick: async () => {
          const antes = rotinaAtual();
          await salvarDia(dia.id, R.removerBloco(antes.dias[dia.id], bloco.id));
          folha.fechar();
          mostrarToast({ titulo: "Bloco removido", detalhe: "Os seguintes subiram.", aoDesfazer: () => salvar(antes) });
        },
      }, "Remover"),
      el("button", {
        type: "button",
        class: "botao botao--secundario",
        onClick: async () => {
          await salvarDia(dia.id, R.descerBloco(rotinaAtual().dias[dia.id], bloco.id));
          folha.fechar();
        },
      }, "Descer ↓"),
      el("button", {
        type: "button",
        class: "botao botao--primario",
        onClick: async () => {
          const blocos = rotinaAtual().dias[dia.id].map((b) => {
            if (b.id !== bloco.id) return b;
            const { meta: _velha, ...resto } = b;
            return tipo === "trabalho" && manual ? { ...resto, tipo, meta } : { ...resto, tipo };
          });
          await salvarDia(dia.id, blocos);
          vibrar(20);
          folha.fechar();
        },
      }, "Salvar"),
    ],
  });
}

/* --------------------------------------------------------- a semana */

function blocoSemana(rotina, semana, projecao) {
  if (!semana.trabalho) return el("div");
  const metaSemana = R.DIAS.reduce(
    (s, d) => s + (rotina.dias[d.id].some(R.ehTrabalho) ? P.metaDoDia(rotina, d.id, metaPadrao()) : 0), 0);
  const pct = Math.round(projecao.cobertura * 100);
  return el("section", { class: "rotina__secao" },
    el("h2", { class: "secao__titulo" }, "A semana"),
    el("div", { class: "rotina__tiles" },
      el("div", { class: "rotina__tile" }, el("strong", {}, R.formatarDuracao(semana.trabalho)), el("span", {}, "rodando")),
      el("div", { class: "rotina__tile" }, el("strong", {}, reais(metaSemana)), el("span", {}, "de meta")),
      el("div", { class: "rotina__tile" }, el("strong", {}, String(semana.folgas)), el("span", {}, semana.folgas === 1 ? "folga" : "folgas"))),
    el("p", { class: "rotina__nota" },
      !taxas.medida
        ? "Sem histórico ainda: as metas dos turnos são iguais por hora."
        : `No seu ritmo, a semana renderia ${reais(projecao.ganho)}` +
          (pct >= 70 ? "." : ` (só ${pct}% do plano cai em horas que você já rodou).`)));
}

/** Recolhido: com sete dias iguais, os avisos se repetem e viram um paredão. */
function blocoAvisos(alertas) {
  const alerta = alertas.filter((a) => a.grau === "alerta").length;
  return el("details", { class: "rotina__secao rotina__cobra" },
    el("summary", {}, `${alerta ? "⚠️" : "💡"} O que este plano cobra (${alertas.length})`),
    el("div", { class: "rotina__avisos" },
      ...alertas.map((a) =>
        el("div", { class: `rotina__aviso rotina__aviso--${a.grau}` },
          el("span", { "aria-hidden": "true" }, a.grau === "alerta" ? "⚠️" : "💡"),
          el("span", {}, a.texto)))));
}

/* ---------------------------------------------------------- copiar */

function copiarDia(origem) {
  const alvos = new Set();
  const botoes = R.DIAS.filter((d) => d.id !== origem.id).map((d) =>
    el("button", {
      type: "button",
      class: "copiar__dia",
      onClick: (ev) => {
        if (alvos.has(d.id)) alvos.delete(d.id);
        else alvos.add(d.id);
        ev.currentTarget.classList.toggle("copiar__dia--ativo", alvos.has(d.id));
        vibrar(8);
      },
    }, d.nome));
  const folha = abrirFolha({
    titulo: `Copiar ${origem.nome} para`,
    conteudo: el("div", { class: "copiar" },
      el("button", {
        type: "button",
        class: "botao botao--texto",
        onClick: () => {
          R.DIAS.filter((d) => d.id !== origem.id).forEach((d) => alvos.add(d.id));
          botoes.forEach((b) => b.classList.add("copiar__dia--ativo"));
        },
      }, "Todos os dias"),
      ...botoes),
    rodape: [
      el("button", {
        type: "button",
        class: "botao botao--primario",
        onClick: async () => {
          if (!alvos.size) return folha.fechar();
          const rotina = rotinaAtual();
          for (const alvo of alvos) {
            rotina.dias[alvo] = rotina.dias[origem.id].map((b, i) => ({ ...b, id: `${alvo}-${Date.now()}-${i}` }));
            if (rotina.metas?.[origem.id] != null) rotina.metas = { ...rotina.metas, [alvo]: rotina.metas[origem.id] };
          }
          await salvar(rotina);
          folha.fechar();
          mostrarToast({ titulo: `${origem.nome} copiado para ${alvos.size} ${alvos.size === 1 ? "dia" : "dias"}` });
        },
      }, "Copiar"),
    ],
  });
}

function copiarDe(destino) {
  const rotina = rotinaAtual();
  const fontes = R.DIAS.filter((d) => d.id !== destino.id && rotina.dias[d.id].length);
  if (!fontes.length) {
    mostrarToast({ titulo: "Nenhum outro dia montado", tom: "alerta" });
    return;
  }
  const folha = abrirFolha({
    titulo: `Copiar para ${destino.nome}`,
    conteudo: el("div", { class: "copiar" },
      ...fontes.map((d) =>
        el("button", {
          type: "button",
          class: "copiar__dia",
          onClick: async () => {
            const r = rotinaAtual();
            r.dias[destino.id] = r.dias[d.id].map((b, i) => ({ ...b, id: `${destino.id}-${Date.now()}-${i}` }));
            if (r.metas?.[d.id] != null) r.metas = { ...r.metas, [destino.id]: r.metas[d.id] };
            await salvar(r);
            folha.fechar();
          },
        }, `${d.nome} · ${R.formatarDuracao(R.resumoDoDia(rotina.dias[d.id]).trabalho)}`))),
  });
}
