-- Flere konti: én række pr. FTMO-konto. Handler og balancehistorik knyttes til en konto.
-- Den gamle enkeltkonto (public.account) flyttes over og fjernes i næste migration.

create table if not exists public.accounts (
  id          uuid primary key default gen_random_uuid(),
  name        text        not null check (char_length(name) between 1 and 40),
  settings    jsonb       not null,
  archived    boolean     not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.accounts enable row level security;

-- Flyt den eksisterende konto over (kun hvis der endnu ikke findes konti)
insert into public.accounts (name, settings, created_at)
select 'FTMO 10k', a.settings, a.updated_at
  from public.account a
 where a.id = 1
   and not exists (select 1 from public.accounts);

alter table public.trades          add column if not exists account_id uuid references public.accounts (id) on delete cascade;
alter table public.balance_history add column if not exists account_id uuid references public.accounts (id) on delete cascade;

update public.trades
   set account_id = (select id from public.accounts order by created_at limit 1)
 where account_id is null;
update public.balance_history
   set account_id = (select id from public.accounts order by created_at limit 1)
 where account_id is null;

create index if not exists trades_account_idx          on public.trades (account_id, status);
create index if not exists balance_history_account_idx on public.balance_history (account_id, ts);
