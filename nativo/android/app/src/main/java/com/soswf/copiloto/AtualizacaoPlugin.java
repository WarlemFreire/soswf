package com.soswf.copiloto;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

/**
 * "Buscar atualizacoes": consulta as Releases publicas do repositorio, baixa o
 * APK do mesmo sabor e entrega ao instalador do Android.
 *
 * POR QUE ISTO IMPORTA. Atualizar por cima mantem o IndexedDB -- o historico
 * inteiro. Antes, cada APK saia com outra chave e atualizar significava
 * desinstalar e perder tudo que nao estivesse num backup.
 *
 * A consulta so acontece quando o motorista toca no botao. Nada e enviado: e
 * uma leitura publica da lista de versoes.
 */
@CapacitorPlugin(name = "Atualizacao")
public class AtualizacaoPlugin extends Plugin {
    static final String RELEASES = "https://api.github.com/repos/WarlemFreire/soswf/releases?per_page=40";
    static final String ACAO_STATUS = "com.soswf.copiloto.INSTALACAO";
    private static final long MAX_APK = 150L * 1024 * 1024;

    @PluginMethod
    public void instalada(PluginCall chamada) {
        chamada.resolve(versaoInstalada());
    }

    private JSObject versaoInstalada() {
        JSObject r = new JSObject();
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long codigo = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
            r.put("versao", info.versionName == null ? "?" : info.versionName);
            r.put("build", codigo);
        } catch (Exception e) {
            r.put("versao", "?");
            r.put("build", 0);
        }
        r.put("sabor", getContext().getString(R.string.sabor));
        return r;
    }

    @PluginMethod
    public void verificar(PluginCall chamada) {
        boolean canalTeste = Boolean.TRUE.equals(chamada.getBoolean("canalTeste", false));
        new Thread(() -> {
            JSObject r = versaoInstalada();
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(RELEASES).openConnection();
                c.setConnectTimeout(12_000);
                c.setReadTimeout(20_000);
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("User-Agent", "Copiloto-app");
                int codigo = c.getResponseCode();
                if (codigo == 403 || codigo == 429) {
                    r.put("estado", "erro");
                    r.put("mensagem", "O GitHub limitou as consultas. Tente de novo em alguns minutos.");
                } else if (codigo < 200 || codigo >= 300) {
                    r.put("estado", "erro");
                    r.put("mensagem", "Falha na consulta (HTTP " + codigo + ").");
                } else {
                    String corpo = ler(c.getInputStream(), 5L * 1024 * 1024);
                    AtualizacaoEscolha.Candidata melhor = AtualizacaoEscolha.melhor(candidatas(corpo),
                            getContext().getString(R.string.sabor), r.getLong("build"), canalTeste);
                    if (melhor == null) {
                        r.put("estado", "atualizado");
                    } else {
                        r.put("estado", "disponivel");
                        r.put("novaVersao", melhor.versao);
                        r.put("novoBuild", melhor.build);
                        r.put("teste", melhor.teste);
                        r.put("url", melhor.url);
                        r.put("tamanho", melhor.tamanho);
                    }
                }
                c.disconnect();
            } catch (Exception e) {
                r.put("estado", "erro");
                r.put("mensagem", "Sem conexão com o GitHub.");
            }
            chamada.resolve(r);
        }, "copiloto-atualizacao").start();
    }

    static List<AtualizacaoEscolha.Candidata> candidatas(String corpo) throws Exception {
        List<AtualizacaoEscolha.Candidata> lista = new ArrayList<>();
        JSONArray releases = new JSONArray(corpo);
        for (int i = 0; i < releases.length(); i++) {
            JSONObject release = releases.getJSONObject(i);
            if (release.optBoolean("draft", false)) continue;
            JSONArray anexos = release.optJSONArray("assets");
            if (anexos == null) continue;
            String versao = release.optString("name", release.optString("tag_name"));
            if (versao.startsWith("v")) versao = versao.substring(1);
            for (int a = 0; a < anexos.length(); a++) {
                JSONObject anexo = anexos.getJSONObject(a);
                String nome = anexo.optString("name");
                long build = AtualizacaoEscolha.buildDoArquivo(nome);
                String sabor = AtualizacaoEscolha.saborDoArquivo(nome);
                if (build <= 0 || sabor == null) continue;
                lista.add(new AtualizacaoEscolha.Candidata(versao, build, release.optBoolean("prerelease", false),
                        sabor, anexo.optString("browser_download_url"), anexo.optLong("size", 0)));
            }
        }
        return lista;
    }

    /** A permissao "instalar apps desconhecidos" e dada uma vez, na tela do sistema. */
    @PluginMethod
    public void podeInstalar(PluginCall chamada) {
        JSObject r = new JSObject();
        r.put("pode", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        chamada.resolve(r);
    }

    @PluginMethod
    public void abrirPermissao(PluginCall chamada) {
        Intent intent = Build.VERSION.SDK_INT >= 26
                ? new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()))
                : new Intent(Settings.ACTION_SECURITY_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        chamada.resolve();
    }

    @PluginMethod
    public void instalar(PluginCall chamada) {
        String url = chamada.getString("url", "");
        // Numero do JSON pode chegar como Integer, Long ou Double.
        Object tamanhoInformado = chamada.getData().opt("tamanho");
        long tamanho = tamanhoInformado instanceof Number ? ((Number) tamanhoInformado).longValue() : 0;
        if (url == null || !url.startsWith("https://")) {
            chamada.reject("Endereço de download inválido.");
            return;
        }
        new Thread(() -> {
            try {
                File apk = baixar(url, tamanho);
                entregarAoInstalador(apk);
                chamada.resolve();
            } catch (Exception e) {
                chamada.reject(e.getMessage() == null ? "Falha ao atualizar." : e.getMessage());
            }
        }, "copiloto-instalacao").start();
    }

    private File baixar(String url, long tamanhoEsperado) throws Exception {
        File pasta = new File(getContext().getCacheDir(), "atualizacao");
        if (!pasta.isDirectory() && !pasta.mkdirs()) throw new IllegalStateException("Sem espaço para baixar.");
        File[] antigos = pasta.listFiles();
        if (antigos != null) for (File f : antigos) f.delete();
        File destino = new File(pasta, "copiloto.apk");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(15_000);
        c.setReadTimeout(60_000);
        c.setRequestProperty("User-Agent", "Copiloto-app");
        int codigo = c.getResponseCode();
        if (codigo < 200 || codigo >= 300) throw new IllegalStateException("Download falhou (HTTP " + codigo + ").");
        long total = 0;
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(destino)) {
            byte[] buffer = new byte[64 * 1024];
            int lido;
            while ((lido = in.read(buffer)) != -1) {
                total += lido;
                if (total > MAX_APK) throw new IllegalStateException("Arquivo maior que o esperado.");
                out.write(buffer, 0, lido);
            }
        } finally {
            c.disconnect();
        }
        if (tamanhoEsperado > 0 && total != tamanhoEsperado) throw new IllegalStateException("Download incompleto. Tente de novo.");
        return destino;
    }

    private void entregarAoInstalador(File apk) throws Exception {
        Context contexto = getContext();
        PackageInstaller instalador = contexto.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams parametros = new PackageInstaller.SessionParams(
                PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        parametros.setAppPackageName(contexto.getPackageName());
        parametros.setSize(apk.length());
        int sessaoId = instalador.createSession(parametros);
        try (PackageInstaller.Session sessao = instalador.openSession(sessaoId)) {
            try (InputStream in = new FileInputStream(apk);
                 OutputStream out = sessao.openWrite("copiloto.apk", 0, apk.length())) {
                byte[] buffer = new byte[64 * 1024];
                int lido;
                while ((lido = in.read(buffer)) != -1) out.write(buffer, 0, lido);
                sessao.fsync(out);
            }
            Intent status = new Intent(contexto, MainActivity.class)
                    .setAction(ACAO_STATUS)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            // O instalador preenche extras nesta Intent, por isso ela tem que ser mutavel.
            int flags = Build.VERSION.SDK_INT >= 31
                    ? PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(contexto, 60, status, flags);
            sessao.commit(pi.getIntentSender());
        }
    }

    /** O resultado do instalador volta como Intent para a MainActivity (singleTask). */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || !ACAO_STATUS.equals(intent.getAction())) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmar = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmar != null) {
                confirmar.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(confirmar);
            }
            return;
        }
        JSObject r = new JSObject();
        r.put("mensagem", descrever(status, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)));
        r.put("ok", status == PackageInstaller.STATUS_SUCCESS);
        notifyListeners("instalacao", r);
    }

    static String descrever(int status, String doSistema) {
        switch (status) {
            case PackageInstaller.STATUS_SUCCESS: return "Atualização instalada.";
            case PackageInstaller.STATUS_FAILURE_ABORTED: return "Atualização cancelada.";
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                return "Esta versão tem outra assinatura. Exporte o backup, desinstale, instale de novo e importe.";
            case PackageInstaller.STATUS_FAILURE_STORAGE: return "Sem espaço no celular para instalar.";
            default: return "Falha na instalação" + (doSistema == null ? "." : ": " + doSistema);
        }
    }

    private static String ler(InputStream in, long limite) throws Exception {
        try (InputStream entrada = in; ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16 * 1024];
            int lido;
            while ((lido = entrada.read(buffer)) != -1) {
                if (bytes.size() + lido > limite) throw new IllegalStateException("Resposta grande demais.");
                bytes.write(buffer, 0, lido);
            }
            return bytes.toString("UTF-8");
        }
    }
}
