// db.js — camada de persistencia sobre IndexedDB.
// Sem dependencias externas: o app precisa funcionar 100% offline e o repo
// nao tem build step, entao nada de CDN.

const DB_NAME = "copiloto";
// 7 acrescentou o prontuario do carro (`manutencao_*`); 6 acrescentou `modelo`; 5 acrescentou `estrategias`; 4 acrescentou `trilha`; 3 acrescentou `orcamentos`; 2 acrescentou `ofertas`. A migracao e segura porque o onupgradeneeded abaixo
// pula store que ja existe: quem ja tem dados so ganha a store nova, vazia.
// 8 acrescentou `sync_fila`: o que mudou neste aparelho e ainda não subiu para a nuvem.
const DB_VERSION = 8;

// Stores das fases seguintes (custos, corridas, contextos) ja nascem aqui para
// evitar uma migracao de schema quando a Fase 2 chegar.
const STORES = {
  jornadas: { keyPath: "id", indexes: [["data", "data"], ["status", "status"]] },
  registros: { keyPath: "id", indexes: [["jornadaId", "jornadaId"], ["timestamp", "timestamp"]] },
  pausas: { keyPath: "id", indexes: [["jornadaId", "jornadaId"]] },
  custos: { keyPath: "id", indexes: [["jornadaId", "jornadaId"], ["timestamp", "timestamp"]] },
  corridas: { keyPath: "id", indexes: [["jornadaId", "jornadaId"], ["timestamp", "timestamp"]] },
  contextos: { keyPath: "id", indexes: [["jornadaId", "jornadaId"], ["timestamp", "timestamp"]] },
  // Ofertas lidas da tela da plataforma pelo semaforo. Sao o que foi OFERECIDO,
  // aceito ou nao -- o unico registro de quanto ele recusou, e por que.
  ofertas: { keyPath: "id", indexes: [["timestamp", "timestamp"], ["veredito", "veredito"]] },
  // Orcamentos de corrida particular. Ficam para ele lembrar o preco combinado.
  orcamentos: { keyPath: "id", indexes: [["timestamp", "timestamp"]] },
  // Rastro decimado do GPS. Serve de fundo ao editor de zonas: sem telha de
  // servidor, o mapa e o proprio caminho que ele ja fez.
  trilha: { keyPath: "id", indexes: [["quando", "quando"]] },
  // Sugestoes do assistente viradas em aposta mensuravel. E aqui que mora o
  // aprendizado: modelo de linguagem nao lembra entre chamadas, o app lembra.
  estrategias: { keyPath: "id", indexes: [["quando", "quando"]] },
  // O que o app aprendeu, em numeros. UMA linha, de tamanho fixo: depois de dez
  // observacoes e depois de dez mil ela ocupa o mesmo espaco. Ver modelo.js.
  modelo: { keyPath: "chave" },
  // Prontuario do carro: plano (o que fazer e a cada quanto), servicos feitos,
  // sintomas relatados e leituras de odometro que nao vieram de jornada.
  manutencao_plano: { keyPath: "id" },
  manutencao_servicos: { keyPath: "id", indexes: [["data", "data"]] },
  manutencao_sintomas: { keyPath: "id", indexes: [["data", "data"]] },
  manutencao_leituras: { keyPath: "id" },
  config: { keyPath: "chave" },
  // Fila da nuvem: uma linha por item alterado (loja + chave) e quando. Não é
  // dado do usuário: não entra em backup nem sobe. Ver nuvem.js.
  sync_fila: { keyPath: "k" },
};

/** Stores com dado do usuário (backup, importação, nuvem). */
export const NOMES_STORES = Object.keys(STORES).filter((n) => n !== "sync_fila");
const CHAVE_DA_STORE = Object.fromEntries(Object.entries(STORES).map(([n, d]) => [n, d.keyPath]));

