// tela-agora.js — a tela que fica aberta 90% do tempo. Responde uma pergunta
// só: "como estou indo agora?".

import { el, limpar, abrirFolha, chips } from "./ui.js";
import * as M from "./metrics.js";
import * as R from "./rotina.js";
import * as P from "./plano-dia.js";
import * as TX from "./taxas-hora.js";
import * as FX from "./faixas.js";
import * as store from "./store.js";
import { cfg, configAtual, salvarConfig, MOTIVOS_PAUSA, PLATAFORMAS } from "./config.js";
import { vibrar, falar } from "./feedback.js";
import { abrirRegistro } from "./tela-registro.js";
import { abrirFechamento } from "./tela-fechamento.js";
import { abrirCusto } from "./tela-custo.js";
import { Teclado } from "./keypad.js";
import { cartaoManutencaoAgora } from "./tela-manutencao.js";

const NOME_NIVEL = { abaixo: "abaixo", piso: "piso", ideal: "ideal", otimo: "ótimo" };

export function montarAgora(raiz) {
  const desenhar = () => render(raiz);
  store.assinar(desenhar);
  // O relogio corre, entao a tela precisa do tique de 1s. Mas nao ha por que
  // redesenhar atras de uma folha aberta ou com o app em segundo plano — sao
  // 10 horas de bateria em jogo.
  setInterval(() => {
    if (document.hidden || document.querySelector(".folha-fundo")) return;
    desenhar();
  }, 1000);
  desenhar();
}

function render(raiz) {
  const jornada = store.jornadaAtiva();
  limpar(raiz);
  raiz.append(jornada ? painelAtivo() : painelParado());
}

/* ------------------------------------------------------ aceitar ou recusar */

/**
 * Abaixo de quanto recusar a corrida, nesta faixa horária.
 *
 * Dois números e nada mais. A primeira versão explicava os dois pisos ali
 * mesmo, em dois parágrafos, e isso come a tela inteira de um app que se lê de
 * relance a 60 por hora. O porquê mora a um toque de distância.
 *
 * O que ainda nao dá para medir vira travessão, nao some: um lugar vazio na
 * mesma posição de sempre se lê mais rápido do que um bloco que muda de forma.
 */
function blocoAceite() {
  const piso = store.pisoDeAceiteAgora();
  if (!piso || piso.hora == null) return null;

  const coluna = (valor, unidade) =>
    el(
      "div",
      { class: "aceite__coluna" },
      el("strong", { class: "aceite__valor" }, valor),
      el("span", { class: "aceite__unidade" }, unidade)
    );

  return el(
    "button",
    { type: "button", class: "aceite", onClick: () => explicarAceite(piso) },
    el(
      "div",
      { class: "aceite__topo" },
      el("span", { class: "aceite__periodo" }, "Recuse abaixo de"),
      el("span", { class: "aceite__n" }, piso.periodo.nome)
    ),
      el("div", { class: "aceite__colunas" }, coluna(piso.hora.toFixed(0), "R$/h"))
  );
}

/** O porquê dos dois pisos, fora da tela principal. */
function explicarAceite(piso) {
  const tipicas = piso.tipicas;
  const linha = (titulo, texto) =>
    el("div", { class: "explica__item" }, el("strong", {}, titulo), el("p", {}, texto));

  abrirFolha({
    titulo: `Aceite · ${piso.periodo.nome}`,
    conteudo: [
      linha(
        `Por hora · ${piso.hora.toFixed(0)} R$/h`,
        "É o seu R$/hora de jornada nesta faixa, que já conta espera e deslocamento. Corrida acima disso puxa o dia para cima; abaixo, derruba."
      ),
      linha(
        "Por que não tem piso por km",
        "Ele precisaria saber quanto do seu km tem passageiro, e isso só é confiável com todas as corridas do dia lançadas. Com metade lançada a conta dobra o piso e manda recusar corrida boa."
      ),
      tipicas?.km || tipicas?.hora
        ? linha(
            "Para comparar",
            `Suas corridas desta faixa costumam dar ${[
              tipicas.km ? `${tipicas.km.ideal.toFixed(2).replace(".", ",")} R$/km` : null,
              tipicas.hora ? `${tipicas.hora.ideal.toFixed(0)} R$/h` : null,
            ]
              .filter(Boolean)
              .join(" e ")}. Isso é a mediana — metade fica abaixo dela, então ela não serve de corte.`
          )
        : null,
    ].filter(Boolean),
  });
}

/* --------------------------------------------------------- plano de hoje */

/**
 * O plano da semana aparecendo na tela principal. Sem rotina montada nao
 * aparece nada: um cartão vazio convidando a configurar é ruído para quem só
 * quer abrir a jornada e sair.
 */
