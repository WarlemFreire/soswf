// Executa uma expressao JavaScript dentro do WebView do Copiloto rodando no
// emulador, pelo protocolo de depuracao do Chrome (so APK de debug permite).
//
// Uso: node webview.mjs <porta> '<expressao que devolve uma Promise ou valor>'
// Imprime o resultado em JSON. Sai com erro se a expressao lancar.

const [porta, expressao] = process.argv.slice(2);

async function paginas() {
  for (let tentativa = 0; tentativa < 30; tentativa++) {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${porta}/json`)).json();
      const pagina = lista.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
      if (pagina) return pagina;
    } catch { /* WebView ainda subindo */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("WebView do Copiloto nao apareceu no depurador");
}

const pagina = await paginas();
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
const resposta = new Promise((ok) => {
  ws.onmessage = (m) => {
    const dados = JSON.parse(m.data);
    if (dados.id === 1) ok(dados);
  };
});
ws.send(JSON.stringify({
  id: 1,
  method: "Runtime.evaluate",
  params: { expression: `(async () => (${expressao}))()`, awaitPromise: true, returnByValue: true },
}));
const r = await Promise.race([resposta, new Promise((_, f) => setTimeout(() => f(new Error("sem resposta do WebView")), 30000))]);
ws.close();
if (r.result?.exceptionDetails) {
  console.error(JSON.stringify(r.result.exceptionDetails));
  process.exit(1);
}
console.log(JSON.stringify(r.result?.result?.value ?? null));
