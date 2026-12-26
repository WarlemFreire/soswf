// config.js — configuracoes do app, com os defaults calibrados para a operacao
// real do motorista (10h / 200km / R$350 brutos por dia, GNV a R$4,30/m3).

import { db } from "./db.js";

export const PLATAFORMAS = [
  { id: "uber", nome: "Uber", cor: "#8ab4ff" },
  { id: "99", nome: "99", cor: "#ffd93d" },
  { id: "indrive", nome: "inDrive", cor: "#5ce68a" },
];

export const TIPOS_AVULSO = [
  { id: "particular", nome: "Particular" },
  { id: "frete", nome: "Frete" },
  { id: "entrega", nome: "Entrega" },
  { id: "outro", nome: "Outro" },
];

export const MOTIVOS_PAUSA = [
  { id: "almoco", nome: "Almoço", icone: "🍽️" },
  { id: "abastecimento", nome: "Abastecer", icone: "⛽" },
  { id: "descanso", nome: "Descanso", icone: "🛋️" },
  { id: "cochilo", nome: "Cochilo", icone: "😴" },
  { id: "banheiro", nome: "Banheiro", icone: "🚻" },
  { id: "pessoal", nome: "Pessoal", icone: "📱" },
  { id: "espera_estrategica", nome: "Espera", icone: "📍" },
  { id: "outro", nome: "Outro", icone: "⋯" },
];

// Faixas de R$/km da JORNADA (contando km vazio), nao da corrida ofertada.
// Ancoradas na mediana real de R$1,75/km — as faixas genericas de mercado
// (1,80 a 7,00) sao de corrida ofertada e deixariam o semaforo vermelho o dia
// inteiro se aplicadas aqui.
export const PERIODOS = [
  { id: "manha", nome: "Manhã", inicio: 6, fim: 12 },
  { id: "tarde", nome: "Tarde", inicio: 12, fim: 18 },
  { id: "noite", nome: "Noite", inicio: 18, fim: 22 },
  { id: "pico", nome: "Pico", inicio: 22, fim: 2 },
  { id: "madrugada", nome: "Madrugada", inicio: 2, fim: 6 },
];

