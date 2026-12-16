// manutencao.js — o prontuário do carro. Puro e testável: nada de DOM nem de
// IndexedDB aqui, só a conta.
//
// O ERRO QUE ESTE ARQUIVO EVITA é o carro deixar o motorista na rua por algo
// que estava escrito. Em 15/12/2026 a pastilha dianteira caiu e quase travou a
// roda. A pastilha tinha 10 mil km de Uber, a inspeção vencia naquele km, e o
// ronco no freio vinha sendo ouvido havia dias, classificado como "dá para
// esperar umas semanas". Três regras saíram disso e moram aqui:
//
//   1. VENCIMENTO PELO ODÔMETRO QUE ELE JÁ DIGITA. Ele digita o odômetro todo
//      dia, na abertura e no fechamento da jornada. O plano vence por km ou por
//      meses, o que chegar primeiro, sem ele precisar abrir uma tela para isso.
//
//   2. SINTOMA EM SISTEMA DE SEGURANÇA NUNCA ESPERA. Freio, direção, pneu,
//      suspensão e vazamento de combustível: a resposta é sempre "inspecionar
//      antes de rodar". Não existe "média" para freio.
//
//   3. SINTOMA É SEMPRE CRUZADO COM O HISTÓRICO. Barulho no freio puxa na hora
//      há quantos km foi a última pastilha e se a inspeção venceu. "As
//      pastilhas são novas" é uma frase; o prontuário tem o km.
//
// O CSV é o mesmo do app OBD (Etios): tipo,id,nome,data,km,intervalo_km,
// intervalo_meses,custo,local,obs,ref_km_app. Assim o histórico passa de um
// para o outro sem redigitar nada.

export const ESTADO = {
  VENCIDO: "vencido",
  ATENCAO: "atencao",
  SEM_HISTORICO: "sem_historico",
  PENDENTE: "pendente",
  OK: "ok",
};

/** Ordem na tela: o que pede ação primeiro. */
const ORDEM = [ESTADO.VENCIDO, ESTADO.ATENCAO, ESTADO.PENDENTE, ESTADO.SEM_HISTORICO, ESTADO.OK];

/** "Perto de vencer": até 10% do intervalo de km ou 30 dias. */
const FRACAO_ATENCAO_KM = 0.1;
const DIAS_ATENCAO = 30;

/**
 * Plano inicial: uso severo (aplicativo, cidade, calor) com GNV. É sugestão
 * editável; a fonte de cada intervalo vai na observação, para ele saber o que
 * é do manual e o que é prática comum.
 */
export const PLANO_PADRAO = [
  { id: "oleo", nome: "Óleo do motor + filtro de óleo", intervaloKm: 5000, intervaloMeses: 6, obs: "Fonte: prática comum para uso severo (app/GNV). Conferir viscosidade no manual" },
  { id: "pastilhas", nome: "Freio dianteiro: pastilhas e discos (inspeção com medida)", intervaloKm: 5000, intervaloMeses: 6, obs: "Uso de aplicativo na cidade. Junto com a troca de óleo: anotar a espessura (mm) das pastilhas e dos discos dos dois lados" },
  { id: "freio_traseiro", nome: "Freio traseiro: tambores e sapatas (limpeza, regulagem e inspeção)", intervaloKm: 20000, intervaloMeses: null, obs: "Fonte: prática comum" },
  { id: "fluido_freio", nome: "Fluido de freio", intervaloKm: null, intervaloMeses: 24, obs: "Fonte: prática comum (fluido DOT absorve umidade)" },
  { id: "pneus", nome: "Rodízio e calibragem", intervaloKm: 10000, intervaloMeses: null, obs: "Fonte: prática comum" },
  { id: "alinhamento", nome: "Alinhamento e balanceamento", intervaloKm: 20000, intervaloMeses: 12, obs: "Fonte: prática comum. Ou antes, por sintoma" },
  { id: "filtro_ar", nome: "Filtro de ar do motor", intervaloKm: 10000, intervaloMeses: 12, obs: "Fonte: prática comum para uso severo" },
  { id: "filtro_cabine", nome: "Filtro de cabine (ar-condicionado)", intervaloKm: 10000, intervaloMeses: 6, obs: "Fonte: prática comum" },
  { id: "velas", nome: "Velas de ignição", intervaloKm: 40000, intervaloMeses: null, obs: "Conferir no manual. GNV desgasta mais" },
  { id: "correia", nome: "Correia de acessórios (inspeção)", intervaloKm: 20000, intervaloMeses: null, obs: "Trocar por condição (trincas, ruído)" },
  { id: "arrefecimento", nome: "Líquido de arrefecimento", intervaloKm: 40000, intervaloMeses: 24, obs: "Conferir no manual" },
  { id: "atf", nome: "Fluido do câmbio automático", intervaloKm: 40000, intervaloMeses: null, obs: "Prática comum para uso severo. Conferir o fluido no manual" },
  { id: "bateria", nome: "Bateria e sistema de carga (teste)", intervaloKm: null, intervaloMeses: 12, obs: "Fonte: prática comum" },
  { id: "gnv_filtro", nome: "GNV: filtro do gás", intervaloKm: 20000, intervaloMeses: null, obs: "Conferir com o instalador" },
  { id: "gnv_bicos", nome: "GNV: limpeza/teste dos bicos de gás", intervaloKm: 30000, intervaloMeses: null, obs: "Conferir com o instalador" },
  { id: "gnv_redutor", nome: "GNV: revisão do redutor", intervaloKm: 40000, intervaloMeses: null, obs: "Conferir com o instalador" },
  { id: "gnv_vistoria", nome: "GNV: inspeção anual (CSV/Inmetro)", intervaloKm: null, intervaloMeses: 12, obs: "Exigência legal" },
];

