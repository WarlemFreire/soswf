// Testes do plano do dia. node copiloto/test/plano-dia.test.mjs
import assert from "node:assert/strict";
import * as P from "../js/plano-dia.js";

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
const h = (hora, minuto = 0) => hora * 60 + minuto;
const perto = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;

// O dia de 16 h: 9–13, almoço, 14–18, GNV, 18:30–21:30, jantar, 22–3.
const blocos = [
  { id: "t1", tipo: "trabalho", inicio: h(9), fim: h(13) },
  { id: "a", tipo: "alimentacao", inicio: h(13), fim: h(14) },
  { id: "t2", tipo: "trabalho", inicio: h(14), fim: h(18) },
  { id: "g", tipo: "descanso", inicio: h(18), fim: h(18, 30) },
  { id: "t3", tipo: "trabalho", inicio: h(18, 30), fim: h(21, 30) },
  { id: "j", tipo: "alimentacao", inicio: h(21, 30), fim: h(22) },
  { id: "t4", tipo: "trabalho", inicio: h(22), fim: h(27) },
];
// Taxas por faixa, como no histórico: manhã 38, tarde 40, noite 39, pico/madrugada 48.
const taxaPorHora = Array.from({ length: 24 }, (_, hr) =>
  hr >= 6 && hr < 12 ? 38 : hr >= 12 && hr < 18 ? 40 : hr >= 18 && hr < 22 ? 39 : 48);

teste("a soma das metas dos blocos é exatamente a meta do dia", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  assert.equal(p.itens.length, 4);
  assert.equal(p.itens.reduce((s, i) => s + i.meta, 0), 500);
  assert.equal(p.itens.at(-1).caixaFim, 500);
  assert.equal(p.minutos, 16 * 60);
  assert.ok(perto(p.exigeHora, 31.25, 0.01));
});

teste("o pico carrega mais meta por hora que a manhã", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const [t1, , , t4] = p.itens;
  assert.ok(t4.exigeHora > t1.exigeHora);
  // 5 h a 48 contra 16 h previstas: perto dos R$ 175 da tabela.
  assert.ok(t4.meta >= 170 && t4.meta <= 185, `t4 = ${t4.meta}`);
});

teste("meta manual num bloco é respeitada e os outros dividem o resto", () => {
  const comManual = blocos.map((b) => (b.id === "t4" ? { ...b, meta: 200 } : b));
  const p = P.planoDoDia(comManual, { meta: 500, taxaPorHora });
  assert.equal(p.itens.find((i) => i.id === "t4").meta, 200);
  assert.equal(p.itens.reduce((s, i) => s + i.meta, 0), 500);
  assert.ok(p.itens.find((i) => i.id === "t4").manual);
});

teste("sem histórico a meta é igual por hora", () => {
  const p = P.planoDoDia(blocos, { meta: 480, taxaPorHora: [] });
  for (const i of p.itens) assert.ok(perto(i.exigeHora, 30, 0.3), `${i.id}: ${i.exigeHora}`);
});

teste("manuais acima da meta do dia ficam como excesso, sem meta negativa", () => {
  const p = P.planoDoDia(blocos.map((b) => (b.id === "t1" ? { ...b, meta: 600 } : b)), { meta: 500, taxaPorHora });
  assert.equal(p.excesso, 100);
  assert.ok(p.itens.every((i) => i.meta >= 0));
});

teste("no ritmo do plano, a diferença é zero e o exige não muda", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const t2 = p.itens[1];
  const a = P.acompanhar(p, { agora: t2.fim, caixa: t2.caixaFim });
  assert.ok(perto(a.diferenca, 0));
  assert.ok(perto(a.ajustados.reduce((s, x) => s + x.meta, 0), 500 - t2.caixaFim));
  assert.ok(perto(a.ajustados[0].meta, p.itens[2].meta));
});

teste("atraso é redistribuído pelos blocos restantes e o exige sobe", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const t2 = p.itens[1];
  const a = P.acompanhar(p, { agora: t2.fim, caixa: 200 });
  assert.ok(a.diferenca < 0);
  assert.equal(a.falta, 300);
  assert.ok(perto(a.ajustados.at(-1).caixaFim, 500));
  assert.ok(perto(a.exigeHora, 300 / 8));
  assert.ok(a.ajustados[0].meta > p.itens[2].meta);
});

teste("no meio do bloco o esperado é proporcional ao tempo", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const t1 = p.itens[0];
  const a = P.acompanhar(p, { agora: h(11), caixa: 0 });
  assert.ok(perto(a.esperado, t1.meta / 2));
  assert.equal(a.atual.id, "t1");
  assert.ok(a.atualAjustado.minutos === 120);
});

teste("meta batida", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const a = P.acompanhar(p, { agora: h(22, 30), caixa: 510 });
  assert.ok(a.batida);
  assert.equal(a.falta, 0);
});

