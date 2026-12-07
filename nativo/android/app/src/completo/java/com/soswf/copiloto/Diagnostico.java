package com.soswf.copiloto;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Guarda o que o servico REALMENTE leu da tela, para parar de adivinhar.
 *
 * POR QUE ISTO EXISTE. O cartao de oferta de cada plataforma tem um layout que
 * so aparece na rua, no aparelho dele. Sem ver o texto de verdade, todo conserto
 * no leitor e chute -- e chute errado custa uma noite de trabalho. Com o texto
 * na mao, o conserto e uma linha.
 *
 * REGRAS, porque isto guarda texto de outro aplicativo:
 *
 * - DESLIGADO por padrao. So grava quando ele liga, e a tela diz o que sera
 *   guardado antes de ligar.
 * - Fica no aparelho. Nada sai sozinho daqui, como o resto do app.
 * - Guarda as ultimas poucas capturas e trunca cada uma. Nao e log: e amostra.
 * - Apagavel num toque, e desliga sozinho depois de um tempo para nao ficar
 *   gravando esquecido.
 */
public final class Diagnostico {

    private static final String ARQUIVO = "copiloto.semaforo";
    private static final String K_LIGADO = "diagLigado";
    private static final String K_ATE = "diagAte";
    private static final String K_CAPTURAS = "diagCapturas";

    /** Amostra, nao log. */
    private static final int MAX_CAPTURAS = 40;
    private static final int MAX_LETRAS = 2500;

    /** Desliga sozinho depois disto, mesmo que ele esqueca. */
    private static final long DURACAO_MS = 2 * 60 * 60 * 1000L;

    // Marcas de vida do leitor: so HORARIOS e o nome do app, nunca texto.
    // Sempre ligadas, para a tela de Ajustes poder dizer em que passo ele para:
    // nao recebe evento, recebe mas nao acha cartao, acha mas nao le os numeros,
    // ou le e mostra.
    static final String K_ULT_EVENTO = "vidaEvento";
    static final String K_ULT_PACOTE = "vidaPacote";
    static final String K_ULT_CARTAO = "vidaCartao";
    static final String K_ULT_OFERTA = "vidaOferta";
    static final String K_ULT_SELO = "vidaSelo";
    /** Eventos chegam a cada 100 ms; gravar a cada um seria desperdicio. */
    private static final long INTERVALO_MARCA_MS = 3000;
    private static final java.util.Map<String, Long> ultimaMarca = new java.util.HashMap<>();

    private Diagnostico() {}

    static void marcarEvento(Context contexto, String pacote) {
        if (!pode(K_ULT_EVENTO)) return;
        prefs(contexto).edit()
                .putLong(K_ULT_EVENTO, System.currentTimeMillis())
                .putString(K_ULT_PACOTE, pacote == null ? "" : pacote)
                .apply();
    }

    static void marcar(Context contexto, String chave) {
        if (!pode(chave)) return;
        prefs(contexto).edit().putLong(chave, System.currentTimeMillis()).apply();
    }

    private static synchronized boolean pode(String chave) {
        long agora = System.currentTimeMillis();
        Long antes = ultimaMarca.get(chave);
        if (antes != null && agora - antes < INTERVALO_MARCA_MS) return false;
        ultimaMarca.put(chave, agora);
        return true;
    }

    /** As marcas de vida, para o plugin devolver ao app. */
    static long vida(Context contexto, String chave) {
        return prefs(contexto).getLong(chave, 0);
    }

    static String vidaPacote(Context contexto) {
        return prefs(contexto).getString(K_ULT_PACOTE, "");
    }

    public static boolean ligado(Context contexto) {
        SharedPreferences p = prefs(contexto);
        if (!p.getBoolean(K_LIGADO, false)) return false;
        long ate = p.getLong(K_ATE, 0);
        if (ate > 0 && System.currentTimeMillis() > ate) {
            p.edit().putBoolean(K_LIGADO, false).apply();
            return false;
        }
        return true;
    }

    public static void ligar(Context contexto, boolean ligado) {
        prefs(contexto).edit()
                .putBoolean(K_LIGADO, ligado)
                .putLong(K_ATE, ligado ? System.currentTimeMillis() + DURACAO_MS : 0)
                .apply();
    }

