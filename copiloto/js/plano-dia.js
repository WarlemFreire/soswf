// plano-dia.js — a meta do dia repartida pelos blocos de rodar da rotina, e o
// acompanhamento disso com o caixa real. Puro: sem DOM, sem banco, sem relógio.
//
// DE ONDE SAI A META DE CADA BLOCO. Cada hora do relógio tem o R$/h que ele já
// faz nela (histórico, pausas incluídas). Um bloco "vale" a soma disso pelos
// minutos que ele cobre: é o PREVISTO. A meta do dia é repartida na proporção
// do previsto, então o pico carrega mais e a manhã fraca carrega menos. Bloco
// com meta digitada fica com ela; os outros dividem o resto.
//
// DURANTE O DIA. O caixa real é comparado com o que o plano esperava naquele
// minuto. O que falta para a meta é redistribuído pelo que sobra de volante,
// mantendo o mesmo desenho (cada pedaço na proporção da meta por minuto do seu
// bloco). A meta do dia não muda; muda quanto cada hora restante tem que render.
//
// Os minutos são os da rotina: 0 = meia-noite do dia do plano, e 1500 = 1h da
// madrugada seguinte. Quem converte o relógio é rotina.planoVigente.

import { ehTrabalho, MIN_DIA, normalizar, planoVigente, tipoDe, formatarMinutos, formatarDuracao, DIAS } from "./rotina.js";

/** A meta do dia da semana: a da rotina, ou a padrão dos Ajustes. */
export function metaDoDia(rotina, dia, padrao = 0) {
  const v = rotina?.metas?.[dia];
  return v != null && Number.isFinite(Number(v)) ? Number(v) : padrao;
}

/** R$ que o histórico prevê entre dois minutos da rotina. */
export function previstoEntre(inicio, fim, { taxaPorHora = [], taxaPadrao = 0 } = {}) {
  let cursor = inicio;
  let soma = 0;
  while (cursor < fim) {
    const fimDaHora = (Math.floor(cursor / 60) + 1) * 60;
    const ate = Math.min(fimDaHora, fim);
    const taxa = taxaPorHora[Math.floor(cursor / 60) % 24];
    soma += ((ate - cursor) / 60) * (Number.isFinite(taxa) && taxa > 0 ? taxa : taxaPadrao);
    cursor = ate;
  }
  return soma;
}

/**
 * O plano do dia: um item por bloco de rodar, com meta, caixa ao fim e quanto
 * ele exige por hora.
 *
 * @param {Array}  blocos      os blocos do dia (rotina normalizada)
 * @param {object} o
 * @param {number} o.meta      meta de faturamento bruto do dia
 * @param {number[]} o.taxaPorHora R$/h histórico por hora do relógio (0–23)
 * @param {number} o.taxaPadrao R$/h para horas sem histórico
 */
export function planoDoDia(blocos = [], { meta = 0, taxaPorHora = [], taxaPadrao = 0 } = {}) {
  const taxas = { taxaPorHora, taxaPadrao };
  const rodar = blocos.filter(ehTrabalho).sort((a, b) => a.inicio - b.inicio);
  const pausas = blocos.filter((b) => !ehTrabalho(b)).sort((a, b) => a.inicio - b.inicio);

  const itens = rodar.map((b) => ({
    id: b.id,
    inicio: b.inicio,
    fim: b.fim,
    minutos: b.fim - b.inicio,
    previsto: previstoEntre(b.inicio, b.fim, taxas),
    manual: b.meta != null,
    meta: b.meta != null ? Number(b.meta) : 0,
  }));

  const fixo = itens.filter((i) => i.manual).reduce((s, i) => s + i.meta, 0);
  const livres = itens.filter((i) => !i.manual);
  const resto = Math.max(0, meta - fixo);
  // Sem histórico nenhum, o peso vira o tempo: meta igual por hora.
  const pesoTotal = livres.reduce((s, i) => s + i.previsto, 0);
  const minutosLivres = livres.reduce((s, i) => s + i.minutos, 0);
  const peso = (i) => (pesoTotal > 0 ? i.previsto / pesoTotal : minutosLivres > 0 ? i.minutos / minutosLivres : 0);

  // Reais inteiros, e o último bloco livre absorve o arredondamento para a
  // soma bater exatamente com a meta.
  let distribuido = 0;
  livres.forEach((i, n) => {
    i.meta = n === livres.length - 1 ? Math.max(0, Math.round(resto - distribuido)) : Math.round(resto * peso(i));
    distribuido += i.meta;
  });

  let caixa = 0;
  itens.forEach((i, n) => {
    caixa += i.meta;
    i.numero = n + 1;
    i.caixaFim = caixa;
    i.exigeHora = i.minutos > 0 ? i.meta / (i.minutos / 60) : 0;
  });

  const minutos = itens.reduce((s, i) => s + i.minutos, 0);
  const somaMetas = itens.reduce((s, i) => s + i.meta, 0);
  return {
    meta,
    itens,
    pausas: pausas.map((p) => ({ id: p.id, tipo: p.tipo, inicio: p.inicio, fim: p.fim, minutos: p.fim - p.inicio })),
    minutos,
    previsto: itens.reduce((s, i) => s + i.previsto, 0),
    exigeHora: minutos > 0 ? meta / (minutos / 60) : 0,
    // Metas manuais somando mais que a meta do dia: o plano fica acima dela.
    excesso: Math.max(0, somaMetas - meta),
  };
}

