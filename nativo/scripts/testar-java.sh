#!/bin/sh
# Roda os testes das classes Java puras do app nativo (sem Android, sem Gradle).
# Precisa so de um JDK. Sem javac, pula: o CI do APK sempre tem.
set -e
raiz=$(cd "$(dirname "$0")/.." && pwd)
if ! command -v javac >/dev/null 2>&1; then echo "javac nao encontrado; pulando testes Java"; exit 0; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
javac -nowarn -d "$tmp" \
  "$raiz/android/app/src/main/java/com/soswf/copiloto/JornadaRegras.java" \
  "$raiz/android/app/src/main/java/com/soswf/copiloto/AtualizacaoEscolha.java" \
  "$raiz/android/app/src/main/java/com/soswf/copiloto/PlanoRegras.java" \
  "$raiz/android/app/src/main/java/com/soswf/copiloto/EsperaRegras.java" \
  "$raiz/android/app/src/completo/java/com/soswf/copiloto/Oferta.java" \
  "$raiz"/scripts/teste-java/stub/com/soswf/copiloto/*.java \
  "$raiz"/scripts/teste-java/*.java
for teste in "$raiz"/scripts/teste-java/*.java; do
  java -cp "$tmp" "$(basename "$teste" .java)"
done