/**
 * Sistemas do carro para classificar sintomas. `critico` = sistema de
 * segurança: sintoma ali manda inspecionar antes de rodar. `itens` = itens do
 * plano que o sintoma puxa para o cruzamento com o histórico.
 */
export const SISTEMAS = [
  { id: "freio", nome: "Freio", critico: true, itens: ["pastilhas", "freio_traseiro", "fluido_freio"] },
  { id: "direcao", nome: "Direção", critico: true, itens: ["alinhamento"] },
  { id: "pneus", nome: "Pneus e rodas", critico: true, itens: ["pneus", "alinhamento"] },
  { id: "suspensao", nome: "Suspensão", critico: true, itens: ["alinhamento"] },
  { id: "vazamento", nome: "Vazamento de combustível ou gás", critico: true, itens: ["gnv_vistoria"] },
  { id: "temperatura", nome: "Temperatura do motor", critico: true, itens: ["arrefecimento"] },
  { id: "motor", nome: "Motor", critico: false, itens: ["oleo", "velas", "filtro_ar"] },
  { id: "gnv", nome: "Kit GNV", critico: false, itens: ["gnv_filtro", "gnv_bicos", "gnv_redutor"] },
  { id: "correia", nome: "Correia e polias", critico: false, itens: ["correia"] },
  { id: "eletrica", nome: "Elétrica e luzes", critico: false, itens: ["bateria"] },
  { id: "outro", nome: "Outro", critico: false, itens: [] },
];

export function sistema(id) {
  return SISTEMAS.find((s) => s.id === id) ?? SISTEMAS.at(-1);
}

/** O que fazer com um sintoma, só pelo sistema. Sem "média" para segurança. */
export function urgenciaDoSintoma(idSistema) {
  return sistema(idSistema).critico
    ? { nivel: "critico", texto: "Sistema de segurança: inspecione antes de continuar rodando." }
    : { nivel: "normal", texto: "Investigue na próxima parada na oficina e acompanhe se piora." };
}

/* ------------------------------------------------------------------ datas */

const DIA_MS = 86400000;

/** Data local de hoje (ou de um timestamp) em "AAAA-MM-DD". */
export function dataISO(quando = Date.now()) {
  const d = new Date(quando);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function valida(iso) {
  return typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso);
}

function diaUTC(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  return Date.UTC(a, m - 1, d);
}

export function diasEntre(de, ate) {
  return Math.round((diaUTC(ate) - diaUTC(de)) / DIA_MS);
}

/** Soma meses sem estourar o fim do mês: 31/01 + 1 mês = 28 ou 29/02. */
export function somarMeses(iso, meses) {
  const [a, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimoDia));
  return alvo.toISOString().slice(0, 10);
}

/* --------------------------------------------------------------- odômetro */

const kmValido = (v) => Number.isFinite(v) && v > 0;

/**
 * Odômetro atual: a maior leitura conhecida. Vem das jornadas (abertura e
 * fechamento), das leituras avulsas e do km dos serviços. O odômetro só cresce,
 * então a maior leitura é a mais recente.
 */
