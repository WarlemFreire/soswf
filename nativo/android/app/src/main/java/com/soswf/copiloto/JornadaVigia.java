package com.soswf.copiloto;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Notificacao da jornada e vigia da jornada esquecida.
 *
 * NOTIFICACAO SEMPRE VISIVEL. Enquanto a jornada esta aberta, ela fica na barra
 * com o tempo ativo correndo (cronometro do proprio Android, conta sozinho) e o
 * saldo do dia. Se o motorista arrastar para fora, ela volta -- jornada aberta e
 * notificacao visivel sao a mesma coisa.
 *
 * VIGIA. Um alarme a cada ~5 min aplica JornadaRegras sobre o ultimo retrato que
 * o app mandou. Funciona com o app fechado. O alarme e inexato de proposito:
 * alarme exato exige permissao especial, e cinco minutos de folga nao mudam nada
 * numa contagem de horas.
 */
final class JornadaVigia {
    static final String CANAL_JORNADA = "copiloto_jornada";
    static final String CANAL_PERGUNTAS = "copiloto_jornada_perguntas";
    static final int ID_JORNADA = 7101;
    static final int ID_PERGUNTA = 7102;
    static final int ID_AVISO = 7103;
    static final long INTERVALO_ALARME_MS = 5 * 60_000L;

    /** Extra da Intent que abre o app vindo de uma notificacao. */
    static final String EXTRA_ACAO = "com.soswf.copiloto.ACAO";

    private JornadaVigia() { }

    /** Chamado a cada retrato novo do app e a cada alarme. */
    static void verificar(Context contexto) {
        JornadaEstado e = JornadaEstado.ler(contexto);
        if (!e.aberta) {
            parar(contexto);
            return;
        }
        long agora = System.currentTimeMillis();
        boolean pausado = e.pausado();
        long referencia = JornadaRegras.referencia(pausado, e.inicio, e.ultimoGanho,
                e.ultimaRetomada, e.pausaInicio, e.confirmadoEm);
        if (referencia != e.referenciaContagem || pausado != e.pausadoNaContagem) {
            // Ganho novo, pausa, retomada ou "Sim": a contagem recomeca.
            e.referenciaContagem = referencia;
            e.pausadoNaContagem = pausado;
            e.perguntas = 0;
            cancelar(contexto, ID_PERGUNTA);
        }
        JornadaRegras.Decisao d = JornadaRegras.avaliar(pausado, agora - referencia, e.perguntas, e.escala);
        if (d.acao == JornadaRegras.Acao.ENCERRAR) {
            e.encerrarEm = JornadaRegras.fimPresumido(pausado, e.inicio, e.ultimoGanho, e.pausaInicio, agora, e.escala);
            e.encerrarJornadaId = e.jornadaId;
            e.aberta = false;
            e.salvar(contexto);
            parar(contexto);
            avisarEncerrada(contexto, e.encerrarEm);
            return;
        }
        if (d.acao == JornadaRegras.Acao.PERGUNTAR) {
            e.perguntas = d.pergunta;
            perguntar(contexto, pausado, (agora - referencia) * e.escala, e.escala > 1);
        }
        e.salvar(contexto);
        mostrar(contexto, e);
        agendar(contexto, e.escala > 1);
    }

    static void parar(Context contexto) {
        BolhaServico.parar(contexto);
        cancelar(contexto, ID_JORNADA);
        cancelar(contexto, ID_PERGUNTA);
        AlarmManager alarmes = (AlarmManager) contexto.getSystemService(Context.ALARM_SERVICE);
        if (alarmes != null) alarmes.cancel(transmissao(contexto, JornadaReceiver.ALARME, 1));
    }

