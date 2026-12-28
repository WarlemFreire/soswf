// tela-config.js — todos os numeros do "cerebro" ficam editaveis aqui.

import { el, limpar, abrirFolha, chips } from "./ui.js";
import * as M from "./metrics.js";
import {
  cfg, configAtual, salvarConfig, restaurarPadroes,
  PERIODOS, PLATAFORMAS, CONFIG_PADRAO, custoEnergiaKm, custoTotalKm,
} from "./config.js";
import * as store from "./store.js";
import { vibrar, mostrarToast } from "./feedback.js";
import {
  exportarJson, exportarCsvJornadas, exportarCsvRegistros, exportarCsvPausas,
  exportarCsvPlanilha, exportarCsvCorridasRico, tsvPlanilha, linhaPlanilha, copiarParaAreaDeTransferencia,
  importarJson, apagarTudo,
} from "./export.js";
import { db } from "./db.js";
import { manterTelaLigada, liberarTela } from "./geo.js";
import { abrirCusto, painelCombustivel, listaDeCustos } from "./tela-custo.js";
import * as semaforo from "./semaforo.js";
import * as Z from "./zonas.js";
import * as risco from "./risco.js";
import { entregarArquivo } from "./plataforma.js";
import * as IA from "./ia.js";
import * as Mod from "./modelo.js";
import * as treino from "./treino.js";
import { abrirConfigDaIA, abrirPergunta } from "./tela-ia.js";
import { abrirManutencao } from "./tela-manutencao.js";
import { abrirEditorDeZonas, abrirDetalheDeZona } from "./tela-zonas.js";
import { secaoAtualizacao } from "./atualizacao.js";
import { ligarBolha, estadoDaBolha, abrirPermissaoBolha } from "./jornada-nativa.js";
import * as nuvem from "./nuvem.js";

/**
 * Ajustes em blocos fechados. Eram treze seções abertas uma embaixo da outra e
 * achar algo exigia rolar a tela inteira. Agora são oito blocos, na ordem em que
 * o motorista procura, cada um com o que tem dentro escrito embaixo do nome; um
 * toque abre. As seções originais ficam intactas dentro dos blocos (algumas se
 * redesenham sozinhas), e o bloco lembra se estava aberto enquanto o app vive.
 */
const blocosAbertos = new Set();

function bloco(id, icone, titulo, resumo, secoes) {
  const corpo = el("div", { class: "acordeao__corpo", id: `bloco-${id}` }, ...secoes.filter(Boolean));
  const aberto = blocosAbertos.has(id);
  const seta = el("span", { class: "acordeao__seta", "aria-hidden": "true" }, aberto ? "▾" : "▸");
  const cabeca = el(
    "button",
    { type: "button", class: "acordeao__cabeca", "aria-expanded": String(aberto), "aria-controls": `bloco-${id}` },
    el("span", { class: "acordeao__icone", "aria-hidden": "true" }, icone),
    el("span", { class: "acordeao__textos" },
      el("span", { class: "acordeao__titulo" }, titulo),
      el("span", { class: "acordeao__resumo" }, resumo)),
    seta
  );
  const item = el("section", {
    class: `acordeao ${secoes.filter(Boolean).length === 1 ? "acordeao--unico" : ""} ${aberto ? "acordeao--aberto" : ""}`.trim(),
  }, cabeca, corpo);
  corpo.hidden = !aberto;
  cabeca.addEventListener("click", () => {
    const abrir = corpo.hidden;
    corpo.hidden = !abrir;
    item.classList.toggle("acordeao--aberto", abrir);
    cabeca.setAttribute("aria-expanded", String(abrir));
    seta.textContent = abrir ? "▾" : "▸";
    abrir ? blocosAbertos.add(id) : blocosAbertos.delete(id);
    vibrar(8);
    if (abrir) setTimeout(() => cabeca.scrollIntoView({ block: "start", behavior: "smooth" }), 30);
  });
  return item;
}

