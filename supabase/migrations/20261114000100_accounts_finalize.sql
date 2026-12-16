-- Køres efter at koden med flere konti er udgivet.
alter table public.trades          alter column account_id set not null;
alter table public.balance_history alter column account_id set not null;
drop table if exists public.account;