function cartaoDoPlano() {
  const rotina = cfg("rotina");
  if (!rotina) return null;
  const e = R.estadoAgora(rotina, Date.now(), { desde: store.jornadaAtiva()?.horaInicio });
  if (e.vazio) return null;

  const faixa = `${R.formatarMinutos(e.inicio)} → ${R.formatarMinutos(e.fim)}`;
  let recado;
  if (e.terminou) recado = "O plano de hoje já passou.";
  else if (e.antesDeComecar) {
    recado = e.faltaParaComecar <= 90
      ? `Começa em ${R.formatarDuracao(e.faltaParaComecar)}.`
      : `${R.formatarDuracao(e.trabalho)} de volante planejados.`;
  } else {
    recado = `Deveria estar rodando há ${R.formatarDuracao(e.agora - e.inicio)}.`;
  }
  const hoje = planoDeHoje();
  if (hoje && !e.terminou) {
    recado += ` Meta R$ ${M.formatarReais(hoje.plano.meta, { comCentavos: false })} em ${hoje.plano.itens.length} ` +
      `turno${hoje.plano.itens.length > 1 ? "s" : ""} (R$ ${hoje.plano.exigeHora.toFixed(2).replace(".", ",")}/h).`;
  }

  return el(
    "div",
    { class: `plano ${e.terminou ? "plano--passado" : ""}`.trim() },
    el(
      "div",
      { class: "plano__linha" },
      el("span", { class: "plano__rotulo" }, e.deOntem ? "Plano de ontem, ainda em curso" : "Plano de hoje"),
      el("strong", { class: "plano__faixa" }, faixa)
    ),
    el("p", { class: "plano__recado" }, recado)
  );
}

/**
 * O plano do dia com dinheiro: o turno em que ele está, quanto deveria ter no
 * caixa agora, e quanto o que falta exige por hora de volante. A meta de cada
 * turno vem da rotina (plano-dia.js); o atraso é redistribuído pelo que sobra.
 */
let lendoTaxas = false;

export function planoDeHoje(agora = Date.now()) {
  const bruta = cfg("rotina");
  if (!bruta) return null;
  const rotina = R.normalizar(bruta);
  const jornada = store.jornadaAtiva();
  const vig = R.planoVigente(rotina, agora, { desde: jornada?.horaInicio });
  if (!vig.blocos.some(R.ehTrabalho)) return null;
  const meta = P.metaDoDia(rotina, vig.dia, Number(cfg("metaIdeal")) || 0);
  if (!(meta > 0)) return null;

  const taxas = TX.taxasEmCache();
  if (!taxas && !lendoTaxas) {
    lendoTaxas = true;
    TX.lerTaxas().then(() => store.notificar()).catch(() => {}).finally(() => (lendoTaxas = false));
  }
  const plano = P.planoDoDia(vig.blocos, { meta, taxaPorHora: taxas?.porHora ?? [], taxaPadrao: taxas?.padrao ?? 0 });
  return { vig, plano, acomp: P.acompanhar(plano, { agora: vig.agora, caixa: store.saldoDoDia() }) };
}

function cartaoDoTurno() {
  const hoje = planoDeHoje();
  if (!hoje) return null;
  const { plano, acomp: a } = hoje;
  const reais = (v) => `R$ ${M.formatarReais(v, { comCentavos: false })}`;
  const porHora = (v) => `R$ ${v.toFixed(2).replace(".", ",")}/h`;
  const numero = (rotulo, valor, classe = "") => el("span", {}, el("small", {}, rotulo), el("b", { class: classe }, valor));

  if (a.batida) {
    return el("div", { class: "plano plano--batida" },
      el("div", { class: "plano__linha" },
        el("span", { class: "plano__rotulo" }, "Meta do dia batida"),
        el("strong", { class: "plano__faixa" }, `${reais(a.caixa)} de ${reais(a.meta)}`)),
      el("p", { class: "plano__recado" }, "🎯 Pode encerrar a jornada."));
  }

  let titulo;
  let faixa;
  if (a.atual) {
    titulo = `Turno ${a.atual.numero} de ${plano.itens.length}`;
    faixa = `${R.formatarMinutos(a.atual.inicio)} → ${R.formatarMinutos(a.atual.fim)}`;
  } else if (a.pausaAtual) {
    const tipo = R.tipoDe(a.pausaAtual.tipo);
    titulo = `${tipo.icone} ${tipo.nome}`;
    faixa = `até ${R.formatarMinutos(a.pausaAtual.fim)}`;
  } else if (a.antes) {
    titulo = "Antes do primeiro turno";
    faixa = `começa ${R.formatarMinutos(plano.itens[0].inicio)}`;
  } else if (a.terminou) {
    titulo = "Plano do dia terminou";
    faixa = `faltaram ${reais(a.falta)}`;
  } else {
    titulo = "Entre turnos";
    faixa = a.proximo ? `próximo ${R.formatarMinutos(a.proximo.inicio)}` : "";
  }

  const dif = a.diferenca;
  const difTexto = `${dif >= 0 ? "+" : "−"}${reais(Math.abs(dif))}`;
  const recados = [];
  if (a.exigeHora != null) {
    recados.push(`Faltam ${reais(a.falta)} em ${R.formatarDuracao(a.minutosRestantes)} de volante → ${porHora(a.exigeHora)}.`);
  }
  if (a.atualAjustado) {
    recados.push(`Até ${R.formatarMinutos(a.atual.fim)}: chegar a ${reais(a.atualAjustado.caixaFim)} no caixa.`);
  } else if (a.proximo) {
    const prox = a.ajustados.find((x) => x.id === a.proximo.id);
    if (prox) recados.push(`Turno ${a.proximo.numero} (${R.formatarMinutos(a.proximo.inicio)}): meta ${reais(prox.meta)}.`);
  }
  if (a.proximaPausa && !a.pausaAtual) {
    const tipo = R.tipoDe(a.proximaPausa.tipo);
    recados.push(`Próxima pausa: ${R.formatarMinutos(a.proximaPausa.inicio)} ${tipo.icone} ${tipo.nome.toLowerCase()} (${R.formatarDuracao(a.proximaPausa.minutos)}).`);
  }

  return el("div", { class: "plano" },
    el("div", { class: "plano__linha" },
      el("span", { class: "plano__rotulo" }, `${titulo} · meta ${reais(a.meta)}`),
      el("strong", { class: "plano__faixa" }, faixa)),
    el("div", { class: "plano__numeros" },
      numero("caixa", reais(a.caixa)),
      numero("deveria ter", reais(a.esperado)),
      numero(dif >= 0 ? "adiantado" : "atrasado", difTexto, dif >= 0 ? "plano__adiantado" : "plano__atrasado")),
    ...recados.map((t) => el("p", { class: "plano__recado" }, t)));
}

