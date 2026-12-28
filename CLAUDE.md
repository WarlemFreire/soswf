# Copiloto — memória de continuidade

Arquivo lido automaticamente pelo Claude Code ao abrir este repositório.
Atualize no fim de cada sessão de trabalho.

## Quem é o usuário e como trabalhar
- Motorista de aplicativo (Uber/99) que usa o Copiloto no dia a dia num Motorola.
- Responder em português. Ser cético e sistemático, sempre com dados reais; não bajular.
- Gosta de decisões em enquete clicável (AskUserQuestion).
- Nunca criar PR sem pedido. Push só em `claude/fusao-rota500`; `main` só com aprovação.
- Dados pessoais do backup (corridas, valores, placas) nunca vão para repositório, fixtures ou logs.
- Senha da chave de assinatura: só no Secret `COPILOTO_KEYSTORE_PASSWORD` (mesma do Rota 500). Nunca no código.

## Histórico das decisões
- O Rota 500 (repo WarlemFreire/Rota-500, Android Java nativo, pacote br.com.soswf.rota500)
  chegou à 0.9 e **não evolui mais**: o OCR dele nunca funcionou no aparelho.
- O Copiloto é a base. Fusão "o melhor dos dois" feita na branch `claude/fusao-rota500`:
  - Jornada esquecida (vinda do Rota 500) portada para o nativo do Copiloto.
  - Botão "Buscar atualizações" instalando APK das Releases.
  - Chave de assinatura fixa (reinstalação uma última vez; depois só atualiza).
  - Jornada esquecida é encerrada ao abrir o app (com toast "desfazer").
- Regra do dinheiro: saldo de plataforma **substitui**, avulso **soma**; saldos são total do dia.

## Arquitetura
- `copiloto/`: PWA (ES modules, IndexedDB, sem build). IndexedDB é a fonte da verdade.
- `nativo/`: casca Capacitor 7, applicationId `com.soswf.copiloto`, minSdk 23, compileSdk 35,
  AGP 8.7.2, Gradle 8.11.1. Sabores: `limpo` e `completo` (Copiloto+, semáforo de ofertas por
  AccessibilityService + sobreposição).
- Plugins próprios registrados em cada `MainActivity` (registerPlugin antes de super.onCreate):
  `Jornada`, `Atualizacao` (+ `Semaforo` no completo).
- Armadilha: `PluginCall.getLong` só aceita Long → ler números via `getData().opt` + `Number`.

### Jornada esquecida (nativo, `nativo/android/app/src/main/java/com/soswf/copiloto/`)
- `JornadaRegras` (puro, testável): 1 h ativo sem ganho ou 2 h de pausa → pergunta; 3 sem
  resposta → encerra. Fim presumido: início da pausa / último ganho / início + 1 h. Escala 1..60
  (60 = simulação, 1 min = 1 h).
- `JornadaEstado` (SharedPreferences `copiloto_jornada`): retrato enviado pelo app + pendências.
- `JornadaVigia`: notificação permanente 7101 (cronômetro, Pausar/Retomar/Encerrar),
  perguntas 7102 (canal alto, vibra sem som), aviso 7103; alarme setAndAllowWhileIdle 5 min
  (1 min na simulação).
- `JornadaReceiver`: alarme, boot, atualização do pacote. `JornadaPlugin`: atualizar, pendencias, permissao.
- Web: `js/retrato-jornada.js`, `js/jornada-nativa.js` (aplica pendências), `store.js`
  (`fecharJornada({horaFim})`, `versaoDaJornada` contra corrida da carga inicial).

### Atualização pelo app
- `AtualizacaoEscolha` (regex `^copiloto-([a-z]+)-.+-b(\d+)\.apk$`, escolhe por sabor/build/canal)
  e `AtualizacaoPlugin` (consulta releases de WarlemFreire/soswf, instala via PackageInstaller).
