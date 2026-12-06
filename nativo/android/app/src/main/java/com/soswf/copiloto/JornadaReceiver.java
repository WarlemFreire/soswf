package com.soswf.copiloto;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Tudo o que acorda o lado nativo da jornada sem o app aberto:
 * o alarme da vigia, o "Sim" da pergunta, a notificacao arrastada para fora,
 * o celular reiniciado e o app atualizado.
 */
public class JornadaReceiver extends BroadcastReceiver {
    static final String ALARME = "com.soswf.copiloto.JORNADA_ALARME";
    static final String SIM = "com.soswf.copiloto.JORNADA_SIM";
    static final String MOSTRAR_DE_NOVO = "com.soswf.copiloto.JORNADA_MOSTRAR";

    @Override
    public void onReceive(Context contexto, Intent intent) {
        String acao = intent == null ? null : intent.getAction();
        if (acao == null) return;
        switch (acao) {
            case ALARME:
                JornadaVigia.verificar(contexto);
                break;
            case SIM: {
                // "Ainda trabalhando? Sim": a contagem recomeca agora, sem abrir o app.
                JornadaEstado e = JornadaEstado.ler(contexto);
                e.confirmadoEm = System.currentTimeMillis();
                e.salvar(contexto);
                JornadaVigia.cancelar(contexto, JornadaVigia.ID_PERGUNTA);
                JornadaVigia.verificar(contexto);
                break;
            }
            case MOSTRAR_DE_NOVO: {
                // Jornada aberta e notificacao visivel sao a mesma coisa.
                JornadaEstado e = JornadaEstado.ler(contexto);
                if (e.aberta) JornadaVigia.mostrar(contexto, e);
                break;
            }
            case Intent.ACTION_BOOT_COMPLETED:
                JornadaVigia.avisarReinicio(contexto, false);
                break;
            case Intent.ACTION_MY_PACKAGE_REPLACED:
                JornadaVigia.avisarReinicio(contexto, true);
                break;
            default:
                break;
        }
    }
}
