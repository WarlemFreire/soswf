package com.soswf.copiloto;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * O que o lado nativo sabe da jornada. Quem decide e o app web (IndexedDB e a
 * fonte da verdade); ele manda um retrato a cada mudanca, e o alarme trabalha
 * em cima do ultimo retrato quando o app esta fechado.
 *
 * Tambem guarda o que o nativo precisa devolver ao app quando ele abrir: a
 * acao tocada numa notificacao e o encerramento por inatividade. O nativo nunca
 * mexe no banco do WebView; so registra o pedido.
 */
final class JornadaEstado {
    private static final String ARQUIVO = "copiloto_jornada";

    boolean aberta;
    String jornadaId = "";
    long inicio;
    long ultimoGanho;
    long ultimaRetomada;
    long pausaInicio;
    String pausaMotivo = "";
    /** Tempo ativo medido pelo app no instante `momento`. */
    long ativoMs;
    long momento;
    double saldoDia;
    /** 1 na vida real; 60 no modo de simulacao (1 min = 1 h). */
    int escala = 1;

    // Contagem das perguntas sem resposta.
    long referenciaContagem;
    boolean pausadoNaContagem;
    int perguntas;
    long confirmadoEm;

    // Pendencias para o app aplicar quando abrir.
    String acao = "";
    long acaoEm;
    long encerrarEm;
    String encerrarJornadaId = "";

    boolean pausado() { return pausaInicio > 0; }

    /** Tempo ativo agora, contando o que passou desde o ultimo retrato. */
    long ativoAgora(long agora) {
        return ativoMs + (pausado() ? 0 : Math.max(0, agora - momento));
    }

    static JornadaEstado ler(Context contexto) {
        SharedPreferences p = contexto.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE);
        JornadaEstado e = new JornadaEstado();
        e.aberta = p.getBoolean("aberta", false);
        e.jornadaId = p.getString("jornadaId", "");
        e.inicio = p.getLong("inicio", 0);
        e.ultimoGanho = p.getLong("ultimoGanho", 0);
        e.ultimaRetomada = p.getLong("ultimaRetomada", 0);
        e.pausaInicio = p.getLong("pausaInicio", 0);
        e.pausaMotivo = p.getString("pausaMotivo", "");
        e.ativoMs = p.getLong("ativoMs", 0);
        e.momento = p.getLong("momento", 0);
        e.saldoDia = Double.longBitsToDouble(p.getLong("saldoDia", 0));
        e.escala = JornadaRegras.escalaValida(p.getInt("escala", 1));
        e.referenciaContagem = p.getLong("referenciaContagem", 0);
        e.pausadoNaContagem = p.getBoolean("pausadoNaContagem", false);
        e.perguntas = p.getInt("perguntas", 0);
        e.confirmadoEm = p.getLong("confirmadoEm", 0);
        e.acao = p.getString("acao", "");
        e.acaoEm = p.getLong("acaoEm", 0);
        e.encerrarEm = p.getLong("encerrarEm", 0);
        e.encerrarJornadaId = p.getString("encerrarJornadaId", "");
        return e;
    }

    void salvar(Context contexto) {
        contexto.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE).edit()
                .putBoolean("aberta", aberta)
                .putString("jornadaId", jornadaId)
                .putLong("inicio", inicio)
                .putLong("ultimoGanho", ultimoGanho)
                .putLong("ultimaRetomada", ultimaRetomada)
                .putLong("pausaInicio", pausaInicio)
                .putString("pausaMotivo", pausaMotivo)
                .putLong("ativoMs", ativoMs)
                .putLong("momento", momento)
                .putLong("saldoDia", Double.doubleToRawLongBits(saldoDia))
                .putInt("escala", escala)
                .putLong("referenciaContagem", referenciaContagem)
                .putBoolean("pausadoNaContagem", pausadoNaContagem)
                .putInt("perguntas", perguntas)
                .putLong("confirmadoEm", confirmadoEm)
                .putString("acao", acao)
                .putLong("acaoEm", acaoEm)
                .putLong("encerrarEm", encerrarEm)
                .putString("encerrarJornadaId", encerrarJornadaId)
                .apply();
    }
}
