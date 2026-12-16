-- FTMO-QS Terminal · skema
-- Al adgang sker server-side med secret key. RLS er slået til uden policies,
-- så anon/publishable-nøglen kan intet læse eller skrive.

create table if not exists public.daily_bars (
  symbol      text             not null,
  d           date             not null,
  o           double precision not null,
  h           double precision not null,
  l           double precision not null,
  c           double precision not null,
  n_hours     smallint,
  source      text             not null default 'twelvedata',
  updated_at  timestamptz      not null default now(),
  primary key (symbol, d),
  constraint daily_bars_ohlc_ok check (h >= l and o > 0 and c > 0)
);

create table if not exists public.snapshots (
  id       text primary key,
  asof     timestamptz not null,
  payload  jsonb       not null
);

create table if not exists public.signal_log (
  day         date        not null,
  symbol      text        not null,
  sig         smallint    not null,
  pos         smallint    not null,
  close       double precision,
  stop        double precision,
  regime      double precision,
  z           double precision,
  created_at  timestamptz not null default now(),
  primary key (day, symbol)
);

create table if not exists public.account (
  id          smallint primary key default 1 check (id = 1),
  settings    jsonb       not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.balance_history (
  id       bigint generated always as identity primary key,
  ts       timestamptz not null default now(),
  balance  numeric(14, 2) not null,
  reason   text
);

create table if not exists public.trades (
  id           uuid primary key default gen_random_uuid(),
  symbol       text        not null,
  side         smallint    not null check (side in (1, -1)),
  lots         numeric(10, 2) not null check (lots > 0),
  entry_px     double precision not null,
  stop_px      double precision not null,
  risk_usd     numeric(12, 2) not null default 0,
  signal_date  date,
  opened_at    timestamptz not null default now(),
  status       text        not null default 'open' check (status in ('open', 'closed')),
  exit_px      double precision,
  closed_at    timestamptz,
  pnl_usd      numeric(12, 2),
  r_mult       double precision,
  exit_reason  text,
  note         text,
  created_at   timestamptz not null default now()
);
create index if not exists trades_status_idx on public.trades (status, opened_at desc);

create table if not exists public.system_state (
  id                  smallint primary key default 1 check (id = 1),
  refresh_started_at  timestamptz,
  refresh_ok_at       timestamptz,
  last_error          text,
  credits_left        integer,
  updated_at          timestamptz not null default now()
);
insert into public.system_state (id) values (1) on conflict (id) do nothing;

create table if not exists public.auth_attempts (
  id  bigint generated always as identity primary key,
  ip  text        not null,
  ok  boolean     not null,
  ts  timestamptz not null default now()
);
create index if not exists auth_attempts_ip_ts_idx on public.auth_attempts (ip, ts desc);

alter table public.daily_bars      enable row level security;
alter table public.snapshots       enable row level security;
alter table public.signal_log      enable row level security;
alter table public.account         enable row level security;
alter table public.balance_history enable row level security;
alter table public.trades          enable row level security;
alter table public.system_state    enable row level security;
alter table public.auth_attempts   enable row level security;

-- Hele dagsbar-historikken i ét kald (omgår rækkegrænsen i REST-API'et)
create or replace function public.get_bars()
returns json
language sql
stable
set search_path = ''
as $$
  select coalesce(json_object_agg(symbol, bars), '{}'::json)
  from (
    select symbol, json_agg(json_build_array(d, o, h, l, c) order by d) as bars
    from public.daily_bars
    group by symbol
  ) t;
$$;

-- Atomar lås så to opdateringer ikke kører samtidig (og bruger API-credits dobbelt)
create or replace function public.try_lock_refresh(stale_seconds integer default 240)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  got boolean;
begin
  update public.system_state
     set refresh_started_at = now(), updated_at = now()
   where id = 1
     and (refresh_started_at is null or refresh_started_at < now() - make_interval(secs => stale_seconds))
  returning true into got;
  return coalesce(got, false);
end;
$$;

revoke all on function public.get_bars() from public, anon, authenticated;
revoke all on function public.try_lock_refresh(integer) from public, anon, authenticated;
grant execute on function public.get_bars() to service_role;
grant execute on function public.try_lock_refresh(integer) to service_role;
