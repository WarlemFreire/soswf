package com.ubercab.simulador;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Cartao de oferta de mentira. As linhas vem no extra "linhas", separadas por
 * "|", na ordem em que a Uber mostra: produto, valor, R$/km, nota, embarque,
 * endereco, viagem, destino, botao. Cada nova Intent redesenha o cartao.
 */
public class Oferta extends Activity {
    private FrameLayout raiz;

    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.rgb(222, 230, 222)); // "mapa"
        setContentView(raiz);
        desenhar(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        desenhar(intent);
    }

    private void desenhar(Intent intent) {
        raiz.removeAllViews();
        String linhas = intent == null ? null : intent.getStringExtra("linhas");
        if (linhas == null || linhas.isEmpty()) return;
        LinearLayout cartao = new LinearLayout(this);
        cartao.setOrientation(LinearLayout.VERTICAL);
        int p = dp(20);
        cartao.setPadding(p, p, p, p);
        GradientDrawable fundo = new GradientDrawable();
        fundo.setColor(Color.WHITE);
        fundo.setCornerRadius(dp(18));
        cartao.setBackground(fundo);
        String[] partes = linhas.split("\\|");
        for (int i = 0; i < partes.length; i++) {
            TextView t = new TextView(this);
            t.setText(partes[i]);
            t.setTextColor(Color.BLACK);
            t.setTextSize(partes[i].startsWith("R$ ") && i < 3 ? 30 : 16);
            if (partes[i].startsWith("R$ ") && i < 3) t.setTypeface(Typeface.DEFAULT_BOLD);
            t.setPadding(0, dp(4), 0, dp(4));
            if (i == partes.length - 1) {
                t.setGravity(Gravity.CENTER);
                t.setTextColor(Color.WHITE);
                t.setTextSize(18);
                t.setBackgroundColor(Color.BLACK);
                t.setPadding(0, dp(14), 0, dp(14));
            }
            cartao.addView(t);
        }
        FrameLayout.LayoutParams pos = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM);
        pos.setMargins(dp(12), 0, dp(12), dp(24));
        raiz.addView(cartao, pos);
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
