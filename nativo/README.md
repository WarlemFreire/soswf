# Copiloto nativo (Android)

Casca nativa do Copiloto. **O app continua sendo o de `../copiloto`** — este
diretorio nao tem logica de produto nenhuma, so o necessario para empacotar
aquele app num APK.

Capacitor 7. O app vai inteiro dentro do APK, entao funciona offline por
construcao — nao aponta para `soswf.com` nem para nenhum servidor.


## Pegar o APK e atualizar

**Pelo proprio app (depois da primeira instalacao):** Ajustes -> Atualizacao do
app -> **Buscar atualizacoes**. Ele baixa o APK do mesmo sabor (Copiloto ou
Copiloto+) e abre o instalador do Android. **Atualizar por cima mantem todo o
historico** (o IndexedDB). Com "Receber versoes de teste" ligado, oferece tambem
as versoes de teste.

**Pelo GitHub:** aba **Releases** do repositorio (tags `copiloto-v...`), ou aba
**Actions** -> workflow **APK** -> a execucao -> **Artifacts**.

Como as versoes sao publicadas:

| Onde | Versao | Publicacao |
|---|---|---|
| `main` | `2.0.0` | Release estavel, so quando `versaoBase` muda |
| branch `claude/**` com `[publicar-teste]` no commit | `2.0.0-teste.N` | Release de teste; ficam as 5 mais recentes |
| o resto | `2.0.0-dev.N` | so artefato |

O versionCode e o numero da execucao do build (`N`), sempre crescente: qualquer
versao mais nova instala por cima da anterior.

### Chave fixa (por que atualizar nao apaga mais os dados)

O Android so instala uma atualizacao por cima se ela vier assinada com a mesma
chave. Antes, cada APK do CI saia assinado com uma chave de debug gerada na hora,
diferente a cada build -- e atualizar exigia desinstalar, o que apaga o
historico. Agora os APKs publicados usam `android/assinatura/copiloto.p12`.

A chave fica no repositorio de proposito, protegida por uma senha aleatoria de
40 caracteres que **nao** esta aqui: ela mora so no Secret
`COPILOTO_KEYSTORE_PASSWORD` (Settings -> Secrets and variables -> Actions).
Sem o Secret o build continua, mas sai em debug e nao publica nada. Guarde a
senha fora do GitHub: sem ela nao ha como publicar uma versao que instale por
cima.

**Uma unica reinstalacao.** A primeira versao com a chave fixa nao instala por
cima de um APK antigo (chave de debug). Uma vez so: Ajustes -> exportar backup,
desinstalar, instalar a nova, Ajustes -> importar backup. Dali em diante,
"Buscar atualizacoes".


## Notificacao da jornada e jornada esquecida

Vindo do Rota 500 (`src/main/java/.../Jornada*.java`):

- Enquanto a jornada esta aberta, uma notificacao fica na barra com o tempo
  ativo correndo e o saldo do dia, e os botoes Pausar/Retomar e Encerrar.
  Arrastada para fora, volta.
- Um alarme do Android (~5 min, funciona com o app fechado) pergunta "Ainda
  trabalhando?" apos 1 h ativa sem ganho, ou "Ainda em pausa?" apos 2 h de pausa.
  Vibra, sem som.
- Tres perguntas sem resposta: a jornada e dada como esquecida. O nativo nao
  alcanca o IndexedDB, entao so guarda o horario presumido (ultimo ganho, ou
  inicio da pausa); o app fecha a jornada nesse horario quando abrir, com
  desfazer.
- Depois de reiniciar o celular ou atualizar o app: aviso de que a jornada
  continua aberta e o GPS parou.

As regras sao puras (`JornadaRegras.java`) e testadas sem Android:
`sh scripts/testar-java.sh` (o `copiloto/test/check.sh` ja roda).


## Simulacao num Android de verdade

`.github/workflows/simulacao.yml` sobe um emulador Android 14 no GitHub e roda
`scripts/simulacao/rodar-tudo.sh` (~15 min). So roda com `[simular]` na mensagem
do commit numa branch `claude/**`, ou em Actions -> Simulacao -> Run workflow.

- **Jornada esquecida** (modo 1 min = 1 h): abre jornada pelo depurador do
  WebView, confere nas notificacoes do proprio Android a jornada aberta, o aviso
  depois de atualizar, "Ainda trabalhando?" com o app fechado, o encerramento
  por inatividade e, ao reabrir, o fechamento no horario do ultimo ganho.
