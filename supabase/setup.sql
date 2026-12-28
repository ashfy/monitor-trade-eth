-- Jalankan sekali di SQL Editor project monitor-trade.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.sent_events (key text primary key, sent_at timestamptz not null default now());
create table if not exists public.app_secrets (name text primary key, value text not null);
create table if not exists public.heartbeat (id int primary key, ran_at timestamptz not null, ok boolean not null, status text);

-- Tanpa policy: hanya service role (fungsi monitor) yang bisa mengakses.
alter table public.sent_events enable row level security;
alter table public.app_secrets enable row level security;
alter table public.heartbeat enable row level security;
revoke all on public.sent_events, public.app_secrets, public.heartbeat from anon, authenticated;
grant select, insert, update on public.sent_events, public.app_secrets, public.heartbeat to service_role;

insert into public.app_secrets values ('cron', gen_random_uuid()::text || gen_random_uuid()::text) on conflict do nothing;

-- Jadwal tiap menit. Kunci dibaca dari tabel saat dijalankan, tidak tertulis di sini.
select cron.schedule('monitor-trade', '* * * * *', $job$
  select net.http_post(
    url := 'https://rexzdujxopsdhpzfwiax.supabase.co/functions/v1/monitor',
    headers := jsonb_build_object('x-cron-secret', (select value from public.app_secrets where name = 'cron')),
    timeout_milliseconds := 50000)
$job$);

-- Bersihkan riwayat jadwal supaya database tidak penuh.
select cron.schedule('bersih-riwayat', '17 3 * * *',
  $job$delete from cron.job_run_details where end_time < now() - interval '3 days'$job$);