/** Uma linha só, no rodapé da jornada ativa: quanto do plano já foi. */
function linhaDoPlano() {
  const rotina = cfg("rotina");
  if (!rotina) return null;
  const e = R.estadoAgora(rotina, Date.now(), { desde: store.jornadaAtiva()?.horaInicio });
  if (e.vazio) return null;

  const partes = [`plano ${R.formatarDuracao(e.trabalho)}`];
  if (e.terminou) {
    // Passar do planejado nao é erro; é informação. Quem esticou o turno
    // merece ver por quanto, em vez de o app fingir que o plano continua.
    partes.push(`${R.formatarDuracao(e.alemDoPlano)} além do plano`);
  } else {
    partes.push(`faltam ${R.formatarDuracao(e.restante)}`);
    if (e.proximaPausa) partes.push(`pausa ${R.formatarMinutos(e.proximaPausa.inicio)}`);
    else partes.push(`até ${R.formatarMinutos(e.fim)}`);
  }

  return el(
    "div",
    { class: "dados__linha dados__plano" },
    el("span", { class: "dados__gps" }, partes.join(" · "))
  );
}

/* ------------------------------------------------------ jornada parada */

function painelParado() {
  const base = store.saldoDoDia();
  const anteriores = store.jornadasDoDia().length;

  return el(
    "div",
    { class: "vazio" },
    el("div", { class: "vazio__marca" }, "Copiloto"),
    cartaoManutencaoAgora(),
    cartaoDoPlano(),
    anteriores
      ? el(
          "div",
          { class: "vazio__resumo" },
          el("div", { class: "vazio__resumo-valor" }, `R$ ${M.formatarReais(base, { comCentavos: false })}`),
          el(
            "div",
            { class: "vazio__resumo-nota" },
            `hoje, em ${anteriores} jornada${anteriores > 1 ? "s" : ""} encerrada${anteriores > 1 ? "s" : ""}`
          )
        )
      : el("p", { class: "vazio__texto" }, "Nenhuma jornada aberta."),
    el(
      "button",
      { type: "button", class: "botao botao--primario botao--gigante", onClick: abrirNovaJornada },
      anteriores ? "ABRIR OUTRA JORNADA" : "ABRIR JORNADA"
    ),
    el("p", { class: "vazio__dica" }, "Um toque aqui, o odômetro, e você está rodando.")
  );
}

/**
 * Abertura de jornada. Quando já houve jornada hoje, pede também o saldo atual
 * de cada plataforma: a Uber não zera "ganhos de hoje" ao meio-dia, então sem
 * essa linha de base a jornada da tarde nasceria herdando o dinheiro da manhã
 * e mostrando um R$/hora que ela não produziu.
 */
