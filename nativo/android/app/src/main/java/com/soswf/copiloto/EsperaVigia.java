package com.soswf.copiloto;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;

/**
 * Livre / em corrida e o alerta de espera, com o app fechado.
 *
 * O motorista alterna pelo botao da notificacao da jornada (sem abrir o app).
 * Livre, um relogio conta a espera -- parado ou rodando a procura, tanto faz --
 * e para em corrida, na pausa da jornada e nas pausas do plano (almoco,
 * descanso). O aviso sai quando a espera custa R$ 10 pelo R$/h que a meta
 * exige (EsperaRegras).
 *
 * SALDO SO NO TOTAL. Ele lanca o total do dia, nao cada corrida. Para o plano
 * nao achar que ele esta atrasado depois de trabalhar, o tempo em corrida conta
 * como produtivo, no R$/h que a meta exigia quando a corrida comecou. Quando o
 * total e lancado, a estimativa da lugar ao valor real e ele volta a livre.
 *
 * ESQUECIMENTOS. Em corrida ha 90 min, ou parado 10 min pelo GPS: pergunta se a
 * corrida acabou, com [Livre] [Ainda em corrida].
 */
final class EsperaVigia {
    static final int ID_ESPERA = 7120;
    static final int ID_CORRIDA = 7121;
    private static final String ARQUIVO = "copiloto_espera";
    private static final int CODIGO_ALARME = 41;

    private EsperaVigia() { }

    // ------------------------------------------------------------ estado

    static final class Estado {
        String jornadaId = "";
        boolean emCorrida;
        long corridaDesde;
        double exigeNaCorrida;
        long livreDesde;
        long esperaMs;
        long avaliadoEm;
        int avisos;
        double exigeNoInicioDaEspera;
        double estimado;
        double saldoVisto = -1;
        long perguntouEm;
        boolean estavaEmPausa;
        long movimentoEm;
    }

    static Estado ler(Context c) {
        SharedPreferences p = prefs(c);
        Estado s = new Estado();
        s.jornadaId = p.getString("jornadaId", "");
        s.emCorrida = p.getBoolean("emCorrida", false);
        s.corridaDesde = p.getLong("corridaDesde", 0);
        s.exigeNaCorrida = d(p, "exigeNaCorrida", 0);
        s.livreDesde = p.getLong("livreDesde", 0);
        s.esperaMs = p.getLong("esperaMs", 0);
        s.avaliadoEm = p.getLong("avaliadoEm", 0);
        s.avisos = p.getInt("avisos", 0);
        s.exigeNoInicioDaEspera = d(p, "exigeNoInicioDaEspera", 0);
        s.estimado = d(p, "estimado", 0);
        s.saldoVisto = d(p, "saldoVisto", -1);
        s.perguntouEm = p.getLong("perguntouEm", 0);
        s.estavaEmPausa = p.getBoolean("estavaEmPausa", false);
        s.movimentoEm = p.getLong("movimentoEm", 0);
        return s;
    }

    static void salvar(Context c, Estado s) {
        prefs(c).edit()
                .putString("jornadaId", s.jornadaId)
                .putBoolean("emCorrida", s.emCorrida)
                .putLong("corridaDesde", s.corridaDesde)
                .putLong("exigeNaCorrida", Double.doubleToRawLongBits(s.exigeNaCorrida))
                .putLong("livreDesde", s.livreDesde)
                .putLong("esperaMs", s.esperaMs)
                .putLong("avaliadoEm", s.avaliadoEm)
                .putInt("avisos", s.avisos)
                .putLong("exigeNoInicioDaEspera", Double.doubleToRawLongBits(s.exigeNoInicioDaEspera))
                .putLong("estimado", Double.doubleToRawLongBits(s.estimado))
                .putLong("saldoVisto", Double.doubleToRawLongBits(s.saldoVisto))
                .putLong("perguntouEm", s.perguntouEm)
                .putBoolean("estavaEmPausa", s.estavaEmPausa)
                .putLong("movimentoEm", s.movimentoEm)
                .apply();
    }

    /** Plano que o app mandou: meta do dia, blocos de rua e pausas, e a config do aviso. */
    static final class Plano {
        double meta;
        long[][] rua = new long[0][];
        long[][] pausas = new long[0][];
        double passo = 10;
        boolean ligado = true;
    }