export function odometroAtual({ jornadas = [], leituras = [], servicos = [] } = {}) {
  let melhor = null;
  const considerar = (km, data, fonte) => {
    if (!kmValido(km)) return;
    if (!melhor || km > melhor.km) melhor = { km, data: data ?? null, fonte };
  };
  for (const j of jornadas) {
    considerar(j.odometroFim, j.data, "jornada");
    considerar(j.odometroInicio, j.data, "jornada");
  }
  for (const l of leituras) considerar(l.km, l.data, "leitura");
  for (const s of servicos) considerar(s.km, s.data, "serviço");
  return melhor;
}

/* ---------------------------------------------------------------- situação */

/**
 * Posição de um serviço na linha do tempo, em km. Serviço com km usa o km.
 * Serviço só com data tem o km estimado entre pares data/km conhecidos. Serve
 * só para achar o mais recente; nunca aparece como km do serviço.
 */
function posicaoNaLinha(servico, pares) {
  if (kmValido(servico.km)) return servico.km;
  if (!valida(servico.data)) return -Infinity;
  const d = diaUTC(servico.data);
  if (!pares.length) return d / DIA_MS;
  if (pares.length === 1) return pares[0].km + ((d - pares[0].dia) / DIA_MS) * 100;
  let a, b;
  if (d <= pares[0].dia) [a, b] = [pares[0], pares[1]];
  else if (d >= pares.at(-1).dia) [a, b] = [pares.at(-2), pares.at(-1)];
  else {
    const i = pares.findIndex((p, k) => k > 0 && d <= p.dia);
    [a, b] = [pares[i - 1], pares[i]];
  }
  if (b.dia === a.dia) return a.km;
  return a.km + ((b.km - a.km) * (d - a.dia)) / (b.dia - a.dia);
}

function paresDataKm(servicos, leituras) {
  const pares = [...servicos, ...leituras]
    .filter((x) => kmValido(x.km) && valida(x.data))
    .map((x) => ({ dia: diaUTC(x.data), km: x.km }));
  pares.sort((x, y) => x.dia - y.dia);
  return pares;
}

/** O serviço mais recente de um item, ou null. */
export function ultimoServico(itemId, servicos, leituras = []) {
  const pares = paresDataKm(servicos, leituras);
  let melhor = null;
  let melhorPos = -Infinity;
  for (const s of servicos) {
    if (s.itemId !== itemId) continue;
    const pos = posicaoNaLinha(s, pares);
    if (melhor === null || pos > melhorPos) {
      melhor = s;
      melhorPos = pos;
    }
  }
  return melhor;
}

/**
 * Situação de cada item do plano, na ordem da tela.
 *
 * Vence pelo que chegar primeiro, km ou data. Item sem intervalo nenhum é uma
 * PENDÊNCIA (algo a fazer uma vez, como "reinstalar a termostática"): fica
 * pendente até ganhar um serviço.
 */
export function situacao({ plano = [], servicos = [], leituras = [], odometro = null, hoje = dataISO() }) {
  const km = odometro?.km ?? odometro ?? null;
  const lista = plano.map((item) => {
    const ultimo = ultimoServico(item.id, servicos, leituras);
    const base = { item, ultimo, proximoKm: null, proximaData: null, faltamKm: null, faltamDias: null };

    if (item.intervaloKm == null && item.intervaloMeses == null) {
      return { ...base, estado: ultimo ? ESTADO.OK : ESTADO.PENDENTE };
    }
    if (!ultimo) return { ...base, estado: ESTADO.SEM_HISTORICO };

    const proximoKm = item.intervaloKm != null && kmValido(ultimo.km) ? ultimo.km + item.intervaloKm : null;
    const proximaData = item.intervaloMeses != null && valida(ultimo.data) ? somarMeses(ultimo.data, item.intervaloMeses) : null;
    if (proximoKm == null && proximaData == null) return { ...base, estado: ESTADO.SEM_HISTORICO };

    const faltamKm = proximoKm != null && kmValido(km) ? proximoKm - km : null;
    const faltamDias = proximaData != null ? diasEntre(hoje, proximaData) : null;

    const vencido = (faltamKm != null && faltamKm <= 0) || (faltamDias != null && faltamDias <= 0);
    const atencao =
      (faltamKm != null && item.intervaloKm != null && faltamKm <= item.intervaloKm * FRACAO_ATENCAO_KM) ||
      (faltamDias != null && faltamDias <= DIAS_ATENCAO);

    return {
      ...base,
      proximoKm,
      proximaData,
      faltamKm,
      faltamDias,
      estado: vencido ? ESTADO.VENCIDO : atencao ? ESTADO.ATENCAO : ESTADO.OK,
    };
  });

  return lista.sort((a, b) => {
    const ordem = ORDEM.indexOf(a.estado) - ORDEM.indexOf(b.estado);
    if (ordem) return ordem;
    return (a.faltamKm ?? Infinity) - (b.faltamKm ?? Infinity);
  });
}