async function abrirNovaJornada() {
  vibrar();
  const sugestao = await store.saldoInicialSugerido();
  const temAnterior = Object.keys(sugestao).length > 0;

  const alvos = [
    { id: "odometro", nome: "Odômetro" },
    ...(temAnterior
      ? PLATAFORMAS.filter((p) => cfg("plataformasAtivas").includes(p.id)).map((p) => ({
          id: p.id,
          nome: p.nome,
        }))
      : []),
  ];

  const valores = { odometro: null, ...sugestao };
  let alvo = "odometro";

  const visor = el("div", { class: "visor visor--odometro" }, "—");
  const legenda = el("div", { class: "visor__legenda" }, "");
  const caixaTeclado = el("div", { class: "registro__teclado" });
  const teclados = {
    odometro: new Teclado({ modo: "inteiro", aoMudar: aoDigitar }),
    ...Object.fromEntries(PLATAFORMAS.map((p) => [p.id, new Teclado({ modo: "dinheiro", aoMudar: aoDigitar })])),
  };

  const linhaAlvos = chips(alvos, { selecionado: alvo, classe: "chips--alvos", aoEscolher: selecionar });
  const botao = el(
    "button",
    { type: "button", class: "botao botao--primario botao--gigante", disabled: true, onClick: comecar },
    "COMEÇAR"
  );

  const folha = abrirFolha({
    titulo: temAnterior ? "Nova jornada de hoje" : "Odômetro agora",
    classe: "folha--alta folha--registro",
    conteudo: [
      temAnterior ? el("p", { class: "folha__ajuda" }, "Confira o saldo em que cada plataforma está agora — é a partir dele que esta jornada conta.") : null,
      alvos.length > 1 ? linhaAlvos : null,
      visor,
      legenda,
      caixaTeclado,
    ],
    rodape: [botao],
  });

  selecionar(alvo);

  function selecionar(id) {
    valores[alvo] = teclados[alvo].valor;
    alvo = id;
    caixaTeclado.replaceChildren(teclados[id].el);
    teclados[id].definir(valores[id] ?? null);
    visor.classList.toggle("visor--odometro", id === "odometro");
    atualizar();
  }

  function aoDigitar() {
    valores[alvo] = teclados[alvo].valor;
    atualizar();
  }

  function atualizar() {
    visor.textContent = teclados[alvo].exibicao;
    legenda.textContent =
      alvo === "odometro"
        ? "O número do painel. Entra duas vezes por dia: agora e no fim."
        : `Saldo atual na ${PLATAFORMAS.find((p) => p.id === alvo)?.nome} — o que já está no bolso hoje`;
    botao.disabled = !(valores.odometro > 0);
  }

  async function comecar() {
    valores[alvo] = teclados[alvo].valor;
    if (!(valores.odometro > 0)) return;

    const saldoInicial = {};
    for (const p of PLATAFORMAS) if (valores[p.id] > 0) saldoInicial[p.id] = valores[p.id];

    await store.abrirJornada({ odometroInicio: valores.odometro, saldoInicial });
    vibrar([30, 40, 30]);
    falar("Jornada aberta.");
    folha.fechar();
  }
}

/* ------------------------------------------------------ jornada ativa */

function painelAtivo() {
  const m = store.metricas();
  const pausa = store.pausaEmCurso();
  const config = configAtual();
  const dirigindo = cfg("modoDirigindo");

  const raiz = el("div", { class: `agora ${pausa ? "agora--pausado" : ""}`.trim() });
  raiz.append(blocoSaldo(m, pausa));
  // Rodando, só o que é de segurança: freio, direção, pneu, vazamento.
  const seguranca = cartaoManutencaoAgora({ soCritico: true });
  if (seguranca) raiz.append(seguranca);

  if (dirigindo) {
    raiz.append(el("div", { class: "metricas metricas--reduzida" }, tileHora(m)));
    const turno = cartaoDoTurno();
    if (turno) raiz.append(turno);
    raiz.append(blocoAcoes(pausa, true));
    return raiz;
  }

  raiz.append(el("div", { class: "metricas" }, tileHora(m), tileKm(m), tileTempo(m)));
  raiz.append(medidorKm(m, config));
  raiz.append(blocoAceite());
  raiz.append(barraMeta(m));
  const turno = cartaoDoTurno();
  if (turno) raiz.append(turno);
  raiz.append(linhaProjecao(m));
  raiz.append(blocoAcoes(pausa, false));
  raiz.append(rodapeDados(m, config));
  return raiz;
}

function blocoSaldo(m, pausa) {
  if (pausa) {
    const motivo = MOTIVOS_PAUSA.find((x) => x.id === pausa.motivo);
    return el(
      "section",
      { class: "saldo saldo--pausa" },
      el("div", { class: "saldo__rotulo" }, `Em pausa · ${motivo?.nome || pausa.motivo}`),
      el("div", { class: "cronometro" }, M.formatarDuracao(Date.now() - pausa.horaInicio)),
      el("div", { class: "saldo__nota" }, `Relógio parado. Saldo R$ ${M.formatarReais(m.saldo)}`)
    );
  }
  return el(
    "section",
    { class: "saldo" },
    el("div", { class: "saldo__rotulo" }, "Saldo do dia"),
    el(
      "div",
      { class: "saldo__valor" },
      el("span", { class: "saldo__cifrao" }, "R$"),
      M.formatarReais(m.saldo, { comCentavos: false })
    ),
    m.base > 0
      ? el(
          "div",
          { class: "saldo__nota" },
          `${M.formatarReais(m.base, { comCentavos: false })} ao abrir ` +
            `+ ${M.formatarReais(m.ganho, { comCentavos: false })} nesta jornada`
        )
      : null
  );
}