export function montarConfig(raiz) {
  limpar(raiz);

  // Botão flutuante: só no aplicativo. Mostra se falta a permissão, com o atalho.
  const situacaoDaBolha = el("div", { class: "campo__ajuda" });
  const pintarBolha = async () => {
    limpar(situacaoDaBolha);
    const e = await estadoDaBolha();
    if (!e) {
      situacaoDaBolha.append("Só no aplicativo instalado.");
      return;
    }
    if (cfg("bolhaFlutuante") === false) return;
    if (e.permitido) {
      situacaoDaBolha.append("✓ Aparece com a jornada aberta. Arraste até o X para esconder até a próxima jornada.");
      return;
    }
    situacaoDaBolha.append(
      "Falta permitir \"Sobrepor a outros apps\" para o Copiloto. ",
      el("button", { type: "button", class: "botao botao--secundario", onClick: () => abrirPermissaoBolha() },
        "Permitir sobrepor")
    );
  };
  pintarBolha();

  const blocos = [
    bloco("metas", "🎯", "Metas e ritmo", "Metas do dia, faixa de R$/hora, faixas de R$/km", [
      secao("Metas do dia (bruto)", [
        numero("Mínima", "metaMinima", { passo: 10, sufixo: "R$" }),
        numero("Ideal", "metaIdeal", { passo: 10, sufixo: "R$" }),
        numero("Ótima", "metaOtima", { passo: 10, sufixo: "R$" }),
        numero("Hora limite para a meta", "horaLimiteMeta", { passo: 1, min: 0, max: 23, sufixo: "h" }),
        numero("Janela do bloco", "blocoMin", { passo: 15, min: 30, max: 300, sufixo: "min" }),
        el(
          "p",
          { class: "folha__ajuda" },
          "O bloco mostra como está indo o pedaço recente da jornada, sem o peso das horas fracas " +
            "do começo do dia. Abaixo de 2h a janela costuma ficar magra demais para significar algo."
        ),
      ]),
      secao("Faixa de R$/hora", [
        numero("Piso", "faixaHora.piso", { passo: 1, sufixo: "R$/h" }),
        numero("Ideal", "faixaHora.ideal", { passo: 1, sufixo: "R$/h" }),
        numero("Ótimo", "faixaHora.otimo", { passo: 1, sufixo: "R$/h" }),
      ]),
      secaoFaixasKm(),
    ]),

    bloco("carro", "⛽", "Carro e combustível", "Preços, consumo, desgaste, abastecimentos", [
      secao("Custo do carro", [
        numero("Preço do GNV", "precoGnv", { passo: 0.1, casas: 2, sufixo: "R$/m³" }),
        numero("Consumo de GNV", "kmPorM3", { passo: 0.5, casas: 1, sufixo: "km/m³" }),
        numero("Preço do etanol", "precoEtanol", { passo: 0.1, casas: 2, sufixo: "R$/l" }),
        numero("Consumo de etanol", "kmPorLitro", { passo: 0.5, casas: 1, sufixo: "km/l" }),
        numero("% rodado no GNV", "mixGnvPct", { passo: 5, min: 0, max: 100, sufixo: "%" }),
        numero("Desgaste do carro", "custoDesgasteKm", { passo: 0.05, casas: 2, sufixo: "R$/km" }),
        resumoCusto(),
      ]),
      secao("Abastecimento", [
        el(
          "p",
          { class: "folha__ajuda" },
          "Os valores acima são semente. A partir do segundo abastecimento com odômetro, " +
            "o custo por km passa a ser medido de bomba a bomba — e o histórico inteiro é recalculado."
        ),
        painelCombustivel(),
        listaDeCustos(),
        el(
          "button",
          { type: "button", class: "botao botao--primario", onClick: () => abrirCusto() },
          "Registrar abastecimento ou gasto",
        ),
      ]),
    ]),

    bloco("manutencao", "🔧", "Manutenção do carro", "Plano, serviços feitos e sintomas", [
      secao("Prontuário", [
        el(
          "p",
          { class: "folha__ajuda" },
          "Vence pelo odômetro que você já digita na jornada. O que estiver vencido ou for " +
            "de segurança aparece na tela Agora."
        ),
        el(
          "button",
          { type: "button", class: "botao botao--primario", onClick: () => abrirManutencao() },
          "Abrir prontuário",
        ),
      ]),
    ]),

    bloco("plataformas", "📱", "Plataformas", "Uber, 99, inDrive e a principal", [
      secao("Plataformas", [
        escolha("Principal (já vem selecionada)", "plataformaPrincipal", PLATAFORMAS.map((p) => ({ valor: p.id, nome: p.nome }))),
        ...PLATAFORMAS.map((p) =>
          interruptor(`Mostrar ${p.nome}`, null, {
            ler: () => cfg("plataformasAtivas").includes(p.id),
            gravar: async (ligado) => {
              const atuais = new Set(cfg("plataformasAtivas"));
              ligado ? atuais.add(p.id) : atuais.delete(p.id);
              await salvarConfig("plataformasAtivas", PLATAFORMAS.map((x) => x.id).filter((id) => atuais.has(id)));
            },
          })
        ),
      ]),
    ]),

    bloco("semaforo", "🚦", "Semáforo de ofertas", "Leitura da oferta na tela e áreas de risco", [
      secaoSemaforo(),
    ]),

    bloco("carro-uso", "🛞", "No carro", "GPS, tela ligada, vibração, voz, alerta de pausa", [
      secao("No carro", [
        interruptor("Marcar a zona no registro (GPS)", "marcarPosicao"),
        interruptor("Medir o km por GPS", "rastrearKm", {
          aoMudar: (ligado) => (ligado ? store.ligarRastreio() : store.desligarRastreio()),
        }),
        interruptor("Manter a tela ligada", "manterTelaLigada", {
          aoMudar: (ligado) => (ligado ? manterTelaLigada() : liberarTela()),
        }),
        interruptor("Vibrar ao registrar", "vibrar"),
        interruptor("Ler resultados em voz alta", "tts"),
        interruptor("Modo dirigindo", "modoDirigindo"),
        interruptor("Avisos do plano (pausas, fim de turno, meta)", "avisosPlano"),
        interruptor("Botão flutuante (toque abre o app; segure para Em corrida / Livre e Registrar)", "bolhaFlutuante", {
          aoMudar: (ligado) => ligarBolha(ligado, true).then(() => pintarBolha()),
        }),
        situacaoDaBolha,
        interruptor("Alerta de espera (botão Em corrida / Livre na notificação)", "esperaAlerta"),
        numero("Avisar quando a espera custar", "esperaPasso", { passo: 5, min: 5, max: 50, sufixo: "reais" }),
        numero("Avisar pausa longa após", "alertaPausaMin", { passo: 5, sufixo: "min" }),
      ]),
    ]),

    bloco("aparencia", "🌙", "Aparência", "Tema e horário do modo noturno", [
      secao("Aparência", [
        escolha("Tema", "tema", [
          { valor: "auto", nome: "Automático" },
          { valor: "escuro", nome: "Sempre escuro" },
          { valor: "claro", nome: "Sempre claro" },
        ]),
        numero("Escurecer a partir de", "horaModoNoturno", { passo: 1, min: 0, max: 23, sufixo: "h" }),
      ]),
    ]),

    bloco("assistente", "💬", "Assistente", "Assistente opcional por IA: chave e modelo", [
      secaoAssistente(),
    ]),

    bloco("nuvem", "☁️", "Nuvem", nuvem.conectado() ? "Conectado · dados guardados na nuvem" : "Desconectado · dados só neste aparelho", [
      secaoNuvem(),
    ]),

    bloco("dados", "💾", "Dados, backup e planilha", "Exportar, importar, CSV e apagar", [
      secaoDados(),
    ]),

    // Só existe no APK: na web o bloco nem aparece.
    (() => {
      const atualizacao = secaoAtualizacao({ secao, interruptor });
      return atualizacao && bloco("atualizacao", "🔄", "Atualização e testes",
        "Versão do app, buscar atualizações, simulação", [atualizacao]);
    })(),
  ];
  raiz.append(...blocos.filter(Boolean));
}

/* ------------------------------------------------------------ componentes */

/**
 * O semáforo de ofertas. Seção própria porque depende de duas permissões que só
 * o usuário concede, na tela do Android — e porque cada uma, faltando, deixa o
 * recurso mudo de um jeito diferente. Dizer qual está faltando é a diferença
 * entre "não funciona" e "falta um toque aqui".
 */
/**
 * O assistente.
 *
 * Seção própria e separada do semáforo porque são opostos: o semáforo é
 * determinístico, offline e decide em fração de segundo; o assistente depende
 * de rede, custa dinheiro por pergunta e responde em texto. Juntá-los na mesma
 * seção sugeriria que um depende do outro -- e a independência é o ponto.
 */