/** Uma frase curta do prazo: "passou 300 km", "faltam 1.200 km ou 40 dias". */
export function descreverPrazo(s) {
  const fmtKm = (n) => `${Math.abs(Math.round(n)).toLocaleString("pt-BR")} km`;
  const fmtDias = (n) => `${Math.abs(n)} ${Math.abs(n) === 1 ? "dia" : "dias"}`;
  switch (s.estado) {
    case ESTADO.PENDENTE: return "pendente";
    case ESTADO.SEM_HISTORICO: return "sem registro";
    case ESTADO.VENCIDO: {
      const partes = [];
      if (s.faltamKm != null && s.faltamKm <= 0) partes.push(`passou ${fmtKm(s.faltamKm)}`);
      if (s.faltamDias != null && s.faltamDias <= 0) partes.push(`venceu há ${fmtDias(s.faltamDias)}`);
      return partes.join(" e ") || "vencido";
    }
    default: {
      if (s.estado === ESTADO.OK && s.ultimo && s.faltamKm == null && s.faltamDias == null) return "feito";
      const partes = [];
      if (s.faltamKm != null) partes.push(fmtKm(s.faltamKm));
      if (s.faltamDias != null) partes.push(fmtDias(s.faltamDias));
      return partes.length ? `faltam ${partes.join(" ou ")}` : "—";
    }
  }
}

/* ---------------------------------------------------------------- sintomas */

/**
 * O cruzamento da regra 3: para um sintoma, a situação dos itens do plano
 * ligados àquele sistema, com o km desde o último serviço.
 */
export function cruzarSintoma(idSistema, situacoes, odometro = null) {
  const km = odometro?.km ?? odometro ?? null;
  const ids = sistema(idSistema).itens;
  return situacoes
    .filter((s) => ids.includes(s.item.id))
    .map((s) => ({
      ...s,
      kmDesdeUltimo: s.ultimo && kmValido(s.ultimo.km) && kmValido(km) ? km - s.ultimo.km : null,
    }));
}

/**
 * O que a tela principal precisa mostrar. Vazio quando não há nada: cartão
 * convidando a olhar a manutenção sem motivo é ruído.
 */
export function alertas({ situacoes = [], sintomas = [] }) {
  const abertos = sintomas.filter((s) => !s.resolvido);
  return {
    criticos: abertos.filter((s) => sistema(s.sistema).critico),
    sintomas: abertos.filter((s) => !sistema(s.sistema).critico),
    vencidos: situacoes.filter((s) => s.estado === ESTADO.VENCIDO),
    atencao: situacoes.filter((s) => s.estado === ESTADO.ATENCAO),
    pendentes: situacoes.filter((s) => s.estado === ESTADO.PENDENTE),
  };
}

export function temAlerta(a) {
  return a.criticos.length + a.sintomas.length + a.vencidos.length + a.atencao.length > 0;
}

/* --------------------------------------------------------------------- CSV */

export const COLUNAS_CSV = ["tipo", "id", "nome", "data", "km", "intervalo_km", "intervalo_meses", "custo", "local", "obs", "ref_km_app"];

/** Divide uma linha CSV respeitando aspas ("a,b" e "" dentro de aspas). */
export function separarLinhaCsv(linha) {
  const campos = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (aspas) {
      if (c === '"' && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else if (c === '"') aspas = false;
      else atual += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") {
      campos.push(atual);
      atual = "";
    } else atual += c;
  }
  campos.push(atual);
  return campos;
}

