// Testes do prontuário do carro. node copiloto/test/manutencao.test.mjs
import assert from "node:assert/strict";
import * as M from "../js/manutencao.js";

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

const item = (id, intervaloKm, intervaloMeses = null) => ({ id, nome: id, intervaloKm, intervaloMeses, obs: "" });
const achar = (lista, id) => lista.find((s) => s.item.id === id);

teste("vence pelo km quando o odômetro passa do intervalo", () => {
  const s = M.situacao({
    plano: [item("oleo", 5000, 6)],
    servicos: [{ itemId: "oleo", km: 121000, data: "2026-12-01" }],
    odometro: { km: 126300 },
    hoje: "2026-12-20",
  });
  assert.equal(s[0].estado, M.ESTADO.VENCIDO);
  assert.equal(s[0].faltamKm, -300);
  assert.equal(M.descreverPrazo(s[0]), "passou 300 km");
});

teste("vence pela data mesmo com pouco km rodado", () => {
  const s = M.situacao({
    plano: [item("oleo", 5000, 6)],
    servicos: [{ itemId: "oleo", km: 121000, data: "2026-01-10" }],
    odometro: { km: 122000 },
    hoje: "2026-07-15",
  });
  assert.equal(s[0].estado, M.ESTADO.VENCIDO);
  assert.ok(M.descreverPrazo(s[0]).includes("venceu há"));
});

teste("atenção com 10% do intervalo de km ou 30 dias", () => {
  const s = M.situacao({
    plano: [item("oleo", 5000)],
    servicos: [{ itemId: "oleo", km: 121000, data: "2026-12-01" }],
    odometro: { km: 125600 },
    hoje: "2026-12-20",
  });
  assert.equal(s[0].estado, M.ESTADO.ATENCAO);
  assert.equal(M.descreverPrazo(s[0]), "faltam 400 km");
});

teste("o caso da pastilha: 10 mil km depois da troca a inspeção estava vencida", () => {
  const s = M.situacao({
    plano: [item("pastilhas", 5000, 6)],
    servicos: [{ itemId: "pastilhas", km: 111144, data: null, descricao: "Pastilhas dianteiras" }],
    odometro: { km: 121000 },
    hoje: "2026-12-14",
  });
  assert.equal(s[0].estado, M.ESTADO.VENCIDO);
  const cruz = M.cruzarSintoma("freio", s, { km: 121000 });
  assert.equal(cruz.length, 1);
  assert.equal(cruz[0].kmDesdeUltimo, 9856, "o sintoma tem que trazer quantos km a pastilha já rodou");
});

teste("sintoma no freio nunca é 'pode esperar'", () => {
  for (const id of ["freio", "direcao", "pneus", "suspensao", "vazamento", "temperatura"]) {
    assert.equal(M.urgenciaDoSintoma(id).nivel, "critico", id);
  }
  assert.equal(M.urgenciaDoSintoma("correia").nivel, "normal");
  assert.equal(M.urgenciaDoSintoma("inexistente").nivel, "normal", "sistema desconhecido cai em 'outro'");
});

teste("item sem intervalo é pendência até ganhar um serviço", () => {
  const plano = [item("termostatica", null, null)];
  assert.equal(M.situacao({ plano, servicos: [] })[0].estado, M.ESTADO.PENDENTE);
  const feito = M.situacao({ plano, servicos: [{ itemId: "termostatica", data: "2026-12-20" }] })[0];
  assert.equal(feito.estado, M.ESTADO.OK);
  assert.equal(M.descreverPrazo(feito), "feito");
});

teste("item com intervalo e sem nenhum serviço fica sem registro", () => {
  const s = M.situacao({ plano: [item("velas", 40000)], servicos: [], odometro: { km: 121000 } });
  assert.equal(s[0].estado, M.ESTADO.SEM_HISTORICO);
});

teste("o último serviço é o de maior km, e o sem km é posicionado pela data", () => {
  const servicos = [
    { itemId: "oleo", km: 110000, data: "2026-06-01" },
    { itemId: "oleo", km: null, data: "2026-11-01" }, // sem km, mas depois
    { itemId: "x", km: 120000, data: "2026-10-01" },
  ];
  const u = M.ultimoServico("oleo", servicos);
  assert.equal(u.data, "2026-11-01");
});

teste("ordem da tela: vencido, atenção, pendente, sem registro, em dia", () => {
  const s = M.situacao({
    plano: [item("ok", 10000), item("sem", 10000), item("pend", null), item("venc", 1000), item("aten", 10000)],
    servicos: [
      { itemId: "ok", km: 120000 },
      { itemId: "venc", km: 100000 },
      { itemId: "aten", km: 111500 },
    ],
    odometro: { km: 121000 },
    hoje: "2026-12-20",
  });
  assert.deepEqual(s.map((x) => x.item.id), ["venc", "aten", "pend", "sem", "ok"]);
});

teste("odômetro atual é a maior leitura, venha de onde vier", () => {
  const o = M.odometroAtual({
    jornadas: [{ data: "2026-12-15", odometroInicio: 121100, odometroFim: 121350 }, { data: "2026-12-14", odometroInicio: 0 }],
    leituras: [{ km: 118909 }],
    servicos: [{ km: 121000 }],
  });
  assert.equal(o.km, 121350);
  assert.equal(o.fonte, "jornada");
  assert.equal(M.odometroAtual({}), null);
});

