package com.soswf.copiloto;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Botao flutuante da jornada, por cima de qualquer app.
 *
 * TOQUE abre o Copiloto. TOCAR E SEGURAR abre a "flor": duas petalas em volta
 * do botao -- alternar Em corrida / Livre e Registrar. Da para soltar o dedo em
 * cima da petala ou soltar e tocar nela depois. ARRASTAR move o botao (ele gruda
 * na borda); arrastar ate o X embaixo esconde ate a proxima jornada.
 *
 * O botao mostra o estado: verde com os minutos livre, laranja quando a espera
 * ja passou do valor do alerta, azul com o carro em corrida, cinza na pausa.
 *
 * E um servico em primeiro plano para o Android nao matar o botao com o app
 * fechado. A notificacao dele e a propria notificacao da jornada (7101), entao
 * nao aparece nada a mais na barra. Precisa da permissao "Sobrepor a outros
 * apps", que o motorista concede uma vez.
 */
public class BolhaServico extends Service {
    private static final String ARQUIVO = "copiloto_bolha";
    private static final long PRESSAO_LONGA_MS = 420;
    private static final int VERDE = 0xFF2BD9A0;
    private static final int LARANJA = 0xFFFF8A3D;
    private static final int AZUL = 0xFF3D8BFF;
    private static final int CINZA = 0xFF6B7280;
    private static final int VERMELHO = 0xFFE5484D;

    private static volatile BolhaServico vivo;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Runnable relogio = new Runnable() {
        @Override public void run() {
            pintar();
            h.postDelayed(this, 10_000L);
        }
    };

    private WindowManager wm;
    private TextView bolha;
    private WindowManager.LayoutParams pb;
    private FrameLayout flor;
    private TextView alvoX;
    private final TextView[] petalas = new TextView[2];
    private final int[][] caixas = new int[2][];
    private boolean xAceso;

    // ------------------------------------------------------------ fora do servico