    static void salvarPlano(Context c, double meta, JSONArray rua, JSONArray pausas, double passo, boolean ligado) {
        prefs(c).edit()
                .putLong("planoMeta", Double.doubleToRawLongBits(meta))
                .putString("planoRua", rua == null ? "[]" : rua.toString())
                .putString("planoPausas", pausas == null ? "[]" : pausas.toString())
                .putLong("planoPasso", Double.doubleToRawLongBits(passo > 0 ? passo : 10))
                .putBoolean("planoLigado", ligado)
                .apply();
    }

    static Plano lerPlano(Context c) {
        SharedPreferences p = prefs(c);
        Plano pl = new Plano();
        pl.meta = d(p, "planoMeta", 0);
        pl.rua = intervalos(p.getString("planoRua", "[]"));
        pl.pausas = intervalos(p.getString("planoPausas", "[]"));
        pl.passo = d(p, "planoPasso", 10);
        pl.ligado = p.getBoolean("planoLigado", true);
        return pl;
    }

    private static long[][] intervalos(String json) {
        try {
            JSONArray a = new JSONArray(json);
            long[][] r = new long[a.length()][];
            for (int i = 0; i < a.length(); i++) {
                JSONArray par = a.getJSONArray(i);
                r[i] = new long[] { par.getLong(0), par.getLong(1) };
            }
            return r;
        } catch (org.json.JSONException ruim) {
            return new long[0][];
        }
    }

    // ------------------------------------------------------------ acoes

    /** Novo retrato do app: jornada nova ou fechada zera; saldo lancado volta a livre. */
    static void aoRetrato(Context c, JornadaEstado j, long movimentoEm) {
        Estado s = ler(c);
        long agora = System.currentTimeMillis();
        if (movimentoEm > 0) s.movimentoEm = movimentoEm;
        if (!j.aberta || !j.jornadaId.equals(s.jornadaId)) {
            s = new Estado();
            s.jornadaId = j.aberta ? j.jornadaId : "";
            s.saldoVisto = j.saldoDia;
            s.movimentoEm = movimentoEm;
            if (j.aberta) comecarEspera(s, agora);
            salvar(c, s);
            avaliar(c);
            return;
        }
        if (Math.abs(j.saldoDia - s.saldoVisto) > 0.009) {
            // Total lancado: o valor real substitui a estimativa, e a corrida acabou.
            s.saldoVisto = j.saldoDia;
            s.estimado = 0;
            // Lancou ganho: estava trabalhando. A espera recomeca agora, mesmo que
            // ele tenha esquecido de tocar em "Em corrida".
            s.emCorrida = false;
            comecarEspera(s, agora);
            cancelar(c, ID_CORRIDA);
            cancelar(c, ID_ESPERA);
        }
        salvar(c, s);
        avaliar(c);
    }

    /** Botao da notificacao: livre -> em corrida, em corrida -> livre. */
    static void alternar(Context c) {
        Estado s = ler(c);
        if (s.emCorrida) ficarLivre(c, s);
        else entrarEmCorrida(c, s);
    }

    static void corrida(Context c) {
        Estado s = ler(c);
        if (!s.emCorrida) entrarEmCorrida(c, s);
    }

    static void livre(Context c) {
        Estado s = ler(c);
        if (s.emCorrida) ficarLivre(c, s);
    }

    /** "Ainda em corrida": nao pergunta de novo nos proximos 90 min / ate andar. */
    static void aindaEmCorrida(Context c) {
        Estado s = ler(c);
        s.perguntouEm = System.currentTimeMillis();
        salvar(c, s);
        cancelar(c, ID_CORRIDA);
        avaliar(c);
    }

    private static void entrarEmCorrida(Context c, Estado s) {
        long agora = System.currentTimeMillis();
        JornadaEstado j = JornadaEstado.ler(c);
        s.emCorrida = true;
        s.corridaDesde = agora;
        s.exigeNaCorrida = exigeAgora(c, s, j, agora);
        s.perguntouEm = 0;
        s.esperaMs = 0;
        s.avisos = 0;
        salvar(c, s);
        cancelar(c, ID_ESPERA);
        JornadaVigia.mostrar(c, j);
        avaliar(c);
    }

    private static void ficarLivre(Context c, Estado s) {
        long agora = System.currentTimeMillis();
        s.estimado += EsperaRegras.estimadoDaCorrida(agora - s.corridaDesde, s.exigeNaCorrida);
        s.emCorrida = false;
        comecarEspera(s, agora);
        // O R$/h de referencia do aviso ("era R$ X") e o de agora, ja com a corrida.
        s.exigeNoInicioDaEspera = exigeAgora(c, s, JornadaEstado.ler(c), agora);
        salvar(c, s);
        cancelar(c, ID_CORRIDA);
        JornadaVigia.mostrar(c, JornadaEstado.ler(c));
        avaliar(c);
    }

