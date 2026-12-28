// nuvem.js — cópia principal dos dados no Supabase da VPS.
//
// O celular continua salvando primeiro (IndexedDB), porque na rua o sinal cai.
// Cada gravação marca o item na fila (db.js, mesma transação); daqui a fila sobe
// em lotes quando há internet, e o que mudou na nuvem desce para o aparelho.
// Conflito: vence a alteração mais recente (`alterado_em`, ms do aparelho).
// Apagar sobe como lápide, para o outro aparelho também apagar.
//
// Sem SDK: só fetch na API REST do Supabase (o repo não tem build step).
// A chave abaixo é a pública (papel "anon"): sozinha não lê nada — a tabela só
// responde a quem entrou com e-mail e senha (RLS por usuário).

import { db, NOMES_STORES, ligarFila, aoEnfileirar, chaveDaFila } from "./db.js";

export const URL_NUVEM = "https://supabase.soswf.com.br";
const CHAVE_PUBLICA =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk1OTk0Mjk2LCJleHAiOjE5NTM2NzQyOTZ9.2lZiilJSNuSw-uFXyKpR2oDGwZ44yLwd3-PoDNxyAU8";
const TABELA = "copiloto_itens";
const LS = "copiloto_nuvem";
export const LOTE_ENVIO = 300;
const LOTE_RECEBE = 1000;

/* ------------------------------------------------------------ puro (testado) */

/** Linha da nuvem a partir do item da fila e do valor atual na store. */
export function linhaParaNuvem(itemDaFila, valorAtual) {
  return {
    loja: itemDaFila.loja,
    chave: String(itemDaFila.chave),
    dados: valorAtual ?? null,
    apagado: valorAtual == null,
    alterado_em: Math.round(itemDaFila.em),
  };
}

/**
 * Aplica a linha que veio da nuvem? Não, se este aparelho tem alteração mais
 * nova ainda na fila — ela vai subir e vencer lá também.
 */
export function deveAplicar(linha, pendente) {
  if (!NOMES_STORES.includes(linha.loja)) return false;
  if (pendente && pendente.em > linha.alterado_em) return false;
  return true;
}

/** Separa uma página recebida em gravações (por loja) e apagamentos. */
export function agruparRecebidos(linhas) {
  const gravar = {};
  const apagar = [];
  for (const l of linhas) {
    if (l.apagado || l.dados == null) apagar.push(l);
    else (gravar[l.loja] ||= []).push(l.dados);
  }
  return { gravar, apagar };
}

/* ------------------------------------------------------------------ estado */

const armazenamento = globalThis.localStorage;
let estado = ler();
let rodando = null;
let agendado = null;
const ouvintes = new Set();

function ler() {
  try {
    return { cursor: 0, ...(JSON.parse(armazenamento?.getItem(LS) || "{}")) };
  } catch {
    return { cursor: 0 };
  }
}
function gravar() {
  armazenamento?.setItem(LS, JSON.stringify(estado));
}
function avisar() {
  for (const fn of ouvintes) {
    try { fn(situacao()); } catch { /* tela fechada */ }
  }
}

export function conectado() {
  return !!estado.sessao?.refresh;
}

export function situacao() {
  return {
    conectado: conectado(),
    email: estado.sessao?.email || "",
    ultimaSync: estado.ultimaSync || 0,
    erro: estado.erro || "",
    sincronizando: !!rodando,
  };
}

