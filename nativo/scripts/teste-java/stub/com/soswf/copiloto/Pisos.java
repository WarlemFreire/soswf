package com.soswf.copiloto;

/** So para os testes sem Android: os campos que Oferta.julgar le, sem SharedPreferences. */
public final class Pisos {
    public double pisoHora, idealHora, otimoHora, pisoKm, custoKm;

    public Pisos(double pisoHora, double idealHora, double otimoHora, double pisoKm, double custoKm) {
        this.pisoHora = pisoHora; this.idealHora = idealHora; this.otimoHora = otimoHora;
        this.pisoKm = pisoKm; this.custoKm = custoKm;
    }

    public boolean temFaixaDeHora() { return pisoHora > 0 && idealHora > 0 && otimoHora > 0; }
}