/**
 * O número grande é o do bloco, não o do dia. A cor é o que se lê de relance, e
 * ela precisa dizer "como estou agora" — a média acumulada do dia, na oitava
 * hora, já está quase toda decidida pelo passado. O dia continua visível na
 * linha de baixo, e a barra de meta logo abaixo é onde ele realmente importa.
 */
function tile(rotulo, { valorBloco, nivelBloco, valorDia, nivelDia, casas, sufixoDia }) {
  const temBloco = valorBloco != null;
  const grande = temBloco ? valorBloco : valorDia;
  const nivel = temBloco ? nivelBloco : nivelDia;

  return el(
    "div",
    { class: `tile tile--${nivel || "neutro"}` },
    el("div", { class: "tile__rotulo" }, rotulo),
    el("div", { class: "tile__valor" }, grande == null ? "—" : grande.toFixed(casas).replace(".", ",")),
    el("div", { class: "tile__nivel" }, temBloco ? `bloco · ${NOME_NIVEL[nivel] || ""}`.trim() : "dia"),
    el(
      "div",
      { class: `tile__dia ${temBloco ? "" : "tile__dia--fraco"}`.trim() },
      temBloco
        ? `dia ${valorDia == null ? "—" : valorDia.toFixed(casas).replace(".", ",")}${sufixoDia || ""}`
        : "bloco —"
    )
  );
}

function tileHora(m) {
  return tile("R$/hora", {
    valorBloco: m.bloco?.reaisPorHora ?? null,
    nivelBloco: m.bloco?.nivelHora,
    valorDia: m.reaisPorHora,
    nivelDia: m.nivelHora,
    casas: 0,
  });
}

function tileKm(m) {
  return tile("R$/km", {
    valorBloco: m.bloco?.reaisPorKm ?? null,
    nivelBloco: m.bloco?.nivelKm,
    valorDia: m.reaisPorKm,
    nivelDia: m.nivelKm,
    casas: 2,
    // GPS é estimativa; odômetro é medição. Quem usa esse número para aceitar
    // corrida tem direito de saber qual dos dois está vendo.
    sufixoDia: m.fonteKm === "gps" ? " ᴳᴾˢ" : "",
  });
}

function tileTempo(m) {
  return el(
    "div",
    { class: "tile tile--neutro" },
    el("div", { class: "tile__rotulo" }, "Ativo"),
    el("div", { class: "tile__valor" }, M.formatarDuracao(m.msAtivo)),
    el("div", { class: "tile__nivel" }, `rua ${M.formatarDuracao(m.msRua)}`),
    el(
      "div",
      { class: "tile__dia tile__dia--fraco" },
      m.bloco ? `bloco ${M.formatarDuracao(m.bloco.msAtivo)}` : "—"
    )
  );
}

/**
 * Medidor do R$/km com as tres faixas do periodo e a linha de break-even —
 * o unico numero do app que nao é opiniao: abaixo dele o dia dá prejuízo.
 */
function medidorKm(m, config) {
  const custos = M.custosEstimados(1, config, store.energiaKm());
  const agulha = m.bloco?.reaisPorKm ?? m.reaisPorKm;
  const teto = Math.max(m.faixaKm.otimo * 1.25, (agulha ?? 0) * 1.1, custos.totalKm * 1.5);
  const piso = custos.totalKm * 0.6;
  const faixa = teto - piso;
  const pct = (v) => `${Math.min(100, Math.max(0, ((v - piso) / faixa) * 100))}%`;
  const largura = (v) => `${Math.min(100, Math.max(0, (v / faixa) * 100))}%`;

  const trilha = el(
    "div",
    { class: "medidor__trilha" },
    el("div", { class: "medidor__zona medidor__zona--abaixo", style: { width: pct(m.faixaKm.piso) } }),
    el("div", { class: "medidor__zona medidor__zona--piso", style: { width: largura(m.faixaKm.ideal - m.faixaKm.piso) } }),
    el("div", { class: "medidor__zona medidor__zona--ideal", style: { width: largura(m.faixaKm.otimo - m.faixaKm.ideal) } }),
    el("div", { class: "medidor__zona medidor__zona--otimo", style: { flex: "1" } }),
    el("div", {
      class: "medidor__breakeven",
      style: { left: pct(custos.totalKm) },
      title: `Custo real R$ ${M.formatarReais(custos.totalKm)}/km`,
    }),
    agulha != null ? el("div", { class: "medidor__agulha", style: { left: pct(agulha) } }) : null
  );

  return el(
    "section",
    { class: "medidor" },
    trilha,
    el(
      "div",
      { class: "medidor__legenda" },
      el("span", {}, `chão ${M.formatarReais(custos.totalKm)}`),
      el("span", {}, `piso ${m.faixaKm.piso.toFixed(2).replace(".", ",")}`),
      el("span", {}, `ideal ${m.faixaKm.ideal.toFixed(2).replace(".", ",")}`),
      el("span", {}, `ótimo ${m.faixaKm.otimo.toFixed(2).replace(".", ",")}`)
    )
  );
}

function metasDaJornada() {
  const j = store.jornadaAtiva();
  return { metaMinima: j.metaMinima, metaIdeal: j.metaIdeal, metaOtima: j.metaOtima };
}