    private static void comecarEspera(Estado s, long agora) {
        s.livreDesde = agora;
        s.esperaMs = 0;
        s.avaliadoEm = agora;
        s.avisos = 0;
        s.perguntouEm = 0;
    }

    private static double exigeAgora(Context c, Estado s, JornadaEstado j, long agora) {
        Plano pl = lerPlano(c);
        double caixa = j.saldoDia + s.estimado;
        if (s.emCorrida) caixa += EsperaRegras.estimadoDaCorrida(agora - s.corridaDesde, s.exigeNaCorrida);
        return EsperaRegras.exigeHora(pl.meta, caixa, EsperaRegras.ruaRestante(pl.rua, agora));
    }

    // ------------------------------------------------------------ avaliacao

    /** Acumula a espera, avisa o que venceu e agenda a proxima olhada. */
    static void avaliar(Context c) {
        JornadaEstado j = JornadaEstado.ler(c);
        Estado s = ler(c);
        Plano pl = lerPlano(c);
        long agora = System.currentTimeMillis();
        if (!j.aberta || !pl.ligado) {
            cancelarAlarme(c);
            cancelar(c, ID_ESPERA);
            cancelar(c, ID_CORRIDA);
            return;
        }

        if (!j.jornadaId.equals(s.jornadaId) || s.livreDesde <= 0) {
            // Primeira olhada desta jornada (app recem-atualizado, antes do primeiro retrato).
            Estado novo = new Estado();
            novo.jornadaId = j.jornadaId;
            novo.saldoVisto = j.saldoDia;
            novo.movimentoEm = s.movimentoEm;
            comecarEspera(novo, agora);
            s = novo;
        }

        boolean emPausa = j.pausado() || EsperaRegras.naPausaDoPlano(pl.pausas, agora);
        long proxima = -1;

        if (s.emCorrida) {
            proxima = vigiarCorrida(c, s, agora);
        } else if (emPausa) {
            // Pausa nao e espera. Ao voltar, a espera recomeca do zero.
            s.avaliadoEm = agora;
            s.estavaEmPausa = true;
            cancelar(c, ID_ESPERA);
            long fimPausa = fimDaPausaDoPlano(pl.pausas, agora);
            if (fimPausa > agora) proxima = fimPausa + 1000;
        } else {
            if (s.estavaEmPausa) {
                comecarEspera(s, agora);
                s.estavaEmPausa = false;
                s.exigeNoInicioDaEspera = exigeAgora(c, s, j, agora);
            }
            s.esperaMs += EsperaRegras.foraDasPausas(pl.pausas, Math.max(s.avaliadoEm, s.livreDesde), agora);
            s.avaliadoEm = agora;
            double exige = exigeAgora(c, s, j, agora);
            if (s.exigeNoInicioDaEspera <= 0) s.exigeNoInicioDaEspera = exige;
            long alvo = EsperaRegras.proximoAviso(s.avisos, exige, pl.passo);
            if (exige <= 0) {
                // Meta batida, plano encerrado ou sem meta: esperar nao custa nada a meta.
                alvo = s.esperaMs + 5 * EsperaRegras.MIN;
            } else if (s.esperaMs + 15_000L >= alvo) {
                String[] t = EsperaRegras.textoDoAviso(s.esperaMs, exige, s.exigeNoInicioDaEspera);
                notificarEspera(c, t[0], t[1]);
                s.avisos++;
                alvo = EsperaRegras.proximoAviso(s.avisos, exige, pl.passo);
            }
            proxima = agora + Math.max(30_000L, alvo - s.esperaMs);
        }
        salvar(c, s);
        if (proxima > 0) agendar(c, proxima);
        else cancelarAlarme(c);
    }