/**
 * Onde ele está em relação ao plano, com o caixa real.
 *
 * @param {object} plano  saída de planoDoDia
 * @param {object} o
 * @param {number} o.agora minuto da rotina (rotina.planoVigente().agora)
 * @param {number} o.caixa faturamento bruto do dia até agora
 */
export function acompanhar(plano, { agora, caixa = 0 } = {}) {
  const itens = plano?.itens ?? [];
  const meta = plano?.meta ?? 0;
  const falta = Math.max(0, meta - caixa);

  // O que o plano esperava ter no caixa neste minuto: blocos passados inteiros,
  // o atual na proporção do tempo já corrido.
  let esperado = 0;
  for (const i of itens) {
    if (agora >= i.fim) esperado += i.meta;
    else if (agora > i.inicio) esperado += i.meta * ((agora - i.inicio) / i.minutos);
  }

  // O que resta de volante, pedaço a pedaço.
  const restantes = itens
    .map((i) => {
      const de = Math.max(i.inicio, agora);
      const minutos = Math.max(0, i.fim - de);
      // Peso = meta por minuto do bloco × minutos que sobram dele.
      return { ...i, de, restante: minutos, peso: i.minutos > 0 ? (i.meta / i.minutos) * minutos : 0 };
    })
    .filter((i) => i.restante > 0);

  const minutosRestantes = restantes.reduce((s, i) => s + i.restante, 0);
  const pesoTotal = restantes.reduce((s, i) => s + i.peso, 0);
  let acumulado = caixa;
  const ajustados = restantes.map((i) => {
    const parte = pesoTotal > 0 ? (falta * i.peso) / pesoTotal : minutosRestantes > 0 ? (falta * i.restante) / minutosRestantes : 0;
    acumulado += parte;
    return {
      id: i.id,
      numero: i.numero,
      inicio: i.de,
      fim: i.fim,
      minutos: i.restante,
      meta: parte,
      caixaFim: acumulado,
      exigeHora: i.restante > 0 ? parte / (i.restante / 60) : 0,
    };
  });

  const atual = itens.find((i) => agora >= i.inicio && agora < i.fim) || null;
  const proximo = itens.find((i) => i.inicio > agora) || null;
  const proximaPausa = (plano?.pausas ?? []).find((p) => p.inicio >= agora) || null;
  const pausaAtual = (plano?.pausas ?? []).find((p) => agora >= p.inicio && agora < p.fim) || null;

  return {
    meta,
    caixa,
    falta,
    batida: meta > 0 && caixa >= meta,
    esperado,
    diferenca: caixa - esperado,
    minutosRestantes,
    exigeHora: minutosRestantes > 0 ? falta / (minutosRestantes / 60) : null,
    atual,
    atualAjustado: atual ? ajustados.find((a) => a.id === atual.id) ?? null : null,
    proximo,
    pausaAtual,
    proximaPausa,
    ajustados,
    antes: itens.length > 0 && agora < itens[0].inicio,
    terminou: itens.length > 0 && agora >= itens[itens.length - 1].fim,
  };
}

/**
 * Os pontos do dia que viram notificação: começo de cada pausa, fim de cada
 * bloco de rodar. Em minutos da rotina; quem agenda converte para o relógio.
 */