const inteiro = (t) => {
  const so = String(t ?? "").replace(/\D/g, "");
  return so ? Number(so) : null;
};
const numeroOuNulo = (t) => {
  const s = String(t ?? "").trim();
  if (!s) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/**
 * Lê o CSV do prontuário (o mesmo formato do app OBD). Linha com erro não
 * derruba a importação: entra em `erros` e o resto segue.
 */
export function lerCsv(texto) {
  const linhas = String(texto).replace(/\r/g, "").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  const saida = { plano: [], servicos: [], leituras: [], remocoes: [], erros: [] };
  if (!linhas.length) return saida;

  const cab = separarLinhaCsv(linhas[0]).map((c) => c.trim().toLowerCase());
  if (!cab.includes("tipo")) {
    saida.erros.push("o arquivo não tem a coluna 'tipo': não é o CSV do prontuário");
    return saida;
  }

  linhas.slice(1).forEach((linha, i) => {
    const v = separarLinhaCsv(linha);
    const c = (nome) => {
      const k = cab.indexOf(nome);
      return k >= 0 && k < v.length ? v[k].trim() : "";
    };
    const n = i + 2;
    const tipo = c("tipo").toLowerCase();
    const data = c("data");
    if (data && !valida(data)) {
      saida.erros.push(`linha ${n}: data '${data}' fora do formato AAAA-MM-DD`);
      return;
    }
    switch (tipo) {
      case "plano":
        if (!c("id")) {
          saida.erros.push(`linha ${n}: item do plano sem id`);
          return;
        }
        saida.plano.push({
          id: c("id"),
          nome: c("nome") || c("id"),
          intervaloKm: inteiro(c("intervalo_km")),
          intervaloMeses: inteiro(c("intervalo_meses")),
          obs: c("obs"),
        });
        return;
      case "servico":
        saida.servicos.push({
          data: data || null,
          km: inteiro(c("km")),
          itemId: c("id") || null,
          descricao: c("nome"),
          custo: numeroOuNulo(c("custo")),
          local: c("local"),
          obs: c("obs"),
        });
        return;
      case "odometro": {
        const km = inteiro(c("km"));
        if (!kmValido(km)) {
          saida.erros.push(`linha ${n}: leitura de odômetro sem km`);
          return;
        }
        saida.leituras.push({ data: data || null, km });
        return;
      }
      case "remover":
        if (c("id")) saida.remocoes.push(c("id"));
        return;
      default:
        saida.erros.push(`linha ${n}: tipo desconhecido '${c("tipo")}'`);
    }
  });
  return saida;
}

function esc(valor) {
  const s = valor == null ? "" : String(valor);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Escreve o prontuário no mesmo CSV que o app OBD lê. */
export function escreverCsv({ plano = [], servicos = [], leituras = [] }) {
  const linha = (campos) => COLUNAS_CSV.map((c) => esc(campos[c])).join(",");
  const saida = [COLUNAS_CSV.join(",")];
  for (const p of plano) {
    saida.push(linha({ tipo: "plano", id: p.id, nome: p.nome, intervalo_km: p.intervaloKm, intervalo_meses: p.intervaloMeses, obs: p.obs }));
  }
  for (const s of servicos) {
    saida.push(linha({
      tipo: "servico", id: s.itemId, nome: s.descricao, data: s.data, km: s.km,
      custo: s.custo != null ? s.custo.toFixed(2) : "", local: s.local, obs: s.obs,
    }));
  }
  for (const l of leituras) saida.push(linha({ tipo: "odometro", data: l.data, km: l.km, ref_km_app: 0 }));
  return saida.join("\n") + "\n";
}

/** Chave que identifica um serviço para não duplicar numa reimportação. */
export function chaveServico(s) {
  return [s.data ?? "", s.km ?? "", s.itemId ?? "", (s.descricao ?? "").trim().toLowerCase()].join("|");
}

/**
 * Junta o que foi importado com o que já existe. Item do plano com o mesmo id
 * é substituído; `remocoes` tira itens; serviço e leitura iguais não duplicam.
 * Devolve só o que precisa ser gravado ou apagado.
 */
export function mesclarImportacao(atual, novo) {
  const chaves = new Set(atual.servicos.map(chaveServico));
  const servicosNovos = [];
  for (const s of novo.servicos) {
    const k = chaveServico(s);
    if (chaves.has(k)) continue;
    chaves.add(k);
    servicosNovos.push(s);
  }
  const leiturasExistentes = new Set(atual.leituras.map((l) => `${l.data ?? ""}|${l.km}`));
  const leiturasNovas = novo.leituras.filter((l) => !leiturasExistentes.has(`${l.data ?? ""}|${l.km}`));
  return {
    planoGravar: novo.plano.filter((p) => !novo.remocoes.includes(p.id)),
    planoRemover: novo.remocoes.filter((id) => atual.plano.some((p) => p.id === id)),
    servicosNovos,
    leiturasNovas,
  };
}