/**
 * Até que horas a projeção deve olhar.
 *
 * A jornada manda, porque foi ele quem ajustou na mão. Sem ajuste, quem manda
 * é o plano da semana: se a rotina de hoje termina às 4h, projetar até as 23h
 * das configurações responderia a uma pergunta que ele não fez.
 */
function horaLimiteDaJornada() {
  const jornada = store.jornadaAtiva();
  return (
    jornada?.horaLimite ??
    R.horaDeParar(cfg("rotina"), Date.now(), { desde: jornada?.horaInicio }) ??
    cfg("horaLimiteMeta")
  );
}

function barraMeta(m) {
  const metas = metasDaJornada();
  const lista = M.patamares(metas);
  const teto = Math.max(lista[lista.length - 1].alvo, m.saldo) * 1.02;
  const pct = (v) => `${Math.min(100, (v / teto) * 100)}%`;
  const proximo = M.proximoPatamar(m.saldo, metas);

  return el(
    "section",
    { class: "meta" },
    el(
      "div",
      { class: "meta__barra" },
      el("div", { class: "meta__preenchimento", style: { width: pct(m.saldo) } }),
      ...lista.map((p, i) =>
        el(
          "div",
          {
            class: `meta__marca ${m.saldo >= p.alvo ? "meta__marca--batida" : ""}`.trim(),
            style: { left: pct(p.alvo) },
          },
          el(
            "span",
            { class: `meta__marca-rotulo ${i === lista.length - 1 ? "meta__marca-rotulo--fim" : ""}`.trim() },
            p.nome
          )
        )
      )
    ),
    el(
      "div",
      { class: "meta__texto" },
      proximo
        ? el(
            "span",
            {},
            "Faltam ",
            el("strong", {}, `R$ ${M.formatarReais(proximo.alvo - m.saldo, { comCentavos: false })}`),
            ` para a ${proximo.nome.toLowerCase()}`
          )
        : el("span", { class: "meta__texto--completa" }, "Todas as metas batidas hoje 🎉")
    )
  );
}

/**
 * A versão anterior dizia só "meta fora de alcance no ritmo atual" — um
 * veredito sem dado nenhum. Aqui saem os números que permitem decidir:
 * onde o ritmo atual termina, quanto falta e que ritmo seria preciso. A linha
 * é tocável para ajustar a meta na hora.
 */
function linhaProjecao(m) {
  const p = M.projecaoDetalhada({
    // saldo é do dia (de onde a meta parte); ganho e tempo são desta jornada
    // (de onde sai o ritmo). Misturar os dois inventa projeções absurdas.
    saldo: m.saldo,
    ganho: m.ganho,
    msAtivos: m.msAtivo,
    metas: metasDaJornada(),
    horaLimite: horaLimiteDaJornada(),
  });

  const linhas = [];
  let classe = "projecao";

  if (p.tipo === "completa") {
    linhas.push("Tudo batido. O resto do dia é lucro.");
  } else if (p.tipo === "sem_ritmo") {
    linhas.push(`Faltam R$ ${M.formatarReais(p.falta, { comCentavos: false })} para a ${p.alvo.nome.toLowerCase()}`);
    linhas.push(
      p.msAtivos < M.MIN_ATIVO_PROJECAO
        ? "Ritmo em medição — a projeção sai depois de 30 min de jornada"
        : "Registre um saldo para o ritmo aparecer"
    );
    classe += " projecao--fraca";
  } else {
    linhas.push(
      `No ritmo atual: R$ ${M.formatarReais(p.projetado, { comCentavos: false })} até ${M.formatarHora(p.limite)}`
    );
    if (p.tipo === "alcancavel") {
      linhas.push(`${p.alvo.nome} (${M.formatarReais(p.alvo.alvo, { comCentavos: false })}) às ${M.formatarHora(p.chegaEm)}`);
    } else {
      linhas.push(
        `${p.alvo.nome} pede R$ ${p.ritmoNecessario.toFixed(0)}/h nas próximas ` +
          `${p.horasRestantes.toFixed(1).replace(".", ",")}h · você está em ${p.ritmo.toFixed(0)}/h`
      );
      classe += " projecao--alerta";
    }
  }

  return el(
    "button",
    { type: "button", class: `${classe} projecao--botao`, onClick: ajustarMetas },
    ...linhas.map((texto, i) => el("span", { class: i ? "projecao__detalhe" : "projecao__principal" }, texto)),
    el("span", { class: "projecao__toque" }, "tocar para ajustar meta e horário")
  );
}

/**
 * Metas e horário de parar, ajustáveis pela própria linha de projeção.
 *
 * A prévia recalcula enquanto se mexe: dá para girar o horário até as 2h da
 * manhã e ver na hora onde o ritmo atual chegaria — que é a pergunta que faz
 * alguém decidir esticar o turno ou ir para casa.
 */
