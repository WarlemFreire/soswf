package com.soswf.copiloto;

import android.accessibilityservice.AccessibilityService;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Le a tela do app da plataforma, acha a oferta de corrida e mostra o veredito.
 *
 * POR QUE ACESSIBILIDADE. Nao existe API para saber o que a Uber esta
 * oferecendo. A unica forma de ver a oferta no instante em que ela aparece e ler
 * o texto da tela, que e o que um leitor de tela faz. O motorista habilita isso
 * a mao, nas configuracoes do Android, e desliga quando quiser.
 *
 * ACHAR O CARTAO E O PONTO. A primeira versao casava os bairros contra a TELA
 * INTEIRA -- cabecalho, mapa, menus, a localizacao atual dele. Bastava o nome de
 * uma area marcada aparecer em qualquer canto do aplicativo para TODA oferta ser
 * marcada como risco. Agora o servico acha o menor pedaco da arvore que contem
 * ao mesmo tempo o dinheiro e a distancia -- esse pedaco e o cartao da oferta --
 * e so ele alimenta tanto os numeros quanto o casamento de bairro.
 *
 * E TEM QUE SER RAPIDO. Ele recusa uma corrida e a proxima ja aparece. Nada aqui
 * espera por rede, arquivo ou banco: a varredura e da arvore que o Android ja
 * tem em memoria, os cortes estao em SharedPreferences e os poligonos sao
 * aritmetica. O que custava tempo eram limites meus, nao o trabalho.
 */
public class SemaforoService extends AccessibilityService {

    /**
     * Apps de corrida conhecidos. Prefixo, para pegar variacoes do pacote sem
     * ter que adivinhar o nome exato de cada versao.
     */
    private static final String[] APPS_DE_CORRIDA = {
        "com.ubercab",   // Uber e Uber Driver
        "com.app99",     // 99 Motorista (com.app99.driver)
        "com.taxis99",   // 99 passageiro (versoes antigas misturavam os dois)
        "sinet.startup", // inDrive
        "com.einnovation",
    };

    /**
     * Teto de nos por varredura.
     *
     * Era 400, e isso fazia perder oferta: a arvore do app da plataforma passa
     * disso com folga, e a varredura parava antes de chegar no cartao. Percorrer
     * alguns milhares de nos ja em memoria custa poucos milissegundos.
     */
    private static final int MAX_NOS = 4000;

    /**
     * Quando o pacote e de corrida mas os numeros nao sairam, o cartao pode
     * ainda estar desenhando. Uma segunda olhada resolve, e e barata.
     */
    private static final long RETENTAR_MS = 180;
    /**
     * Olhadas extras depois da primeira, em ms. App que monta a tela de
     * acessibilidade com atraso (Flutter, Compose) entrega o cartao vazio no
     * primeiro evento e cheio meio segundo depois.
     */
    private static final long[] RETENTATIVAS_MS = { RETENTAR_MS, 600, 1500 };

    /** A mesma oferta redesenhada nao e informacao nova. */
    private static final long MESMA_OFERTA_MS = 25000;

    private static final Pattern DINHEIRO = Pattern.compile("R\\$\\s*\\d");
    private static final Pattern DISTANCIA = Pattern.compile("\\d\\s*km\\b", Pattern.CASE_INSENSITIVE);

    /**
     * O servico em execucao, para o app poder desliga-lo.
     *
     * DESLIGAR DE VERDADE E O PONTO. O interruptor "Ligado" do Copiloto e uma
     * flag nossa, em SharedPreferences -- o aplicativo de banco nao a enxerga.
     * O que ele le e a lista do Android de servicos de acessibilidade
     * HABILITADOS, e so disableSelf() tira o nosso de la. Depois disso o banco
     * nao ve mais nada, porque de fato nao ha mais nada: o servico perde a
     * capacidade de ler tela, nao apenas a vontade.
     *
     * Religar nao da para fazer daqui: o Android exige que o proprio usuario
     * marque de novo, na tela de acessibilidade. E isso esta certo -- uma
     * permissao dessas nao deveria voltar sozinha.
     */
    private static SemaforoService emExecucao = null;