export const CONFIG_PADRAO = {
  // Perfil. O avatar é um dataURL pequeno (160px), guardado no proprio
  // aparelho como todo o resto — nao existe conta nem servidor.
  nome: "",
  avatar: null,

  // Molde da semana: sete dias de blocos de rodar e de pausa. Nulo até o
  // motorista montar o primeiro.
  rotina: null,

  plataformaPrincipal: "uber",
  plataformasAtivas: ["uber", "99", "indrive"],

  metaMinima: 280,
  metaIdeal: 350,
  metaOtima: 450,
  horaLimiteMeta: 23,

  faixasKm: {
    manha: { piso: 1.45, ideal: 1.7, otimo: 2.0 },
    tarde: { piso: 1.55, ideal: 1.8, otimo: 2.15 },
    noite: { piso: 1.7, ideal: 2.0, otimo: 2.4 },
    pico: { piso: 1.9, ideal: 2.3, otimo: 2.8 },
    madrugada: { piso: 1.7, ideal: 2.0, otimo: 2.4 },
  },
  // Sementes. Valem enquanto o histórico nao tiver amostra suficiente para
  // medir a faixa daquele período — depois disso quem manda é o que ele fez.
  faixaHora: { piso: 32, ideal: 40, otimo: 50 },
  faixasHora: {
    manha: { piso: 30, ideal: 38, otimo: 46 },
    tarde: { piso: 32, ideal: 40, otimo: 50 },
    noite: { piso: 34, ideal: 42, otimo: 54 },
    pico: { piso: 38, ideal: 48, otimo: 60 },
    madrugada: { piso: 32, ideal: 42, otimo: 54 },
  },

  // Energia: 95% GNV / 5% etanol. A Fase 2 substitui estes valores pelo
  // consumo real medido entre dois abastecimentos.
  mixGnvPct: 95,
  precoGnv: 4.3,
  kmPorM3: 10,
  precoEtanol: 4.0,
  kmPorLitro: 7,
  custoDesgasteKm: 0.25,

  separadorDecimal: ",",

  blocoMin: 120,

  marcarPosicao: true,
  manterTelaLigada: true,
  // Mede o km por GPS durante a jornada. Só funciona no app nativo, e liga por
  // padrão porque é o que tira o odômetro da mão — o atrito que fazia o km
  // faltar. O odômetro digitado continua valendo mais quando existir.
  rastrearKm: true,
  // Semáforo de ofertas. Desligado por padrão: depende de duas autorizações que
  // só o usuário concede na tela do Android, e ligar sozinho um recurso que lê
  // a tela de outro aplicativo seria errado, mesmo sendo o aparelho dele.
  semaforoLigado: false,
  // Avisos do plano do dia no celular (só no aplicativo): começo das pausas,
  // fim de cada turno com o caixa real, e meta do dia batida.
  avisosPlano: true,
  // Alerta de espera (só no aplicativo): livre há tanto tempo que a espera já
  // custou `esperaPasso` reais pelo R$/h que a meta exige. Botão "Em corrida /
  // Livre" na notificação da jornada.
  esperaAlerta: true,
  // Botão flutuante da jornada por cima dos apps (só no aplicativo; precisa de
  // "Sobrepor a outros apps"). Toque abre o Copiloto; segurar abre a flor.
  bolhaFlutuante: true,
  esperaPasso: 10,
  // Marca de que o plano combinado (16 h, R$ 500) já foi posto na rotina, e a
  // rotina que existia antes dele, para poder voltar.
  planoCombinadoAplicado: false,
  prontuarioCarga: 0,
  rotinaAnterior: null,
  // De onde vêm os cortes do semáforo. "auto": medidos nas ofertas dele por
  // faixa horária; enquanto a faixa não tem amostra, valem os manuais abaixo.
  // "manual": sempre os valores abaixo, em qualquer horário.
  semaforoModo: "auto",
  // Escala de CORRIDA OFERTADA (valor ÷ km e minutos da oferta), não de jornada.
  // pisoKm: abaixo dele a oferta não sobe de "fraca"; 0 desliga o corte por km.
  semaforoManual: { pisoHora: 30, idealHora: 40, otimoHora: 55, pisoKm: 2.5 },
  // Atualização pelo próprio app: receber também as versões de teste. Ligado
  // enquanto a fusão com o Rota 500 está em teste; desligue para só estáveis.
  canalTeste: true,
  // Teste parado da jornada esquecida: 1 minuto vale 1 hora nas perguntas e no
  // encerramento por inatividade. Só para testar; desligado na vida real.
  simularVigia: false,

  // Quanto do bruto guardar para imposto. Entra na RESERVA da aba Financeiro,
  // nunca no líquido: é dinheiro que ainda está na conta e não é dele.
  impostoPct: 0,
  // O que a plataforma informou ter pago, por período. Chave = período.
  conciliacoes: {},

  // Areas que ele nao quer pegar: desenho no mapa, mais os nomes que as
  // plataformas usam para o mesmo lugar. Lista propria dele -- o app nao tem, e
  // nao deveria ter, opiniao sobre qual bairro e perigoso.
  //
  // O desenho e a identidade estavel e alcanca o INICIO da corrida, pelo GPS.
  // O nome e apelido do desenho e alcanca o DESTINO, que so existe como texto
  // na tela. Plataforma renomeia bairro; coordenada nao muda.
  zonasRisco: [],
  // Ultimo alvo de R$/h usado no orcamento de particular.
  alvoHoraOrcamento: 40,

  // Assistente opcional, via OpenRouter. Desligado e vazio por padrao: ele é a
  // unica parte do app que manda dado para fora, e isso tem que ser uma escolha
  // explicita, nunca um padrao.
  //
  // A chave fica aqui, no aparelho. Nao e cofre -- quem tiver o aparelho
  // desbloqueado le, como le o resto. Vale uma chave com limite de gasto.
  iaChave: "",
  iaModelo: "",
  vibrar: true,
  tts: false,
  tema: "auto",
  horaModoNoturno: 18,
  modoDirigindo: false,
  alertaPausaMin: 45,
};

let cache = { ...CONFIG_PADRAO };

export function cfg(chave) {
  return cache[chave];
}

export function configAtual() {
  return { ...cache };
}

export async function carregarConfig() {
  const linhas = await db.todos("config");
  for (const linha of linhas) {
    if (linha.chave in CONFIG_PADRAO) cache[linha.chave] = linha.valor;
  }
  return configAtual();
}

export async function salvarConfig(chave, valor) {
  cache[chave] = valor;
  await db.put("config", { chave, valor });
  // Quem depende de config sem ser tela — a barra de cima, por exemplo — ouve
  // isto em vez de recarregar o app inteiro.
  document.dispatchEvent(new CustomEvent("copiloto:config", { detail: { chave, valor } }));
  return valor;
}

export async function restaurarPadroes() {
  cache = { ...CONFIG_PADRAO };
  await db.limpar("config");
  return configAtual();
}

/** Aplica um objeto inteiro de configuracoes (usado na importacao de backup). */
export async function aplicarConfig(objeto) {
  for (const [chave, valor] of Object.entries(objeto || {})) {
    if (chave in CONFIG_PADRAO) await salvarConfig(chave, valor);
  }
  return configAtual();
}

/** R$/km só de energia (combustivel). */
export function custoEnergiaKm(c = cache) {
  const fatiaGnv = Math.min(100, Math.max(0, c.mixGnvPct)) / 100;
  const porKmGnv = c.kmPorM3 > 0 ? c.precoGnv / c.kmPorM3 : 0;
  const porKmEtanol = c.kmPorLitro > 0 ? c.precoEtanol / c.kmPorLitro : 0;
  return fatiaGnv * porKmGnv + (1 - fatiaGnv) * porKmEtanol;
}

/** R$/km total: energia + desgaste. É o break-even mostrado no medidor. */
export function custoTotalKm(c = cache) {
  return custoEnergiaKm(c) + (c.custoDesgasteKm || 0);
}