    public static void limpar(Context contexto) {
        prefs(contexto).edit().putString(K_CAPTURAS, "[]").apply();
    }

    /**
     * Guarda uma captura.
     *
     * @param pacote     de qual aplicativo veio
     * @param telaInteira texto de toda a tela
     * @param cartao     texto so do cartao da oferta, ou vazio se nao achou
     * @param leu        se os tres numeros sairam
     */
    public static void guardar(Context contexto, String pacote, String telaInteira, String cartao, boolean leu) {
        guardar(contexto, pacote, telaInteira, cartao, leu, "");
    }

    /**
     * Captura parecida com oferta: tem cartao, leu os numeros ou mostra
     * dinheiro. Essas sobrevivem; as de navegacao (que chegam uma por segundo
     * durante a corrida) saem primeiro. Era o que acontecia: 12 vagas, e o
     * mapa da 99 empurrava a oferta para fora em dez segundos.
     */
    static boolean interessante(String tela, String cartao, boolean leu) {
        if (leu || (cartao != null && !cartao.isEmpty())) return true;
        return tela != null && tela.matches("(?s).*(R\\$|\\d+,\\d{2}).*");
    }

    /** @param estrutura resumo da arvore (janelas, nos, classes), sem texto */
    public static void guardar(Context contexto, String pacote, String telaInteira, String cartao, boolean leu,
                               String estrutura) {
        if (!ligado(contexto)) return;
        try {
            SharedPreferences p = prefs(contexto);
            JSONArray lista = new JSONArray(p.getString(K_CAPTURAS, "[]"));

            JSONObject item = new JSONObject();
            item.put("quando", System.currentTimeMillis());
            item.put("pacote", pacote == null ? "" : pacote);
            item.put("leu", leu);
            item.put("tela", cortar(telaInteira));
            item.put("cartao", cortar(cartao));
            item.put("estrutura", estrutura == null ? "" : estrutura);
            boolean mudouJanelas = false;
            if (lista.length() > 0 && estrutura != null) {
                // A tela mudou de forma (janela nova, cartao aberto): e o momento
                // em que a oferta chega. A navegacao muda so os numeros.
                String antes = lista.getJSONObject(0).optString("estrutura").replaceAll("\\d+", "#");
                mudouJanelas = !antes.equals(estrutura.replaceAll("\\d+", "#"));
            }
            item.put("interessante", mudouJanelas || interessante(telaInteira, cartao, leu));

            // Mesma tela da ultima captura (mapa parado, tela vazia repetida): nao repete.
            if (lista.length() > 0) {
                JSONObject ultima = lista.getJSONObject(0);
                if (ultima.optString("tela").equals(item.optString("tela"))
                        && ultima.optString("cartao").equals(item.optString("cartao"))
                        && ultima.optString("estrutura").equals(item.optString("estrutura"))) return;
            }

            java.util.List<Object> todas = new java.util.ArrayList<>();
            todas.add(item);
            for (int i = 0; i < lista.length(); i++) todas.add(lista.get(i));
            // Cheio: sai a captura comum mais velha; as interessantes ficam.
            while (todas.size() > MAX_CAPTURAS) {
                int sai = -1;
                for (int i = todas.size() - 1; i >= 0; i--) {
                    if (!((JSONObject) todas.get(i)).optBoolean("interessante", false)) { sai = i; break; }
                }
                todas.remove(sai >= 0 ? sai : todas.size() - 1);
            }
            JSONArray nova = new JSONArray();
            for (Object o : todas) nova.put(o);
            p.edit().putString(K_CAPTURAS, nova.toString()).apply();
        } catch (Exception erro) {
            // Diagnostico nunca pode derrubar o semaforo.
        }
    }

    public static String capturas(Context contexto) {
        return prefs(contexto).getString(K_CAPTURAS, "[]");
    }

    private static String cortar(String texto) {
        if (texto == null) return "";
        return texto.length() <= MAX_LETRAS ? texto : texto.substring(0, MAX_LETRAS) + "…";
    }

    private static SharedPreferences prefs(Context contexto) {
        return contexto.getSharedPreferences(ARQUIVO, Context.MODE_PRIVATE);
    }
}
