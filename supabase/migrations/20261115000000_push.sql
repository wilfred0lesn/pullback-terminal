-- ALRT: abonnementer på notifikationer (web push) og hvilken dag der sidst er sendt besked for.
create table if not exists public.push_subs (
  endpoint    text primary key,
  p256dh      text        not null,
  auth        text        not null,
  -- true = kun besked, når der er noget at gøre
  quiet       boolean     not null default false,
  label       text,
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz,
  fails       smallint    not null default 0
);
alter table public.push_subs enable row level security;

alter table public.system_state add column if not exists alert_day date;
