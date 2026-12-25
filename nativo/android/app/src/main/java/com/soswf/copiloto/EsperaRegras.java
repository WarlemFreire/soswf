package com.soswf.copiloto;

import java.util.Locale;

/**
 * As contas do alerta de espera, sem Android (testadas em teste-java/).
 *
 * A IDEIA. Cada minuto livre e um minuto de rua que nao rendeu. A meta do dia
 * nao muda, entao o que falta tem de caber no tempo de rua que sobra no plano,
 * e o R$/h exigido sobe. "Quanto a espera custou" e o tempo livre vezes esse
 * R$/h: quando passa de um valor (R$ 10 por padrao), sai o aviso.
 *
 * POR QUE ASSIM. O custo se ajusta sozinho: atrasado no plano, o R$/h exigido e
 * alto e o aviso sai cedo; no ritmo, ele demora. Travas: nunca antes de 5 min
 * (sinal fechado nao e espera) e sempre ate 20 min por aviso.
 *
 * TEMPOS. Tudo em milissegundos do relogio (System.currentTimeMillis). Os
 * blocos do plano chegam como pares [inicio, fim] ja convertidos pelo app.
 */
public final class EsperaRegras {
    public static final long MIN = 60_000L;
    public static final long PISO_MS = 5 * MIN;
    public static final long TETO_MS = 20 * MIN;
    public static final long CORRIDA_LONGA_MS = 90 * MIN;
    public static final long PARADO_EM_CORRIDA_MS = 10 * MIN;

    private EsperaRegras() { }

    /** Esta numa pausa do plano (almoco, descanso)? So entre o primeiro e o ultimo bloco de rua. */
    public static boolean naPausaDoPlano(long[][] pausas, long agora) {
        if (pausas == null) return false;
        for (long[] p : pausas) if (agora >= p[0] && agora < p[1]) return true;
        return false;
    }

    /** Milissegundos de [de, ate) que NAO caem em pausa do plano. */
    public static long foraDasPausas(long[][] pausas, long de, long ate) {
        if (ate <= de) return 0;
        long total = ate - de;
        if (pausas == null) return total;
        for (long[] p : pausas) {
            long a = Math.max(de, p[0]);
            long b = Math.min(ate, p[1]);
            if (b > a) total -= b - a;
        }
        return Math.max(0, total);
    }

    /** Tempo de rua que o plano ainda tem a partir de agora. */
    public static long ruaRestante(long[][] rua, long agora) {
        if (rua == null) return 0;
        long total = 0;
        for (long[] b : rua) total += Math.max(0, b[1] - Math.max(b[0], agora));
        return total;
    }

    /** R$/h que a meta exige no resto do dia. 0 quando nao ha meta ou plano para calcular. */
    public static double exigeHora(double meta, double caixa, long ruaRestanteMs) {
        double falta = meta - caixa;
        if (meta <= 0 || falta <= 0 || ruaRestanteMs <= 0) return 0;
        return falta / (ruaRestanteMs / 3_600_000.0);
    }

    /** Quanto a espera custou, pelo R$/h exigido. */
    public static double custo(long esperaMs, double exigeHora) {
        return Math.max(0, esperaMs) / 3_600_000.0 * Math.max(0, exigeHora);
    }

    /**
     * Em quantos ms de espera sai o proximo aviso.
     *
     * @param avisados quantos avisos ja sairam nesta espera
     * @param passo    R$ de custo por aviso (10 por padrao)
     */
    public static long proximoAviso(int avisados, double exigeHora, double passo) {
        int n = Math.max(0, avisados) + 1;
        long teto = n * TETO_MS;
        long pelaConta = Long.MAX_VALUE;
        if (exigeHora > 0 && passo > 0) {
            pelaConta = (long) Math.ceil(n * passo / exigeHora * 3_600_000.0);
        }
        return Math.max(PISO_MS, Math.min(pelaConta, teto));
    }

    /** O que a corrida rendeu, estimado pelo ritmo que o plano exigia quando ela comecou. */
    public static double estimadoDaCorrida(long duracaoMs, double exigeNoInicio) {
        return Math.max(0, duracaoMs) / 3_600_000.0 * Math.max(0, exigeNoInicio);
    }

    /** Titulo e texto do aviso de espera. */
    public static String[] textoDoAviso(long esperaMs, double exigeAgora, double exigeAntes) {
        String tempo = "Livre há " + Math.max(1, esperaMs / MIN) + " min";
        if (exigeAgora <= 0) {
            return new String[] { tempo, "Sem meta no plano para calcular. A próxima corrida razoável já compensa a espera." };
        }
        String titulo = tempo + " · a espera já custou R$ " + PlanoRegras.reais(custo(esperaMs, exigeAgora));
        String texto = "A meta agora exige R$ " + reaisHora(exigeAgora) + " no resto do dia"
                + (exigeAntes > 0 && Math.round(exigeAntes) < Math.round(exigeAgora)
                        ? " (era R$ " + reaisHora(exigeAntes) + ")" : "")
                + ". Pegue corrida acima de R$ " + reaisHora(exigeAgora) + ".";
        return new String[] { titulo, texto };
    }

    public static String reaisHora(double v) {
        return String.format(Locale.ROOT, "%d/h", Math.round(v));
    }
}
