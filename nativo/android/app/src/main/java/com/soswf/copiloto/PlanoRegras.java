package com.soswf.copiloto;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Regras dos avisos do plano do dia. Puras: sem Android, testaveis fora do
 * aparelho (nativo/scripts/teste-java/PlanoRegrasTeste.java).
 *
 * O app (plano-dia.js) calcula o plano e manda os MARCOS: o comeco de cada
 * pausa e o fim de cada turno, com hora marcada. Aqui so se decide quais ja
 * venceram e se monta o texto do fim de turno com o caixa REAL do momento, que
 * o app nao tem como saber de antemao.
 */
public final class PlanoRegras {
    /** Marco vencido ha mais que isso nao vira aviso: aviso velho confunde. */
    public static final long TOLERANCIA_ATRASO_MS = 20 * 60_000L;
    /** Alarme que chega um pouco antes ainda conta como na hora. */
    public static final long ANTECIPACAO_MS = 30_000L;

    public static final class Marco {
        public long quando;
        public String tipo = "";
        public String titulo = "";
        public String texto = "";
        /** Fim de turno: quanto o plano esperava no caixa nesse momento. */
        public double caixaPlano;
        /** Fim de turno: minutos de volante que sobram depois dele. */
        public long minutosRestantes;
        public double meta;
        public boolean enviado;
    }

    private PlanoRegras() { }

    /** Os marcos que devem virar aviso agora. */
    public static List<Marco> devidos(List<Marco> marcos, long agora) {
        List<Marco> saida = new ArrayList<>();
        for (Marco m : marcos) {
            if (m.enviado) continue;
            if (m.quando <= agora + ANTECIPACAO_MS && m.quando >= agora - TOLERANCIA_ATRASO_MS) saida.add(m);
        }
        return saida;
    }

    /** O proximo instante que precisa de alarme, ou -1 se nao ha. */
    public static long proximo(List<Marco> marcos, long agora) {
        long melhor = -1;
        for (Marco m : marcos) {
            if (m.enviado || m.quando <= agora + ANTECIPACAO_MS) continue;
            if (melhor < 0 || m.quando < melhor) melhor = m.quando;
        }
        return melhor;
    }

    /**
     * "Caixa R$ 230 de R$ 235 (−R$ 5). Faltam R$ 270 em 8h → R$ 33,75/h."
     * Com a meta do dia batida, diz isso em vez de cobrar.
     */
    public static String textoFimTurno(Marco m, double caixa) {
        StringBuilder t = new StringBuilder();
        double dif = caixa - m.caixaPlano;
        t.append("Caixa R$ ").append(reais(caixa)).append(" de R$ ").append(reais(m.caixaPlano));
        if (Math.abs(dif) >= 1) t.append(dif > 0 ? " (+R$ " : " (−R$ ").append(reais(Math.abs(dif))).append(")");
        t.append('.');
        if (m.meta > 0 && caixa >= m.meta) {
            t.append(" Meta do dia batida.");
        } else if (m.minutosRestantes > 0 && m.meta > 0) {
            double falta = m.meta - caixa;
            double exige = falta / (m.minutosRestantes / 60.0);
            t.append(" Faltam R$ ").append(reais(falta)).append(" em ").append(duracao(m.minutosRestantes))
                    .append(" → R$ ").append(centavos(exige)).append("/h.");
        } else if (m.meta > 0) {
            t.append(" Faltaram R$ ").append(reais(m.meta - caixa)).append(" para a meta.");
        }
        if (m.texto != null && !m.texto.isEmpty()) t.append(' ').append(m.texto);
        return t.toString();
    }

    public static boolean metaBatida(double meta, double caixa) {
        return meta > 0 && caixa >= meta;
    }

    static String reais(double v) {
        return String.format(Locale.ROOT, "%d", Math.round(v));
    }

    static String centavos(double v) {
        return String.format(Locale.ROOT, "%.2f", v).replace('.', ',');
    }

    static String duracao(long minutos) {
        long h = minutos / 60;
        long m = minutos % 60;
        if (h == 0) return m + "min";
        return m == 0 ? h + "h" : h + "h" + (m < 10 ? "0" : "") + m;
    }
}
