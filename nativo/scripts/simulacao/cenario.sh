#!/bin/bash
# Simulacao ponta a ponta da jornada esquecida num Android de verdade (emulador
# do GitHub Actions). Roda com o modo de simulacao do app: 1 min = 1 h.
#
# Etapas, cada uma conferida nas notificacoes do proprio Android (dumpsys):
#   1. abrir jornada + ganho      -> notificacao "Em jornada" com o saldo
#   2. reinstalar por cima        -> aviso "Copiloto atualizado ... jornada aberta"
#   3. app em segundo plano, ~1 min -> "Ainda trabalhando? (simulacao)"
#   4. sem resposta, ~4 min        -> "Jornada encerrada por inatividade"
#   5. reabrir o app               -> jornada fechada no horario do ultimo ganho
# Relatorio em $SAIDA/relatorio.txt e capturas de tela em $SAIDA/*.png.
set -u
APK="$1"
SAIDA="${2:-saida-simulacao}"
PACOTE=com.soswf.copiloto
AQUI=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$SAIDA"
REL="$SAIDA/relatorio.txt"
: > "$REL"
falhas=0

log() { echo "$*" | tee -a "$REL"; }
captura() { adb exec-out screencap -p > "$SAIDA/$1.png" 2>/dev/null || true; }
# Print com a cortina de notificacoes aberta: mostra a notificacao inteira.
captura_cortina() {
  adb shell cmd statusbar expand-notifications > /dev/null 2>&1; sleep 2
  captura "$1"
  adb shell cmd statusbar collapse > /dev/null 2>&1; sleep 1
}
notificacoes() { adb shell dumpsys notification --noredact 2>/dev/null | grep -E "android\.(title|text)=" | grep -iv "android.text=null" ; }
confere() { # nome, padrao, segundos
  local nome="$1" padrao="$2" limite="$3" t=0
  while [ "$t" -le "$limite" ]; do
    if notificacoes | grep -q "$padrao"; then log "OK   $nome (${t}s)"; return 0; fi
    sleep 10; t=$((t + 10))
  done
  log "FALHOU $nome: '$padrao' nao apareceu em ${limite}s"
  notificacoes | sed 's/^/       /' | tee -a "$REL"
  falhas=$((falhas + 1)); return 1
}
abrir_app() {
  adb shell am start -W -n "$PACOTE/.MainActivity" > /dev/null
  sleep 10
  local pid; pid=$(adb shell pidof "$PACOTE" | tr -d '\r')
  adb forward --remove-all > /dev/null 2>&1
  adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid" > /dev/null
}
js() { node "$AQUI/webview.mjs" 9222 "$1"; }

log "== Simulacao da jornada esquecida (1 min = 1 h) =="
adb install -r "$APK" > /dev/null && log "APK instalado"
adb shell pm grant "$PACOTE" android.permission.POST_NOTIFICATIONS 2>/dev/null
abrir_app
captura 0-app-aberto

# Sem GPS no emulador: desliga o que pediria localizacao. Liga a simulacao.
js '(async () => {
  const c = await import("/js/config.js"); const s = await import("/js/store.js");
  await s.carregarJornadaAberta();
  await c.salvarConfig("rastrearKm", false); await c.salvarConfig("marcarPosicao", false);
  await c.salvarConfig("simularVigia", true);
  await s.abrirJornada({ odometroInicio: 120000, metas: null, saldoInicial: {} });
  await s.registrar({ saldos: { uber: 45 } });
  s.notificar();
  await new Promise(r => setTimeout(r, 2000));
  return { jornada: s.jornadaAtiva()?.id, saldo: s.saldoDoDia() };
})()' | tee -a "$REL"
GANHO_EM=$(js '(async () => { const s = await import("/js/store.js"); return s.snapshot().registros.at(-1).timestamp; })()')
log "ultimo ganho em $GANHO_EM"
confere "1. notificacao da jornada aberta" "Em jornada" 30 && captura_cortina 1-notificacao-jornada

adb install -r "$APK" > /dev/null
confere "2. aviso depois de atualizar o app" "Copiloto atualizado" 30 && captura_cortina 2-aviso-atualizado

adb shell input keyevent KEYCODE_HOME
adb shell svc power stayon true
confere "3. pergunta Ainda trabalhando (app fechado)" "Ainda trabalhando" 180 && captura_cortina 3-pergunta
confere "4. encerrada por inatividade (sem resposta)" "Jornada encerrada por inatividade" 480 && captura_cortina 4-encerrada

abrir_app
sleep 4
captura 5-app-reaberto
RES=$(js '(async () => { const s = await import("/js/store.js"); const j = s.snapshot().jornada;
  return { aberta: !!s.jornadaAtiva(), horaFim: j?.horaFim, toast: document.querySelector(".toast__titulo")?.textContent || "" }; })()')
log "estado ao reabrir: $RES"
if echo "$RES" | grep -q '"aberta":false' && echo "$RES" | grep -q "\"horaFim\":$GANHO_EM"; then
  log "OK   5. jornada fechada no horario do ultimo ganho"
else
  log "FALHOU 5. jornada nao foi fechada no horario do ultimo ganho"; falhas=$((falhas + 1))
fi
echo "$RES" | grep -q "por inatividade" && log "OK   5b. aviso com desfazer na tela" || { log "FALHOU 5b. aviso nao apareceu"; falhas=$((falhas + 1)); }

log "== $falhas falha(s) =="
exit "$falhas"