    static void agendar(Context contexto, boolean simulacao) {
        AlarmManager alarmes = (AlarmManager) contexto.getSystemService(Context.ALARM_SERVICE);
        if (alarmes == null) return;
        PendingIntent pi = transmissao(contexto, JornadaReceiver.ALARME, 1);
        // Na simulacao a cada minuto (com a tela ligada o Android respeita; em
        // modo soneca ele espaca, o que nao importa para um teste parado).
        long quando = SystemClock.elapsedRealtime() + (simulacao ? 60_000L : INTERVALO_ALARME_MS);
        // Inexato e permitido em modo soneca: sem permissao de alarme exato.
        alarmes.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, quando, pi);
    }

    /** Notificacao permanente: tempo ativo correndo, saldo do dia, Pausar/Retomar e Encerrar. */
    static void mostrar(Context contexto, JornadaEstado e) {
        notificar(contexto, ID_JORNADA, notificacao(contexto, e));
        // O botao flutuante vive junto com a notificacao da jornada.
        BolhaServico.garantir(contexto);
    }

    /** A notificacao da jornada; tambem e a do servico do botao flutuante. */
    static Notification notificacao(Context contexto, JornadaEstado e) {
        criarCanais(contexto);
        long agora = System.currentTimeMillis();
        long ativo = e.ativoAgora(agora);
        boolean pausado = e.pausado();
        String saldo = "R$ " + reais(e.saldoDia) + " hoje";
        // Livre / em corrida: o estado vai no titulo e o botao alterna sem abrir o app.
        boolean comEspera = !pausado && EsperaVigia.ligado(contexto);
        boolean emCorrida = comEspera && EsperaVigia.emCorrida(contexto);
        String estado = "Em jornada";
        if (comEspera) {
            long desde = EsperaVigia.desde(contexto);
            String hora = desde > 0 ? " desde " + new SimpleDateFormat("HH:mm", new Locale("pt", "BR")).format(new Date(desde)) : "";
            estado = (emCorrida ? "🚗 Em corrida" : "✅ Livre") + hora;
        }
        Notification.Builder b = construtor(contexto, CANAL_JORNADA)
                .setContentTitle((pausado ? "Jornada pausada" + (e.pausaMotivo.isEmpty() ? "" : " · " + e.pausaMotivo)
                        : estado) + (e.escala > 1 ? " · simulação 1 min = 1 h" : ""))
                .setContentText(pausado ? "Ativo " + duracao(ativo) + " · " + saldo : saldo)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(abrirApp(contexto, "", 20))
                .setDeleteIntent(transmissao(contexto, JornadaReceiver.MOSTRAR_DE_NOVO, 21));
        if (comEspera) {
            b.addAction(new Notification.Action.Builder(null, emCorrida ? "✅ Livre" : "🚗 Em corrida",
                    transmissao(contexto, JornadaReceiver.ESPERA_ALTERNAR, 24)).build());
        }
        b.addAction(acao(contexto, pausado ? "Retomar" : "Pausar", pausado ? "retomar" : "pausar", 22))
                .addAction(acao(contexto, "Encerrar", "encerrar", 23));
        if (!pausado) {
            // O cronometro do Android conta sozinho a partir de `when`.
            b.setUsesChronometer(true).setWhen(agora - ativo).setShowWhen(true);
        } else {
            b.setShowWhen(false);
        }
        return b.build();
    }

    private static void perguntar(Context contexto, boolean pausado, long decorrido, boolean simulacao) {
        criarCanais(contexto);
        long horas = Math.max(1, decorrido / 3_600_000L);
        String marca = simulacao ? " (simulação)" : "";
        Notification.Builder b = construtor(contexto, CANAL_PERGUNTAS)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setContentIntent(abrirApp(contexto, "", 30));
        if (pausado) {
            b.setContentTitle("Ainda em pausa?" + marca)
                    .setContentText("Pausa aberta há " + horas + " h. Sem resposta, a jornada será encerrada.")
                    .addAction(acao(contexto, "Retomar", "retomar", 31))
                    .addAction(acao(contexto, "Encerrar", "encerrar", 32));
        } else {
            b.setContentTitle("Ainda trabalhando?" + marca)
                    .setContentText(horas + " h sem registrar ganho. Sem resposta, a jornada será encerrada.")
                    .addAction(new Notification.Action.Builder(null, "Sim",
                            transmissao(contexto, JornadaReceiver.SIM, 33)).build())
                    .addAction(acao(contexto, "Registrar ganho", "registrar", 34))
                    .addAction(acao(contexto, "Encerrar", "encerrar", 35));
        }
        if (Build.VERSION.SDK_INT < 26) {
            // Sem canal antes do Android 8: vibracao curta e sem som direto na notificacao.
            b.setVibrate(new long[]{0, 350}).setPriority(Notification.PRIORITY_HIGH);
        }
        notificar(contexto, ID_PERGUNTA, b.build());
    }

    private static void avisarEncerrada(Context contexto, long fim) {
        criarCanais(contexto);
        String hora = new SimpleDateFormat("HH:mm", new Locale("pt", "BR")).format(new Date(fim));
        Notification n = construtor(contexto, CANAL_PERGUNTAS)
                .setContentTitle("Jornada encerrada por inatividade")
                .setContentText("Três perguntas sem resposta. Fim às " + hora + "; abra o Copiloto para confirmar ou reabrir.")
                .setAutoCancel(true)
                .setContentIntent(abrirApp(contexto, "", 40))
                .build();
        notificar(contexto, ID_AVISO, n);
    }

    /** Depois de reiniciar o celular ou atualizar o app: o GPS so volta com o app aberto. */
    static void avisarReinicio(Context contexto, boolean atualizado) {
        JornadaEstado e = JornadaEstado.ler(contexto);
        if (!e.aberta) return;
        criarCanais(contexto);
        String desde = new SimpleDateFormat("HH:mm", new Locale("pt", "BR")).format(new Date(e.inicio));
        Notification n = construtor(contexto, CANAL_PERGUNTAS)
                .setContentTitle((atualizado ? "Copiloto atualizado · " : "") + "Jornada aberta desde " + desde)
                .setContentText("O GPS parou. Abra o Copiloto para continuar, ou encerre.")
                .setAutoCancel(true)
                .setContentIntent(abrirApp(contexto, "", 50))
                .addAction(acao(contexto, "Continuar", "continuar", 51))
                .addAction(acao(contexto, "Encerrar", "encerrar", 52))
                .build();
        notificar(contexto, ID_AVISO, n);
        mostrar(contexto, e);
        agendar(contexto, e.escala > 1);
    }

    static void criarCanais(Context contexto) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = contexto.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel jornada = new NotificationChannel(CANAL_JORNADA, "Jornada aberta",
                NotificationManager.IMPORTANCE_LOW);
        jornada.setDescription("Mostra a jornada aberta, com o tempo ativo e o saldo do dia.");
        jornada.setShowBadge(false);
        nm.createNotificationChannel(jornada);
        // Perguntas: aparecem no topo e vibram uma vez, sem som -- pode ter passageiro no carro.
        NotificationChannel perguntas = new NotificationChannel(CANAL_PERGUNTAS, "Perguntas da jornada",
                NotificationManager.IMPORTANCE_HIGH);
        perguntas.setDescription("Pergunta se você ainda está trabalhando quando a jornada fica muito tempo sem ganho.");
        perguntas.setSound(null, null);
        perguntas.enableVibration(true);
        perguntas.setVibrationPattern(new long[]{0, 350});
        nm.createNotificationChannel(perguntas);
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder construtor(Context contexto, String canal) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(contexto, canal)
                : new Notification.Builder(contexto);
        return b.setSmallIcon(R.drawable.ic_notificacao).setColor(0xFF2BD9A0);
    }

    private static Notification.Action acao(Context contexto, String rotulo, String acao, int codigo) {
        return new Notification.Action.Builder(null, rotulo, abrirApp(contexto, acao, codigo)).build();
    }

    /** Abre o app; a acao fica guardada para o app aplicar (ver JornadaPlugin). */
    static PendingIntent abrirApp(Context contexto, String acao, int codigo) {
        Intent abrir = new Intent(contexto, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (!acao.isEmpty()) abrir.putExtra(EXTRA_ACAO, acao);
        return PendingIntent.getActivity(contexto, codigo, abrir,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static PendingIntent transmissao(Context contexto, String acao, int codigo) {
        Intent intent = new Intent(contexto, JornadaReceiver.class).setAction(acao);
        return PendingIntent.getBroadcast(contexto, codigo, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void notificar(Context contexto, int id, Notification n) {
        NotificationManager nm = (NotificationManager) contexto.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try { nm.notify(id, n); }
        catch (RuntimeException semPermissao) { /* notificacoes bloqueadas pelo motorista */ }
    }

    static void cancelar(Context contexto, int id) {
        NotificationManager nm = (NotificationManager) contexto.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(id);
    }

    static String reais(double valor) {
        return String.format(new Locale("pt", "BR"), "%,.2f", valor);
    }

    static String duracao(long ms) {
        long minutos = Math.max(0, ms) / 60_000L;
        return String.format(Locale.ROOT, "%d:%02d", minutos / 60, minutos % 60);
    }
}
