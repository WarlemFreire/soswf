import com.soswf.copiloto.Oferta;
import com.soswf.copiloto.Pisos;
import java.util.List;

/** Leitura do cartao de oferta com textos reais, sem Android. Ver testar-java.sh. */
public class OfertaTeste {
    static int falhas = 0, total = 0;

    static void checar(boolean ok, String nome) {
        total++;
        if (!ok) { falhas++; System.out.println("FALHOU: " + nome); }
    }

    static boolean perto(double a, double b) { return Math.abs(a - b) < 0.01; }

    public static void main(String[] a) {
        Pisos pisos = new Pisos(32, 40, 50, 0, 0.69);

        // Cartao real da Uber (print do motorista): embarque em "min", viagem em "minutos".
        Oferta real = Oferta.ler(List.of("UberX", "R$ 7,34", "R$1,63/km aprox.", "★ 4,89 (736)",
                "5 min (1.1 km)", "R. Dr. Barros Júnior, Santa Catarina, Nova Iguaçu",
                "10 minutos (3.4 km)", "Rua Marlene de Oliveira, 18, Santa Eugênia, Nova Iguaçu", "Selecionar"));
        checar(real != null, "cartao real e lido");
        checar(perto(real.valor, 7.34), "valor da corrida, nao o R$/km da tela");
        checar(perto(real.km, 4.5), "km soma embarque e viagem");
        checar(perto(real.minutos, 15), "\"10 minutos\" conta (era o bug: lia so 5 min)");
        checar(Oferta.julgar(real, pisos) == Oferta.Veredito.RECUSAR, "R$ 29/h abaixo do piso de R$ 32/h: RECUSAR");

        Oferta boa = Oferta.ler(List.of("R$ 25,00", "3 min (0,8 km)", "12 min (6,1 km)", "Aceitar"));
        checar(Oferta.julgar(boa, pisos) == Oferta.Veredito.OTIMA, "R$ 100/h: OTIMA");
        Oferta media = Oferta.ler(List.of("R$ 14,00", "6 min (1,9 km)", "15 min (5,0 km)", "Aceitar"));
        checar(Oferta.julgar(media, pisos) == Oferta.Veredito.BOA, "R$ 40/h: BOA");
        Oferta horas = Oferta.ler(List.of("R$ 120,00", "8 min (2 km)", "1 hora (60 km)"));
        checar(perto(horas.minutos, 68), "hora por extenso conta 60 min");
        Oferta milhar = Oferta.ler(List.of("R$ 1.250,00", "10 min (5 km)", "2 horas (150 km)"));
        checar(perto(milhar.valor, 1250), "milhar com ponto");
        checar(Oferta.julgar(Oferta.ler(List.of("R$ 3,00", "10 min (5 km)")), pisos) == Oferta.Veredito.RECUSAR,
                "abaixo do custo por km: RECUSAR");
        checar(Oferta.julgar(real, new Pisos(0, 0, 0, 0, 0.69)) == Oferta.Veredito.SEM_BASE, "sem faixa medida: SEM_BASE");
        checar(Oferta.ler(List.of("Ganhos de hoje R$ 180,00")) == null, "sem km nao e oferta");

        if (falhas > 0) { System.out.println(falhas + " de " + total + " falharam"); System.exit(1); }
        System.out.println("ok: " + total + " testes Java passaram");
    }
}