- `js/atualizacao.js`: seção em Ajustes (versão, "Receber versões de teste", "Simular jornada
  esquecida", Buscar atualizações). `config.js`: `canalTeste: true`, `simularVigia: false`.

### Ajustes
- `js/tela-config.js` em acordeão (blocos fechados que expandem): Metas e ritmo, Carro e
  combustível, Plataformas, Semáforo, No carro, Aparência, Assistente, Dados/backup/planilha,
  Atualização e testes (só no APK). CSS `.acordeao*` em `css/copiloto.css`.

### Semáforo: como classifica
- `Oferta.julgar` (Java) só compara: custo/km → RECUSAR; R$/h < piso → RECUSAR; ≥ ótimo e
  R$/km ≥ pisoKm → ÓTIMA; ≥ ideal → BOA; senão FRACA. Escala de CORRIDA OFERTADA.
- Os cortes vêm de `semaforo.cortesAgora` (JS). Modo `semaforoModo`: `auto` = percentis 30/55/80
  das ofertas da faixa horária (mín. 12), caindo em `semaforoManual` enquanto não há amostra;
  `manual` = sempre `semaforoManual` ({pisoHora, idealHora, otimoHora, pisoKm}). Editável em
  Ajustes › Semáforo › "Como classifica".
- Leitura: `SemaforoService.colher()` varre TODAS as janelas (`getWindows()`, precisa de
  `flagRetrieveInteractiveWindows`) e fica com a de app de corrida que tem cartão — a oferta
  pode vir em janela flutuante sobre Waze/Maps. Sem janelas, cai na janela ativa.
- Marcas de vida (só horário + pacote, nunca texto, sempre ligadas): `Diagnostico.marcar*`
  → `estado()` devolve servicoEmPe/ultimoEvento/ultimoCartao/ultimaOferta/ultimoSelo.
  Ajustes › Semáforo › "O que o leitor viu" mostra onde a corrente para.
- `semaforo.iniciar()` reenvia `ligar(true)` ao Android: a config manda na flag nativa.

### Plano do dia (meta repartida pelos turnos)
- `rotina.metas[dia]` = meta bruta do dia (sem ela, vale `metaIdeal` dos Ajustes); bloco "Rodar"
  pode ter `meta` manual. `normalizar` preserva os dois.
- `js/plano-dia.js` (puro): `planoDoDia` reparte a meta pelo R$/h histórico de cada hora
  (`js/taxas-hora.js`, com mínimo de 1 h por hora e 3 h no geral); `acompanhar` compara caixa
  real × esperado e redistribui o que falta; `avisosParaAgendar` gera os marcos de hoje e amanhã.
- Aba Rotina (teste.54+): LER por padrão = tabela Hora|Bloco|Meta(+R$/h)|Caixa, sem botões; "✏️ Editar" liga `editando` e mostra a agenda (teste.52+): 7 botões de dia em cima, o dia aberto embaixo, blocos em
  sequência com −/+ de 15 min que empurram os seguintes (`rotina.mudarDuracao`, `deslocarDia`,
  `acrescentar`, `removerBloco`, `descerBloco`). Grade e linha do tempo de arrastar foram
  removidas (usuário achou "horrível de programar"). Toque no bloco = tipo e meta (histórico/à mão).
- Plano combinado (`rotina.rotinaModelo`, 7 dias, R$ 500) aplicado uma vez no início do app
  (`planoCombinadoAplicado`; rotina anterior em `rotinaAnterior`, toast com desfazer). Tela principal: cartão do turno (caixa, deveria ter,
  adiantado/atrasado, exige/h, próxima pausa, meta batida).
- Nativo: `PlanoRegras` (puro, testado) + `PlanoAvisos` (alarme exato quando permitido, canal
  `copiloto_plano`, IDs 7110/7111), `JornadaPlugin.agendarPlano`. Só avisa com jornada aberta.
  Config `avisosPlano` (Ajustes › No carro).
- Dados reais do backup (33 jornadas): R$/h com pausas ≈ manhã 38, tarde 40, noite 39, pico 48.
  Usuário quer R$ 500 brutos/dia em 16 h de volante (9h–3h, 4 turnos, almoço/GNV/jantar).

### Livre / em corrida e alerta de espera (nativo, `EsperaVigia` + `EsperaRegras`)
- Um botão na notificação da jornada (7101) alterna 🚗 Em corrida ⇄ ✅ Livre sem abrir o app; o título mostra o estado e a hora.
- Relógio da espera: conta livre (parado ou rodando); para em corrida, na pausa da jornada e nas pausas do plano. Recomeça ao tocar em Livre, ao abrir/retomar e ao lançar ganho.
- `exige = (meta do plano − caixa) ÷ rua restante no plano`. Caixa = saldo do dia + estimativa das corridas (duração × exige no início dela); lançar total troca a estimativa pelo real e volta a livre.
- Aviso (canal de perguntas, ID 7120) quando `min livre × exige ÷ 60` passa de `esperaPasso` (R$ 10); piso 5 min, teto 20 min; repete a cada +R$ 10. Sem aviso com exige 0 (meta batida/fim do plano).
- Esquecimento (ID 7121): em corrida há 90 min, ou parado 10 min pelo GPS (`movimentoEm` do retrato) → [Livre] [Ainda em corrida].
- O app manda `rua`/`pausas`/`esperaLigada`/`esperaPasso` em `agendarPlano`. Config: `esperaAlerta`, `esperaPasso` (Ajustes › No carro).

### Nuvem (`nuvem.js`, Supabase da VPS)
- Cópia principal em `supabase.soswf.com.br` (Supabase self-hosted na VPS, rede `soswf-rede`,
  gateway `supabase-envoy:8000`, HTTPS pelo Nginx Proxy Manager). Tabela genérica
  `public.copiloto_itens (user_id, loja, chave, dados jsonb, apagado, alterado_em, versao)`,
  RLS por `auth.uid()`, sem DELETE (lápide). Esquema: `copiloto/nuvem/schema.sql` (idempotente).
- Local-first: o IndexedDB continua sendo onde se grava (funciona sem sinal). `db.js` v8 tem a store
  `sync_fila`; `put/putVarios/remover/limpar` marcam (loja, chave, em) **na mesma transação**, só
  com a conta ligada (`ligarFila`). O que vem da nuvem grava com `{ semFila: true }`.
- `sincronizar()`: no 1º login enfileira tudo do aparelho (vence a nuvem nos itens que ele tem);
  sobe a fila em lotes de 300 (upsert `on_conflict=user_id,loja,chave`); desce `versao > cursor`.
  Conflito: vence o maior `alterado_em` (trigger no banco + `deveAplicar` no app).
- Login por e-mail e senha (cadastro aberto desligado; a conta é criada pelo admin). A chave no
  código é a pública (anon). SMTP do Supabase é o falso de fábrica: não há e-mail de recuperação.
- "Apagar todos os dados" com a nuvem ligada apaga também na nuvem (lápides).

### Botão flutuante (`BolhaServico`, main)
- Com a jornada aberta e "Sobrepor a outros apps" concedido. Toque abre o app; segurar abre a flor (alternar Em corrida/Livre ou Retomar, e Registrar); arrastar gruda na borda; arrastar até o X esconde até a próxima jornada (`escondidaEm`).
- Serviço em primeiro plano `specialUse` cuja notificação É a 7101 (`JornadaVigia.notificacao`); `onDestroy` destaca a notificação se a jornada segue aberta. Android 12+ pode recusar iniciar com o app fechado: volta ao abrir o app.
- Cor: verde + minutos livre, laranja depois do 1º alerta, azul em corrida, cinza em pausa (☕ pausa do plano). Config `bolhaFlutuante`.

### Manutenção do carro (prontuário)
- `js/manutencao.js` (puro, testado): plano padrão (17 itens), vence por km OU meses (o que vier
  antes); atenção ≤10% do km ou ≤30 dias; item sem intervalo = PENDENTE. Sistemas críticos
  (freio, direção, pneus, suspensão, vazamento, temperatura) → "inspecione antes de rodar".
  Todo sintoma é cruzado com o histórico (km desde o último serviço do sistema).
- `js/prontuario.js`: stores `manutencao_plano/servicos/sintomas/leituras` (DB_VERSION 7).
  Odômetro = maior leitura entre jornadas, leituras e serviços.
- `js/tela-manutencao.js`: Ajustes › Manutenção do carro › Abrir prontuário; cartão na tela
  Agora (parado: tudo vencido; rodando: só segurança). CSV no formato do app obd2
  (`tipo,id,nome,data,km,intervalo_km,intervalo_meses,custo,local,obs,ref_km_app`).
- `js/prontuario-carga.js`: registros do carro pré-carregados a pedido do usuário (só item, km e
  data; nunca valores nem oficinas — o repo é público). Entra uma vez por `VERSAO_CARGA`
  (config `prontuarioCarga`); para acrescentar, some linhas e suba a versão.
- **Fonte da verdade do histórico do carro:** Google Drive, pasta "Etios 2018 - Manutenção"
  (Doc "Etios - Prontuário de manutenção (editável)", 19/11/2026, e o CSV consolidado
  "Etios - Prontuário consolidado 2026-12-21.csv", com valores). Nunca deixar dado do carro só
  no scratchpad: ele some quando o container é trocado (já aconteceu em 21/12/2026).
- Origem: pastilha dianteira direita caiu em 15/12/2026 com 9.856 km de uso; inspeção estava vencida.

## Versões e CI
- versionCode = `github.run_number`; versionName `2.0.0`, `2.0.0-teste.N` (commit com
  `[publicar-teste]`), `2.0.0-dev.N`. Tags `copiloto-v…`; assets `copiloto-<sabor>-<versão>-b<N>.apk`.
- `.github/workflows/apk.yml`: build assinado + Release (mantém as 5 últimas de teste).
- `.github/workflows/simulacao.yml`: emulador API 34 (commit com `[simular]` ou dispatch).
  Scripts em `nativo/scripts/simulacao/` (CDP no WebView do APK debug, dumpsys notification,
  app falso com pacote `com.ubercab.driver`).
- Chave: `nativo/android/assinatura/copiloto.p12` (SHA-256 58:48:6A…BD:F5), alias `copiloto`.
- Releases publicadas: teste.43, teste.44, **teste.49** (a mais recente).

## Testes
- `copiloto/test/check.sh` → 311 testes JS + 54 Java (`nativo/scripts/testar-java.sh`, sem Android).
- Simulação no emulador: jornada 6/6, semáforo 4/4 passando.

## Bugs já corrigidos (não regredir)
- `Oferta.MINUTOS` não lia "10 minutos" (semáforo dava ÓTIMA R$88/h para corrida de R$29/h).
- 99 Motorista não vigiado: faltava `com.app99.driver` em `semaforo_acessibilidade.xml`.
- Corrida da carga inicial apagando jornada recém-aberta.
- `append(null)` em Ajustes na web.

## Instalação no aparelho (Play Protect)
- A proteção contra fraude (Brasil) bloqueia sideload com Acessibilidade + sobreposição:
  desligar "Verificar apps com o Play Protect" só durante a instalação; depois, nas
  informações do app, "Permitir configurações restritas" para ligar a Acessibilidade.

## Pendências
0. Usuário importar no prontuário os CSVs de manutenção (enviados no chat, fora do repo).
1. Usuário testar a teste.49 no celular real: atualização pelo botão, notificação da jornada,
   semáforo lendo cartões reais da Uber e da 99 (nunca confirmado em aparelho real).
2. Com aprovação, levar `claude/fusao-rota500` para `main` e publicar 2.0.0 estável.
3. Limite conhecido: com ≥3 notificações agrupadas, a pergunta da jornada fica recolhida na cortina.
4. Nuvem: falta o registro DNS `supabase` → 5.189.180.63 (usuário, na Hostinger), o proxy HTTPS no
   NPM. Backup diário já roda: container `copiloto-backup` (docker:cli, sono de 24 h) grava
   `~/backups/copiloto/copiloto-*.sql.gz` na VPS e guarda 30 dias (o usuário `agente` não tem crontab).
