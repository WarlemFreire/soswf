package com.soswf.copiloto;

/**
 * Regras da jornada esquecida. Puras: sem Android, sem relogio implicito, para
 * poderem ser testadas fora do aparelho (ver nativo/scripts/testar-jornada.sh).
 *
 * POR QUE EXISTE. No historico real, 6 de 33 jornadas ficaram abertas por
 * esquecimento -- uma por 160 horas. Uma jornada aberta a toa dilui o R$/hora do
 * dia e de toda a analise que depende dele. O aviso de pausa longa do app web so
 * aparece com o app na tela; estas regras rodam num alarme do Android, com o app
 * fechado.
 *
 * A CONTA. Sem ganho por 1 h de tempo ativo (ou com pausa aberta por 2 h), o app
 * pergunta. Cada pergunta sem resposta conta; quando venceria a quarta, a jornada
 * e dada como esquecida. Qualquer resposta -- um ganho, retomar a pausa, tocar em
 * "Sim" -- move a referencia e zera a contagem.
 */
public final class JornadaRegras {
    public static final long INTERVALO_ATIVO_MS = 60L * 60_000L;
    public static final long INTERVALO_PAUSA_MS = 2L * 60L * 60_000L;
    public static final int MAX_SEM_RESPOSTA = 3;
    /** Sem ganho nenhum na jornada, o fim presumido e o inicio + 1 h. */
    public static final long FIM_SEM_GANHO_MS = 60L * 60_000L;

    public enum Acao { NADA, PERGUNTAR, ENCERRAR }

    public static final class Decisao {
        public final Acao acao;
        public final int pergunta;
        Decisao(Acao acao, int pergunta) { this.acao = acao; this.pergunta = pergunta; }
    }

    private JornadaRegras() { }

    /**
     * Desde quando conta o tempo sem resposta.
     * Ativo: o mais recente entre inicio, ultimo ganho, ultima retomada e "Sim".
     * Pausado: o mais recente entre o inicio da pausa e "Sim".
     */
    public static long referencia(boolean pausado, long inicio, long ultimoGanho, long ultimaRetomada,
            long pausaInicio, long confirmadoEm) {
        if (pausado) return Math.max(pausaInicio, confirmadoEm);
        return Math.max(Math.max(inicio, ultimoGanho), Math.max(ultimaRetomada, confirmadoEm));
    }

    /**
     * @param decorridoMs tempo desde a referencia. Ativo: sem pausa no meio, porque
     *                    retomar uma pausa ja move a referencia.
     * @param perguntas   perguntas ja feitas e nao respondidas desde a referencia
     */
    public static Decisao avaliar(boolean pausado, long decorridoMs, int perguntas) {
        return avaliar(pausado, decorridoMs, perguntas, 1);
    }

    /**
     * @param escala 1 na vida real. No modo de simulacao (Ajustes), 60: uma hora
     *               da regra passa em um minuto, para testar parado sem esperar.
     */
    public static Decisao avaliar(boolean pausado, long decorridoMs, int perguntas, int escala) {
        long intervalo = (pausado ? INTERVALO_PAUSA_MS : INTERVALO_ATIVO_MS) / escalaValida(escala);
        long vencidas = Math.max(0, decorridoMs) / intervalo;
        if (vencidas <= perguntas) return new Decisao(Acao.NADA, perguntas);
        if (perguntas >= MAX_SEM_RESPOSTA) return new Decisao(Acao.ENCERRAR, perguntas);
        return new Decisao(Acao.PERGUNTAR, perguntas + 1);
    }

    /**
     * Horario em que a jornada provavelmente acabou de verdade. Pausa esquecida:
     * o inicio da pausa. Ativa: o ultimo ganho; sem ganho, o inicio + 1 h.
     * Nunca antes do inicio nem depois de agora.
     */
    public static long fimPresumido(boolean pausado, long inicio, long ultimoGanho, long pausaInicio, long agora) {
        return fimPresumido(pausado, inicio, ultimoGanho, pausaInicio, agora, 1);
    }

    public static long fimPresumido(boolean pausado, long inicio, long ultimoGanho, long pausaInicio,
            long agora, int escala) {
        long fim;
        if (pausado && pausaInicio > 0) fim = pausaInicio;
        else if (ultimoGanho > inicio) fim = ultimoGanho;
        else fim = inicio + FIM_SEM_GANHO_MS / escalaValida(escala);
        return Math.max(inicio, Math.min(agora, fim));
    }

    /** So 1 (real) ou ate 60 (simulacao); qualquer outro valor vira 1. */
    public static int escalaValida(int escala) {
        return escala >= 1 && escala <= 60 ? escala : 1;
    }
}
