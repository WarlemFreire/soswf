import com.soswf.copiloto.AtualizacaoEscolha;
import com.soswf.copiloto.AtualizacaoEscolha.Candidata;
import java.util.List;

/** Testes da escolha de atualizacao, sem Android. Ver testar-java.sh. */
public class AtualizacaoEscolhaTeste {
    static int falhas = 0, total = 0;

    static void checar(boolean ok, String nome) {
        total++;
        if (!ok) { falhas++; System.out.println("FALHOU: " + nome); }
    }

    static Candidata c(String nome, boolean teste) {
        return new Candidata("v", AtualizacaoEscolha.buildDoArquivo(nome), teste,
                AtualizacaoEscolha.saborDoArquivo(nome), "https://x/" + nome, 1);
    }

    public static void main(String[] a) {
        checar(AtualizacaoEscolha.buildDoArquivo("copiloto-completo-2.0.0-teste.41-b41.apk") == 41, "build no nome");
        checar("limpo".equals(AtualizacaoEscolha.saborDoArquivo("copiloto-limpo-2.0.0-b40.apk")), "sabor no nome");
        checar(AtualizacaoEscolha.buildDoArquivo("app-release.apk") == -1, "nome fora do padrao");
        List<Candidata> lista = List.of(
                c("copiloto-completo-2.0.0-b40.apk", false),
                c("copiloto-limpo-2.0.0-b40.apk", false),
                c("copiloto-completo-2.0.1-teste.45-b45.apk", true),
                c("copiloto-limpo-2.0.1-teste.45-b45.apk", true));
        checar(AtualizacaoEscolha.melhor(lista, "completo", 30, false).build == 40, "estavel ignora teste");
        checar(AtualizacaoEscolha.melhor(lista, "completo", 30, true).build == 45, "canal de teste pega o mais novo");
        checar(AtualizacaoEscolha.melhor(lista, "limpo", 30, true).sabor.equals("limpo"), "nunca troca de sabor");
        checar(AtualizacaoEscolha.melhor(lista, "completo", 45, true) == null, "nada mais novo que o instalado");
        if (falhas > 0) { System.out.println(falhas + " de " + total + " falharam"); System.exit(1); }
        System.out.println("ok: " + total + " testes Java passaram");
    }
}
