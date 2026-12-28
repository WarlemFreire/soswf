-- Copiloto na nuvem (Supabase da VPS). Idempotente: pode rodar de novo.
-- Uma tabela genérica espelha as stores do IndexedDB: (loja, chave) -> dados.
-- O celular continua sendo o cache que funciona sem sinal; a nuvem é a cópia
-- principal. Conflito: vence a alteração mais recente (alterado_em, ms do app).
-- Apagar vira "apagado = true" (lápide) para o outro aparelho também apagar.

create sequence if not exists public.copiloto_versao;

create table if not exists public.copiloto_itens (
  user_id     uuid    not null default auth.uid() references auth.users(id) on delete cascade,
  loja        text    not null check (char_length(loja) between 1 and 40),
  chave       text    not null check (char_length(chave) between 1 and 160),
  dados       jsonb,
  apagado     boolean not null default false,
  alterado_em bigint  not null,
  versao      bigint  not null default nextval('public.copiloto_versao'),
  primary key (user_id, loja, chave)
);
create index if not exists copiloto_itens_versao on public.copiloto_itens (user_id, versao);

-- Toda gravação ganha uma versão nova (o app puxa "versao > cursor").
-- Gravação mais velha que a guardada é ignorada (vence a mais recente).
create or replace function public.copiloto_versionar() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.alterado_em < old.alterado_em then
    return old;
  end if;
  new.versao := nextval('public.copiloto_versao');
  return new;
end $$;

drop trigger if exists copiloto_versionar on public.copiloto_itens;
create trigger copiloto_versionar before insert or update on public.copiloto_itens
  for each row execute function public.copiloto_versionar();

alter table public.copiloto_itens enable row level security;
drop policy if exists copiloto_ler on public.copiloto_itens;
drop policy if exists copiloto_criar on public.copiloto_itens;
drop policy if exists copiloto_mudar on public.copiloto_itens;
create policy copiloto_ler   on public.copiloto_itens for select to authenticated using (user_id = auth.uid());
create policy copiloto_criar on public.copiloto_itens for insert to authenticated with check (user_id = auth.uid());
create policy copiloto_mudar on public.copiloto_itens for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Sem política de DELETE: ninguém apaga linha pela API, só marca lápide.

revoke all on public.copiloto_itens from anon;
grant select, insert, update on public.copiloto_itens to authenticated;
grant usage on sequence public.copiloto_versao to authenticated;