    static boolean permitido(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    static boolean ligada(Context c) {
        return prefs(c).getBoolean("ligada", true);
    }

    /** Ajustes: liga/desliga. `reexibir` traz de volta o botao escondido no X. */
    static void configurar(Context c, boolean ligada, boolean reexibir) {
        SharedPreferences.Editor ed = prefs(c).edit().putBoolean("ligada", ligada);
        if (reexibir) ed.remove("escondidaEm");
        ed.apply();
        garantir(c);
    }

    /** Liga o botao se a jornada esta aberta e tudo permite; desliga se nao. Se ja roda, repinta. */
    static void garantir(Context c) {
        if (!deveMostrar(c)) {
            parar(c);
            return;
        }
        BolhaServico v = vivo;
        if (v != null) {
            // Quem chama pode estar fora da linha principal (o plugin do Capacitor
            // roda em outra thread); mexer na tela dali derruba o app.
            v.h.post(v::pintar);
            return;
        }
        Intent i = new Intent(c, BolhaServico.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (RuntimeException negadoEmSegundoPlano) {
            // Android 12+ pode recusar com o app fechado; volta quando o app abrir.
        }
    }

    static void parar(Context c) {
        if (vivo == null) return;
        try { c.stopService(new Intent(c, BolhaServico.class)); }
        catch (RuntimeException ignorado) { /* ja parado */ }
    }

    private static boolean deveMostrar(Context c) {
        JornadaEstado e = JornadaEstado.ler(c);
        return e.aberta && ligada(c) && permitido(c)
                && !e.jornadaId.equals(prefs(c).getString("escondidaEm", ""));
    }

    // ------------------------------------------------------------ ciclo de vida

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // startForeground vem primeiro, sempre: o Android derruba o app se um
        // servico iniciado como primeiro plano nao chamar a tempo.
        Notification n = JornadaVigia.notificacao(this, JornadaEstado.ler(this));
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(JornadaVigia.ID_JORNADA, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(JornadaVigia.ID_JORNADA, n);
            }
        } catch (RuntimeException negado) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!deveMostrar(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        vivo = this;
        if (bolha == null) {
            try { criarBolha(); }
            catch (RuntimeException semPermissao) { stopSelf(); return START_NOT_STICKY; }
        }
        h.removeCallbacks(relogio);
        h.post(relogio);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        h.removeCallbacksAndMessages(null);
        fecharFlor();
        esconderX();
        remover(bolha);
        bolha = null;
        if (vivo == this) vivo = null;
        JornadaEstado e = JornadaEstado.ler(this);
        if (Build.VERSION.SDK_INT >= 24) {
            // Jornada aberta: a notificacao fica (so o botao sumiu). Fechada: sai junto.
            stopForeground(e.aberta ? STOP_FOREGROUND_DETACH : STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(!e.aberta);
        }
        if (e.aberta) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                try { nm.notify(JornadaVigia.ID_JORNADA, JornadaVigia.notificacao(this, e)); }
                catch (RuntimeException semPermissao) { /* notificacoes bloqueadas */ }
            }
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    // ------------------------------------------------------------ botao

    private void criarBolha() {
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        bolha = new TextView(this);
        bolha.setGravity(Gravity.CENTER);
        bolha.setTypeface(Typeface.DEFAULT_BOLD);
        bolha.setTextColor(0xFF0B0F14);
        if (Build.VERSION.SDK_INT >= 21) bolha.setElevation(dp(6));
        int lado = dp(60);
        pb = parametros(lado, lado, Gravity.TOP | Gravity.START, false);
        int[] tela = tela();
        SharedPreferences p = prefs(this);
        pb.x = Math.max(0, Math.min(tela[0] - lado, p.getInt("x", tela[0] - lado)));
        pb.y = Math.max(dp(24), Math.min(tela[1] - lado - dp(24), p.getInt("y", (int) (tela[1] * 0.35))));
        bolha.setOnTouchListener(new Toque());
        wm.addView(bolha, pb);
        pintar();
    }

    /** Cor e texto pelo estado da jornada e da espera. */
    void pintar() {
        if (bolha == null) return;
        if (Looper.myLooper() != Looper.getMainLooper()) {
            h.post(this::pintar);
            return;
        }
        JornadaEstado j = JornadaEstado.ler(this);
        EsperaVigia.Estado s = EsperaVigia.ler(this);
        long agora = System.currentTimeMillis();
        int cor;
        String texto;
        float tamanho = 22;
        if (j.pausado()) {
            cor = CINZA;
            texto = "⏸";
        } else if (s.emCorrida) {
            cor = AZUL;
            texto = "🚗";
        } else if (EsperaRegras.naPausaDoPlano(EsperaVigia.lerPlano(this).pausas, agora)) {
            cor = CINZA;
            texto = "☕";
        } else {
            long ms = s.esperaMs + Math.max(0, agora - Math.max(s.avaliadoEm, s.livreDesde));
            long min = ms / 60_000L;
            cor = s.avisos > 0 ? LARANJA : VERDE;
            texto = min >= 100 ? "99+" : min + "'";
            tamanho = 18;
        }
        bolha.setText(texto);
        bolha.setTextSize(TypedValue.COMPLEX_UNIT_SP, tamanho);
        bolha.setBackground(circulo(cor));
    }

    /** Toque, segurar (flor) e arrastar (X). */
    private final class Toque implements View.OnTouchListener {
        float x0, y0;
        int px0, py0;
        boolean arrastando, segurou;
        final int folga = ViewConfiguration.get(BolhaServico.this).getScaledTouchSlop() * 2;
        final Runnable longo = () -> {
            segurou = true;
            bolha.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            abrirFlor();
        };

        @Override
        public boolean onTouch(View v, MotionEvent ev) {
            switch (ev.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    x0 = ev.getRawX();
                    y0 = ev.getRawY();
                    px0 = pb.x;
                    py0 = pb.y;
                    arrastando = false;
                    segurou = false;
                    fecharFlor();
                    h.postDelayed(longo, PRESSAO_LONGA_MS);
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dx = ev.getRawX() - x0, dy = ev.getRawY() - y0;
                    if (!segurou && !arrastando && Math.hypot(dx, dy) > folga) {
                        arrastando = true;
                        h.removeCallbacks(longo);
                        mostrarX();
                    }
                    if (arrastando) {
                        pb.x = px0 + (int) dx;
                        pb.y = py0 + (int) dy;
                        atualizar(bolha, pb);
                        acenderX(pertoDoX());
                    } else if (segurou) {
                        realcar(petalaEm(ev.getRawX(), ev.getRawY()));
                    }
                    return true;
                }
                case MotionEvent.ACTION_UP:
                    h.removeCallbacks(longo);
                    if (arrastando) {
                        boolean noX = pertoDoX();
                        esconderX();
                        if (noX) esconderNestaJornada();
                        else grudarNaBorda();
                    } else if (segurou) {
                        int i = petalaEm(ev.getRawX(), ev.getRawY());
                        if (i >= 0) escolher(i);
                        // Soltou fora: a flor fica aberta para tocar na petala.
                    } else {
                        abrirApp("");
                    }
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    h.removeCallbacks(longo);
                    esconderX();
                    return true;
                default:
                    return false;
            }
        }
    }

    // ------------------------------------------------------------ flor

    private void abrirFlor() {
        fecharFlor();
        JornadaEstado j = JornadaEstado.ler(this);
        boolean emCorrida = EsperaVigia.emCorrida(this);
        int[] tela = tela();
        flor = new FrameLayout(this);
        flor.setBackgroundColor(0x66000000);
        flor.setOnClickListener(v -> fecharFlor());

        int lado = dp(60);
        int cx = pb.x + lado / 2, cy = pb.y + lado / 2;
        int direcao = cx > tela[0] / 2 ? -1 : 1;
        int raio = dp(110), tam = dp(88), margem = dp(8);

        String[] textos = {
                j.pausado() ? "▶\nRetomar" : (emCorrida ? "✅\nLivre" : "🚗\nEm corrida"),
                "📝\nRegistrar",
        };
        int[] cores = { j.pausado() ? CINZA : (emCorrida ? VERDE : AZUL), 0xFFF5F5F5 };
        double[] angulos = { Math.toRadians(-40), Math.toRadians(40) };
        for (int i = 0; i < 2; i++) {
            int px = cx + (int) (direcao * raio * Math.cos(angulos[i])) - tam / 2;
            int py = cy + (int) (raio * Math.sin(angulos[i])) - tam / 2;
            px = Math.max(margem, Math.min(tela[0] - tam - margem, px));
            py = Math.max(margem, Math.min(tela[1] - tam - margem, py));
            caixas[i] = new int[] { px, py, tam };
            TextView t = new TextView(this);
            t.setText(textos[i]);
            t.setGravity(Gravity.CENTER);
            t.setTypeface(Typeface.DEFAULT_BOLD);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            t.setTextColor(0xFF0B0F14);
            t.setBackground(circulo(cores[i]));
            if (Build.VERSION.SDK_INT >= 21) t.setElevation(dp(8));
            final int qual = i;
            t.setOnClickListener(v -> escolher(qual));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(tam, tam);
            lp.leftMargin = px;
            lp.topMargin = py;
            flor.addView(t, lp);
            petalas[i] = t;
        }
        // O botao fica por baixo da flor: um circulo no lugar dele fecha a flor.
        TextView fechar = new TextView(this);
        fechar.setText("✕");
        fechar.setGravity(Gravity.CENTER);
        fechar.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        fechar.setTextColor(0xFFFFFFFF);
        fechar.setBackground(circulo(0xCC1F2430));
        fechar.setOnClickListener(v -> fecharFlor());
        FrameLayout.LayoutParams lf = new FrameLayout.LayoutParams(lado, lado);
        lf.leftMargin = pb.x;
        lf.topMargin = pb.y;
        flor.addView(fechar, lf);

        try {
            wm.addView(flor, parametros(WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT, Gravity.TOP | Gravity.START, true));
        } catch (RuntimeException falhou) {
            flor = null;
        }
    }

    private void fecharFlor() {
        remover(flor);
        flor = null;
        petalas[0] = petalas[1] = null;
        caixas[0] = caixas[1] = null;
    }

    private int petalaEm(float x, float y) {
        for (int i = 0; i < 2; i++) {
            int[] c = caixas[i];
            if (c == null) continue;
            int pad = dp(12);
            if (x >= c[0] - pad && x <= c[0] + c[2] + pad && y >= c[1] - pad && y <= c[1] + c[2] + pad) return i;
        }
        return -1;
    }

    private void realcar(int qual) {
        for (int i = 0; i < 2; i++) {
            if (petalas[i] == null) continue;
            float escala = i == qual ? 1.15f : 1f;
            petalas[i].setScaleX(escala);
            petalas[i].setScaleY(escala);
        }
    }

    private void escolher(int qual) {
        fecharFlor();
        if (bolha != null) bolha.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
        if (qual == 0) {
            if (JornadaEstado.ler(this).pausado()) abrirApp("retomar");
            else EsperaVigia.alternar(this);
        } else {
            abrirApp("registrar");
        }
        pintar();
    }

    // ------------------------------------------------------------ arrastar e X

    private void mostrarX() {
        if (alvoX != null) return;
        alvoX = new TextView(this);
        alvoX.setText("✕");
        alvoX.setGravity(Gravity.CENTER);
        alvoX.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        alvoX.setTextColor(0xFFFFFFFF);
        alvoX.setBackground(circulo(0xCC1F2430));
        xAceso = false;
        WindowManager.LayoutParams px = parametros(dp(64), dp(64), Gravity.TOP | Gravity.START, false);
        int[] tela = tela();
        px.x = tela[0] / 2 - dp(32);
        px.y = tela[1] - dp(64) - dp(72);
        px.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        try { wm.addView(alvoX, px); }
        catch (RuntimeException falhou) { alvoX = null; }
    }

    private void acenderX(boolean perto) {
        if (alvoX == null || perto == xAceso) return;
        xAceso = perto;
        alvoX.setBackground(circulo(perto ? VERMELHO : 0xCC1F2430));
        alvoX.setScaleX(perto ? 1.2f : 1f);
        alvoX.setScaleY(perto ? 1.2f : 1f);
        if (perto) alvoX.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
    }

    private void esconderX() {
        remover(alvoX);
        alvoX = null;
    }

    private boolean pertoDoX() {
        int[] tela = tela();
        int lado = dp(60);
        float cx = pb.x + lado / 2f, cy = pb.y + lado / 2f;
        float xx = tela[0] / 2f, xy = tela[1] - dp(72) - dp(32);
        return Math.hypot(cx - xx, cy - xy) < dp(80);
    }

    private void grudarNaBorda() {
        int[] tela = tela();
        int lado = dp(60);
        pb.x = pb.x + lado / 2 < tela[0] / 2 ? 0 : tela[0] - lado;
        pb.y = Math.max(dp(24), Math.min(tela[1] - lado - dp(24), pb.y));
        atualizar(bolha, pb);
        prefs(this).edit().putInt("x", pb.x).putInt("y", pb.y).apply();
    }

    private void esconderNestaJornada() {
        prefs(this).edit().putString("escondidaEm", JornadaEstado.ler(this).jornadaId).apply();
        Toast.makeText(this, "Botão escondido até a próxima jornada. Para trazer de volta: Ajustes › No carro.",
                Toast.LENGTH_LONG).show();
        stopSelf();
    }

    // ------------------------------------------------------------ utilidades

    private void abrirApp(String acao) {
        Intent abrir = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!acao.isEmpty()) abrir.putExtra(JornadaVigia.EXTRA_ACAO, acao);
        try { startActivity(abrir); }
        catch (RuntimeException negado) { /* sem permissao de abrir por cima */ }
    }

