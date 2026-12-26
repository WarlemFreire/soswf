package com.soswf.copiloto;

import android.Manifest;
import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Ponte entre o app web e a notificacao/vigia da jornada.
 *
 * O app manda um retrato da jornada a cada mudanca (`atualizar`). O nativo
 * devolve o que aconteceu com o app fechado (`pendencias`): a acao tocada numa
 * notificacao e o encerramento por inatividade. Quem grava no banco e sempre o
 * app -- o nativo nao alcanca o IndexedDB do WebView.
 */
@CapacitorPlugin(
    name = "Jornada",
    permissions = { @Permission(alias = "notificacoes", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class JornadaPlugin extends Plugin {

    @Override
    public void load() {
        guardarAcao(getActivity() == null ? null : getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (guardarAcao(intent)) notifyListeners("pendencia", new JSObject());
    }

    /** Guarda a acao vinda de uma notificacao; o app busca em `pendencias`. */
    private boolean guardarAcao(Intent intent) {
        if (intent == null) return false;
        String acao = intent.getStringExtra(JornadaVigia.EXTRA_ACAO);
        if (acao == null || acao.isEmpty()) return false;
        intent.removeExtra(JornadaVigia.EXTRA_ACAO);
        JornadaEstado e = JornadaEstado.ler(getContext());
        e.acao = acao;
        e.acaoEm = System.currentTimeMillis();
        e.salvar(getContext());
        JornadaVigia.cancelar(getContext(), JornadaVigia.ID_PERGUNTA);
        JornadaVigia.cancelar(getContext(), JornadaVigia.ID_AVISO);
        return true;
    }

    @PluginMethod
    public void atualizar(PluginCall chamada) {
        JSObject d = chamada.getData();
        JornadaEstado e = JornadaEstado.ler(getContext());
        boolean aberta = d.optBoolean("aberta", false);
        String jornadaId = d.optString("jornadaId", "");
        if (aberta && !jornadaId.equals(e.jornadaId)) {
            // Jornada nova: nada da contagem anterior vale para ela.
            e.confirmadoEm = 0;
            e.perguntas = 0;
            e.referenciaContagem = 0;
        }
        e.aberta = aberta;
        e.jornadaId = jornadaId;
        e.inicio = numero(d, "inicio");
        e.ultimoGanho = numero(d, "ultimoGanho");
        e.ultimaRetomada = numero(d, "ultimaRetomada");
        e.pausaInicio = numero(d, "pausaInicio");
        e.pausaMotivo = d.optString("pausaMotivo", "");
        e.ativoMs = numero(d, "ativoMs");
        e.momento = System.currentTimeMillis();
        e.saldoDia = d.optDouble("saldoDia", 0);
        int escala = JornadaRegras.escalaValida(d.optInt("escala", 1));
        if (escala != e.escala) {
            // Ligar ou desligar a simulacao recomeca a contagem.
            e.perguntas = 0;
            e.referenciaContagem = 0;
        }
        e.escala = escala;
        e.salvar(getContext());
        // Espera antes da notificacao: o retrato pode ter virado a corrida em livre.
        EsperaVigia.aoRetrato(getContext(), e, numero(d, "movimentoEm"));
        JornadaVigia.verificar(getContext());
        PlanoAvisos.verificarMeta(getContext(), JornadaEstado.ler(getContext()));
        chamada.resolve();
    }

    /** Os marcos do plano do dia (pausas e fins de turno), para avisar com o app fechado. */
    @PluginMethod
    public void agendarPlano(PluginCall chamada) {
        JSObject d = chamada.getData();
        org.json.JSONArray marcos = d.optJSONArray("marcos");
        PlanoAvisos.salvar(getContext(), marcos, d.optDouble("metaDia", 0), d.optString("chave", ""));
        // Alerta de espera: meta, blocos de rua e pausas do plano vigente, e a config.
        EsperaVigia.salvarPlano(getContext(), d.optDouble("metaDia", 0), d.optJSONArray("rua"),
                d.optJSONArray("pausas"), d.optDouble("esperaPasso", 10), d.optBoolean("esperaLigada", true));
        EsperaVigia.avaliar(getContext());
        JornadaEstado j = JornadaEstado.ler(getContext());
        if (j.aberta) JornadaVigia.mostrar(getContext(), j);
        chamada.resolve();
    }

    /** Botao flutuante: liga/desliga; `reexibir` traz de volta o que foi escondido no X. */
    @PluginMethod
    public void bolha(PluginCall chamada) {
        BolhaServico.configurar(getContext(), chamada.getBoolean("ligada", true), chamada.getBoolean("reexibir", false));
        bolhaEstado(chamada);
    }

    @PluginMethod
    public void bolhaEstado(PluginCall chamada) {
        JSObject r = new JSObject();
        r.put("permitido", BolhaServico.permitido(getContext()));
        r.put("ligada", BolhaServico.ligada(getContext()));
        chamada.resolve(r);
    }

    /** Abre a tela "Sobrepor a outros apps" do Copiloto. */
    @PluginMethod
    public void abrirPermissaoBolha(PluginCall chamada) {
        Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                android.net.Uri.parse("package:" + getContext().getPackageName()))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
        } catch (RuntimeException semTela) {
            getContext().startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    android.net.Uri.parse("package:" + getContext().getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        chamada.resolve();
    }

    @PluginMethod
    public void pendencias(PluginCall chamada) {
        JornadaEstado e = JornadaEstado.ler(getContext());
        JSObject r = new JSObject();
        r.put("acao", e.acao);
        r.put("acaoEm", e.acaoEm);
        r.put("encerrarEm", e.encerrarEm);
        r.put("encerrarJornadaId", e.encerrarJornadaId);
        e.acao = "";
        e.acaoEm = 0;
        e.encerrarEm = 0;
        e.encerrarJornadaId = "";
        e.salvar(getContext());
        chamada.resolve(r);
    }

    @PluginMethod
    public void permissao(PluginCall chamada) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notificacoes") == PermissionState.GRANTED) {
            responderPermissao(chamada);
            return;
        }
        requestPermissionForAlias("notificacoes", chamada, "aposPermissao");
    }

    @PermissionCallback
    private void aposPermissao(PluginCall chamada) {
        responderPermissao(chamada);
    }

    private void responderPermissao(PluginCall chamada) {
        JSObject r = new JSObject();
        r.put("concedida", Build.VERSION.SDK_INT < 33 || getPermissionState("notificacoes") == PermissionState.GRANTED);
        chamada.resolve(r);
    }

    /** JSON de numero pode chegar como Integer, Long ou Double; getLong do Capacitor so aceita Long. */
    private static long numero(JSObject d, String campo) {
        Object v = d.opt(campo);
        return v instanceof Number ? ((Number) v).longValue() : 0;
    }
}
