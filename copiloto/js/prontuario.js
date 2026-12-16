// prontuario.js — o prontuário do carro guardado no aparelho. A conta mora em
// manutencao.js; aqui só se lê, grava e guarda o último resultado em memória.
//
// A tela Agora redesenha a cada segundo e não pode esperar o IndexedDB. Por
// isso o resumo fica em cache e é refeito quando algo muda: um serviço lançado,
// um sintoma, ou uma jornada fechada (que traz odômetro novo).

import { db, novoId } from "./db.js";
import * as M from "./manutencao.js";

const LOJA = {
  plano: "manutencao_plano",
  servicos: "manutencao_servicos",
  sintomas: "manutencao_sintomas",
  leituras: "manutencao_leituras",
};

export const EVENTO = "copiloto:manutencao";

let cache = null;

/** O último resumo calculado, ou null se ainda não carregou. */
export function resumoEmCache() {
  return cache;
}

/**
 * Lê tudo e recalcula. Na primeira vez o plano vem vazio e recebe o plano
 * padrão, para o motorista já começar com algo a seguir.
 */
export async function carregar() {
  let plano = await db.todos(LOJA.plano);
  if (!plano.length) {
    plano = M.PLANO_PADRAO.map((p) => ({ ...p }));
    await db.putVarios(LOJA.plano, plano);
  }
  const [servicos, sintomas, leituras, jornadas] = await Promise.all([
    db.todos(LOJA.servicos),
    db.todos(LOJA.sintomas),
    db.todos(LOJA.leituras),
    db.todos("jornadas"),
  ]);

  const odometro = M.odometroAtual({ jornadas, leituras, servicos });
  const situacoes = M.situacao({ plano, servicos, leituras, odometro, hoje: M.dataISO() });
  sintomas.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  servicos.sort((a, b) => (b.km ?? 0) - (a.km ?? 0) || String(b.data ?? "").localeCompare(String(a.data ?? "")));

  cache = {
    plano,
    servicos,
    sintomas,
    leituras,
    odometro,
    situacoes,
    alertas: M.alertas({ situacoes, sintomas }),
  };
  document.dispatchEvent(new CustomEvent(EVENTO, { detail: cache }));
  return cache;
}

let agendado = null;
/** Recalcula sem martelar o banco quando várias mudanças chegam juntas. */
export function recarregarEmBreve(ms = 1500) {
  clearTimeout(agendado);
  agendado = setTimeout(() => carregar().catch((e) => console.warn("prontuário:", e.message)), ms);
}

/* ---------------------------------------------------------------- escrita */

export async function lancarServico({ itemId = null, descricao, data, km = null, custo = null, local = "", obs = "" }) {
  const servico = { id: novoId(), itemId, descricao, data, km, custo, local, obs, timestamp: Date.now() };
  await db.put(LOJA.servicos, servico);
  await carregar();
  return servico;
}

export async function apagarServico(id) {
  const antes = await db.get(LOJA.servicos, id);
  await db.remover(LOJA.servicos, id);
  await carregar();
  return antes;
}

export async function restaurar(loja, valor) {
  await db.put(LOJA[loja], valor);
  await carregar();
}

export async function salvarItem(item) {
  await db.put(LOJA.plano, item);
  await carregar();
}

export async function removerItem(id) {
  const antes = await db.get(LOJA.plano, id);
  await db.remover(LOJA.plano, id);
  await carregar();
  return antes;
}

export async function relatarSintoma({ sistema, descricao, km = null }) {
  const sintoma = {
    id: novoId(),
    sistema,
    descricao,
    km,
    data: M.dataISO(),
    timestamp: Date.now(),
    resolvido: false,
  };
  await db.put(LOJA.sintomas, sintoma);
  await carregar();
  return sintoma;
}

export async function resolverSintoma(id, resolucao = "") {
  const s = await db.get(LOJA.sintomas, id);
  if (!s) return null;
  await db.put(LOJA.sintomas, { ...s, resolvido: true, resolucao, resolvidoEm: M.dataISO() });
  await carregar();
  return s;
}

/* --------------------------------------------------------------------- CSV */

/** Importa o CSV do app OBD. Devolve a contagem do que entrou. */
export async function importarCsv(texto) {
  const novo = M.lerCsv(texto);
  if (!novo.plano.length && !novo.servicos.length && !novo.leituras.length && !novo.remocoes.length) {
    throw new Error(novo.erros[0] || "Arquivo vazio.");
  }
  const atual = cache ?? (await carregar());
  const m = M.mesclarImportacao(atual, novo);
  if (m.planoGravar.length) await db.putVarios(LOJA.plano, m.planoGravar);
  for (const id of m.planoRemover) await db.remover(LOJA.plano, id);
  if (m.servicosNovos.length) {
    await db.putVarios(LOJA.servicos, m.servicosNovos.map((s) => ({ ...s, id: novoId(), timestamp: Date.now() })));
  }
  if (m.leiturasNovas.length) {
    await db.putVarios(LOJA.leituras, m.leiturasNovas.map((l) => ({ ...l, id: novoId() })));
  }
  await carregar();
  return {
    plano: m.planoGravar.length,
    removidos: m.planoRemover.length,
    servicos: m.servicosNovos.length,
    leituras: m.leiturasNovas.length,
    erros: novo.erros,
  };
}

export function exportarCsv() {
  const c = cache ?? { plano: [], servicos: [], leituras: [] };
  return M.escreverCsv(c);
}