function ajustarMetas() {
  vibrar();
  const jornada = store.jornadaAtiva();
  const m = store.metricas();
  const metas = {
    minima: jornada.metaMinima,
    ideal: jornada.metaIdeal,
    otima: jornada.metaOtima,
  };
  let horaLimite = horaLimiteDaJornada();
  let virarPadrao = false;

  const previa = el("div", { class: "custo__resumo" });

  const stepper = (rotulo, ler, ajustar) => {
    const valorEl = el("span", { class: "campo__valor" }, "");
    const pintar = () => (valorEl.textContent = ler());
    const mexer = (dir) => {
      ajustar(dir);
      pintar();
      pintarPrevia();
      vibrar(8);
    };
    pintar();
    return el(
      "div",
      { class: "campo" },
      el("span", { class: "campo__rotulo" }, rotulo),
      el(
        "div",
        { class: "campo__stepper" },
        el("button", { type: "button", class: "stepper", onClick: () => mexer(-1) }, "−"),
        valorEl,
        el("button", { type: "button", class: "stepper", onClick: () => mexer(1) }, "+")
      )
    );
  };

  const campoMeta = (chave, rotulo) =>
    stepper(
      rotulo,
      () => `R$ ${M.formatarReais(metas[chave], { comCentavos: false })}`,
      (dir) => {
        metas[chave] = Math.max(0, metas[chave] + dir * 10);
      }
    );

  const campoHora = stepper(
    "Rodar até",
    () => {
      const agora = new Date().getHours();
      // 2h com o relógio em 21h é madrugada; deixar isso claro evita a leitura
      // de que a jornada já passou do limite.
      const amanha = horaLimite <= agora;
      return `${String(horaLimite).padStart(2, "0")}:00${amanha ? " ⁺¹" : ""}`;
    },
    // Gira 23 → 00 → 01 em vez de travar na meia-noite.
    (dir) => {
      horaLimite = (horaLimite + dir + 24) % 24;
    }
  );

  function pintarPrevia() {
    limpar(previa);
    const p = M.projecaoDetalhada({
      saldo: m.saldo,
      ganho: m.ganho,
      msAtivos: m.msAtivo,
      metas: { metaMinima: metas.minima, metaIdeal: metas.ideal, metaOtima: metas.otima },
      horaLimite,
    });

    if (p.tipo === "completa") {
      previa.append(el("div", { class: "custo__resumo-linha" }, "Todas as metas já batidas."));
      return;
    }
    if (p.tipo === "sem_ritmo") {
      previa.append(
        el("div", { class: "custo__resumo-linha" }, "Ritmo ainda em medição — a prévia sai depois de 30 min.")
      );
      return;
    }

    previa.append(
      el(
        "div",
        { class: "custo__resumo-linha custo-resumo__total" },
        `No ritmo atual: R$ ${M.formatarReais(p.projetado, { comCentavos: false })} até ${M.formatarHora(p.limite)}`
      ),
      el(
        "div",
        { class: "custo__resumo-linha" },
        `${p.horasRestantes.toFixed(1).replace(".", ",")}h pela frente a ${p.ritmo.toFixed(0)} R$/h`
      ),
      el(
        "div",
        { class: `custo__resumo-linha ${p.tipo === "aperto" ? "folha__ajuda--alerta" : ""}`.trim() },
        p.tipo === "alcancavel"
          ? `${p.alvo.nome} (${M.formatarReais(p.alvo.alvo, { comCentavos: false })}) às ${M.formatarHora(p.chegaEm)}`
          : `${p.alvo.nome} pediria R$ ${p.ritmoNecessario.toFixed(0)}/h`
      )
    );
  }

  const padrao = el(
    "button",
    {
      type: "button",
      class: "chip",
      onClick: () => {
        virarPadrao = !virarPadrao;
        padrao.classList.toggle("chip--ativo", virarPadrao);
        vibrar(8);
      },
    },
    "Usar também como padrão"
  );

  pintarPrevia();

  let folha;
  folha = abrirFolha({
    titulo: "Meta e horário de hoje",
    classe: "folha--alta",
    conteudo: [
      el("p", { class: "folha__ajuda" }, "Vale para esta jornada. Marque abaixo para valer também nos próximos dias."),
      campoHora,
      campoMeta("minima", "Mínima"),
      campoMeta("ideal", "Ideal"),
      campoMeta("otima", "Ótima"),
      previa,
      padrao,
    ],
    rodape: [
      el(
        "button",
        {
          type: "button",
          class: "botao botao--primario botao--gigante",
          onClick: async () => {
            await store.ajustarMetas({ ...metas, horaLimite });
            if (virarPadrao) {
              await salvarConfig("metaMinima", metas.minima);
              await salvarConfig("metaIdeal", metas.ideal);
              await salvarConfig("metaOtima", metas.otima);
              await salvarConfig("horaLimiteMeta", horaLimite);
            }
            vibrar(40);
            folha.fechar();
          },
        },
        "SALVAR"
      ),
    ],
  });
}