export function assinar(fn) {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

export async function pendentes() {
  try {
    return (await db.chaves("sync_fila")).length;
  } catch {
    return 0;
  }
}

/* ------------------------------------------------------------------- login */

function guardarSessao(r) {
  estado.sessao = {
    acesso: r.access_token,
    refresh: r.refresh_token,
    expira: Date.now() + (r.expires_in || 3600) * 1000,
    email: r.user?.email || estado.sessao?.email || "",
    usuario: r.user?.id || estado.sessao?.usuario || "",
  };
  gravar();
}

async function auth(caminho, corpo) {
  let resp;
  try {
    resp = await fetch(`${URL_NUVEM}/auth/v1/${caminho}`, {
      method: "POST",
      headers: { apikey: CHAVE_PUBLICA, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
  } catch {
    throw new Error("Sem conexão com a nuvem.");
  }
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = json.error_description || json.msg || json.message || `erro ${resp.status}`;
    throw new Error(/invalid login/i.test(msg) ? "E-mail ou senha errados." : msg);
  }
  return json;
}

export async function entrar(email, senha) {
  const r = await auth("token?grant_type=password", { email: email.trim(), password: senha });
  // Conta nova neste aparelho: tudo o que já está nele sobe na primeira vez.
  estado = { cursor: 0, semeado: false };
  guardarSessao(r);
  ligarFila(true);
  avisar();
  sincronizar().catch(() => {});
}

export async function sair() {
  estado = { cursor: 0 };
  gravar();
  ligarFila(false);
  await db.limpar("sync_fila", { semFila: true }).catch(() => {});
  avisar();
}

async function token() {
  const s = estado.sessao;
  if (!s) throw new Error("Não conectado.");
  if (s.acesso && s.expira - Date.now() > 60000) return s.acesso;
  try {
    guardarSessao(await auth("token?grant_type=refresh_token", { refresh_token: s.refresh }));
  } catch (erro) {
    if (!/conexão/.test(erro.message)) {
      // Refresh recusado: a sessão morreu (senha trocada em outro aparelho, etc.).
      estado.sessao = null;
      estado.erro = "A sessão expirou. Entre de novo.";
      gravar();
      ligarFila(false);
    }
    throw erro;
  }
  return estado.sessao.acesso;
}

async function api(caminho, { method = "GET", corpo, prefer } = {}) {
  const tentar = async () => {
    const headers = {
      apikey: CHAVE_PUBLICA,
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json",
    };
    if (prefer) headers.Prefer = prefer;
    return fetch(`${URL_NUVEM}${caminho}`, { method, headers, body: corpo && JSON.stringify(corpo) });
  };
  let resp;
  try {
    resp = await tentar();
    if (resp.status === 401) {
      estado.sessao.expira = 0;
      resp = await tentar();
    }
  } catch (erro) {
    throw new Error(erro.message === "Failed to fetch" ? "Sem conexão com a nuvem." : erro.message);
  }
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`Nuvem respondeu ${resp.status}${txt ? ": " + txt.slice(0, 120) : ""}`);
  }
  return resp.status === 204 || method !== "GET" ? null : resp.json();
}

export async function trocarSenha(nova) {
  if (!nova || nova.length < 8) throw new Error("A senha precisa de pelo menos 8 caracteres.");
  await api("/auth/v1/user", { method: "PUT", corpo: { password: nova } });
}

/* ------------------------------------------------------------ sincronizar */

async function semear() {
  const agora = Date.now();
  for (const loja of NOMES_STORES) {
    const chaves = await db.chaves(loja);
    if (!chaves.length) continue;
    await db.putVarios(
      "sync_fila",
      chaves.map((c) => ({ k: chaveDaFila(loja, c), loja, chave: String(c), em: agora })),
      { semFila: true }
    );
  }
  estado.semeado = true;
  gravar();
}

async function enviar() {
  for (;;) {
    const fila = (await db.todos("sync_fila")).sort((a, b) => a.em - b.em).slice(0, LOTE_ENVIO);
    if (!fila.length) return;
    const linhas = [];
    for (const item of fila) {
      if (!NOMES_STORES.includes(item.loja)) continue;
      linhas.push(linhaParaNuvem(item, await db.get(item.loja, item.chave)));
    }
    if (linhas.length) {
      await api(`/rest/v1/${TABELA}?on_conflict=user_id,loja,chave`, {
        method: "POST",
        corpo: linhas,
        prefer: "resolution=merge-duplicates,return=minimal",
      });
    }
    // Só sai da fila o que não mudou de novo enquanto subia.
    for (const item of fila) {
      const atual = await db.get("sync_fila", item.k);
      if (atual && atual.em === item.em) await db.remover("sync_fila", item.k, { semFila: true });
    }
  }
}

async function receber() {
  let total = 0;
  for (;;) {
    const linhas = await api(
      `/rest/v1/${TABELA}?select=loja,chave,dados,apagado,alterado_em,versao` +
        `&versao=gt.${estado.cursor || 0}&order=versao.asc&limit=${LOTE_RECEBE}`
    );
    if (!linhas?.length) return total;
    const aceitas = [];
    for (const l of linhas) {
      const pendente = await db.get("sync_fila", chaveDaFila(l.loja, l.chave));
      if (deveAplicar(l, pendente)) aceitas.push(l);
    }
    const { gravar: porLoja, apagar } = agruparRecebidos(aceitas);
    for (const [loja, valores] of Object.entries(porLoja)) {
      await db.putVarios(loja, valores, { semFila: true });
    }
    for (const l of apagar) await db.remover(l.loja, l.chave, { semFila: true });
    total += aceitas.length;
    estado.cursor = linhas[linhas.length - 1].versao;
    gravar();
    if (linhas.length < LOTE_RECEBE) return total;
  }
}

/** Sobe a fila e desce o que mudou. Uma de cada vez. */
export function sincronizar() {
  if (!conectado()) return Promise.resolve(0);
  if (rodando) return rodando;
  rodando = (async () => {
    avisar();
    try {
      if (!estado.semeado) await semear();
      await enviar();
      const recebidos = await receber();
      estado.ultimaSync = Date.now();
      estado.erro = "";
      gravar();
      if (recebidos && typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("copiloto:nuvem", { detail: { recebidos } }));
      }
      return recebidos;
    } catch (erro) {
      estado.erro = erro.message;
      gravar();
      throw erro;
    } finally {
      rodando = null;
      avisar();
    }
  })();
  return rodando;
}

function agendar(ms) {
  clearTimeout(agendado);
  agendado = setTimeout(() => sincronizar().catch(() => {}), ms);
}

export function iniciar() {
  ligarFila(conectado());
  aoEnfileirar(() => agendar(8000));
  globalThis.addEventListener?.("online", () => agendar(1000));
  globalThis.document?.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") agendar(1000);
  });
  setInterval(() => sincronizar().catch(() => {}), 3 * 60 * 1000);
  agendar(3000);
}