- **Semaforo**: um app de mentira (`scripts/simulacao/uber-falso`, pacote do
  Uber Driver) mostra cartoes de oferta com texto real; confere o veredito de
  cada um e guarda o print do selo.

Relatorio no resumo da execucao; prints em Artifacts.


## Trazer os dados do PWA para o app

O APK e uma origem diferente do site, entao ele **comeca vazio** — o historico
que esta no navegador nao aparece nele sozinho. A passagem e manual, uma vez:

1. No PWA (navegador): Ajustes -> exportar backup (arquivo `.json`)
2. No APK: Ajustes -> importar backup -> escolher aquele arquivo

Depois disso o app nativo passa a ser o oficial. Vale exportar um backup antes
de qualquer atualizacao grande, porque desinstalar o APK apaga tudo.


## Estrutura

    nativo/
      capacitor.config.json    id (com.soswf.copiloto), nome, webDir
      package.json             scripts
      scripts/
        copiar-web.mjs         monta www/ a partir de ../copiloto
        gerar-icones-android.py  mipmaps a partir do icone do PWA
      www/                     GERADO, fora do git. Nunca editar a mao.
      android/                 projeto Android (este vai para o git)


## Comandos

    npm install          uma vez
    npm run web          monta www/ a partir de ../copiloto
    npm run sync         web + cap sync android
    npm run apk          sync + gradlew assembleDebug   (precisa do Android SDK)

O APK local sai em `android/app/build/outputs/apk/debug/app-debug.apk`.

Para regerar os icones depois de mexer no desenho do icone do PWA:

    python3 scripts/gerar-icones-android.py


## Decisoes que valem saber

**`www/` e sempre derivado.** Nunca editar nada dentro dele: a proxima
`npm run web` apaga a pasta inteira. Mexer no app e mexer em `../copiloto`.

**O service worker fica de fora do APK.** Dentro do app os arquivos ja estao
no aparelho, entao um cache-first nao adiciona offline nenhum e cria um jeito
de servir arquivo velho depois de atualizar. `copiar-web.mjs` nao copia
`sw.js`, e `app.js` nao registra service worker quando roda nativo.

**Exportar backup usa a folha de compartilhamento, nao download.** O WebView do
Android ignora `<a download>`: o toque simplesmente nao faria nada. Em
`copiloto/js/plataforma.js`, quando roda nativo, o arquivo e escrito no cache
do app e aberto no compartilhamento (Drive, WhatsApp, Arquivos). Cache de
proposito: nao exige permissao de armazenamento.

**Retrato fixo e abertura escura.** `screenOrientation="portrait"` porque o app
e de uma mao, e o tema de abertura usa o mesmo `#0b0f14` do app para nao dar
clarao branco entre o toque no icone e a primeira tela.

**Permissoes:** `VIBRATE`, `INTERNET` (o WebView exige; rede so no assistente opcional e
no botao de atualizacao), `POST_NOTIFICATIONS` e `RECEIVE_BOOT_COMPLETED` (jornada),
`REQUEST_INSTALL_PACKAGES` (atualizar pelo app), mais as de localizacao do GPS.

**Icone: o mesmo desenho do PWA.** `gerar-icones-android.py` reaproveita
`copiloto/icons/gerar-icones.py`, entao os dois nunca saem de sincronia.


## O que ainda e web, e precisa de plugin nativo

A casca nativa por si so nao liga os recursos que motivaram ir para o nativo.
Cada um destes e um passo separado:

- **GPS em background** (@capacitor/geolocation + servico em primeiro plano).
  E o que elimina o odometro manual. `copiloto/js/geo.js` hoje usa
  `navigator.geolocation`, que no WebView depende de plugin para funcionar.
- **Notificacao de sistema** (@capacitor/local-notifications). E o que permite
  a camada de avisos deterministicos: trecho fraco, esfriamento sustentado,
  janela de ouro, fadiga.
- **Manter a tela ligada** (plugin de wake lock). A API web nao existe no
  WebView.
- **Backup automatico.** Hoje o backup e 100% manual.

Ver `../copiloto/FUNCIONALIDADES.txt`, secao 14.1.


## Play Store, quando chegar a hora

A chave fixa ja existe (acima). Para a loja falta gerar um AAB
(`./gradlew bundleCompletoRelease`) e decidir se a chave da loja sera esta ou a
gerenciada pelo Google Play.
