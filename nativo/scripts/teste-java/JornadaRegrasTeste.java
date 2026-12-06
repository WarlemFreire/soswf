import com.soswf.copiloto.JornadaRegras;
import com.soswf.copiloto.JornadaRegras.Acao;

/** Testes das regras da jornada esquecida, sem Android. Ver testar-java.sh. */
public class JornadaRegrasTeste {
    static int falhas = 0, total = 0;

    static void checar(boolean ok, String nome) {
        total++;
        if (!ok) { falhas++; System.out.println("FALHOU: " + nome); }
    }

    public static void main(String[] a) {
        long h = 3_600_000L;
        checar(JornadaRegras.avaliar(false, 59 * 60_000L, 0).acao == Acao.NADA, "antes de 1 h nao pergunta");
        JornadaRegras.Decisao primeira = JornadaRegras.avaliar(false, h, 0);
        checar(primeira.acao == Acao.PERGUNTAR && primeira.pergunta == 1, "1 h sem ganho pergunta");
        checar(JornadaRegras.avaliar(false, h + 1, 1).acao == Acao.NADA, "nao repete a mesma pergunta");
        checar(JornadaRegras.avaliar(false, 3 * h, 2).pergunta == 3, "terceira pergunta as 3 h");
        checar(JornadaRegras.avaliar(false, 4 * h, 3).acao == Acao.ENCERRAR, "tres sem resposta encerram");
        checar(JornadaRegras.avaliar(false, 10 * h, 0).acao == Acao.PERGUNTAR, "atraso do alarme nao pula direto para encerrar");
        checar(JornadaRegras.avaliar(true, h, 0).acao == Acao.NADA, "pausa de 1 h nao pergunta");
        checar(JornadaRegras.avaliar(true, 2 * h, 0).acao == Acao.PERGUNTAR, "pausa de 2 h pergunta");
        checar(JornadaRegras.avaliar(true, 8 * h, 3).acao == Acao.ENCERRAR, "pausa esquecida encerra");

        checar(JornadaRegras.referencia(false, 100, 500, 300, 0, 0) == 500, "ganho move a referencia");
        checar(JornadaRegras.referencia(false, 100, 500, 900, 0, 0) == 900, "retomar a pausa move a referencia");
        checar(JornadaRegras.referencia(false, 100, 500, 0, 0, 2000) == 2000, "Sim move a referencia");
        checar(JornadaRegras.referencia(true, 100, 5000, 0, 800, 0) == 800, "pausado conta do inicio da pausa");

        checar(JornadaRegras.fimPresumido(false, 1000, 5000, 0, 20_000) == 5000, "fim no ultimo ganho");
        checar(JornadaRegras.fimPresumido(false, 1000, 0, 0, 99 * h) == 1000 + h, "sem ganho, inicio + 1 h");
        checar(JornadaRegras.fimPresumido(true, 1000, 5000, 7000, 99 * h) == 7000, "pausa esquecida, inicio da pausa");
        checar(JornadaRegras.fimPresumido(false, 1000, 0, 0, 5000) == 5000, "nunca depois de agora");

        long min = 60_000L;
        checar(JornadaRegras.avaliar(false, min, 0, 60).acao == Acao.PERGUNTAR, "simulacao: 1 min vale 1 h");
        checar(JornadaRegras.avaliar(false, 4 * min, 3, 60).acao == Acao.ENCERRAR, "simulacao: encerra em 4 min");
        checar(JornadaRegras.avaliar(true, 2 * min, 0, 60).acao == Acao.PERGUNTAR, "simulacao: pausa em 2 min");
        checar(JornadaRegras.avaliar(false, min, 0, 999).acao == Acao.NADA, "escala invalida vira vida real");
        checar(JornadaRegras.fimPresumido(false, 1000, 0, 0, 99 * h, 60) == 1000 + min, "simulacao: sem ganho, inicio + 1 min");

        if (falhas > 0) { System.out.println(falhas + " de " + total + " falharam"); System.exit(1); }
        System.out.println("ok: " + total + " testes Java passaram");
    }
}
