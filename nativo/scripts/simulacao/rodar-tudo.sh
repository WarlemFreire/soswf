#!/bin/bash
# Roda as duas simulacoes no mesmo emulador e falha se qualquer uma falhar.
AQUI=$(cd "$(dirname "$0")" && pwd)
APKS=nativo/android/app/build/outputs/apk
bash "$AQUI/cenario.sh" "$APKS/limpo/debug/app-limpo-debug.apk" saida-simulacao; r1=$?
bash "$AQUI/cenario-semaforo.sh" "$APKS/completo/debug/app-completo-debug.apk" \
  nativo/scripts/simulacao/uber-falso/app/build/outputs/apk/debug/app-debug.apk saida-simulacao; r2=$?
echo "jornada: $r1 falha(s) · semaforo: $r2 falha(s)"
[ "$r1" -eq 0 ] && [ "$r2" -eq 0 ]