teste("somar meses respeita o fim do mês", () => {
  assert.equal(M.somarMeses("2026-01-31", 1), "2026-02-28");
  assert.equal(M.somarMeses("2026-08-13", 6), "2027-02-13");
  assert.equal(M.diasEntre("2026-12-14", "2027-01-13"), 30);
});

teste("lê o CSV do app OBD, com aspas, remoções e erros por linha", () => {
  const csv = [
    "tipo,id,nome,data,km,intervalo_km,intervalo_meses,custo,local,obs,ref_km_app",
    'plano,pastilhas,"Freio dianteiro: pastilhas, discos",,,5000,6,,,"Fonte: ""prática"" comum",',
    "servico,pastilhas,Pastilhas de freio dianteiras,,111144,,,40.00,,Valor = mão de obra,",
    "servico,,Lâmpada H4,2026-11-24,,,,,,,",
    "odometro,,,,118909,,,,,,0",
    "remover,folga_valvulas,,,,,,,,,",
    "servico,,Data ruim,24/11/2026,,,,,,,",
    "coisa,,,,,,,,,,",
  ].join("\n");
  const r = M.lerCsv(csv);
  assert.equal(r.plano.length, 1);
  assert.equal(r.plano[0].nome, "Freio dianteiro: pastilhas, discos");
  assert.equal(r.plano[0].obs, 'Fonte: "prática" comum');
  assert.equal(r.plano[0].intervaloKm, 5000);
  assert.equal(r.servicos.length, 2);
  assert.equal(r.servicos[0].km, 111144);
  assert.equal(r.servicos[0].custo, 40);
  assert.equal(r.servicos[1].itemId, null);
  assert.deepEqual(r.leituras, [{ data: null, km: 118909 }]);
  assert.deepEqual(r.remocoes, ["folga_valvulas"]);
  assert.equal(r.erros.length, 2, r.erros.join("; "));
});

teste("CSV sem a coluna tipo é recusado com motivo", () => {
  const r = M.lerCsv("data,valor\n2026-01-01,10");
  assert.equal(r.plano.length + r.servicos.length, 0);
  assert.ok(r.erros[0].includes("tipo"));
});

teste("escrever e ler devolve o mesmo prontuário", () => {
  const dados = {
    plano: [{ id: "oleo", nome: "Óleo, filtro", intervaloKm: 5000, intervaloMeses: 6, obs: 'diz "x"' }],
    servicos: [{ itemId: "oleo", descricao: "Troca", data: "2026-12-01", km: 121000, custo: 180.5, local: "Posto", obs: "" }],
    leituras: [{ data: "2026-12-10", km: 121500 }],
  };
  const r = M.lerCsv(M.escreverCsv(dados));
  assert.deepEqual(r.plano, dados.plano);
  assert.equal(r.servicos[0].custo, 180.5);
  assert.equal(r.servicos[0].descricao, "Troca");
  assert.deepEqual(r.leituras, dados.leituras);
  assert.equal(r.erros.length, 0);
});

teste("reimportar o mesmo CSV não duplica serviço nem leitura", () => {
  const novo = M.lerCsv([
    "tipo,id,nome,data,km,intervalo_km,intervalo_meses,custo,local,obs,ref_km_app",
    "plano,oleo,Óleo,,,5000,6,,,,",
    "plano,folga,Folga,,,,,,,,",
    "servico,oleo,Troca de óleo,,121000,,,,,,",
    "odometro,,,,118909,,,,,,0",
    "remover,folga,,,,,,,,,",
    "remover,velho,,,,,,,,,",
  ].join("\n"));
  const atual = {
    plano: [item("velho", 1000)],
    servicos: [{ itemId: "oleo", descricao: "Troca de óleo", km: 121000, data: null }],
    leituras: [{ data: null, km: 118909 }],
  };
  const m = M.mesclarImportacao(atual, novo);
  assert.equal(m.servicosNovos.length, 0);
  assert.equal(m.leiturasNovas.length, 0);
  assert.deepEqual(m.planoGravar.map((p) => p.id), ["oleo"], "item removido no mesmo arquivo não entra");
  assert.deepEqual(m.planoRemover, ["velho"]);
});

teste("alertas separam crítico, sintoma comum, vencido e atenção", () => {
  const situacoes = [
    { item: item("a", 1), estado: M.ESTADO.VENCIDO },
    { item: item("b", 1), estado: M.ESTADO.ATENCAO },
    { item: item("c", 1), estado: M.ESTADO.OK },
  ];
  const sintomas = [
    { sistema: "freio", resolvido: false },
    { sistema: "correia", resolvido: false },
    { sistema: "freio", resolvido: true },
  ];
  const a = M.alertas({ situacoes, sintomas });
  assert.equal(a.criticos.length, 1);
  assert.equal(a.sintomas.length, 1);
  assert.equal(a.vencidos.length, 1);
  assert.equal(a.atencao.length, 1);
  assert.ok(M.temAlerta(a));
  assert.ok(!M.temAlerta(M.alertas({ situacoes: [situacoes[2]], sintomas: [] })));
});

teste("o plano padrão inspeciona o freio a cada 5 mil km", () => {
  const p = M.PLANO_PADRAO.find((x) => x.id === "pastilhas");
  assert.equal(p.intervaloKm, 5000);
  const ids = M.PLANO_PADRAO.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, "ids repetidos no plano padrão");
  for (const s of M.SISTEMAS) for (const id of s.itens) assert.ok(ids.includes(id), `${s.id} aponta para '${id}', que não está no plano`);
});

console.log(`manutencao: ${passou} testes ok`);