function secaoAssistente() {
  const caixa = el("div", { class: "config__secao" });

  const pintar = () => {
    const pronto = IA.configurada();
    caixa.replaceChildren(
      el("h2", { class: "secao__titulo" }, "Assistente"),
      el("p", { class: "campo__ajuda" },
        pronto
          ? `Pronto, usando ${cfg("iaModelo")}. Pergunte pela aba Análise.`
          : "Responde perguntas sobre os seus números, em texto. É a única parte " +
            "do aplicativo que manda dado para fora, e por isso vem desligada."),
      blocoAprendizado(),
      el("div", { class: "zonas__acoes" },
        el("button", {
          type: "button",
          class: "botao",
          onClick: () => abrirConfigDaIA(pintar),
        }, pronto ? "Mexer na configuração" : "Configurar"),
        pronto
          ? el("button", { type: "button", class: "botao", onClick: () => abrirPergunta() }, "Perguntar")
          : null,
      ),
      pronto
        ? el("p", { class: "campo__ajuda" },
            "O semáforo não usa isto: ele continua decidindo offline e sozinho.")
        : null,
    );
  };

  pintar();
  return caixa;
}

/**
 * O que o aplicativo aprendeu sozinho.
 *
 * Fica visível e com número porque a alternativa seria pedir fé. Enquanto o
 * modelo erra mais que um palpite simples, a tela DIZ isso em vez de mostrar
 * uma recomendação bonita -- é a mesma regra do travessão: melhor admitir que
 * não sabe do que inventar confiança.
 */
function blocoAprendizado() {
  const caixa = el("div", { class: "aprend" });

  (async () => {
    const modelo = await store.carregarModelo();
    const d = Mod.desempenho(modelo);
    const rec = treino.recomendacao(modelo);

    if (!d.pronto) {
      caixa.replaceChildren(
        el("p", { class: "campo__ajuda" },
          `Aprendendo com as suas jornadas: ${modelo.n} ${modelo.n === 1 ? "observação" : "observações"}. ` +
          "Ele começa a opinar depois de rodar o bastante para errar menos que um palpite simples. " +
          "Isso acontece no aparelho, sem custo por pergunta.")
      );
      return;
    }

    caixa.replaceChildren(
      el("div", { class: "aprend__linha" },
        el("span", {}, "Erro do modelo"),
        el("strong", {}, `${d.erro} R$/h`)),
      el("div", { class: "aprend__linha" },
        el("span", {}, "Erro de um palpite simples"),
        el("strong", {}, `${d.erroBase} R$/h`)),
      el("p", {
        class: `campo__ajuda ${d.melhorQueAMedia ? "aprend__bom" : "aprend__ruim"}`,
      },
        d.melhorQueAMedia
          ? `Está acertando ${d.ganhoPct}% melhor que a média simples, com ${modelo.n} observações.`
          : "Ainda erra mais que a média simples, então não está recomendando nada. " +
            "Mais jornadas resolvem isso sozinhas."),
      rec
        ? el("p", { class: "campo__ajuda" },
            `Agora ele apostaria na ${rec.regiao}: ~${rec.reaisPorHora} R$/h` +
            (rec.explorando ? " — e marcaria como teste, porque conhece pouco de lá." : "."))
        : null
    );
  })();

  return caixa;
}

function secaoSemaforo() {
  const caixa = el("div", { class: "config__secao" });

  const pintar = async () => {
    const e = await semaforo.estado();

    const filhos = [el("h2", { class: "secao__titulo" }, "Semáforo de ofertas")];

    if (!e.suportado) {
      // A lista de áreas continua aqui de propósito: ela é dado dele, e vale
      // cadastrar no navegador para já chegar pronta quando abrir o aplicativo.
      filhos.push(
        el("p", { class: "campo__ajuda" },
          e.nativo
            ? "Esta é a versão LIMPA: ela não lê a tela de outros aplicativos nem " +
              "desenha por cima deles, e por isso não é barrada por aplicativo de " +
              "banco. O semáforo está na versão Copiloto+."
            : "O semáforo só funciona no aplicativo instalado: o navegador não " +
              "pode ler a tela de outro aplicativo."
        ),
        el("p", { class: "campo__ajuda" }, "As áreas abaixo já podem ser marcadas."),
        listaDeAreas(() => pintar())
      );
      caixa.replaceChildren(...filhos);
      return;
    }

    filhos.push(
      el("p", { class: "campo__ajuda" },
        "Lê o valor, o km e o tempo da oferta na tela da plataforma e mostra na hora " +
        "se ela paga acima do seu piso. O texto lido não é gravado nem enviado para " +
        "nenhum lugar."
      ),
      interruptor("Ligado", "semaforoLigado", {
        ler: () => !!cfg("semaforoLigado"),
        gravar: async (v) => {
          await salvarConfig("semaforoLigado", v);
          await semaforo.ligar(v);
          // Ligado agora: escuta as ofertas sem esperar o app reabrir.
          if (v) await semaforo.iniciar();
        },
        aoMudar: () => pintar(),
      })
    );

    // Com o leitor de pé, o botão de desligar vem ANTES de tudo: ele é
    // procurado com pressa, na fila do banco, não com calma em casa.
    if (e.acessibilidadeAtiva) {
      filhos.push(
        el("button", {
          type: "button",
          class: "botao botao--perigo fin__acao",
          onClick: async () => {
            const r = await semaforo.desligarLeitor();
            vibrar(30);
            mostrarToast(
              r.desligou
                ? { titulo: "Leitor desligado", detalhe: "O aplicativo de banco já deve abrir." }
                : { titulo: "Não consegui desligar", detalhe: "Desligue na tela de acessibilidade.", tom: "alerta" }
            );
            // O Android leva um instante para tirar o serviço da lista. Repintar
            // na hora mostraria o estado velho, que é pior que não mostrar nada.
            setTimeout(pintar, 600);
          },
        }, "Desligar o leitor (para usar o banco)"),
        el("p", { class: "campo__ajuda" },
          "Tira o leitor da lista de acessibilidade do Android. O aplicativo de " +
          "banco recusa o aparelho enquanto ele estiver lá, e com razão: ler a " +
          "tela de outro aplicativo é metade do golpe de sobreposição. " +
          "Para religar depois, é pela tela do Android — nenhum aplicativo pode " +
          "se reconceder isso sozinho."),
      );
    }

    // Cada pendência é uma linha com o botão que resolve ela.
    if (!e.acessibilidadeAtiva) {
      filhos.push(
        pendencia(
          "Falta autorizar a leitura de tela",
          "Abrir acessibilidade",
          () => semaforo.abrirAcessibilidade()
        ),
        // Android 13+ bloqueia a leitura de tela de app instalado fora da Play
        // Store ("configuração restrita"). O desbloqueio fica escondido no
        // menu ⋮ das informações do app; sem este passo ele não consegue ligar.
        el("details", { class: "leitor-viu", open: true },
          el("summary", {}, "Não deixa ligar (opção cinza / \"configuração restrita\")?"),
          el("ol", { class: "campo__ajuda" },
            el("li", {}, "Toque em Abrir acessibilidade e tente ligar o Copiloto+ uma vez (vai ser bloqueado)."),
            el("li", {}, "Toque em Abrir informações do app, abaixo."),
            el("li", {}, "Lá, nos três pontinhos ⋮ no canto de cima, escolha \"Permitir configurações restritas\"."),
            el("li", {}, "Volte, toque em Abrir acessibilidade e ligue o Copiloto+.")),
          el("button", { type: "button", class: "botao botao--secundario", onClick: () => semaforo.abrirInfoDoApp() },
            "Abrir informações do app"))
      );
    }
    if (!e.podeSobrepor) {
      filhos.push(
        pendencia(
          "Falta autorizar desenhar sobre outros aplicativos",
          "Abrir permissão",
          () => semaforo.abrirSobreposicao()
        )
      );
    }
    if (cfg("semaforoLigado")) filhos.push(oQueOLeitorViu(e));
    filhos.push(blocoCortes(() => pintar()));

    filhos.push(listaDeAreas(() => pintar()), blocoDiagnostico(e, () => pintar()));

    caixa.replaceChildren(...filhos);
  };

  pintar();
  // Voltar da tela do Android tem que atualizar o que está pendente.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pintar();
  });
  return caixa;
}

