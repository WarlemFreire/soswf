# Copiloto

Assistente de jornada para motorista de aplicativo. Roda no navegador, instala
como app (PWA), funciona 100% offline e não manda dado nenhum para lugar nenhum.

**Endereço:** `/copiloto/` no mesmo site. Sem link no menu — só quem sabe o
endereço chega.

## O que o app faz

- Abrir e fechar jornada (odômetro do painel só duas vezes por dia)
- Checkpoint parcial de saldo: Uber, 99, inDrive e avulsos (frete/particular)
- R$/hora e R$/km ao vivo, com semáforo por período do dia
- Linha de break-even no medidor de R$/km
- Barra de meta tripla (mínima / ideal / ótima) e projeção de horário
- Pausas com motivo, descontadas automaticamente do tempo ativo
- Odômetro digitado na abertura e no fechamento (e opcionalmente nos checkpoints)
- Métricas em três escalas: dia, bloco recente e trecho
- Várias jornadas no mesmo dia, com linha de base por plataforma
- Abastecimento com custo de energia medido de bomba a bomba
- Modo noturno automático, modo dirigindo, wake lock, vibração e leitura em voz alta
- Desfazer de 8 segundos em todo registro — o app nunca pergunta "tem certeza?"
- Registro granular de corrida, com cronômetro por GPS que mede km, duração,
  deslocamento até o passageiro e espera desde a corrida anterior
- Saída no formato exato da planilha de histórico (ver abaixo)
- Backup em JSON e exportação em CSV (dias, registros, pausas e corridas)
- Prontuário do carro: plano de manutenção que vence pelo odômetro das jornadas,
  serviços feitos e sintomas, com alerta na tela Agora (ver "Manutenção")

Fases seguintes: abastecimento com consumo real, alertas determinísticos,
contexto (clima/trânsito) e os dashboards de análise.

## A planilha

O app alimenta a planilha `Historico_Corridas_Uber1.xlsx` sem substituí-la.

**Copiar as corridas** (no fechamento do dia ou em Ajustes) põe na área de
transferência linhas tabuladas nas colunas **A–I da aba Corridas**:

```
Data · Hora · Plataforma · Valor · Dinâmico · KM · Tempo (min) · Origem · Destino
```

Cola-se na primeira linha vazia, na coluna Data. As colunas J–M já têm fórmula
até a linha 1000 e se recalculam sozinhas, assim como o Resumo Diário e o
Dashboard — por isso a exportação para em Destino, para não sobrescrever nada.
O separador decimal é configurável (vírgula por padrão), com prévia da linha
antes de copiar: número colado como texto zera as fórmulas sem avisar.

**As Horas Ativas** do Resumo Diário aparecem no fechamento com um botão de
copiar — o app mede esse número descontando as pausas, coisa que a planilha
não tem como saber.

O caminho é copiar/colar em vez de baixar arquivo porque baixar um CSV e
importar no Sheets pelo celular é sofrido; colar tabulado divide as colunas
sozinho e deixa a planilha interpretar os números no idioma dela.

### O que o app registra e a planilha não tem

| campo | por quê |
|---|---|
| KM de deslocamento | quanto rodou só para buscar o passageiro |
| R$/km real | valor ÷ (km da corrida + deslocamento) — responde de verdade se compensou |
| Espera (min) | tempo ocioso desde a corrida anterior |
| Custo e líquido por corrida | usando o custo por km calibrado |
| Coordenada de origem | análise por zona sem digitar bairro |

Sai tudo em **CSV completo das corridas**, nos Ajustes.

### Checkpoints e corridas juntos

As duas coisas convivem, mas nunca somam: quando existem checkpoints de saldo,
eles mandam — vêm do total da própria plataforma. As corridas só respondem pelo
bruto do dia quando não há checkpoint nenhum (caso do histórico importado).
Quando os dois existem, o app compara e avisa se faltou lançar corrida.

## Três escalas, três perguntas

| escala | responde | denominador de tempo |
|---|---|---|
| **Dia** | vou bater a meta? | tempo ativo até agora |
| **Bloco** (2h, ajustável) | este pedaço está valendo? | do checkpoint-âncora ao último |
| **Trecho** | o último pulso | entre os dois últimos checkpoints |

O tile mostra o bloco como número grande, com o dia na linha de baixo. A cor do
semáforo é o que se lê de relance, e ela precisa dizer *como estou agora*: média
acumulada tem memória, e na oitava hora já está quase toda decidida pelo passado
— um começo fraco faz o dia inteiro parecer ruim mesmo quando o pedaço atual
está ótimo, e o contrário também.