// A fila só anda com a conta da nuvem ligada: sem conta, o rastro do GPS
// encheria a fila para sempre. Ao entrar, nuvem.js enfileira tudo de uma vez.
let filaLigada = false;
export function ligarFila(ligada) {
  filaLigada = !!ligada;
}
const ouvintesDaFila = new Set();
/** Avisa quem sincroniza que há mudança nova (nuvem.js agenda o envio). */
export function aoEnfileirar(fn) {
  ouvintesDaFila.add(fn);
  return () => ouvintesDaFila.delete(fn);
}
export const SEP_FILA = "\u0001";
export function chaveDaFila(loja, chave) {
  return loja + SEP_FILA + String(chave);
}
function enfileira(loja) {
  return filaLigada && loja in STORES && loja !== "sync_fila";
}
function avisarFila() {
  for (const fn of ouvintesDaFila) {
    try { fn(); } catch { /* quem ouve não derruba a gravação */ }
  }
}

let dbPromise = null;

export function novoId() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function abrir() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [nome, def] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(nome)) continue;
        const store = db.createObjectStore(nome, { keyPath: def.keyPath });
        for (const [indice, campo] of def.indexes || []) {
          store.createIndex(indice, campo, { unique: false });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function transacionar(store, modo, fn) {
  return abrir().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(store, modo);
        const req = fn(tx.objectStore(store));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
        if (req) {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        } else {
          tx.oncomplete = () => resolve();
        }
      })
  );
}

/**
 * Grava/apaga na store e, se a nuvem estiver ligada, marca na fila na MESMA
 * transação: ou os dois acontecem, ou nenhum. `semFila` é para o que veio da
 * nuvem (não pode voltar para ela).
 */
async function escrever(loja, fn, { semFila = false } = {}) {
  const conexao = await abrir();
  const comFila = !semFila && enfileira(loja);
  return new Promise((resolve, reject) => {
    const tx = conexao.transaction(comFila ? [loja, "sync_fila"] : [loja], "readwrite");
    const os = tx.objectStore(loja);
    const marcar = comFila
      ? (chave) => tx.objectStore("sync_fila").put({ k: chaveDaFila(loja, chave), loja, chave: String(chave), em: Date.now() })
      : () => {};
    let resultado;
    Promise.resolve(fn(os, marcar)).then((r) => { resultado = r; }, reject);
    tx.oncomplete = () => {
      if (comFila) avisarFila();
      resolve(resultado);
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function chaveDe(loja, valor) {
  return valor?.[CHAVE_DA_STORE[loja]];
}

export const db = {
  put: (store, valor, opcoes) =>
    escrever(store, (os, marcar) => {
      os.put(valor);
      marcar(chaveDe(store, valor));
      return chaveDe(store, valor);
    }, opcoes),
  get: (store, chave) => transacionar(store, "readonly", (s) => s.get(chave)),
  todos: (store) => transacionar(store, "readonly", (s) => s.getAll()),
  chaves: (store) => transacionar(store, "readonly", (s) => s.getAllKeys()),
  remover: (store, chave, opcoes) =>
    escrever(store, (os, marcar) => {
      os.delete(chave);
      marcar(chave);
    }, opcoes),
  limpar: (store, opcoes) =>
    escrever(store, (os, marcar) =>
      new Promise((ok) => {
        // Apagar tudo também precisa subir: cada chave vira lápide na nuvem.
        const req = os.getAllKeys();
        req.onsuccess = () => {
          for (const k of req.result) marcar(k);
          os.clear();
          ok();
        };
      }), opcoes),

  porIndice: (store, indice, valor) =>
    transacionar(store, "readonly", (s) => s.index(indice).getAll(valor)),

  putVarios: (store, valores, opcoes) =>
    escrever(store, (os, marcar) => {
      for (const v of valores) {
        os.put(v);
        marcar(chaveDe(store, v));
      }
      return valores.length;
    }, opcoes),

  async despejarTudo() {
    const saida = {};
    for (const nome of NOMES_STORES) saida[nome] = await db.todos(nome);
    return saida;
  },
};