    /** Em corrida: pergunta se esqueceu de tocar em Livre. Devolve a proxima olhada. */
    private static long vigiarCorrida(Context c, Estado s, long agora) {
        long base = Math.max(s.corridaDesde, s.perguntouEm);
        boolean longa = agora - base >= EsperaRegras.CORRIDA_LONGA_MS;
        // Parado: so pergunta de novo se o carro andou depois da ultima pergunta.
        boolean parado = s.movimentoEm > 0 && (s.perguntouEm == 0 || s.movimentoEm > s.perguntouEm)
                && agora - Math.max(s.movimentoEm, base) >= EsperaRegras.PARADO_EM_CORRIDA_MS;
        if (longa || parado) {
            perguntarCorrida(c, longa
                    ? "Em corrida há " + PlanoRegras.duracao((agora - s.corridaDesde) / EsperaRegras.MIN)
                    : "Carro parado há " + (agora - Math.max(s.movimentoEm, base)) / EsperaRegras.MIN + " min em corrida");
            s.perguntouEm = agora;
            return agora + EsperaRegras.CORRIDA_LONGA_MS;
        }
        long porTempo = base + EsperaRegras.CORRIDA_LONGA_MS;
        long porParada = s.movimentoEm > 0 ? Math.max(s.movimentoEm, base) + EsperaRegras.PARADO_EM_CORRIDA_MS : Long.MAX_VALUE;
        // O movimento chega a cada retrato; olhar a cada 5 min basta para a parada.
        return Math.min(porTempo, Math.min(porParada, agora + 5 * EsperaRegras.MIN));
    }

    private static long fimDaPausaDoPlano(long[][] pausas, long agora) {
        for (long[] p : pausas) if (agora >= p[0] && agora < p[1]) return p[1];
        return -1;
    }

    // ------------------------------------------------------------ Android

    /** Para a notificacao da jornada: o rotulo do botao e o estado no titulo. */
    static boolean emCorrida(Context c) { return ler(c).emCorrida; }

    static long desde(Context c) {
        Estado s = ler(c);
        return s.emCorrida ? s.corridaDesde : s.livreDesde;
    }

    static boolean ligado(Context c) { return lerPlano(c).ligado; }

    private static void agendar(Context c, long quando) {
        AlarmManager alarmes = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (alarmes == null) return;
        PendingIntent pi = JornadaVigia.transmissao(c, JornadaReceiver.ESPERA_ALARME, CODIGO_ALARME);
        boolean exato = Build.VERSION.SDK_INT < 31 || alarmes.canScheduleExactAlarms();
        try {
            if (exato) alarmes.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
            else alarmes.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        } catch (SecurityException semPermissao) {
            alarmes.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        }
    }

    private static void cancelarAlarme(Context c) {
        AlarmManager alarmes = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (alarmes != null) alarmes.cancel(JornadaVigia.transmissao(c, JornadaReceiver.ESPERA_ALARME, CODIGO_ALARME));
    }

    private static void notificarEspera(Context c, String titulo, String texto) {
        JornadaVigia.criarCanais(c);
        Notification.Builder b = construtor(c)
                .setContentTitle(titulo)
                .setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentIntent(JornadaVigia.abrirApp(c, "", 60))
                .addAction(new Notification.Action.Builder(null, "🚗 Peguei corrida",
                        JornadaVigia.transmissao(c, JornadaReceiver.ESPERA_CORRIDA, 61)).build());
        notificar(c, ID_ESPERA, b.build());
    }

    private static void perguntarCorrida(Context c, String titulo) {
        JornadaVigia.criarCanais(c);
        Notification.Builder b = construtor(c)
                .setContentTitle(titulo)
                .setContentText("A corrida acabou?")
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentIntent(JornadaVigia.abrirApp(c, "", 62))
                .addAction(new Notification.Action.Builder(null, "✅ Livre",
                        JornadaVigia.transmissao(c, JornadaReceiver.ESPERA_LIVRE, 63)).build())
                .addAction(new Notification.Action.Builder(null, "Ainda em corrida",
                        JornadaVigia.transmissao(c, JornadaReceiver.ESPERA_CONTINUA, 64)).build());
        notificar(c, ID_CORRIDA, b.build());
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder construtor(Context c) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, JornadaVigia.CANAL_PERGUNTAS)
                : new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setVibrate(new long[] { 0, 350 });
        return b.setSmallIcon(R.drawable.ic_notificacao).setColor(0xFF2BD9A0);
    }

    private static void notificar(Context c, int id, Notification n) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try { nm.notify(id, n); }
        catch (RuntimeException semPermissao) { /* notificacoes bloqueadas */ }
    }

    private static void cancelar(Context c, int id) {
        JornadaVigia.cancelar(c, id);
    }

    private static double d(SharedPreferences p, String k, double padrao) {
        return p.contains(k) ? Double.longBitsToDouble(p.getLong(k, 0)) : padrao;
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE);
    }
}
