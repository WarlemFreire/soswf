# Supabase na VPS

Instalação: `~/apps/supabase-os` (usuário `agente`), feita com o `setup.sh`
oficial, versão `self-hosted/v0.8.5`.

## O que roda

`db auth rest storage imgproxy meta studio api-gw`. Fica tudo no script
`soswf.sh`:

```
sh ~/apps/supabase-os/soswf.sh up | down | status | logs [serviço] | pull
```

Ficam de fora:
- **realtime** e **edge functions**: o app não usa.
- **supavisor**: publicava o Postgres (5432/6543) para a internet.

## Rede

`docker-compose.soswf.yml` tira a porta publicada do gateway (Envoy) e coloca
ele na rede `soswf-rede`, a mesma do Nginx Proxy Manager. Nenhuma porta do
Supabase fica aberta no host.

Proxy Host no NPM:
- Domínio: `supabase.soswf.com.br`
- Destino: `http://supabase-envoy:8000`
- SSL: Let's Encrypt e Force SSL; Websockets ligados (o Studio usa)

Pela internet, o painel Studio fica na raiz do domínio, protegido por usuário
e senha (`DASHBOARD_USERNAME` e `DASHBOARD_PASSWORD` no `.env`).

## Configuração (.env)

- `DISABLE_SIGNUP=true`: ninguém se cadastra sozinho. Usuários (você e os
  técnicos) são criados no Studio, em Authentication > Add user.
- Cadastro por telefone desligado.
- `SITE_URL=https://soswf.com.br/os/`

Para ver as chaves (a chave anon vai no app, a service_role nunca sai da VPS):

```
cd ~/apps/supabase-os && sh run.sh secrets
```

## Esquema

`schema-os.sql`, uma cópia de `os/supabase/schema.sql`, aplicado com:

```
docker exec -i supabase-db psql -U supabase_admin -d postgres < schema-os.sql
```

Apagar um técnico que tem OS falha de propósito (chave estrangeira em
`ordens.autor`): o histórico não some. Para tirar o acesso, bloqueie o
usuário no Studio em vez de apagar.

## Teste da API

`sh teste-api.sh` cria um usuário temporário e confere: cadastro público
recusado, login, upsert de OS, upload de foto, leitura negada sem login.
No fim apaga tudo o que criou.