A janela é deslizante, não bloco fixo de relógio: bloco fixo reseta a cada duas
horas e, com checkpoint a cada 1–2h, ficaria vazio boa parte do tempo. O tempo
do bloco é medido até o último checkpoint, não até agora — o dia é ritmo (hora
ociosa conta contra a meta), o bloco é desempenho medido.

## O dinheiro tem uma fonte de verdade só

O saldo do dia é o **fold sobre a linha do tempo do dia**: cada evento é uma
leitura do que a plataforma mostrava naquele instante, e o saldo é sempre o
último valor lido de cada plataforma mais os avulsos. Nunca uma soma de
pedaços.

```
plataforma  →  o número novo SUBSTITUI o anterior   (o app dela mostra o dia)
avulso      →  o número novo SOMA                   (é o valor da corrida)
```

Abrir uma jornada declara onde o dia estava naquele momento, e essa declaração
entra na linha do tempo como mais uma leitura. Como ela tem o mesmo instante da
abertura, cai nos dois lados da subtração e se cancela:

```
saldo do dia     = último valor lido de cada fonte
ganho da jornada = saldo do dia agora − saldo do dia na abertura
```

Uma versão anterior mantinha duas contas paralelas — o total das jornadas
anteriores e a linha de base declarada — que precisavam concordar entre si.
Quando discordavam (bastava não confirmar a base ao abrir a segunda jornada), o
mesmo dinheiro entrava duas vezes e o dia aparecia com o dobro. Com uma conta só
isso é estruturalmente impossível, e a declaração de base virou opcional: se a
jornada anterior tem registros, o dia já sabe onde está.

A tela mostra a conta (`100 ao abrir + 10 nesta jornada`) para que um número
errado salte aos olhos na hora, em vez de virar uma noite de dado ruim.

## Manutenção

O prontuário do carro mora em **Ajustes → Manutenção do carro**. A conta está em
`js/manutencao.js` (pura, com testes) e a gravação em `js/prontuario.js`.

- **Vence pelo odômetro que já se digita.** O odômetro atual é a maior leitura
  conhecida: abertura e fechamento das jornadas, leituras importadas e km dos
  serviços. Cada item vence por km ou por meses, o que chegar primeiro, e fica
  "perto" com 10% do intervalo de km ou 30 dias.
- **Item sem intervalo é pendência**, como "reinstalar a termostática": fica
  pendente até ganhar um serviço.
- **Sintoma em sistema de segurança nunca espera.** Freio, direção, pneus,
  suspensão, vazamento de combustível ou gás e temperatura do motor: a resposta
  é sempre "inspecione antes de rodar", e o aviso fica na tela Agora até ser
  marcado como resolvido, mesmo com a jornada aberta.
- **Sintoma é cruzado com o histórico.** Ao registrar um barulho no freio, a
  folha mostra na hora há quantos km foi a última pastilha e se a inspeção
  venceu. A regra nasceu de uma pastilha que caiu com a inspeção vencida e o
  ronco classificado como "dá para esperar".
- **O mesmo CSV do app OBD do Etios** (`tipo,id,nome,data,km,intervalo_km,
  intervalo_meses,custo,local,obs,ref_km_app`). Importar substitui itens do
  plano com o mesmo id, aplica as linhas `remover` e não duplica serviço nem
  leitura. O prontuário também vai no backup JSON.

## Abastecimento

O custo de energia por km é medido de bomba a bomba, na convenção de tanque
cheio: a distância conta do primeiro ao último abastecimento, e o gasto conta do
segundo em diante — o combustível do primeiro foi queimado antes da medição.
A partir do segundo abastecimento com odômetro, o valor medido substitui a
semente das configurações e **todo o histórico é recalculado**, porque o app não
armazena nada que consiga recalcular.

Consumo separado por combustível (km/m³, km/l) só sai quando dois abastecimentos
seguidos são do mesmo tipo. Num carro bicombustível que alterna no meio do
trajeto isso é impossível de medir com exatidão, e o app não finge que dá — o
custo por km agregado, que não precisa separar nada, é o número confiável.

## Os números que o app usa

Calibrados sobre a operação real do motorista — 10h de rua, 200 km, R$ 350
brutos num dia típico — e todos editáveis em Ajustes.

| | valor |
|---|---|
| Metas do dia (bruto) | 280 / 350 / 450 |
| Faixa de R$/hora | piso 32 · ideal 40 · ótimo 50 |
| Energia | GNV R$ 4,30/m³ a 10 km/m³ (95% do rodado) |
| Desgaste | R$ 0,25/km |
| Break-even | **R$ 0,69/km** (até o segundo abastecimento medir o real) |