teste("pausa atual e próxima pausa", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const a = P.acompanhar(p, { agora: h(13, 10), caixa: 100 });
  assert.equal(a.pausaAtual.id, "a");
  assert.equal(a.atual, null);
  assert.equal(a.proximo.id, "t2");
  assert.equal(a.proximaPausa.id, "g");
});

teste("depois do fim do plano não há exige por hora", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const a = P.acompanhar(p, { agora: h(27, 30), caixa: 420 });
  assert.ok(a.terminou);
  assert.equal(a.exigeHora, null);
  assert.equal(a.falta, 80);
});

teste("marcos: fim de turno colado na pausa vira um aviso só", () => {
  const p = P.planoDoDia(blocos, { meta: 500, taxaPorHora });
  const m = P.marcosDoDia(p);
  assert.equal(m.length, 4);
  assert.deepEqual(m.map((x) => x.pausa?.id ?? null), ["a", "g", "j", null]);
  assert.equal(m.at(-1).minuto, h(27));
});

teste("marcos: pausa solta no meio do bloco tem aviso próprio", () => {
  const p = P.planoDoDia([
    { id: "t", tipo: "trabalho", inicio: h(9), fim: h(12) },
    { id: "c", tipo: "descanso", inicio: h(12, 30), fim: h(13) },
    { id: "u", tipo: "trabalho", inicio: h(13), fim: h(15) },
  ], { meta: 200 });
  assert.deepEqual(P.marcosDoDia(p).map((x) => x.tipo), ["fimTurno", "pausa", "fimTurno"]);
});

teste("meta do dia: a da rotina, senão a padrão", () => {
  assert.equal(P.metaDoDia({ metas: { 1: 500 } }, 1, 400), 500);
  assert.equal(P.metaDoDia({ metas: { 1: 500 } }, 2, 400), 400);
  assert.equal(P.metaDoDia({ metas: { 0: 0 } }, 0, 400), 0);
});

teste("avisos: marcos futuros de hoje e de amanhã, com textos prontos", () => {
  const dias = {};
  for (let d = 0; d < 7; d++) dias[d] = blocos;
  const rotina = { dias, metas: { 0: 500, 1: 500, 2: 500, 3: 500, 4: 500, 5: 500, 6: 500 } };
  const agora = new Date(2026, 11, 7, 12, 0).getTime(); // segunda, 12h
  const r = P.avisosParaAgendar(rotina, agora, { taxaPorHora });
  assert.equal(r.metaDia, 500);
  assert.equal(r.chave, "2026-12-7");
  // Hoje: fim t1 (13h, com almoço), fim t2, fim t3, fim t4 = 4; amanhã: 4.
  assert.equal(r.marcos.length, 8);
  assert.ok(r.marcos.every((m) => m.quando > agora));
  const primeiro = r.marcos[0];
  assert.equal(primeiro.tipo, "fimTurno");
  assert.equal(primeiro.titulo, "Fim do turno 1 de 4");
  assert.ok(primeiro.texto.includes("Alimentação até 14:00"), primeiro.texto);
  assert.equal(primeiro.minutosRestantes, 12 * 60);
  assert.equal(new Date(r.marcos[3].quando).getHours(), 3, "o último turno termina às 3h do dia seguinte");
});

teste("avisos: às 2h da madrugada vale o plano de ontem", () => {
  const dias = {};
  for (let d = 0; d < 7; d++) dias[d] = d === 1 ? blocos : [];
  const agora = new Date(2026, 11, 8, 2, 0).getTime(); // terça 2h; plano de segunda até 3h
  const r = P.avisosParaAgendar({ dias, metas: { 1: 500 } }, agora, { taxaPorHora });
  assert.equal(r.chave, "2026-12-7");
  assert.equal(r.marcos.length, 1);
  assert.equal(r.marcos[0].titulo, "Fim do turno 4 de 4");
});

teste("avisos: blocos de rua e pausas de hoje em instantes, para o alerta de espera", () => {
  const dias = {};
  for (let d = 0; d < 7; d++) dias[d] = blocos;
  const agora = new Date(2026, 11, 7, 12, 0).getTime();
  const r = P.avisosParaAgendar({ dias, metas: { 1: 500 } }, agora, { taxaPorHora });
  assert.ok(r.rua.length > 0 && r.rua.every(([a, b]) => b > a));
  assert.ok(r.pausas.length > 0 && r.pausas.every(([a, b]) => b > a));
  const almoco = r.pausas.find(([a]) => new Date(a).getHours() === 13);
  assert.ok(almoco, "almoço às 13h");
  // Nenhuma pausa cai dentro de um bloco de rua.
  for (const [pa, pb] of r.pausas) for (const [ra, rb] of r.rua) assert.ok(pb <= ra || pa >= rb);
});

if (!process.exitCode) console.log(`✓ ${passou} testes passaram`);