export function marcosDoDia(plano) {
  // Turno que termina no minuto em que a pausa começa vira UM aviso só, com a
  // pausa junto: dois avisos no mesmo segundo é barulho.
  const pausas = plano?.pausas ?? [];
  const usadas = new Set();
  const marcos = [];
  for (const i of plano?.itens ?? []) {
    const emenda = pausas.find((p) => p.inicio === i.fim);
    if (emenda) usadas.add(emenda.id);
    marcos.push({ tipo: "fimTurno", minuto: i.fim, item: i, pausa: emenda ?? null });
  }
  for (const p of pausas) if (!usadas.has(p.id)) marcos.push({ tipo: "pausa", minuto: p.inicio, pausa: p });
  return marcos.sort((a, b) => a.minuto - b.minuto);
}

/** Minuto da rotina → instante, a partir da meia-noite do dia do plano. */
export function instanteDe(meiaNoite, minuto) {
  return meiaNoite + minuto * 60000;
}

/**
 * Os avisos que o Android deve disparar: os marcos do plano vigente e os do dia
 * seguinte (para o celular avisar mesmo se o app não abrir amanhã cedo).
 *
 * @returns {{marcos: object[], metaDia: number, chave: string, rua: number[][], pausas: number[][]}}
 */
export function avisosParaAgendar(rotinaBruta, agora, { desde = null, metaPadrao = 0, taxaPorHora = [], taxaPadrao = 0 } = {}) {
  const rotina = normalizar(rotinaBruta);
  const vig = planoVigente(rotina, agora, { desde });
  const meiaNoite = new Date(agora);
  meiaNoite.setHours(0, 0, 0, 0);
  if (vig.deOntem) meiaNoite.setDate(meiaNoite.getDate() - 1);

  const marcos = [];
  let metaDia = 0;
  let chave = "";
  // Blocos de rua e pausas do plano vigente, em instantes: o alerta de espera
  // (Android) usa para saber quanto de rua sobra e quando o relógio para.
  let rua = [];
  let pausasAbs = [];
  for (let n = 0; n < 2; n++) {
    const base = new Date(meiaNoite);
    base.setDate(base.getDate() + n);
    const dia = base.getDay();
    const blocos = rotina.dias[dia];
    const meta = metaDoDia(rotina, dia, metaPadrao);
    const plano = planoDoDia(blocos, { meta, taxaPorHora, taxaPadrao });
    if (n === 0) {
      metaDia = plano.itens.length ? meta : 0;
      chave = `${base.getFullYear()}-${base.getMonth() + 1}-${base.getDate()}`;
      const abs = (x) => [base.getTime() + x.inicio * 60000, base.getTime() + x.fim * 60000];
      rua = plano.itens.map(abs);
      pausasAbs = plano.pausas.map(abs);
    }
    const total = plano.itens.length;
    for (const m of marcosDoDia(plano)) {
      const quando = base.getTime() + m.minuto * 60000;
      if (quando <= agora) continue;
      const pausaTexto = (p) => {
        const tipo = tipoDe(p.tipo);
        const seguinte = plano.itens.find((i) => i.inicio >= p.fim);
        return `${tipo.icone} ${tipo.nome} até ${formatarMinutos(p.fim).replace(" ⁺¹", "")} (${formatarDuracao(p.minutos)}).` +
          (seguinte ? ` Turno ${seguinte.numero} às ${formatarMinutos(seguinte.inicio).replace(" ⁺¹", "")}, meta R$ ${seguinte.meta}.` : "");
      };
      if (m.tipo === "pausa") {
        const tipo = tipoDe(m.pausa.tipo);
        marcos.push({ quando, tipo: "pausa", titulo: `${tipo.icone} Hora de ${tipo.nome.toLowerCase()}`, texto: pausaTexto(m.pausa) });
      } else {
        const restantes = plano.itens.filter((i) => i.inicio >= m.item.fim).reduce((s, i) => s + i.minutos, 0);
        marcos.push({
          quando,
          tipo: "fimTurno",
          titulo: `Fim do turno ${m.item.numero} de ${total}`,
          texto: m.pausa ? `Agora: ${pausaTexto(m.pausa)}` : "",
          caixaPlano: m.item.caixaFim,
          minutosRestantes: restantes,
          meta,
        });
      }
    }
  }
  return { marcos, metaDia, chave, rua, pausas: pausasAbs };
}

export { MIN_DIA, DIAS };