function blocoAcoes(pausa, reduzido) {
  const registrar = el(
    "button",
    { type: "button", class: "botao botao--primario botao--gigante", onClick: () => abrirRegistro() },
    "+ REGISTRAR"
  );
  if (reduzido) return el("div", { class: "acoes" }, registrar);

  const pausar = pausa
    ? el(
        "button",
        {
          type: "button",
          class: "botao botao--retomar botao--gigante",
          onClick: async () => {
            await store.encerrarPausa();
            vibrar([30, 40, 30]);
            falar("Retomando.");
          },
        },
        "▶ RETOMAR"
      )
    : el(
        "button",
        { type: "button", class: "botao botao--secundario botao--gigante", onClick: escolherPausa },
        "⏸ PAUSAR"
      );

  return el("div", { class: "acoes" }, el("div", { class: "acoes__par" }, registrar, pausar));
}

export function escolherPausa() {
  vibrar();
  let folha;
  const grade = chips(MOTIVOS_PAUSA, {
    classe: "chips--grade",
    aoEscolher: async (id) => {
      await store.iniciarPausa(id);
      vibrar([25, 30, 25]);
      falar("Pausa iniciada. Relógio parado.");
      folha.fechar();
      // Parou para abastecer: o formulário já vem junto, com o odômetro
      // enquanto ele ainda está no posto e consegue olhar o painel.
      if (id === "abastecimento") setTimeout(() => abrirCusto({ tipoInicial: "gnv" }), 260);
    },
  });
  folha = abrirFolha({ titulo: "Pausa — por quê?", conteudo: [grade] });
}

/**
 * Quantas corridas foram lancadas e se elas batem com o saldo. Uma diferenca
 * grande quase sempre é corrida esquecida — melhor descobrir hoje do que na
 * hora de fechar a planilha.
 */
function linhaCorridas() {
  const corridas = store.corridasDoDia();
  if (!corridas.length) return null;
  const conferencia = store.conferencia();
  const somado = M.somaCorridas(corridas);
  const texto = `${corridas.length} corrida${corridas.length > 1 ? "s" : ""} · R$ ${M.formatarReais(somado, { comCentavos: false })}`;

  if (!conferencia || conferencia.fecha) return el("div", { class: "dados__fontes" }, texto);
  return el(
    "div",
    { class: "dados__fontes dados__fontes--alerta" },
    `${texto} · faltam R$ ${M.formatarReais(Math.abs(conferencia.diferenca), { comCentavos: false })} para bater com o saldo`
  );
}

function linhaCustos() {
  const custos = store.custosDaJornada();
  if (!custos.length) return null;
  const total = custos.reduce((soma, c) => soma + (c.valor || 0), 0);
  return el(
    "div",
    { class: "dados__fontes" },
    `${custos.length} gasto${custos.length > 1 ? "s" : ""} · R$ ${M.formatarReais(total, { comCentavos: false })}`
  );
}

function rodapeDados(m, config) {
  const custos = M.custosEstimados(m.km, config, store.energiaKm());
  const liquido = m.saldo - custos.total;
  const fontes = PLATAFORMAS.filter((p) => m.fontes[p.id]?.valor > 0).map(
    (p) => `${p.nome} ${M.formatarReais(m.fontes[p.id].valor, { comCentavos: false })}`
  );
  if (m.fontes.avulso.valor > 0) {
    fontes.push(`avulso ${M.formatarReais(m.fontes.avulso.valor, { comCentavos: false })}`);
  }

  // Sem âncora de odômetro não há km, e sem km o R$/km some. Vale avisar em
  // vez de deixar o traço no tile sem explicação. Com uma âncora só e sem
  // abertura válida o recado tem que ser outro: ele JÁ digitou o odômetro, e
  // mandar "informe o odômetro" pareceria que o app ignorou o que ele fez.
  const km =
    m.km > 0
      ? `${m.km.toFixed(1).replace(".", ",")} km`
      : m.ancoras > 0
        ? "km só a partir do próximo odômetro"
        : "sem km — informe o odômetro";

  return el(
    "section",
    { class: "dados" },
    el(
      "div",
      { class: "dados__linha" },
      el("span", { class: m.km > 0 ? "" : "dados__gps" }, km),
      m.km > 0 ? el("span", {}, `líquido ≈ R$ ${M.formatarReais(liquido, { comCentavos: false })}`) : null,
      el("span", { class: "dados__gps" }, `${m.ancoras} âncora${m.ancoras === 1 ? "" : "s"}`)
    ),
    fontes.length ? el("div", { class: "dados__fontes" }, fontes.join(" · ")) : null,
    linhaDoPlano(),
    linhaCorridas(),
    linhaCustos(),
    el(
      "div",
      { class: "dados__botoes" },
      el(
        "button",
        {
          type: "button",
          class: "botao botao--texto",
          onClick: async () => {
            await salvarConfig("modoDirigindo", !cfg("modoDirigindo"));
            store.notificar();
          },
        },
        cfg("modoDirigindo") ? "Sair do modo dirigindo" : "Modo dirigindo"
      ),
      el("button", { type: "button", class: "botao botao--texto", onClick: () => abrirFechamento() }, "Encerrar jornada")
    )
  );
}