As faixas de R$/km por período são do **rendimento da jornada** (contando km
vazio), não da corrida ofertada — são coisas diferentes, e as tabelas genéricas
de mercado (1,80 a 7,00 R$/km) descrevem a segunda. Aplicadas à primeira,
deixariam o semáforo vermelho o dia inteiro.

| Período | piso | ideal | ótimo |
|---|---|---|---|
| Manhã 06–12 | 1,45 | 1,70 | 2,00 |
| Tarde 12–18 | 1,55 | 1,80 | 2,15 |
| Noite 18–22 | 1,70 | 2,00 | 2,40 |
| Pico 22–02 | 1,90 | 2,30 | 2,80 |
| Madrugada 02–06 | 1,70 | 2,00 | 2,40 |

## Checkpoint parcial

Ler o saldo de três apps a cada checkpoint levaria mais de um minuto — inviável
dirigindo. Em vez disso, cada plataforma guarda seu próprio último valor
conhecido com o próprio horário, e o motorista atualiza só a que mexeu:

```
Uber .......... R$ 187,40   14:32   ← acabou de atualizar
99 ............ R$  42,00   11:05   ← valor antigo, ainda válido
inDrive ....... R$   0,00     —
avulso ........ R$  80,00   13:10   ← incremento, não saldo
                ─────────
SALDO DO DIA .. R$ 309,40
```

Avulsos somam; saldos de plataforma substituem. Quando o total cai (estorno,
cancelamento, ou valor digitado no chip errado), o app pergunta — é a única
confirmação do app inteiro.

## Estrutura

```
copiloto/
  index.html            casca do app e navegação
  sw.js                 service worker (cache-first de tudo)
  manifest.webmanifest
  css/copiloto.css
  js/
    metrics.js          o cérebro: puro, determinístico, sem DOM
    config.js           faixas, metas e custos
    db.js               IndexedDB sem dependências
    store.js            estado da jornada e ações
    geo.js              km por GPS e wake lock
    keypad.js           teclado numérico próprio
    feedback.js         vibração, voz e o toast com desfazer
    export.js           backup JSON e CSV
    ui.js               helpers de DOM e folhas deslizantes
    tela-*.js           as telas
  icons/gerar-icones.py gera os PNGs do PWA (sem dependências)
  test/
    metrics.test.mjs    testes do cérebro
    check.sh            checagem de sintaxe dos módulos
```

Sem framework, sem build step, sem CDN — o mesmo padrão do resto do repositório,
e um requisito de verdade: um app que precisa funcionar sem rede não pode
depender de nada carregado de fora.

## Rodando os testes

```sh
node copiloto/test/metrics.test.mjs   # cálculos
copiloto/test/check.sh                # sintaxe dos módulos
```

## Limites conhecidos

- **Os dados vivem só neste aparelho.** Exporte um backup de tempos em tempos —
  se o celular sumir, o histórico vai junto.
- **R$/km é sempre agregado.** O odômetro é um só; não há como separar quantos
  km foram de Uber e quantos foram de 99.
- **Não existe medição de km por GPS.** Havia, e mediu menos da metade da
  distância real na primeira noite de uso. A causa não tem conserto no
  navegador: o motorista passa a jornada com o app da plataforma em primeiro
  plano, e o Android suspende o `watchPosition` de uma aba que não está visível.
  Não há geolocalização em segundo plano na web, e service worker não acessa
  geolocation. O GPS ficou com uma função só, que não depende de continuidade:
  uma leitura pontual no instante do registro, para marcar a zona.
- **Sem odômetro digitado não há km**, e o R$/km mostra "—". É de propósito:
  melhor não ter número do que ter um inventado. O odômetro no checkpoint é
  opcional e é o que destrava o R$/km do bloco.
- **O km de deslocamento por corrida morreu junto com o GPS contínuo.** Sobra a
  versão diária: odômetro do dia menos a soma dos km das corridas.
- **O líquido é estimado**, calculado pelo custo por km configurado. A fase
  seguinte troca a estimativa pelo consumo real medido entre abastecimentos.
- **Dias importados da planilha não têm odômetro nem horas trabalhadas.** Eles
  ficam de fora das médias de R$/km, e só entram na média de R$/hora quando a
  coluna Horas Ativas estava preenchida. É de propósito: o intervalo entre a
  primeira e a última corrida do dia não é jornada trabalhada, e usar isso como
  denominador inventaria um número.
