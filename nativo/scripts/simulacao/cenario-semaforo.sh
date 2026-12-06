#!/bin/bash
# Simulacao do semaforo de ofertas num Android de verdade (emulador).
#
# Um app de mentira (uber-falso, pacote com.ubercab.driver, o mesmo do Uber Driver) mostra cartoes de
# oferta com textos reais. O SemaforoService do Copiloto+ le o cartao pela
# acessibilidade, julga contra os cortes e desenha o selo por cima. Conferimos o
# veredito que o servico mandou ao app e tiramos print de cada selo.
#
# Cortes da simulacao: piso R$ 32/h, ideal R$ 40/h, otimo R$ 50/h, custo R$ 0,69/km.
set -u
APK="$1"
UBER="$2"
SAIDA="${3:-saida-simulacao}"
PACOTE=com.soswf.copiloto
AQUI=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$SAIDA"
REL="$SAIDA/relatorio.txt"
falhas=0

log() { echo "$*" | tee -a "$REL"; }
captura() { adb exec-out screencap -p > "$SAIDA/$1.png" 2>/dev/null || true; }
abrir_app() {
  adb shell am start -W -n "$PACOTE/.MainActivity" > /dev/null
  sleep 10
  local pid; pid=$(adb shell pidof "$PACOTE" | tr -d '\r')
  adb forward --remove-all > /dev/null 2>&1
  adb forward tcp:9222 "localabstract:webview_devtools_remote_$pid" > /dev/null
}
js() { node "$AQUI/webview.mjs" 9222 "$1"; }
oferta() { # nome-do-print, linhas separadas por |
  adb shell am start -n com.ubercab.driver/com.ubercab.simulador.Oferta --es linhas "'$2'" > /dev/null
  sleep 3
  captura "$1"
  sleep 1
}

log ""
log "== Simulacao do semaforo de ofertas =="
adb install -r "$APK" > /dev/null && log "Copiloto+ instalado"
adb install -r "$UBER" > /dev/null && log "Uber de mentira instalado"
adb shell pm grant "$PACOTE" android.permission.POST_NOTIFICATIONS 2>/dev/null
adb shell appops set "$PACOTE" SYSTEM_ALERT_WINDOW allow
adb shell settings put secure enabled_accessibility_services "$PACOTE/$PACOTE.SemaforoService"
adb shell settings put secure accessibility_enabled 1
abrir_app

ESTADO=$(js '(async () => {
  const S = Capacitor.Plugins.Semaforo;
  window.__ofertas = [];
  await S.addListener("oferta", (o) => window.__ofertas.push(o));
  await S.ligar({ ligado: true });
  await S.definirPisos({ pisoHora: 32, idealHora: 40, otimoHora: 50, pisoKm: 0, custoKm: 0.69, periodo: "tarde", amostra: 20 });
  return await S.estado();
})()')
log "estado do semaforo: $ESTADO"
echo "$ESTADO" | grep -q '"acessibilidadeAtiva":true' || { log "FALHOU acessibilidade nao ficou ativa"; falhas=$((falhas+1)); }
echo "$ESTADO" | grep -q '"podeSobrepor":true' || { log "FALHOU sobreposicao nao permitida"; falhas=$((falhas+1)); }

oferta s1-uber-real-29h  'UberX|R$ 7,34|R$1,63/km aprox.|★ 4,89 (736)|5 min (1.1 km)|R. Dr. Barros Júnior, Santa Catarina, Nova Iguaçu|10 minutos (3.4 km)|Rua Marlene de Oliveira, 18, Santa Eugênia, Nova Iguaçu|Selecionar'
oferta s2-otima-100h     'UberX|R$ 25,00|R$3,63/km aprox.|★ 4,95 (210)|3 min (0,8 km)|Av. Governador Amaral Peixoto, Centro|12 min (6,1 km)|Rua Bernardino de Melo, Centro|Selecionar'
oferta s3-boa-40h        'UberX|R$ 14,00|R$2,03/km aprox.|★ 4,90 (88)|6 min (1,9 km)|Rua Doutor Paulo Fróes Machado|15 min (5,0 km)|Estrada de Madureira, Comendador Soares|Selecionar'

# Sem historico medido: o selo aparece dizendo que ainda esta aprendendo.
js '(async () => { await Capacitor.Plugins.Semaforo.definirPisos({ pisoHora: 0, idealHora: 0, otimoHora: 0, pisoKm: 0, custoKm: 0.69, periodo: "tarde", amostra: 3 }); return true; })()' > /dev/null
oferta s4-sem-historico  'UberX|R$ 9,10|R$1,90/km aprox.|★ 4,80 (51)|4 min (1,2 km)|Rua Iguaçu, Centro|9 minutos (3,6 km)|Rua Athaide Pimenta de Moraes|Selecionar'

adb shell input keyevent KEYCODE_HOME
OFERTAS=$(js '(async () => window.__ofertas.map(o => ({ v: o.valor, min: o.minutos, km: Math.round(o.km * 10) / 10, rh: Math.round(o.reaisPorHora), veredito: o.veredito })))()')
log "ofertas lidas pelo servico: $OFERTAS"
esperado=('"v":7.34,"min":15,"km":4.5,"rh":29,"veredito":"recusar"' '"v":25,"min":15,"km":6.9,"rh":100,"veredito":"otima"' '"v":14,"min":21,"km":6.9,"rh":40,"veredito":"boa"' '"v":9.1,"min":13,"km":4.8,"rh":42,"veredito":"sem_base"')
nomes=("cartao real da Uber (R$ 29/h) -> RECUSAR" "oferta de R$ 100/h -> OTIMA" "oferta de R$ 40/h -> BOA" "sem historico -> LENDO")
for i in 0 1 2 3; do
  if echo "$OFERTAS" | grep -qF "${esperado[$i]}"; then log "OK   semaforo $((i+1)). ${nomes[$i]}"
  else log "FALHOU semaforo $((i+1)). ${nomes[$i]} (esperado ${esperado[$i]})"; falhas=$((falhas+1)); fi
done
log "== semaforo: $falhas falha(s) =="
exit "$falhas"
