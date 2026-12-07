import com.soswf.copiloto.PlanoRegras;
import com.soswf.copiloto.PlanoRegras.Marco;

import java.util.ArrayList;
import java.util.List;

/** Testes dos avisos do plano do dia, sem Android. Ver testar-java.sh. */
public class PlanoRegrasTeste {
    static int falhas = 0, total = 0;

    static void checar(boolean ok, String nome) {
        total++;
        if (!ok) { falhas++; System.out.println("FALHOU: " + nome); }
    }

    static Marco marco(long quando) {
        Marco m = new Marco();
        m.quando = quando;
        return m;
    }

    public static void main(String[] a) {
        long min = 60_000L;
        long agora = 1_000_000_000L;
        List<Marco> lista = new ArrayList<>();
        Marco passado = marco(agora - 30 * min);
        Marco agoraMesmo = marco(agora - 2 * min);
        Marco futuro = marco(agora + 45 * min);
        Marco depois = marco(agora + 90 * min);
        lista.add(depois); lista.add(passado); lista.add(agoraMesmo); lista.add(futuro);

        List<Marco> devidos = PlanoRegras.devidos(lista, agora);
        checar(devidos.size() == 1 && devidos.get(0) == agoraMesmo, "so o marco recente vence");
        checar(PlanoRegras.proximo(lista, agora) == futuro.quando, "proximo alarme e o mais cedo no futuro");
        agoraMesmo.enviado = true;
        checar(PlanoRegras.devidos(lista, agora).isEmpty(), "enviado nao repete");
        checar(PlanoRegras.devidos(lista, futuro.quando - 10_000L).size() == 1, "alarme 10 s adiantado ainda dispara");
        futuro.enviado = true; depois.enviado = true;
        checar(PlanoRegras.proximo(lista, agora) == -1, "sem marcos, sem alarme");

        Marco fim = new Marco();
        fim.caixaPlano = 235; fim.meta = 500; fim.minutosRestantes = 8 * 60;
        String t = PlanoRegras.textoFimTurno(fim, 230);
        checar(t.contains("Caixa R$ 230 de R$ 235"), "texto mostra caixa real e planejado: " + t);
        checar(t.contains("−R$ 5"), "texto mostra o atraso: " + t);
        checar(t.contains("Faltam R$ 270 em 8h") && t.contains("33,75/h"), "texto redistribui o que falta: " + t);

        String batida = PlanoRegras.textoFimTurno(fim, 510);
        checar(batida.contains("Meta do dia batida"), "meta batida no fim do turno: " + batida);

        Marco ultimo = new Marco();
        ultimo.caixaPlano = 500; ultimo.meta = 500; ultimo.minutosRestantes = 0;
        checar(PlanoRegras.textoFimTurno(ultimo, 420).contains("Faltaram R$ 80"), "fim do ultimo turno sem meta");

        fim.texto = "Agora: almoço até 14:00.";
        checar(PlanoRegras.textoFimTurno(fim, 235).endsWith("Agora: almoço até 14:00."), "pausa emendada vai junto");
        checar(!PlanoRegras.textoFimTurno(fim, 235).contains("(+"), "sem diferenca, sem parenteses");

        checar(PlanoRegras.metaBatida(500, 500) && !PlanoRegras.metaBatida(500, 499) && !PlanoRegras.metaBatida(0, 10),
                "meta batida so com meta > 0");

        System.out.println(falhas == 0 ? "ok: " + total + " testes Java passaram" : falhas + " de " + total + " falharam");
        if (falhas > 0) System.exit(1);
    }
}