    private final Handler mao = new Handler(Looper.getMainLooper());
    private Sobreposicao sobreposicao;
    private String ultimaAssinatura = "";
    private long ultimoVeredito = 0;
    private boolean retentativaAgendada = false;
    private long ultimaTrocaDeJanela = 0;
    private String ultimoMapaDeCorrida = "";

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        emExecucao = this;
        sobreposicao = new Sobreposicao(this);
    }

    /** O leitor esta habilitado no Android neste instante? */
    public static boolean emPe() {
        return emExecucao != null;
    }

    /**
     * Desliga o leitor no nivel do Android, nao so no nosso interruptor.
     *
     * Devolve false quando o servico nem estava de pe, ou quando a versao do
     * Android e velha demais para isto (disableSelf existe desde o Android 7).
     */
    public static boolean desligarNoSistema() {
        SemaforoService servico = emExecucao;
        if (servico == null) return false;
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.N) return false;

        servico.esconderSelo();
        // disableSelf() devolve void: nao ha confirmacao aqui. Quem confirma e
        // quem chama, relendo a lista de acessibilidade do sistema -- que e a
        // fonte que o aplicativo de banco tambem le.
        servico.disableSelf();
        emExecucao = null;
        return true;
    }

    private void esconderSelo() {
        if (sobreposicao != null) sobreposicao.esconder();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent evento) {
        if (evento == null) return;

        CharSequence pacote = evento.getPackageName();
        // Janela flutuante de outro app mudou: o pacote do evento pode ser o do
        // sistema, mas a oferta pode estar numa das janelas. Olha as janelas.
        boolean mudouJanelas = evento.getEventType() == AccessibilityEvent.TYPE_WINDOWS_CHANGED;
        if (!mudouJanelas && !appDeCorrida(pacote)) return;
        // Sem packageNames no XML, toda troca de janela do celular chega aqui.
        // Uma olhada a cada 250 ms basta; o resto e descartado.
        if (mudouJanelas) {
            long agoraJ = System.currentTimeMillis();
            if (agoraJ - ultimaTrocaDeJanela < 250) return;
            ultimaTrocaDeJanela = agoraJ;
        }
        if (!mudouJanelas) Diagnostico.marcarEvento(this, pacote.toString());
        if (!Pisos.ler(this).ligado) return;
        if (pacote == null) pacote = "";

        // Sem janela de cegueira por tempo. Se ele recusa uma e a proxima entra
        // em meio segundo, a proxima tem de ser lida -- quem evita repintar a
        // mesma oferta e a assinatura dela, nao o relogio.
        olhar(pacote.toString(), 0);
    }

    /**
     * Uma olhada na tela. `tentativa` conta as olhadas extras (RETENTATIVAS_MS) para nao virar uma
     * terceira, e assim por diante.
     */
    private void olhar(String pacote, int tentativa) {
        Colheita colheita = colher();
        if (colheita == null) return;
        final String deOnde = colheita.pacote != null ? colheita.pacote : pacote;
        if (colheita.cartao != null) Diagnostico.marcar(this, Diagnostico.K_ULT_CARTAO);

        // O cartao quando existe; a tela inteira como ultimo recurso, porque um
        // layout que nao separa o cartao ainda e melhor lido do que nao lido.
        List<String> doCartao = colheita.cartao != null ? colheita.cartao : colheita.tudo;
        Oferta oferta = Oferta.ler(doCartao);

        Diagnostico.guardar(
                this, deOnde,
                String.join("\n", colheita.tudo),
                colheita.cartao == null ? "" : String.join("\n", colheita.cartao),
                oferta != null,
                colheita.estrutura());

        if (oferta != null) Diagnostico.marcar(this, Diagnostico.K_ULT_OFERTA);

        if (oferta == null) {
            // O cartao pode estar no meio do desenho. Uma segunda olhada resolve.
            if (tentativa < RETENTATIVAS_MS.length && !retentativaAgendada) {
                retentativaAgendada = true;
                mao.postDelayed(() -> {
                    retentativaAgendada = false;
                    olhar(pacote, tentativa + 1);
                }, RETENTATIVAS_MS[tentativa] - (tentativa == 0 ? 0 : RETENTATIVAS_MS[tentativa - 1]));
            }
            return;
        }

        long agora = System.currentTimeMillis();
        String assinatura = String.format(
                java.util.Locale.ROOT, "%.2f|%.2f|%.0f", oferta.valor, oferta.km, oferta.minutos);
        if (assinatura.equals(ultimaAssinatura) && agora - ultimoVeredito < MESMA_OFERTA_MS) return;

        // O bairro e casado SO contra o cartao. Contra a tela inteira, o nome de
        // uma area marcada em qualquer canto do app marcava toda oferta.
        Zonas.Achado area = Zonas.casar(this, String.join("\n", doCartao));

        Pisos pisos = Pisos.ler(this);
        Oferta.Veredito veredito = Oferta.julgar(oferta, pisos);
        if (veredito == null && area == null) return;

        // "Nao pegar" recusa mesmo com o dinheiro bom: ele decidiu isso antes,
        // com a cabeca fria.
        if (area != null && area.deveRecusar()) veredito = Oferta.Veredito.RECUSAR;
        if (veredito == null) return;

        ultimaAssinatura = assinatura;
        ultimoVeredito = agora;

        // MINIMO_CORRIDAS do lado JavaScript. Repetido aqui so para o rotulo.
        int faltam = Math.max(0, 12 - pisos.amostra);
        sobreposicao.mostrar(oferta, veredito, area, faltam);
        Diagnostico.marcar(this, Diagnostico.K_ULT_SELO);

        // Grava SEMPRE, inclusive sem veredito. Era aqui que o recurso se
        // mordia: a faixa vinha das corridas lancadas a mao, que quem usa
        // checkpoint nao lanca, e a oferta lida -- a unica fonte que encheria
        // sozinha -- so era gravada DEPOIS de ja existir faixa.
        SemaforoPlugin.avisarOferta(oferta, veredito, pisos.periodo, area);
    }

    /**
     * Le as janelas que pertencem a um app de corrida, de cima para baixo, e
     * fica com a primeira que tem cartao de oferta.
     *
     * POR QUE TODAS AS JANELAS. getRootInActiveWindow devolve so a janela em
     * foco. Com o Waze ou o Maps na frente, a oferta da Uber chega numa janela
     * flutuante por cima -- e o servico lia o mapa, nao achava nada e ficava
     * mudo. Sem janelas (Android antigo, ou sem a flag), cai na janela ativa.
     */
    private Colheita colher() {
        List<AccessibilityNodeInfo> raizes = new ArrayList<>();
        // Mapa das janelas, para o diagnostico: tipo, app e tamanho. Sem texto
        // nenhum de app que nao e de corrida.
        StringBuilder mapa = new StringBuilder();
        StringBuilder soCorrida = new StringBuilder();
        boolean temCorrida = false;
        try {
            List<android.view.accessibility.AccessibilityWindowInfo> janelas = getWindows();
            for (android.view.accessibility.AccessibilityWindowInfo janela : janelas) {
                AccessibilityNodeInfo r = janela.getRoot();
                CharSequence dono = r == null ? null : r.getPackageName();
                if (mapa.length() > 0) mapa.append(" ; ");
                mapa.append(tipoDaJanela(janela.getType())).append(':')
                        .append(dono == null ? "sem-raiz" : dono)
                        .append(":filhos=").append(r == null ? 0 : r.getChildCount())
                        .append(janela.isActive() ? ":ativa" : "")
                        .append(janela.isFocused() ? ":foco" : "");
                if (appDeCorrida(dono)) {
                    temCorrida = true;
                    soCorrida.append(janela.getType()).append(':').append(dono)
                            .append(':').append(r == null ? 0 : r.getChildCount()).append(';');
                }
                if (r == null) continue;
                // A bolha flutuante da 99 (3 nos, sem texto) fica sempre na
                // tela: nao e oferta e so atrapalhava a escolha da janela.
                if (appDeCorrida(dono) && !ehBolha(r)) raizes.add(r);
                else r.recycle();
            }
        } catch (RuntimeException semJanelas) { /* cai na janela ativa */ }
        if (raizes.isEmpty()) {
            AccessibilityNodeInfo ativa = getRootInActiveWindow();
            if (ativa != null && appDeCorrida(ativa.getPackageName()) && !ehBolha(ativa)) {
                raizes.add(ativa);
            } else {
                if (ativa != null) ativa.recycle();
                // Nenhuma janela de corrida com conteudo. Com o diagnostico
                // ligado, registra o mapa: e o que mostra ONDE a oferta esta.
                if (!Diagnostico.ligado(this) || !temCorrida) return null;
                // So registra quando as janelas DE CORRIDA mudam. Trocar de
                // WhatsApp para o launcher enchia as 40 vagas em um minuto.
                String assinaturaCorrida = soCorrida.toString();
                if (assinaturaCorrida.equals(ultimoMapaDeCorrida)) return null;
                ultimoMapaDeCorrida = assinaturaCorrida;
                Colheita vazia = new Colheita();
                vazia.estruturaPronta = "nenhuma janela de corrida com conteudo · " + mapa;
                return vazia;
            }
        }
        final String mapaFinal = mapa.toString();

        Colheita melhor = null;
        List<Colheita> todas = new ArrayList<>();
        for (AccessibilityNodeInfo raiz : raizes) {
            Colheita c = new Colheita();
            try {
                c.pacote = raiz.getPackageName() == null ? null : raiz.getPackageName().toString();
                varrer(raiz, c, 0);
            } finally {
                raiz.recycle();
            }
            c.janelas = raizes.size();
            if (c.cartao != null && (melhor == null || melhor.cartao == null)) melhor = c;
            todas.add(c);
        }
        if (melhor != null) { melhor.mapa = mapaFinal; return melhor; }
        if (todas.size() == 1) { todas.get(0).mapa = mapaFinal; return todas.get(0); }

        // Nenhuma janela tem cartao: junta o texto de TODAS. Antes ficava so a
        // primeira -- e se ela era a vazia, a oferta das outras sumia da leitura
        // e do diagnostico.
        Colheita junta = new Colheita();
        StringBuilder est = new StringBuilder();
        for (int i = 0; i < todas.size(); i++) {
            Colheita c = todas.get(i);
            if (junta.pacote == null) junta.pacote = c.pacote;
            junta.tudo.add("— janela " + (i + 1) + " —");
            junta.tudo.addAll(c.tudo);
            junta.nos += c.nos;
            if (est.length() > 0) est.append(" | ");
            est.append("j").append(i + 1).append(": ").append(c.estrutura());
        }
        junta.janelas = todas.size();
        junta.estruturaPronta = est.toString();
        junta.mapa = mapaFinal;
        // O app e o da janela com mais texto, nao o da primeira.
        Colheita maior = todas.get(0);
        for (Colheita c : todas) if (c.tudo.size() > maior.tudo.size()) maior = c;
        junta.pacote = maior.pacote;
        return junta;
    }

    /** O texto da tela, e o menor pedaco dela que parece um cartao de oferta. */
    private static final class Colheita {
        String pacote = null;
        final List<String> tudo = new ArrayList<>();
        /** O cartao: menor subarvore com dinheiro E distancia. */
        List<String> cartao = null;
        int profundidadeDoCartao = -1;
        int nos = 0;
        int janelas = 0;
        /** Classes dos nos, contadas. Sem texto: so o tipo de cada pedaco da tela. */
        final java.util.Map<String, Integer> classes = new java.util.TreeMap<>();

        String estruturaPronta = null;
        String mapa = "";

        String estrutura() {
            String base = estruturaBase();
            return mapa.isEmpty() ? base : base + " · janelas: " + mapa;
        }

        String estruturaBase() {
            if (estruturaPronta != null) return estruturaPronta;
            StringBuilder b = new StringBuilder("janelas=").append(janelas).append(" nos=").append(nos);
            for (java.util.Map.Entry<String, Integer> e : classes.entrySet()) {
                b.append(' ').append(e.getKey()).append('x').append(e.getValue());
            }
            return b.toString();
        }
    }

    /**
     * Desce a arvore juntando texto e devolvendo o texto da subarvore.
     *
     * Uma passagem so. A cada no, se a subarvore dele contem dinheiro E
     * distancia, ele e candidato a cartao; fica o MAIS FUNDO, que e o menor
     * pedaco que ainda contem a oferta inteira.
     */
    private static List<String> varrer(AccessibilityNodeInfo no, Colheita colheita, int profundidade) {
        List<String> meu = new ArrayList<>();
        if (no == null || colheita.nos >= MAX_NOS) return meu;
        colheita.nos++;
        CharSequence classe = no.getClassName();
        if (classe != null) {
            String curta = classe.toString().substring(classe.toString().lastIndexOf('.') + 1);
            colheita.classes.merge(curta, 1, Integer::sum);
        }

        CharSequence texto = no.getText();
        if (texto != null && texto.length() > 0) meu.add(texto.toString());

        CharSequence descricao = no.getContentDescription();
        if (descricao != null && descricao.length() > 0) meu.add(descricao.toString());

        for (int i = 0; i < no.getChildCount(); i++) {
            AccessibilityNodeInfo filho = no.getChild(i);
            if (filho == null) continue;
            try {
                meu.addAll(varrer(filho, colheita, profundidade + 1));
            } finally {
                filho.recycle();
            }
        }

        if (profundidade == 0) colheita.tudo.addAll(meu);

        if (profundidade > colheita.profundidadeDoCartao && pareceOferta(meu)) {
            colheita.cartao = new ArrayList<>(meu);
            colheita.profundidadeDoCartao = profundidade;
        }
        return meu;
    }

    private static boolean pareceOferta(List<String> textos) {
        String junto = String.join("\n", textos);
        return DINHEIRO.matcher(junto).find() && DISTANCIA.matcher(junto).find();
    }

    @Override
    public void onInterrupt() {
        if (sobreposicao != null) sobreposicao.esconder();
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        mao.removeCallbacksAndMessages(null);
        if (sobreposicao != null) sobreposicao.esconder();
        if (emExecucao == this) emExecucao = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        if (emExecucao == this) emExecucao = null;
        super.onDestroy();
    }

    /**
     * A bolha flutuante: arvore minuscula (ate 5 nos) sem texto nenhum.
     *
     * Antes olhava so dois niveis, e o cartao da Uber por cima de outro app
     * (raiz com 2 filhos, cada um um invólucro com 1 filho) passava por bolha
     * e era jogado fora. Agora conta a arvore inteira.
     */
    private static boolean ehBolha(AccessibilityNodeInfo raiz) {
        int[] nos = { 0 };
        return pequenaSemTexto(raiz, nos, 0);
    }

    private static boolean pequenaSemTexto(AccessibilityNodeInfo no, int[] nos, int profundidade) {
        if (no == null) return true;
        if (++nos[0] > 5 || profundidade > 6) return false;
        if (no.getText() != null && no.getText().length() > 0) return false;
        if (no.getContentDescription() != null && no.getContentDescription().length() > 0) return false;
        for (int i = 0; i < no.getChildCount(); i++) {
            AccessibilityNodeInfo f = no.getChild(i);
            if (f == null) continue;
            boolean ok;
            try {
                ok = pequenaSemTexto(f, nos, profundidade + 1);
            } finally {
                f.recycle();
            }
            if (!ok) return false;
        }
        return true;
    }

    private static String tipoDaJanela(int tipo) {
        switch (tipo) {
            case android.view.accessibility.AccessibilityWindowInfo.TYPE_APPLICATION: return "app";
            case android.view.accessibility.AccessibilityWindowInfo.TYPE_SYSTEM: return "sistema";
            case android.view.accessibility.AccessibilityWindowInfo.TYPE_INPUT_METHOD: return "teclado";
            case android.view.accessibility.AccessibilityWindowInfo.TYPE_ACCESSIBILITY_OVERLAY: return "sobreposicao";
            case android.view.accessibility.AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER: return "divisor";
            default: return "tipo" + tipo;
        }
    }

    private static boolean appDeCorrida(CharSequence pacote) {
        if (pacote == null) return false;
        String p = pacote.toString();
        for (String prefixo : APPS_DE_CORRIDA) {
            if (p.startsWith(prefixo)) return true;
        }
        return false;
    }
}