    @SuppressWarnings("deprecation")
    private WindowManager.LayoutParams parametros(int largura, int altura, int gravidade, boolean tocavelInteira) {
        int tipo = Build.VERSION.SDK_INT >= 26
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if (!tocavelInteira) flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL;
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(largura, altura, tipo, flags, PixelFormat.TRANSLUCENT);
        p.gravity = gravidade;
        return p;
    }

    /** Largura e altura reais da tela, em px, no mesmo referencial das janelas. */
    @SuppressWarnings("deprecation")
    private int[] tela() {
        DisplayMetrics dm = new DisplayMetrics();
        if (wm != null && Build.VERSION.SDK_INT >= 17) wm.getDefaultDisplay().getRealMetrics(dm);
        else dm = getResources().getDisplayMetrics();
        return new int[] { dm.widthPixels, dm.heightPixels };
    }

    private GradientDrawable circulo(int cor) {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setColor(cor);
        g.setStroke(dp(2), 0xCCFFFFFF);
        return g;
    }

    private void atualizar(View v, WindowManager.LayoutParams p) {
        if (v == null) return;
        try { wm.updateViewLayout(v, p); } catch (RuntimeException fora) { /* janela ja removida */ }
    }

    private void remover(View v) {
        if (v == null || wm == null) return;
        try { wm.removeView(v); } catch (RuntimeException fora) { /* ja removida */ }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE);
    }
}
