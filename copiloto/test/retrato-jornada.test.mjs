// Testes do retrato da jornada mandado ao lado nativo. node copiloto/test/retrato-jornada.test.mjs
import assert from "node:assert/strict";
import { retratoDaJornada, assinaturaDoRetrato } from "../js/retrato-jornada.js";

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

const H = 3_600_000;
const inicio = Date.UTC(2026, 10, 20, 12);
const jornada = { id: "j1", horaInicio: inicio, horaFim: null };
const reg = (min, extra) => ({ id: "r" + min, jornadaId: "j1", timestamp: inicio + min * 60000, desfeito: false, saldos: {}, ...extra });

teste("jornada fechada ou ausente não vai para a notificação", () => {
  assert.deepEqual(retratoDaJornada({ jornada: null }), { aberta: false });
  assert.deepEqual(retratoDaJornada({ jornada: { ...jornada, horaFim: inicio + H } }), { aberta: false });
});

teste("último ganho ignora registro desfeito, vazio e de outra jornada", () => {
  const r = retratoDaJornada({
    jornada,
    registros: [
      reg(30, { saldos: { uber: 40 } }),
      reg(60, { avulso: { valor: 20, tipo: "particular" } }),
      reg(90, { saldos: { uber: 80 }, desfeito: true }),
      reg(100, { odometro: 1000 }),
      { ...reg(110, { saldos: { uber: 99 } }), jornadaId: "outra" },
    ],
    pausas: [],
    saldoDia: 60,
    agora: inicio + 2 * H,
  });
  assert.equal(r.ultimoGanho, inicio + 60 * 60000);
  assert.equal(r.ativoMs, 2 * H);
  assert.equal(r.saldoDia, 60);
});

teste("pausa aberta e última retomada", () => {
  const r = retratoDaJornada({
    jornada,
    registros: [],
    pausas: [
      { id: "p1", jornadaId: "j1", horaInicio: inicio + H, horaFim: inicio + H + 30 * 60000, motivo: "almoco" },
      { id: "p2", jornadaId: "j1", horaInicio: inicio + 3 * H, horaFim: null, motivo: "abastecimento" },
    ],
    saldoDia: 0,
    agora: inicio + 4 * H,
  });
  assert.equal(r.ultimaRetomada, inicio + H + 30 * 60000);
  assert.equal(r.pausaInicio, inicio + 3 * H);
  assert.equal(r.pausaMotivo, "Abastecer");
  assert.equal(r.ativoMs, 4 * H - 30 * 60000 - H);
});

teste("assinatura muda com ganho e pausa, não com o relógio", () => {
  const base = { jornada, registros: [reg(30, { saldos: { uber: 40 } })], pausas: [], saldoDia: 40 };
  const a = retratoDaJornada({ ...base, agora: inicio + H });
  const b = retratoDaJornada({ ...base, agora: inicio + 2 * H });
  assert.equal(assinaturaDoRetrato(a), assinaturaDoRetrato(b));
  const c = retratoDaJornada({ ...base, registros: [...base.registros, reg(70, { saldos: { uber: 55 } })], saldoDia: 55, agora: inicio + 2 * H });
  assert.notEqual(assinaturaDoRetrato(a), assinaturaDoRetrato(c));
});

teste("simulação muda a escala e a assinatura", () => {
  const base = { jornada, registros: [], pausas: [], saldoDia: 0, agora: inicio + H };
  const real = retratoDaJornada(base);
  const simulado = retratoDaJornada({ ...base, escala: 60 });
  assert.equal(real.escala, 1);
  assert.equal(simulado.escala, 60);
  assert.equal(retratoDaJornada({ ...base, escala: 999 }).escala, 1);
  assert.notEqual(assinaturaDoRetrato(real), assinaturaDoRetrato(simulado));
});

teste("movimento do GPS vai no retrato e muda a assinatura de 2 em 2 min", () => {
  const base = { jornada, registros: [], pausas: [], saldoDia: 0, agora: inicio + H };
  const m0 = 1_700_000_000_000 - (1_700_000_000_000 % 120000);
  const a = retratoDaJornada({ ...base, movimentoEm: m0 });
  assert.equal(a.movimentoEm, m0);
  assert.equal(retratoDaJornada(base).movimentoEm, 0);
  const b = retratoDaJornada({ ...base, movimentoEm: m0 + 30000 });
  assert.equal(assinaturaDoRetrato(a), assinaturaDoRetrato(b));
  const c = retratoDaJornada({ ...base, movimentoEm: m0 + 130000 });
  assert.notEqual(assinaturaDoRetrato(a), assinaturaDoRetrato(c));
});

console.log(`✓ ${passou} testes passaram`);
