package com.soswf.copiloto;

import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Qual atualizacao oferecer. Pura, testada sem Android (scripts/teste-java).
 *
 * Cada Release do GitHub traz um APK por sabor, com o numero do build no nome:
 * copiloto-completo-2.0.0-teste.41-b41.apk. O numero do build e o versionCode,
 * sempre crescente; o app so oferece o APK do PROPRIO sabor e mais novo que o
 * instalado. Versao de teste so com o canal de teste ligado.
 */
public final class AtualizacaoEscolha {
    private static final Pattern NOME = Pattern.compile(
            "^copiloto-([a-z]+)-.+-b(\\d+)\\.apk$", Pattern.CASE_INSENSITIVE);

    public static final class Candidata {
        public final String versao;
        public final long build;
        public final boolean teste;
        public final String sabor;
        public final String url;
        public final long tamanho;

        public Candidata(String versao, long build, boolean teste, String sabor, String url, long tamanho) {
            this.versao = versao;
            this.build = build;
            this.teste = teste;
            this.sabor = sabor;
            this.url = url;
            this.tamanho = tamanho;
        }
    }

    private AtualizacaoEscolha() { }

    /** Sabor do nome do APK, ou null se o nome nao seguir o padrao. */
    public static String saborDoArquivo(String nome) {
        Matcher m = NOME.matcher(nome == null ? "" : nome.trim());
        return m.find() ? m.group(1).toLowerCase(Locale.ROOT) : null;
    }

    /** Numero do build no nome do APK, ou -1. */
    public static long buildDoArquivo(String nome) {
        Matcher m = NOME.matcher(nome == null ? "" : nome.trim());
        if (!m.find()) return -1;
        try { return Long.parseLong(m.group(2)); } catch (NumberFormatException e) { return -1; }
    }

    public static Candidata melhor(List<Candidata> candidatas, String sabor, long instalado, boolean canalTeste) {
        Candidata melhor = null;
        for (Candidata c : candidatas) {
            if (!sabor.equalsIgnoreCase(c.sabor)) continue;
            if (c.build <= instalado) continue;
            if (c.teste && !canalTeste) continue;
            if (!c.url.startsWith("https://")) continue;
            if (melhor == null || c.build > melhor.build) melhor = c;
        }
        return melhor;
    }
}