/** "há 3 min", "nunca". Instante em ms. */
function haQuanto(ms) {
  if (!ms) return "nunca";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "agora há pouco";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

const NOMES_APP = [["com.ubercab.driver", "Uber"], ["com.ubercab", "Uber"], ["com.app99", "99"], ["br.com.taxis99", "99"], ["com.taxis99", "99"], ["com.indriver", "inDrive"], ["sinet.startup.inDriver", "inDrive"]];
function nomeDoApp(pacote) {
  if (!pacote) return "";
  const achado = NOMES_APP.find(([p]) => pacote.startsWith(p));
  return achado ? achado[1] : pacote;
}

/**
 * A corrente do semáforo, elo por elo: o leitor está de pé, viu o app de
 * corrida, achou o cartão da oferta, leu os números, mostrou o selo. Onde a
 * corrente para é onde está o defeito. Só horários e nome do app: nenhum texto.
 */
function oQueOLeitorViu(e) {
  const elos = [
    { nome: "Leitor rodando", ok: !!e.servicoEmPe, valor: e.servicoEmPe ? "sim" : "não",
      dica: "O Android não está rodando o leitor. Desligue e religue a leitura de tela do Copiloto+ na acessibilidade." },
    { nome: "Viu o app de corrida", ok: !!e.ultimoEvento,
      valor: e.ultimoEvento ? `${haQuanto(e.ultimoEvento)}${e.ultimoPacote ? " · " + nomeDoApp(e.ultimoPacote) : ""}` : "nunca",
      dica: "Abra a Uber ou a 99 com o leitor ligado. Se continuar \"nunca\", o Android não está entregando a tela ao leitor." },
    { nome: "Achou a oferta na tela", ok: !!e.ultimoCartao, valor: haQuanto(e.ultimoCartao),
      dica: "Viu o app mas não reconheceu a oferta. Ligue o Diagnóstico abaixo, receba umas ofertas e me mande a captura." },
    { nome: "Leu valor, km e tempo", ok: !!e.ultimaOferta, valor: haQuanto(e.ultimaOferta),
      dica: "Achou a oferta mas não leu os números. Ligue o Diagnóstico abaixo e me mande a captura." },
    { nome: "Mostrou o selo", ok: !!e.ultimoSelo, valor: haQuanto(e.ultimoSelo),
      dica: "Leu a oferta mas não desenhou o selo: confira a permissão de desenhar sobre outros aplicativos." },
  ];
  const quebra = elos.find((x) => !x.ok);
  return el("div", { class: "leitor-viu" },
    el("h3", { class: "leitor-viu__titulo" }, "O que o leitor viu"),
    el("ul", { class: "leitor-viu__lista" },
      ...elos.map((x) => el("li", { class: "leitor-viu__elo" + (x.ok ? " leitor-viu__elo--ok" : "") },
        el("span", {}, (x.ok ? "✓ " : "✗ ") + x.nome),
        el("span", { class: "leitor-viu__valor" }, x.valor)))),
    el("p", { class: "campo__ajuda" }, quebra ? quebra.dica : "A corrente inteira funcionou pelo menos uma vez."),
  );
}

/**
 * Como o semáforo classifica, e o lugar de mandar nisso.
 *
 * Automático: os cortes saem das ofertas DELE naquele horário (percentis 30,
 * 55 e 80). Enquanto o horário não tem 12 ofertas, valem os números digitados.
 * Manual: os números digitados, sempre. O custo por km é chão nos dois.
 */
function blocoCortes(repintar) {
  const modo = cfg("semaforoModo") === "manual" ? "manual" : "auto";
  const cortes = semaforo.cortesAgora();
  const reais = (v) => v.toFixed(2).replace(".", ",");

  const chip = (valor, nome) =>
    el("button", {
      type: "button",
      class: `chip ${modo === valor ? "chip--ativo" : ""}`.trim(),
      onClick: async () => {
        if (modo === valor) return;
        await salvarConfig("semaforoModo", valor);
        vibrar(8);
        store.notificar();
        await semaforo.sincronizar();
        repintar();
      },
    }, nome);

  const aoMudar = async () => {
    await semaforo.sincronizar();
    repintar();
  };
  const opc = { passo: 1, min: 0, max: 300, sufixo: "R$/h", aoMudar };

  let agora;
  if (!cortes) {
    agora = "Sem corte agora: digite ao menos o piso em R$/h abaixo.";
  } else {
    const fonte = cortes.origem === "medido"
      ? `medido em ${cortes.amostra} ofertas desta faixa (${cortes.periodo})`
      : modo === "manual"
        ? "seus valores"
        : `seus valores, até esta faixa (${cortes.periodo}) ter 12 ofertas — tem ${cortes.amostra}`;
    agora =
      `Agora, ${fonte}: RECUSAR abaixo de ${cortes.pisoHora.toFixed(0)} R$/h, ` +
      `FRACA de ${cortes.pisoHora.toFixed(0)} a ${cortes.idealHora.toFixed(0)}, ` +
      `BOA de ${cortes.idealHora.toFixed(0)}, ÓTIMA de ${cortes.otimoHora.toFixed(0)}.` +
      (cortes.pisoKm > 0 ? ` Abaixo de ${reais(cortes.pisoKm)} R$/km não passa de FRACA.` : "") +
      (cortes.custoKm > 0 ? ` Abaixo de ${reais(cortes.custoKm)} R$/km (seu custo) é RECUSAR sempre.` : "");
  }

  return el("div", { class: "areas" },
    el("h3", { class: "areas__titulo" }, "Como classifica"),
    el("p", { class: "campo__ajuda" },
      "O R$/h da oferta é valor ÷ minutos da corrida × 60; o R$/km é valor ÷ km da corrida. " +
      "Conta só a corrida ofertada, sem o deslocamento até o passageiro."),
    el("div", { class: "campo campo--coluna" },
      el("span", { class: "campo__rotulo" }, "Cortes"),
      el("div", { class: "campo__opcoes" },
        chip("auto", "Automático"),
        chip("manual", "Manual"))),
    el("p", { class: "campo__ajuda" },
      modo === "manual"
        ? "Manual: valem sempre os números abaixo, em qualquer horário."
        : "Automático: aprende com as ofertas que você recebe em cada horário. " +
          "Enquanto não tiver 12 ofertas no horário, usa os números abaixo."),
    numero("Recusar abaixo de", "semaforoManual.pisoHora", opc),
    numero("Boa a partir de", "semaforoManual.idealHora", opc),
    numero("Ótima a partir de", "semaforoManual.otimoHora", opc),
    numero("Mínimo por km", "semaforoManual.pisoKm", { passo: 0.1, casas: 2, min: 0, max: 20, sufixo: "R$/km", aoMudar }),
    el("p", { class: "campo__ajuda" },
      "Mínimo por km em 0 desliga esse corte. O custo por km vem de Carro e combustível."),
    el("p", { class: "campo__ajuda" }, agora),
  );
}

/**
 * Os bairros que ele não quer pegar.
 *
 * O caminho principal é DIGITAR O NOME, porque é o nome que aparece na oferta e
 * é o que ele consegue alimentar aos poucos, conforme a plataforma muda. O mapa
 * continua ali, mas de lado: exige estar no lugar ou reconhecer o rastro, e
 * isso trava o cadastro em vez de destravá-lo.
 *
 * Nome de RUA não entra por escolha dele, e a escolha é certa: rua com número
 * viraria uma lista infinita que nunca fica pronta. Bairro é a unidade que a
 * oferta mostra e que ele reconhece de cabeça.
 */
function listaDeAreas(repintar) {
  const zonas = (cfg("zonasRisco") || []).map(Z.normalizarZona);

  const entrada = el("input", {
    class: "campo-texto",
    type: "text",
    placeholder: "Nome do bairro",
    maxLength: 40,
    autocomplete: "off",
  });

  const adicionar = async () => {
    const nome = entrada.value.trim();
    if (!nome) return;
    if (!risco.termoValido(nome)) {
      mostrarToast({ titulo: "Nome curto demais", detalhe: "Três letras ou mais.", tom: "alerta" });
      return;
    }
    // Entra como "não pegar": é uma lista do que ele NÃO quer. Um toque no item
    // rebaixa para "atenção" quando o bairro é ruim só em parte.
    const nova = Z.normalizarZona({ nome, nivel: "evitar", termos: [nome] });
    await salvarConfig("zonasRisco", [...zonas, nova]);
    await semaforo.sincronizarZonas();
    entrada.value = "";
    vibrar(20);
    repintar();
  };

  entrada.addEventListener("keydown", (e) => {
    if (e.key === "Enter") adicionar();
  });

  return el(
    "div",
    { class: "areas" },
    el("h3", { class: "areas__titulo" }, "Bairros que eu não pego"),

    zonas.length
      ? el("div", { class: "areas__lista" },
          ...zonas.map((z) =>
            el("button", {
              type: "button",
              class: `areas__item ${z.ativa === false ? "areas__item--off" : ""}`.trim(),
              onClick: () => abrirDetalheDeZona(z, repintar),
            },
              el("span", { class: `areas__selo areas__selo--${z.nivel}` },
                z.nivel === "evitar" ? "não pegar" : "atenção"),
              el("span", { class: "areas__nome" }, z.nome),
              el("small", { class: "areas__termos" }, descreverZona(z)),
            )
          ),
        )
      : null,

    el("div", { class: "areas__novo" },
      entrada,
      el("button", { type: "button", class: "botao", onClick: adicionar }, "Adicionar"),
    ),

    el("p", { class: "campo__ajuda" },
      zonas.length
        ? "Toque num bairro para acrescentar outros nomes, rebaixar para atenção ou apagar."
        : "Digite o nome como ele aparece na oferta. Depois dá para acrescentar " +
          "outros nomes para o mesmo bairro, conforme a plataforma mudar."),

    el("button", {
      type: "button",
      class: "botao areas__mapa",
      onClick: () => abrirEditorDeZonas(repintar),
    }, "Desenhar no mapa"),
  );
}

/**
 * Captura do que o serviço lê. É o que substitui o chute.
 *
 * Fica no fim da seção, discreto: não é para uso diário. Mas quando o semáforo
 * erra, é a única forma de saber POR QUE sem estar no carro junto.
 */
function blocoDiagnostico(estado, repintar) {
  if (!estado?.suportado) return null;

  const caixa = el("div", { class: "areas" });

  const pintar = async () => {
    const d = await semaforo.lerDiagnostico();
    caixa.replaceChildren(
      el("h3", { class: "areas__titulo" }, "Ver o que ele está lendo"),
      el("p", { class: "campo__ajuda" },
        d.ligado
          ? `Gravando. ${d.capturas.length} ${d.capturas.length === 1 ? "captura" : "capturas"} guardadas. ` +
            "Desliga sozinho em duas horas."
          : "Guarda no aparelho o texto que o serviço lê da tela da plataforma, " +
            "para descobrir por que ele erra. Nada sai daqui sozinho."),
      el("div", { class: "zonas__acoes" },
        el("button", {
          type: "button",
          class: "botao",
          onClick: async () => {
            await semaforo.ligarDiagnostico(!d.ligado);
            vibrar(20);
            pintar();
          },
        }, d.ligado ? "Parar de gravar" : "Gravar"),
        d.capturas.length
          ? el("button", {
              type: "button",
              class: "botao",
              onClick: async () => {
                const texto = semaforo.diagnosticoEmTexto(d.capturas);
                try {
                  await entregarArquivo(`copiloto-leitura-${Date.now()}.txt`, texto, "text/plain");
                } catch {
                  mostrarToast({ titulo: "Não consegui compartilhar", tom: "alerta" });
                }
              },
            }, "Compartilhar")
          : null,
        d.capturas.length
          ? el("button", {
              type: "button",
              class: "botao botao--perigo",
              onClick: async () => {
                await semaforo.limparDiagnostico();
                vibrar(8);
                pintar();
              },
            }, "Apagar")
          : null,
      ),
      d.capturas.length
        ? el("pre", { class: "diag__amostra" },
            semaforo.diagnosticoEmTexto(d.capturas.slice(0, 1)))
        : null,
    );
  };

  pintar();
  return caixa;
}

function descreverZona(z) {
  const partes = [];
  // O termo igual ao nome não é informação: ele já está escrito acima. Só os
  // apelidos ADICIONAIS valem a linha.
  const proprio = risco.normalizar(z.nome);
  const apelidos = (z.termos || []).filter((t) => risco.normalizar(t) !== proprio);
  if (apelidos.length) partes.push(`também: ${apelidos.join(" · ")}`);
  if (Z.temGeometria(z)) partes.push(z.tipo === "poligono" ? `contorno de ${z.pontos.length} pontos` : `círculo de ${z.raio} m`);
  return partes.join(" · ") || "só este nome";
}

function pendencia(texto, rotuloBotao, acao) {
  return el(
    "div",
    { class: "campo" },
    el("span", { class: "campo__rotulo campo__rotulo--alerta" }, texto),
    el("button", { type: "button", class: "botao", onClick: acao }, rotuloBotao)
  );
}

function secao(titulo, filhos) {
  return el("section", { class: "config__secao" }, el("h2", { class: "secao__titulo" }, titulo), ...filhos.filter(Boolean));
}

function lerCaminho(caminho) {
  const [raiz, folha] = caminho.split(".");
  return folha ? cfg(raiz)[folha] : cfg(raiz);
}

async function gravarCaminho(caminho, valor) {
  const [raiz, folha] = caminho.split(".");
  if (!folha) return salvarConfig(raiz, valor);
  return salvarConfig(raiz, { ...cfg(raiz), [folha]: valor });
}

/** Campo numerico com stepper — sem teclado do sistema, alvos grandes. */
function numero(rotulo, caminho, { passo = 1, casas = 0, min = 0, max = Infinity, sufixo = "", aoMudar } = {}) {
  const valorEl = el("span", { class: "campo__valor" }, "");

  const pintar = () => {
    const v = lerCaminho(caminho);
    valorEl.textContent = `${Number(v).toFixed(casas).replace(".", ",")}${sufixo ? " " + sufixo : ""}`;
  };

  const ajustar = async (direcao) => {
    const atual = Number(lerCaminho(caminho));
    const bruto = atual + direcao * passo;
    const novo = Math.min(max, Math.max(min, Number(bruto.toFixed(4))));
    await gravarCaminho(caminho, novo);
    pintar();
    vibrar(8);
    store.notificar();
    aoMudar?.(novo);
  };

  pintar();
  return el(
    "div",
    { class: "campo" },
    el("span", { class: "campo__rotulo" }, rotulo),
    el(
      "div",
      { class: "campo__stepper" },
      el("button", { type: "button", class: "stepper", onClick: () => ajustar(-1), "aria-label": `Diminuir ${rotulo}` }, "−"),
      valorEl,
      el("button", { type: "button", class: "stepper", onClick: () => ajustar(1), "aria-label": `Aumentar ${rotulo}` }, "+")
    )
  );
}

function interruptor(rotulo, chave, { ler, gravar, aoMudar } = {}) {
  const lerValor = ler || (() => !!cfg(chave));
  const gravarValor = gravar || ((v) => salvarConfig(chave, v));

  const botao = el("button", { type: "button", class: "interruptor", role: "switch" });
  const pintar = () => {
    const ligado = lerValor();
    botao.setAttribute("aria-checked", String(ligado));
    botao.classList.toggle("interruptor--ligado", ligado);
    botao.textContent = ligado ? "SIM" : "NÃO";
  };
  botao.addEventListener("click", async () => {
    const novo = !lerValor();
    await gravarValor(novo);
    pintar();
    vibrar(8);
    aoMudar?.(novo);
    store.notificar();
  });
  pintar();

  return el("div", { class: "campo" }, el("span", { class: "campo__rotulo" }, rotulo), botao);
}

function escolha(rotulo, chave, opcoes) {
  const linha = el("div", { class: "campo__opcoes" });
  for (const opcao of opcoes) {
    const botao = el(
      "button",
      {
        type: "button",
        class: `chip ${cfg(chave) === opcao.valor ? "chip--ativo" : ""}`.trim(),
        onClick: async () => {
          await salvarConfig(chave, opcao.valor);
          for (const irmao of linha.children) irmao.classList.remove("chip--ativo");
          botao.classList.add("chip--ativo");
          vibrar(8);
          store.notificar();
          document.dispatchEvent(new CustomEvent("copiloto:tema"));
        },
      },
      opcao.nome
    );
    linha.append(botao);
  }
  return el("div", { class: "campo campo--coluna" }, el("span", { class: "campo__rotulo" }, rotulo), linha);
}

function secaoFaixasKm() {
  const corpo = el("div", { class: "faixas" });
  const pintar = () => {
    limpar(corpo);
    for (const periodo of PERIODOS) {
      const faixa = cfg("faixasKm")[periodo.id];
      corpo.append(
        el(
          "button",
          {
            type: "button",
            class: "faixa",
            onClick: () => editarFaixa(periodo, pintar),
          },
          el("span", { class: "faixa__nome" }, `${periodo.nome} ${periodo.inicio}h–${periodo.fim}h`),
          el(
            "span",
            { class: "faixa__valores" },
            `${faixa.piso.toFixed(2).replace(".", ",")} · ${faixa.ideal.toFixed(2).replace(".", ",")} · ${faixa.otimo.toFixed(2).replace(".", ",")}`
          )
        )
      );
    }
  };
  pintar();

  return el(
    "section",
    { class: "config__secao" },
    el("h2", { class: "secao__titulo" }, "Faixas de R$/km por período"),
    el(
      "p",
      { class: "folha__ajuda" },
      "Estes valores são do rendimento da JORNADA (contando km vazio), não da corrida ofertada. " +
        "Toque num período para ajustar piso · ideal · ótimo."
    ),
    corpo
  );
}

function editarFaixa(periodo, aoSalvar) {
  const faixa = { ...cfg("faixasKm")[periodo.id] };
  const campos = ["piso", "ideal", "otimo"].map((chave) => {
    const valorEl = el("span", { class: "campo__valor" }, "");
    const pintar = () => (valorEl.textContent = faixa[chave].toFixed(2).replace(".", ","));
    const ajustar = (dir) => {
      faixa[chave] = Math.max(0, Number((faixa[chave] + dir * 0.05).toFixed(2)));
      pintar();
      vibrar(8);
    };
    pintar();
    return el(
      "div",
      { class: "campo" },
      el("span", { class: "campo__rotulo" }, chave === "otimo" ? "Ótimo" : chave[0].toUpperCase() + chave.slice(1)),
      el(
        "div",
        { class: "campo__stepper" },
        el("button", { type: "button", class: "stepper", onClick: () => ajustar(-1) }, "−"),
        valorEl,
        el("button", { type: "button", class: "stepper", onClick: () => ajustar(1) }, "+")
      )
    );
  });

  let folha;
  folha = abrirFolha({
    titulo: `${periodo.nome} · ${periodo.inicio}h–${periodo.fim}h`,
    conteudo: [
      ...campos,
      el(
        "button",
        {
          type: "button",
          class: "botao botao--primario botao--gigante",
          onClick: async () => {
            await salvarConfig("faixasKm", { ...cfg("faixasKm"), [periodo.id]: faixa });
            aoSalvar();
            store.notificar();
            folha.fechar();
          },
        },
        "SALVAR"
      ),
    ],
  });
}

function resumoCusto() {
  const caixa = el("div", { class: "custo-resumo" });
  const pintar = () => {
    const c = configAtual();
    const medido = store.energiaKm();
    const energia = medido > 0 ? medido : custoEnergiaKm(c);
    const total = energia + (c.custoDesgasteKm || 0);
    limpar(caixa);
    caixa.append(
      el("div", {}, `Energia: R$ ${M.formatarReais(energia)}/km ${medido > 0 ? "(medido)" : "(semente)"}`),
      el("div", { class: "custo-resumo__total" }, `Break-even: R$ ${M.formatarReais(total)}/km`),
      el("div", { class: "custo-resumo__nota" }, `Num dia de 200 km: R$ ${M.formatarReais(total * 200, { comCentavos: false })} de custo`)
    );
  };
  pintar();
  store.assinar(pintar);
  return caixa;
}

/**
 * Prévia da primeira linha que sera colada. Colar numero como texto zera as
 * formulas da planilha sem avisar; ver a linha antes evita a surpresa.
 */
function previaPlanilha() {
  const caixa = el("pre", { class: "previa" });
  const pintar = async () => {
    const corridas = (await db.todos("corridas")).sort((a, b) => b.timestamp - a.timestamp);
    caixa.textContent = corridas.length
      ? linhaPlanilha(corridas[0]).join("  |  ")
      : "Sem corridas registradas — nada para pré-visualizar.";
  };
  pintar();
  store.assinar(pintar);
  document.addEventListener("copiloto:tema", pintar);
  return el("div", {}, el("p", { class: "folha__ajuda" }, "Prévia da linha mais recente:"), caixa);
}

/* -------------------------------------------------------------- dados */

function secaoDados() {
  const arquivo = el("input", { type: "file", accept: ".json,application/json", class: "oculto" });
  arquivo.addEventListener("change", async () => {
    const f = arquivo.files?.[0];
    if (!f) return;
    try {
      const contagem = await importarJson(await f.text(), { modo: "mesclar" });
      const total = Object.values(contagem).reduce((s, n) => s + n, 0);
      await store.carregarJornadaAberta();
      mostrarToast({ titulo: "Backup restaurado", detalhe: `${total} linhas importadas` });
    } catch (erro) {
      mostrarToast({ titulo: "Não deu para importar", detalhe: erro.message, tom: "alerta" });
    }
    arquivo.value = "";
  });

  const acao = (rotulo, fn, classe = "botao--secundario") =>
    el(
      "button",
      {
        type: "button",
        class: `botao ${classe}`,
        onClick: async () => {
          vibrar();
          await fn();
        },
      },
      rotulo
    );

  return el(
    "section",
    { class: "config__secao" },
    el("h2", { class: "secao__titulo" }, "Para a planilha"),
    el(
      "p",
      { class: "folha__ajuda" },
      "As colunas saem na ordem exata da aba Corridas (Data até Destino). " +
        "As colunas de fórmula da planilha não são tocadas."
    ),
    escolha("Separador decimal da planilha", "separadorDecimal", [
      { valor: ",", nome: "Vírgula  1.234,56" },
      { valor: ".", nome: "Ponto  1234.56" },
    ]),
    previaPlanilha(),
    el(
      "div",
      { class: "config__botoes" },
      acao("Copiar todas as corridas", async () => {
        const corridas = (await db.todos("corridas")).sort((a, b) => a.timestamp - b.timestamp);
        if (!corridas.length) {
          mostrarToast({ titulo: "Nenhuma corrida registrada ainda", tom: "alerta" });
          return;
        }
        const deu = await copiarParaAreaDeTransferencia(tsvPlanilha(corridas));
        mostrarToast({
          titulo: deu ? `${corridas.length} corridas copiadas` : "Não deu para copiar",
          detalhe: deu ? "Cole na primeira linha vazia da aba Corridas." : "Use o CSV abaixo.",
          tom: deu ? "ok" : "alerta",
          duracao: 6000,
        });
      }, "botao--primario"),
      acao("CSV no formato da planilha", async () => {
        const corridas = (await db.todos("corridas")).sort((a, b) => a.timestamp - b.timestamp);
        await exportarCsvPlanilha(corridas);
      }),
      acao("CSV completo das corridas", exportarCsvCorridasRico)
    ),

    el("h2", { class: "secao__titulo secao__titulo--espacado" }, "Backup e dados"),
    el(
      "p",
      { class: "folha__ajuda" },
      nuvem.conectado()
        ? "Com a nuvem ligada, tudo já sobe sozinho. O backup em arquivo fica como cópia extra."
        : "Sem a nuvem, tudo fica só neste aparelho. Exporte de tempos em tempos — se o celular sumir, os dados vão junto."
    ),
    el(
      "div",
      { class: "config__botoes" },
      acao("Backup completo (JSON)", exportarJson, "botao--primario"),
      acao("CSV dos dias", exportarCsvJornadas),
      acao("CSV dos registros", exportarCsvRegistros),
      acao("CSV das pausas", exportarCsvPausas),
      acao("Restaurar backup", () => arquivo.click())
    ),
    arquivo,
    el(
      "div",
      { class: "config__botoes config__botoes--perigo" },
      acao("Restaurar padrões de fábrica", async () => {
        await restaurarPadroes();
        montarConfig(document.getElementById("tela-config"));
        mostrarToast({ titulo: "Configurações voltaram ao padrão" });
      }, "botao--texto"),
      acao("Apagar todos os dados", confirmarApagar, "botao--texto botao--perigo")
    ),
    el("p", { class: "versao" }, `Copiloto · Fase 1 · padrões calibrados em ${M.formatarReais(CONFIG_PADRAO.precoGnv)}/m³`)
  );
}

/**
 * Nuvem: entrar com e-mail e senha. O aparelho continua salvando primeiro (sem
 * sinal nada se perde); a fila sobe quando há internet.
 */
function secaoNuvem() {
  const caixa = el("div");
  let pararDeOuvir = null;

  const quando = (ms) => {
    if (!ms) return "ainda não";
    const d = new Date(ms);
    const hoje = new Date().toDateString() === d.toDateString();
    const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return hoje ? `hoje às ${hora}` : `${d.toLocaleDateString("pt-BR")} às ${hora}`;
  };

  const formLogin = (s) => {
    const email = el("input", { class: "campo-texto", type: "email", placeholder: "seu e-mail", autocomplete: "username", value: s.email || "" });
    const senha = el("input", { class: "campo-texto", type: "password", placeholder: "senha", autocomplete: "current-password" });
    const botao = el("button", { type: "button", class: "botao botao--primario" }, "Entrar");
    botao.addEventListener("click", async () => {
      vibrar();
      botao.disabled = true;
      botao.textContent = "Entrando…";
      try {
        await nuvem.entrar(email.value, senha.value);
        mostrarToast({ titulo: "Conectado à nuvem", detalhe: "Subindo os dados deste aparelho e baixando o resto.", duracao: 6000 });
      } catch (erro) {
        mostrarToast({ titulo: "Não deu para entrar", detalhe: erro.message, tom: "alerta" });
        botao.disabled = false;
        botao.textContent = "Entrar";
      }
    });
    return [
      el("p", { class: "folha__ajuda" },
        "Entre para guardar tudo na nuvem. O app continua salvando no celular primeiro — sem sinal nada se perde — e envia sozinho quando tiver internet. Em outro celular, é só entrar para baixar tudo."),
      s.erro ? el("p", { class: "campo__ajuda" }, s.erro) : null,
      el("div", { class: "campo campo--coluna" }, email, senha),
      el("div", { class: "config__botoes" }, botao),
    ].filter(Boolean);
  };

  const painel = (s, nPendentes) => {
    const linha = s.sincronizando
      ? "Sincronizando…"
      : s.erro
        ? `⚠️ ${s.erro}`
        : nPendentes
          ? `${nPendentes} alterações esperando internet.`
          : "✓ Tudo guardado na nuvem.";
    const botaoSenha = el("button", { type: "button", class: "botao botao--texto" }, "Trocar senha");
    botaoSenha.addEventListener("click", () => abrirTrocaDeSenha());
    return [
      el("p", { class: "folha__ajuda" }, `Conectado como ${s.email}.`),
      el("p", { class: "campo__ajuda" }, `${linha} Última sincronização: ${quando(s.ultimaSync)}.`),
      el("div", { class: "config__botoes" },
        el("button", {
          type: "button", class: "botao botao--primario",
          onClick: async () => {
            vibrar();
            try {
              await nuvem.sincronizar();
            } catch (erro) {
              mostrarToast({ titulo: "Não sincronizou", detalhe: erro.message, tom: "alerta" });
            }
          },
        }, "Sincronizar agora"),
        botaoSenha,
        el("button", {
          type: "button", class: "botao botao--texto",
          onClick: async () => {
            vibrar();
            await nuvem.sair();
            mostrarToast({ titulo: "Desconectado", detalhe: "Os dados continuam neste aparelho." });
          },
        }, "Sair")
      ),
    ];
  };

  const pintar = async () => {
    if (!caixa.isConnected && pararDeOuvir) {
      pararDeOuvir();
      pararDeOuvir = null;
      return;
    }
    const s = nuvem.situacao();
    const filhos = s.conectado ? painel(s, await nuvem.pendentes()) : formLogin(s);
    caixa.replaceChildren(...filhos);
  };
  pararDeOuvir = nuvem.assinar(pintar);
  pintar();
  return secao("Conta", [caixa]);
}

function abrirTrocaDeSenha() {
  const nova = el("input", { class: "campo-texto", type: "password", placeholder: "nova senha (8+ caracteres)", autocomplete: "new-password" });
  let folha;
  folha = abrirFolha({
    titulo: "Trocar senha da nuvem",
    conteudo: [el("div", { class: "campo campo--coluna" }, nova)],
    rodape: [
      el("button", {
        type: "button", class: "botao botao--primario",
        onClick: async () => {
          try {
            await nuvem.trocarSenha(nova.value);
            folha.fechar?.();
            mostrarToast({ titulo: "Senha trocada" });
          } catch (erro) {
            mostrarToast({ titulo: "Não trocou", detalhe: erro.message, tom: "alerta" });
          }
        },
      }, "Salvar"),
    ],
  });
}

function confirmarApagar() {
  let folha;
  folha = abrirFolha({
    titulo: "Apagar tudo?",
    conteudo: [
      el("p", { class: "folha__ajuda" }, nuvem.conectado()
        ? "Isto apaga jornadas, registros e pausas deste aparelho E da nuvem. Não tem desfazer. Exporte um backup antes."
        : "Isto apaga jornadas, registros e pausas deste aparelho. Não tem desfazer. Exporte um backup antes."),
      el(
        "div",
        { class: "acoes acoes--coluna" },
        el("button", { type: "button", class: "botao botao--secundario botao--gigante", onClick: () => folha.fechar() }, "Cancelar"),
        el(
          "button",
          {
            type: "button",
            class: "botao botao--perigo botao--gigante",
            onClick: async () => {
              await apagarTudo();
              await store.carregarJornadaAberta();
              folha.fechar();
              mostrarToast({ titulo: "Tudo apagado", tom: "alerta" });
            },
          },
          "Apagar mesmo assim"
        )
      ),
    ],
  });
}
