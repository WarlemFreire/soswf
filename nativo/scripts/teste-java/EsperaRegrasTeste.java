import com.soswf.copiloto.EsperaRegras;

/** Testes do alerta de espera, sem Android. Ver testar-java.sh. */
public class EsperaRegrasTeste {
    static int falhas = 0, total = 0;

    static void checar(boolean ok, String nome) {
        total++;
        if (!ok) { falhas++; System.out.println("FALHOU: " + nome); }
    }

    static boolean perto(double a, double b) { return Math.abs(a - b) < 0.01; }

    public static void main(String[] a) {
        long min = 60_000L, h = 60 * min;
        long t0 = 1_000_000_000_000L;

        // Plano: rua 9-13 e 14-18 (pausa 13-14). "Agora" = 10h.
        long[][] rua = { { t0, t0 + 4 * h }, { t0 + 5 * h, t0 + 9 * h } };
        long[][] pausas = { { t0 + 4 * h, t0 + 5 * h } };
        long agora = t0 + h;
        checar(EsperaRegras.ruaRestante(rua, agora) == 7 * h, "rua restante 3 h + 4 h");
        checar(EsperaRegras.naPausaDoPlano(pausas, t0 + 4 * h + 10 * min), "13h10 e pausa do plano");
        checar(!EsperaRegras.naPausaDoPlano(pausas, agora), "10h nao e pausa");
        checar(EsperaRegras.foraDasPausas(pausas, t0 + 3 * h, t0 + 6 * h) == 2 * h, "pausa nao conta como espera");

        // Meta 500, caixa 150, 7 h de rua restante = R$ 50/h.
        double exige = EsperaRegras.exigeHora(500, 150, 7 * h);
        checar(perto(exige, 50), "exige R$ 50/h: " + exige);
        checar(EsperaRegras.exigeHora(500, 520, 7 * h) == 0, "meta batida: exige 0");
        checar(EsperaRegras.exigeHora(0, 0, 7 * h) == 0, "sem meta: exige 0");
        checar(EsperaRegras.exigeHora(500, 100, 0) == 0, "plano acabou: exige 0");
        checar(perto(EsperaRegras.custo(12 * min, 50), 10), "12 min a R$ 50/h custam R$ 10");

        // Primeiro aviso: R$ 10 de custo, entre 5 e 20 min.
        checar(EsperaRegras.proximoAviso(0, 50, 10) == 12 * min, "R$ 50/h: aviso aos 12 min");
        checar(EsperaRegras.proximoAviso(0, 31.25, 10) == 1_152_000L, "R$ 31,25/h: aviso aos 19,2 min");
        checar(EsperaRegras.proximoAviso(0, 200, 10) == 5 * min, "R$ 200/h: piso de 5 min");
        checar(EsperaRegras.proximoAviso(0, 20, 10) == 20 * min, "R$ 20/h: teto de 20 min");
        checar(EsperaRegras.proximoAviso(0, 0, 10) == 20 * min, "sem meta: 20 min");
        checar(EsperaRegras.proximoAviso(1, 50, 10) == 24 * min, "segundo aviso a R$ 20 de custo");
        checar(EsperaRegras.proximoAviso(1, 0, 10) == 40 * min, "sem meta: a cada 20 min");

        // Corrida estimada pelo ritmo exigido no comeco dela.
        checar(perto(EsperaRegras.estimadoDaCorrida(30 * min, 40), 20), "30 min a R$ 40/h = R$ 20");

        String[] t = EsperaRegras.textoDoAviso(19 * min, 33, 31);
        checar(t[0].equals("Livre há 19 min · a espera já custou R$ 10"), "titulo: " + t[0]);
        checar(t[1].contains("exige R$ 33/h") && t[1].contains("(era R$ 31/h)") && t[1].contains("acima de R$ 33/h"), "texto: " + t[1]);
        checar(!EsperaRegras.textoDoAviso(19 * min, 31.2, 31)[1].contains("era"), "mesmo R$/h arredondado: sem 'era'");
        checar(EsperaRegras.textoDoAviso(20 * min, 0, 0)[0].equals("Livre há 20 min"), "sem meta: so o tempo");

        System.out.println(falhas == 0 ? "ok: " + total + " testes Java passaram" : falhas + " de " + total + " falharam");
        if (falhas > 0) System.exit(1);
    }
}
