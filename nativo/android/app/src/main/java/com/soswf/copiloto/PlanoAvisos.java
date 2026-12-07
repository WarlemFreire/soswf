package com.soswf.copiloto;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Avisos do plano do dia com o app fechado: comeco de cada pausa, fim de cada
 * turno (com o caixa real) e meta do dia batida.
 *
 * O app manda a lista de marcos (JornadaPlugin.agendarPlano). Aqui ela fica
 * guardada, um alarme e posto no proximo marco e, quando ele toca, o aviso sai
 * e o alarme vai para o marco seguinte. So avisa com jornada aberta: em dia de
 * folga ninguem quer ouvir "fim do turno 2".
 */
final class PlanoAvisos {
    static final String CANAL = "copiloto_plano";
    static final int ID_MARCO = 7110;
    static final int ID_META = 7111;
    private static final String ARQUIVO = "copiloto_plano";
    private static final int CODIGO_ALARME = 30;

    private PlanoAvisos() { }

    /** Guarda o plano que o app mandou e reagenda. Marcos ja avisados continuam avisados. */
    static void salvar(Context contexto, JSONArray marcos, double metaDia, String chave) {
        List<PlanoRegras.Marco> antigos = ler(contexto);
        JSONArray saida = new JSONArray();
        for (int i = 0; marcos != null && i < marcos.length(); i++) {
            JSONObject o = marcos.optJSONObject(i);
            if (o == null) continue;
            long quando = o.optLong("quando", 0);
            String tipo = o.optString("tipo", "");
            boolean enviado = false;
            for (PlanoRegras.Marco a : antigos) {
                if (a.quando == quando && a.tipo.equals(tipo) && a.enviado) enviado = true;
            }
            try {
                o.put("enviado", enviado);
            } catch (org.json.JSONException ignorada) { /* chave fixa, nao falha */ }
            saida.put(o);
        }
        prefs(contexto).edit()
                .putString("marcos", saida.toString())
                .putLong("metaDia", Double.doubleToRawLongBits(metaDia))
                .putString("chave", chave == null ? "" : chave)
                .apply();
        agendar(contexto);
    }

    static List<PlanoRegras.Marco> ler(Context contexto) {
        List<PlanoRegras.Marco> lista = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(contexto).getString("marcos", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                PlanoRegras.Marco m = new PlanoRegras.Marco();
                m.quando = o.optLong("quando", 0);
                m.tipo = o.optString("tipo", "");
                m.titulo = o.optString("titulo", "");
                m.texto = o.optString("texto", "");
                m.caixaPlano = o.optDouble("caixaPlano", 0);
                m.minutosRestantes = o.optLong("minutosRestantes", 0);
                m.meta = o.optDouble("meta", 0);
                m.enviado = o.optBoolean("enviado", false);
                lista.add(m);
            }
        } catch (org.json.JSONException ruim) { /* lista corrompida: comeca vazia */ }
        return lista;
    }

    private static void gravar(Context contexto, List<PlanoRegras.Marco> lista) {
        JSONArray arr = new JSONArray();
        try {
            for (PlanoRegras.Marco m : lista) {
                arr.put(new JSONObject()
                        .put("quando", m.quando).put("tipo", m.tipo).put("titulo", m.titulo).put("texto", m.texto)
                        .put("caixaPlano", m.caixaPlano).put("minutosRestantes", m.minutosRestantes)
                        .put("meta", m.meta).put("enviado", m.enviado));
            }
        } catch (org.json.JSONException ignorada) { /* valores numericos validos */ }
        prefs(contexto).edit().putString("marcos", arr.toString()).apply();
    }

    /** Alarme no proximo marco. Exato quando o Android deixa; senao, inexato. */
    static void agendar(Context contexto) {
        AlarmManager alarmes = (AlarmManager) contexto.getSystemService(Context.ALARM_SERVICE);
        if (alarmes == null) return;
        PendingIntent pi = JornadaVigia.transmissao(contexto, JornadaReceiver.PLANO_ALARME, CODIGO_ALARME);
        long quando = PlanoRegras.proximo(ler(contexto), System.currentTimeMillis());
        if (quando < 0) {
            alarmes.cancel(pi);
            return;
        }
        boolean exato = Build.VERSION.SDK_INT < 31 || alarmes.canScheduleExactAlarms();
        try {
            if (exato) alarmes.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
            else alarmes.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        } catch (SecurityException semPermissao) {
            alarmes.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, quando, pi);
        }
    }

    /** O alarme tocou: avisa o que venceu e agenda o seguinte. */
    static void disparar(Context contexto) {
        List<PlanoRegras.Marco> lista = ler(contexto);
        long agora = System.currentTimeMillis();
        JornadaEstado e = JornadaEstado.ler(contexto);
        PlanoRegras.Marco ultimo = null;
        for (PlanoRegras.Marco m : PlanoRegras.devidos(lista, agora)) {
            m.enviado = true;
            ultimo = m;
        }
        gravar(contexto, lista);
        // Varios vencidos de uma vez (celular desligado): so o mais recente importa.
        if (ultimo != null && e.aberta) {
            String texto = "fimTurno".equals(ultimo.tipo)
                    ? PlanoRegras.textoFimTurno(ultimo, e.saldoDia)
                    : ultimo.texto;
            notificar(contexto, ID_MARCO, ultimo.titulo, texto);
        }
        agendar(contexto);
    }

    /** A cada retrato novo do app: o saldo passou da meta do dia? Avisa uma vez por dia. */
    static void verificarMeta(Context contexto, JornadaEstado e) {
        SharedPreferences p = prefs(contexto);
        double meta = Double.longBitsToDouble(p.getLong("metaDia", 0));
        String chave = p.getString("chave", "");
        if (!e.aberta || chave.isEmpty() || !PlanoRegras.metaBatida(meta, e.saldoDia)) return;
        if (chave.equals(p.getString("metaAvisada", ""))) return;
        p.edit().putString("metaAvisada", chave).apply();
        notificar(contexto, ID_META, "🎯 Meta do dia batida",
                "R$ " + PlanoRegras.reais(e.saldoDia) + " de R$ " + PlanoRegras.reais(meta) + ". Pode encerrar a jornada.");
    }

    private static void notificar(Context contexto, int id, String titulo, String texto) {
        NotificationManager nm = (NotificationManager) contexto.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CANAL) == null) {
            NotificationChannel canal = new NotificationChannel(CANAL, "Plano do dia", NotificationManager.IMPORTANCE_HIGH);
            canal.setDescription("Pausas, fim de turno e meta do dia batida");
            canal.enableVibration(true);
            canal.setVibrationPattern(new long[] { 0, 250, 150, 250 });
            nm.createNotificationChannel(canal);
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(contexto, CANAL)
                : construtorAntigo(contexto);
        b.setSmallIcon(R.drawable.ic_notificacao).setColor(0xFF2BD9A0)
                .setContentTitle(titulo)
                .setContentText(texto)
                .setStyle(new Notification.BigTextStyle().bigText(texto))
                .setAutoCancel(true)
                .setContentIntent(JornadaVigia.abrirApp(contexto, "", 31));
        try { nm.notify(id, b.build()); }
        catch (RuntimeException semPermissao) { /* notificacoes bloqueadas pelo motorista */ }
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder construtorAntigo(Context contexto) {
        return new Notification.Builder(contexto)
                .setPriority(Notification.PRIORITY_HIGH)
                .setVibrate(new long[] { 0, 250, 150, 250 });
    }

    private static SharedPreferences prefs(Context contexto) {
        return contexto.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE);
    }
}
