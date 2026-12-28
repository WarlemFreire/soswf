// Testes da parte pura da sincronização. node copiloto/test/nuvem.test.mjs
import assert from "node:assert/strict";
import * as N from "../js/nuvem.js";
import { NOMES_STORES, chaveDaFila } from "../js/db.js";

let passou = 0;
function teste(nome, fn) {
  try {
    fn();
    passou++;
  } catch (erro) {
    console.error(`✗ ${nome}\n  ${erro.message}`);
    process.exitCode = 1;
  }
}

teste("fila interna não é dado do usuário", () => {
  assert.ok(!NOMES_STORES.includes("sync_fila"));
  assert.ok(NOMES_STORES.includes("jornadas") && NOMES_STORES.includes("config"));
});

teste("chave da fila separa loja e chave", () => {
  assert.notEqual(chaveDaFila("a", "bc"), chaveDaFila("ab", "c"));
});

teste("item presente sobe com os dados", () => {
  const l = N.linhaParaNuvem({ loja: "jornadas", chave: "j1", em: 1500.4 }, { id: "j1", data: "2026-12-28" });
  assert.deepEqual(l, { loja: "jornadas", chave: "j1", dados: { id: "j1", data: "2026-12-28" }, apagado: false, alterado_em: 1500 });
});

teste("item apagado sobe como lápide", () => {
  const l = N.linhaParaNuvem({ loja: "custos", chave: "c1", em: 9 }, undefined);
  assert.equal(l.apagado, true);
  assert.equal(l.dados, null);
});

teste("alteração local mais nova vence a da nuvem", () => {
  const linha = { loja: "registros", chave: "r1", alterado_em: 100 };
  assert.equal(N.deveAplicar(linha, { em: 200 }), false);
  assert.equal(N.deveAplicar(linha, { em: 50 }), true);
  assert.equal(N.deveAplicar(linha, undefined), true);
});

teste("loja desconhecida não é aplicada", () => {
  assert.equal(N.deveAplicar({ loja: "sync_fila", chave: "x", alterado_em: 1 }), false);
  assert.equal(N.deveAplicar({ loja: "inventada", chave: "x", alterado_em: 1 }), false);
});

teste("recebidos agrupados por loja; lápides à parte", () => {
  const { gravar, apagar } = N.agruparRecebidos([
    { loja: "jornadas", chave: "a", dados: { id: "a" }, apagado: false },
    { loja: "jornadas", chave: "b", dados: { id: "b" }, apagado: false },
    { loja: "custos", chave: "c", dados: null, apagado: true },
    { loja: "pausas", chave: "d", dados: { id: "d" }, apagado: false },
  ]);
  assert.deepEqual(Object.keys(gravar).sort(), ["jornadas", "pausas"]);
  assert.equal(gravar.jornadas.length, 2);
  assert.deepEqual(apagar.map((l) => l.chave), ["c"]);
});

teste("sem conta: nada a sincronizar", async () => {
  assert.equal(N.conectado(), false);
  assert.equal(N.situacao().conectado, false);
});

console.log(`nuvem: ${passou} ok`);
