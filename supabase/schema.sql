-- ============================================================
-- Truco: tablas en el mismo proyecto de Supabase que el Sudoku.
-- Usa la tabla `profiles` del Sudoku (mismas cuentas, nombre y foto).
-- Se puede correr más de una vez.
-- ============================================================

-- Amigos ------------------------------------------------------
create table if not exists public.friendships (
  id bigint generated always as identity primary key,
  requester uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);

create unique index if not exists friendships_pair
  on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee);

alter table public.friendships enable row level security;

drop policy if exists "ver mis amistades" on public.friendships;
create policy "ver mis amistades" on public.friendships
  for select using (auth.uid() in (requester, addressee));

drop policy if exists "pedir amistad" on public.friendships;
create policy "pedir amistad" on public.friendships
  for insert with check (auth.uid() = requester and status = 'pending');

drop policy if exists "aceptar amistad" on public.friendships;
create policy "aceptar amistad" on public.friendships
  for update using (auth.uid() = addressee) with check (status = 'accepted');

drop policy if exists "borrar amistad" on public.friendships;
create policy "borrar amistad" on public.friendships
  for delete using (auth.uid() in (requester, addressee));

-- Salas: el estado completo (con todas las cartas) solo lo lee el servidor --
create table if not exists public.truco_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  host_id uuid not null references public.profiles (id) on delete cascade,
  status text not null,
  state jsonb not null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS activado y sin políticas: desde la app no se puede leer ni escribir
alter table public.truco_rooms enable row level security;

-- Lo que ve cada jugador (sus cartas, nunca las ajenas) ----------------------
create table if not exists public.truco_views (
  room_id uuid not null references public.truco_rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  view jsonb not null,
  version integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists truco_views_user on public.truco_views (user_id, updated_at desc);

alter table public.truco_views enable row level security;

drop policy if exists "ver mi vista" on public.truco_views;
create policy "ver mi vista" on public.truco_views
  for select using (auth.uid() = user_id);

-- Avisos en tiempo real cuando cambia la vista de un jugador
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'truco_views'
  ) then
    alter publication supabase_realtime add table public.truco_views;
  end if;
end $$;

-- Guarda la sala y las vistas de los jugadores en una sola llamada (más rápido)
create or replace function public.truco_save(
  p_id uuid, p_code text, p_host uuid, p_status text, p_state jsonb,
  p_version integer, p_prev integer, p_views jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_prev is null then
    insert into truco_rooms (id, code, host_id, status, state, version)
    values (p_id, p_code, p_host, p_status, p_state, p_version);
  else
    update truco_rooms
      set status = p_status, state = p_state, version = p_version, updated_at = now()
      where id = p_id and version = p_prev;
    if not found then return false; end if;
  end if;
  insert into truco_views (room_id, user_id, view, version, updated_at)
    select p_id, (v ->> 'user_id')::uuid, v -> 'view', p_version, now()
    from jsonb_array_elements(p_views) v
  on conflict (room_id, user_id) do update
    set view = excluded.view, version = excluded.version, updated_at = now();
  return true;
end;
$$;

revoke execute on function public.truco_save(uuid, text, uuid, text, jsonb, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.truco_save(uuid, text, uuid, text, jsonb, integer, integer, jsonb) to service_role;

-- Avisos en tiempo real de pedidos de amistad (respeta las reglas de lectura de arriba)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'friendships'
  ) then
    alter publication supabase_realtime add table public.friendships;
  end if;
end $$;

-- Mail para entrar (opcional) ------------------------------------------------
-- Las cuentas siguen siendo usuario@jugadores.sudoku-pato.app (igual que el
-- Sudoku). El mail real se guarda aparte, solo lo ve su dueño, y sirve para
-- entrar escribiendo el mail en vez del usuario.
create table if not exists public.account_emails (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  updated_at timestamptz not null default now()
);

create unique index if not exists account_emails_email on public.account_emails (email);

alter table public.account_emails enable row level security;

drop policy if exists "ver mi mail" on public.account_emails;
create policy "ver mi mail" on public.account_emails
  for select using (auth.uid() = user_id);

drop policy if exists "cargar mi mail" on public.account_emails;
create policy "cargar mi mail" on public.account_emails
  for insert with check (auth.uid() = user_id);

drop policy if exists "cambiar mi mail" on public.account_emails;
create policy "cambiar mi mail" on public.account_emails
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "borrar mi mail" on public.account_emails;
create policy "borrar mi mail" on public.account_emails
  for delete using (auth.uid() = user_id);

-- Para el login: de un mail devuelve el usuario (o null si no hay ninguno)
create or replace function public.username_for_email(p_email text) returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.username
  from account_emails e join profiles p on p.id = e.user_id
  where e.email = lower(trim(p_email));
$$;

revoke execute on function public.username_for_email(text) from public;
grant execute on function public.username_for_email(text) to anon, authenticated;

-- Al crear la cuenta con mail, lo guarda en la misma operación
create or replace function public.save_signup_email() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(new.raw_user_meta_data ->> 'contact_email'));
begin
  if v_email is not null and v_email <> '' then
    insert into account_emails (user_id, email) values (new.id, v_email);
  end if;
  return new;
end;
$$;

revoke execute on function public.save_signup_email() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_email on auth.users;
create trigger on_auth_user_created_email
  after insert on auth.users
  for each row execute function public.save_signup_email();

-- Mesas públicas abiertas (sin cartas) -----------------------------------------
-- La lista que ve todo el mundo. La escribe solo el servidor del juego.
create table if not exists public.truco_lobby (
  room_id uuid primary key references public.truco_rooms (id) on delete cascade,
  code text not null,
  host_id uuid not null references public.profiles (id) on delete cascade,
  players integer not null check (players in (2, 4)),
  target integer not null check (target in (15, 30)),
  flor boolean not null,
  taken integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- pair_open: quedan libres los dos lugares de un mismo equipo (para sumarse en dupla)
alter table public.truco_lobby add column if not exists pair_open boolean not null default false;

create index if not exists truco_lobby_updated on public.truco_lobby (updated_at desc);

alter table public.truco_lobby enable row level security;

drop policy if exists "ver mesas abiertas" on public.truco_lobby;
create policy "ver mesas abiertas" on public.truco_lobby
  for select to authenticated using (true);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'truco_lobby'
  ) then
    alter publication supabase_realtime add table public.truco_lobby;
  end if;
end $$;

-- Ranking (mesas públicas online) ----------------------------------------------
-- Lo escribe solo el servidor del juego. El cálculo está en src/server/ranking.js.
create table if not exists public.truco_ratings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  points integer not null default 0,        -- puntos visibles: definen la carta/nivel
  mmr real not null default 1000,           -- nivel real oculto (tipo Elo)
  games integer not null default 0,
  wins integer not null default 0,
  streak integer not null default 0,        -- > 0 victorias seguidas, < 0 derrotas seguidas
  updated_at timestamptz not null default now()
);
create index if not exists truco_ratings_points on public.truco_ratings (points desc);

alter table public.truco_ratings enable row level security;
drop policy if exists "ver ranking" on public.truco_ratings;
create policy "ver ranking" on public.truco_ratings
  for select to authenticated using (true);

-- Historial: una fila por jugador y partida (evita contar dos veces la misma partida)
create table if not exists public.truco_rating_log (
  room_id uuid not null references public.truco_rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  delta integer not null,
  points_after integer not null,
  level_after integer not null,
  created_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists truco_rating_log_user on public.truco_rating_log (user_id, created_at desc);

alter table public.truco_rating_log enable row level security;
drop policy if exists "ver mi historial" on public.truco_rating_log;
create policy "ver mi historial" on public.truco_rating_log
  for select to authenticated using (auth.uid() = user_id);

-- Anota los resultados de una partida (solo el servidor). Si ya estaba anotada, no hace nada.
create or replace function public.truco_apply_ratings(p_room uuid, p_rows jsonb) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  if not p_public then return; end if; -- las mesas privadas no dan trucoins (ni ranking)
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into truco_rating_log (room_id, user_id, delta, points_after, level_after)
    values (p_room, (r ->> 'user_id')::uuid, (r ->> 'delta')::int, (r ->> 'points')::int, (r ->> 'level')::int)
    on conflict do nothing;
    if found then
      insert into truco_ratings (user_id, points, mmr, games, wins, streak, updated_at)
      values ((r ->> 'user_id')::uuid, (r ->> 'points')::int, (r ->> 'mmr')::real, (r ->> 'games')::int,
              (r ->> 'wins')::int, (r ->> 'streak')::int, now())
      on conflict (user_id) do update
        set points = excluded.points, mmr = excluded.mmr, games = excluded.games,
            wins = excluded.wins, streak = excluded.streak, updated_at = now();
    end if;
  end loop;
end;
$$;

revoke execute on function public.truco_apply_ratings(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.truco_apply_ratings(uuid, jsonb) to service_role;

-- Nacionalidad en el perfil (compartido con el Sudoku; opcional) ----------------
alter table public.profiles add column if not exists country text check (country is null or country ~ '^[A-Z]{2}$');

-- Configuración, privacidad y notificaciones ------------------------------------
create table if not exists public.truco_settings (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  private_profile boolean not null default false,   -- estadísticas y país: solo amigos
  in_ranking boolean not null default true,         -- sin uso: todos aparecen siempre en el ranking
  notify_invites boolean not null default true,
  notify_friends boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.truco_settings enable row level security;
drop policy if exists "ver mi configuracion" on public.truco_settings;
create policy "ver mi configuracion" on public.truco_settings for select using (auth.uid() = user_id);
drop policy if exists "crear mi configuracion" on public.truco_settings;
create policy "crear mi configuracion" on public.truco_settings for insert with check (auth.uid() = user_id);
drop policy if exists "cambiar mi configuracion" on public.truco_settings;
create policy "cambiar mi configuracion" on public.truco_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Suscripciones a notificaciones push (una por celular). Solo las maneja el servidor del juego.
create table if not exists public.truco_push_subs (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists truco_push_subs_user on public.truco_push_subs (user_id);
alter table public.truco_push_subs enable row level security;

create or replace function public.truco_are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships f
    where f.status = 'accepted'
      and ((f.requester = a and f.addressee = b) or (f.requester = b and f.addressee = a))
  );
$$;

-- Datos públicos de jugadores: puntos siempre; estadísticas y país según la privacidad.
create or replace function public.truco_cards(p_ids uuid[])
returns table (user_id uuid, points integer, games integer, wins integer, streak integer, country text, private boolean)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce(r.points, 0),
         case when v.ok then coalesce(r.games, 0) end,
         case when v.ok then coalesce(r.wins, 0) end,
         case when v.ok then coalesce(r.streak, 0) end,
         case when v.ok then s.country end,
         coalesce(s.private_profile, false)
  from unnest(p_ids) as p(id)
  left join truco_ratings r on r.user_id = p.id
  left join truco_settings s on s.user_id = p.id
  cross join lateral (
    select (p.id = auth.uid() or not coalesce(s.private_profile, false) or truco_are_friends(auth.uid(), p.id)) as ok
  ) v;
$$;

create or replace function public.truco_leaderboard(lim integer default 50)
returns table (user_id uuid, points integer, country text)
language sql stable security definer set search_path = public as $$
  select r.user_id, r.points,
         case when not coalesce(s.private_profile, false) or r.user_id = auth.uid() or truco_are_friends(auth.uid(), r.user_id)
              then s.country end
  from truco_ratings r
  left join truco_settings s on s.user_id = r.user_id
  where r.games > 0
  order by r.points desc
  limit least(greatest(lim, 1), 100);
$$;

create or replace function public.truco_rank_position(p_points integer) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int + 1 from truco_ratings r where r.games > 0 and r.points > p_points;
$$;

revoke execute on function public.truco_are_friends(uuid, uuid) from public, anon;
revoke execute on function public.truco_cards(uuid[]) from public, anon;
revoke execute on function public.truco_leaderboard(integer) from public, anon;
revoke execute on function public.truco_rank_position(integer) from public, anon;
grant execute on function public.truco_cards(uuid[]) to authenticated;
grant execute on function public.truco_leaderboard(integer) to authenticated;
grant execute on function public.truco_rank_position(integer) to authenticated;

-- Las estadísticas ajenas solo se leen por las funciones de arriba
alter policy "ver ranking" on public.truco_ratings using (auth.uid() = user_id);
-- Cuentas nuevas: con usuario y contraseña (Truco y Sudoku) o con Google.
-- Con Google no hay usuario elegido: se arma uno único a partir del mail o del nombre,
-- y se toman nombre, apellido y foto de la cuenta de Google.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_user text := lower(nullif(trim(m ->> 'username'), ''));
  v_full text := nullif(trim(coalesce(m ->> 'full_name', m ->> 'name', '')), '');
  v_first text := nullif(trim(coalesce(m ->> 'first_name', m ->> 'given_name', split_part(coalesce(v_full, ''), ' ', 1))), '');
  v_last text := nullif(trim(coalesce(
    m ->> 'last_name',
    m ->> 'family_name',
    nullif(substr(coalesce(v_full, ''), length(split_part(coalesce(v_full, ''), ' ', 1)) + 2), '')
  )), '');
  v_avatar text := nullif(coalesce(m ->> 'avatar_url', m ->> 'picture'), '');
  v_base text;
  v_n int := 1;
begin
  if v_user is null then
    -- Base: lo que está antes de la @ del mail (o el nombre), sin tildes ni símbolos
    v_base := lower(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), v_full, 'jugador'));
    v_base := translate(v_base, 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc');
    v_base := regexp_replace(v_base, '[^a-z0-9_.]', '', 'g');
    v_base := left(v_base, 16);
    if length(v_base) < 3 then
      v_base := 'jugador';
    end if;
    v_user := v_base;
    while exists (select 1 from public.profiles where username = v_user) loop
      v_n := v_n + 1;
      v_user := v_base || v_n;
    end loop;
  end if;

  insert into public.profiles (id, username, first_name, last_name, avatar_url)
  values (new.id, v_user, left(v_first, 40), left(v_last, 40), v_avatar);
  return new;
end;
$function$;

-- Mail confirmado con código: para recuperar la contraseña.
-- Solo el servidor (Edge Function "cuenta") puede marcar un mail como confirmado.
alter table public.account_emails add column if not exists verified boolean not null default false;

create or replace function public.account_emails_guard()
returns trigger
language plpgsql
as $$
begin
  -- Desde la app (o el Sudoku) se puede cargar o cambiar el mail, pero queda sin confirmar
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'UPDATE' and new.email = old.email then
      new.verified := old.verified;
    else
      new.verified := false;
    end if;
  end if;
  return new;
end;
$$;

create trigger account_emails_guard
before insert or update on public.account_emails
for each row execute function public.account_emails_guard();

-- Códigos de 6 números que se mandan por mail (se guardan cifrados)
create table if not exists public.truco_email_codes (
  id bigint generated always as identity primary key,
  email text not null,
  purpose text not null check (purpose in ('signup', 'change', 'recover')),
  user_id uuid references auth.users (id) on delete cascade,
  code_hash text not null,
  attempts int not null default 0,
  used_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists truco_email_codes_lookup on public.truco_email_codes (email, purpose, created_at desc);
alter table public.truco_email_codes enable row level security;
revoke all on public.truco_email_codes from anon, authenticated;

-- ¿De quién es este mail? (cuenta con mail cargado o cuenta de Google). Solo para el servidor.
create or replace function public.truco_email_owner(p_email text)
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    (select user_id from public.account_emails where email = lower(trim(p_email))),
    (select id from auth.users where lower(email) = lower(trim(p_email)) limit 1)
  );
$$;
revoke execute on function public.truco_email_owner(text) from public, anon, authenticated;
grant execute on function public.truco_email_owner(text) to service_role;

-- ================= Administración =================

-- Quiénes administran la app
create table if not exists public.truco_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.truco_admins enable row level security;
revoke all on public.truco_admins from anon, authenticated;

insert into public.truco_admins (user_id)
select id from auth.users where lower(email) = 'patogallo95@gmail.com'
on conflict do nothing;

create or replace function public.truco_is_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from truco_admins where user_id = auth.uid());
$$;
grant execute on function public.truco_is_admin() to authenticated;

-- ---------- Visitas (estadísticas) ----------
-- Una fila por visita (pestaña abierta). Se va actualizando mientras la app está abierta.
create table if not exists public.truco_visits (
  id bigint generated always as identity primary key,
  session_id text not null unique,
  user_id uuid references public.profiles (id) on delete set null,
  referrer text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  device text,
  installed boolean not null default false,
  playing boolean not null default false,
  active_seconds int not null default 0,
  play_seconds int not null default 0,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists truco_visits_created on public.truco_visits (created_at desc);
create index if not exists truco_visits_seen on public.truco_visits (last_seen_at desc);
create index if not exists truco_visits_user on public.truco_visits (user_id);
alter table public.truco_visits enable row level security;
revoke all on public.truco_visits from anon, authenticated;

-- La app avisa que se abrió (una vez por pestaña)
create or replace function public.truco_track_visit(
  p_session text, p_referrer text, p_utm_source text, p_utm_medium text, p_utm_campaign text,
  p_device text, p_installed boolean
)
returns void
language sql
security definer
set search_path to 'public'
as $$
  insert into truco_visits (session_id, user_id, referrer, utm_source, utm_medium, utm_campaign, device, installed)
  values (
    left(p_session, 64), auth.uid(), left(nullif(p_referrer, ''), 300),
    left(nullif(p_utm_source, ''), 100), left(nullif(p_utm_medium, ''), 100), left(nullif(p_utm_campaign, ''), 100),
    left(nullif(p_device, ''), 20), coalesce(p_installed, false)
  )
  on conflict (session_id) do update set
    user_id = coalesce(excluded.user_id, truco_visits.user_id),
    last_seen_at = now();
$$;
grant execute on function public.truco_track_visit(text, text, text, text, text, text, boolean) to anon, authenticated;

-- Latido cada minuto mientras la app está abierta: tiempo en la app y tiempo jugando
create or replace function public.truco_heartbeat(p_session text, p_playing boolean)
returns void
language sql
security definer
set search_path to 'public'
as $$
  update truco_visits set
    user_id = coalesce(auth.uid(), user_id),
    active_seconds = active_seconds + least(greatest(extract(epoch from now() - last_seen_at)::int, 0), 90),
    play_seconds = play_seconds + case when coalesce(p_playing, false)
      then least(greatest(extract(epoch from now() - last_seen_at)::int, 0), 90) else 0 end,
    playing = coalesce(p_playing, false),
    last_seen_at = now()
  where session_id = p_session and last_seen_at > now() - interval '12 hours';
$$;
grant execute on function public.truco_heartbeat(text, boolean) to anon, authenticated;

-- ---------- Usuarios (solo administradores) ----------
create or replace function public.truco_admin_users()
returns table (
  id uuid, username text, first_name text, last_name text, avatar_url text,
  email text, email_verified boolean, providers text[],
  created_at timestamptz, last_sign_in_at timestamptz, last_seen_at timestamptz,
  play_seconds bigint, points int, games int, wins int, rank_pos int, is_admin boolean
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not truco_is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return query
  select p.id, p.username, p.first_name, p.last_name, p.avatar_url,
    coalesce(e.email, case when u.email not like '%@jugadores.sudoku-pato.app' then u.email end)::text,
    coalesce(e.verified, u.email not like '%@jugadores.sudoku-pato.app'),
    coalesce((select array_agg(distinct i.provider::text) from auth.identities i where i.user_id = p.id), '{}'),
    u.created_at, u.last_sign_in_at,
    (select max(v.last_seen_at) from truco_visits v where v.user_id = p.id),
    coalesce((select sum(v.play_seconds) from truco_visits v where v.user_id = p.id), 0)::bigint,
    r.points, r.games, r.wins,
    case when r.games > 0 then (select count(*)::int + 1 from truco_ratings r2 where r2.games > 0 and r2.points > r.points) end,
    exists (select 1 from truco_admins a where a.user_id = p.id)
  from profiles p
  join auth.users u on u.id = p.id
  left join account_emails e on e.user_id = p.id
  left join truco_ratings r on r.user_id = p.id
  order by u.created_at desc;
end;
$$;
grant execute on function public.truco_admin_users() to authenticated;

-- ---------- Estadísticas (solo administradores) ----------
create or replace function public.truco_admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  ar_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  t0 timestamptz := (ar_today::timestamp at time zone 'America/Argentina/Buenos_Aires');
  y0 timestamptz := t0 - interval '1 day';
  m0 timestamptz := (date_trunc('month', ar_today)::timestamp at time zone 'America/Argentina/Buenos_Aires');
  res jsonb;
begin
  if not truco_is_admin() then
    raise exception 'Solo para administradores';
  end if;
  select jsonb_build_object(
    'users_total', (select count(*) from profiles),
    'users_today', (select count(*) from auth.users where created_at >= t0),
    'users_week', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'users_month', (select count(*) from auth.users where created_at >= m0),
    'users_google', (select count(distinct user_id) from auth.identities where provider = 'google'),
    'users_with_email', (select count(*) from account_emails where verified),
    'online_now', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where last_seen_at > now() - interval '2 minutes'),
    'online_users', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at > now() - interval '2 minutes'),
    'playing_now', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where playing and last_seen_at > now() - interval '2 minutes'),
    'rooms_playing', (select count(*) from truco_rooms where status = 'playing' and updated_at > now() - interval '15 minutes'),
    'rooms_waiting', (select count(*) from truco_rooms where status = 'waiting' and updated_at > now() - interval '1 hour'),
    'online_games_total', (select count(*) from truco_rooms where status = 'finished'),
    'online_games_today', (select count(*) from truco_rooms where status = 'finished' and updated_at >= t0),
    'visits_today', (select count(*) from truco_visits where created_at >= t0),
    'visits_yesterday', (select count(*) from truco_visits where created_at >= y0 and created_at < t0),
    'visits_month', (select count(*) from truco_visits where created_at >= m0),
    'visits_total', (select count(*) from truco_visits),
    'visitors_today', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where created_at >= t0),
    'visitors_month', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where created_at >= m0),
    'active_users_today', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at >= t0),
    'active_users_month', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at >= m0),
    'play_hours_month', (select round(coalesce(sum(play_seconds), 0) / 3600.0, 1) from truco_visits where created_at >= m0),
    'avg_minutes_visit', (select round(coalesce(avg(active_seconds), 0) / 60.0, 1) from truco_visits where created_at >= now() - interval '30 days' and active_seconds > 0),
    'installed_share', (select round(100.0 * count(*) filter (where installed) / greatest(count(*), 1)) from truco_visits where created_at >= now() - interval '30 days'),
    'by_day', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'visits', coalesce(v.n, 0), 'signups', coalesce(s.n, 0)) order by d), '[]'::jsonb)
      from generate_series(ar_today - 29, ar_today, interval '1 day') d
      left join (select (created_at at time zone 'America/Argentina/Buenos_Aires')::date day, count(*) n from truco_visits group by 1) v on v.day = d::date
      left join (select (created_at at time zone 'America/Argentina/Buenos_Aires')::date day, count(*) n from auth.users group by 1) s on s.day = d::date
    ),
    'sources', (
      select coalesce(jsonb_agg(x order by (x->>'visits')::int desc), '[]'::jsonb) from (
        select jsonb_build_object(
          'source', coalesce(utm_source, case when referrer is null then 'Directo' else split_part(split_part(referrer, '://', 2), '/', 1) end),
          'campaign', utm_campaign,
          'visits', count(*),
          'signed', count(distinct user_id)
        ) x
        from truco_visits where created_at >= now() - interval '30 days'
        group by coalesce(utm_source, case when referrer is null then 'Directo' else split_part(split_part(referrer, '://', 2), '/', 1) end), utm_campaign
      ) s
    ),
    'devices', (
      select coalesce(jsonb_object_agg(coalesce(device, 'otro'), n), '{}'::jsonb)
      from (select device, count(*) n from truco_visits where created_at >= now() - interval '30 days' group by 1) d
    ),
    'recent', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object(
          'at', v.created_at, 'seen', v.last_seen_at, 'user', p.username, 'name', coalesce(p.first_name, p.username),
          'source', coalesce(v.utm_source, case when v.referrer is null then null else split_part(split_part(v.referrer, '://', 2), '/', 1) end),
          'device', v.device, 'minutes', round(v.active_seconds / 60.0)
        ) x
        from truco_visits v left join profiles p on p.id = v.user_id
        order by v.created_at desc limit 25
      ) r
    )
  ) into res;
  return res;
end;
$$;
grant execute on function public.truco_admin_stats() to authenticated;

-- ---------- Tareas e issues (tipo Jira, solo administradores) ----------
create table if not exists public.truco_tasks (
  id bigint generated always as identity primary key,
  title text not null check (length(title) between 1 and 200),
  description text check (length(description) <= 5000),
  kind text not null default 'tarea' check (kind in ('tarea', 'issue', 'mejora')),
  priority text not null default 'media' check (priority in ('baja', 'media', 'alta', 'urgente')),
  status text not null default 'pendiente' check (status in ('pendiente', 'en_curso', 'finalizado')),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  assigned_to uuid references public.profiles (id) on delete set null,
  closed_by uuid references public.profiles (id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists truco_tasks_status on public.truco_tasks (status, updated_at desc);
alter table public.truco_tasks enable row level security;

create policy "admins ven las tareas" on public.truco_tasks for select to authenticated using (truco_is_admin());
create policy "admins crean tareas" on public.truco_tasks for insert to authenticated with check (truco_is_admin());
create policy "admins editan tareas" on public.truco_tasks for update to authenticated using (truco_is_admin()) with check (truco_is_admin());
create policy "admins borran tareas" on public.truco_tasks for delete to authenticated using (truco_is_admin());

-- Quién la cerró y cuándo, lo anota la base (no se puede falsear desde la app)
create or replace function public.truco_tasks_stamp()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
    if new.status = 'finalizado' then
      new.closed_by := auth.uid();
      new.closed_at := now();
    else
      new.closed_by := null;
      new.closed_at := null;
    end if;
  else
    new.created_by := old.created_by;
    if new.status = 'finalizado' and old.status <> 'finalizado' then
      new.closed_by := auth.uid();
      new.closed_at := now();
    elsif new.status <> 'finalizado' then
      new.closed_by := null;
      new.closed_at := null;
    else
      new.closed_by := old.closed_by;
      new.closed_at := old.closed_at;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger truco_tasks_stamp
before insert or update on public.truco_tasks
for each row execute function public.truco_tasks_stamp();

-- Administradores (para asignar tareas)
create or replace function public.truco_admin_list()
returns table (id uuid, username text, first_name text, last_name text, avatar_url text)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not truco_is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return query
  select p.id, p.username, p.first_name, p.last_name, p.avatar_url
  from truco_admins a join profiles p on p.id = a.user_id;
end;
$$;
grant execute on function public.truco_admin_list() to authenticated;

-- ---------- Chat de la partida ----------
-- Vive solo en la partida: lo ven y escriben los jugadores de esa mesa, y se borra a los 2 días.
create table if not exists public.truco_chat (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.truco_rooms (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  text text not null check (length(btrim(text)) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists truco_chat_room on public.truco_chat (room_id, id);
create index if not exists truco_chat_created on public.truco_chat (created_at);
alter table public.truco_chat enable row level security;

-- ¿Estoy en esa mesa? (los jugadores tienen su vista de la partida)
create or replace function public.truco_in_room(p_room uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from truco_views where room_id = p_room and user_id = auth.uid());
$$;
grant execute on function public.truco_in_room(uuid) to authenticated;

create policy "jugadores leen el chat de su mesa" on public.truco_chat
  for select to authenticated using (truco_in_room(room_id) and created_at > now() - interval '2 days');
create policy "jugadores escriben en el chat de su mesa" on public.truco_chat
  for insert to authenticated with check (user_id = auth.uid() and truco_in_room(room_id));

-- Antes de guardar: texto prolijo y no más de 5 mensajes cada 10 segundos
-- (los mensajes de más de 2 días no se muestran; se borran con el trabajo programado de abajo)
create or replace function public.truco_chat_before()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  new.text := left(btrim(regexp_replace(new.text, '\s+', ' ', 'g')), 200);
  new.created_at := now();
  if (select count(*) from truco_chat where user_id = new.user_id and created_at > now() - interval '10 seconds') >= 5 then
    raise exception 'Más despacio: esperá unos segundos para escribir de nuevo.';
  end if;
  return new;
end;
$$;
create trigger truco_chat_before
before insert on public.truco_chat
for each row execute function public.truco_chat_before();

-- Que llegue al instante a los demás
alter publication supabase_realtime add table public.truco_chat;

-- Chat con tu compañero (de a cuatro): `team` = 0 o 1. Solo lo leen y escriben los de ese equipo;
-- los rivales no lo reciben ni por la lista ni en tiempo real (el tiempo real respeta estas reglas).
alter table public.truco_chat add column if not exists team smallint check (team in (0, 1));

-- ¿De qué equipo soy en esa mesa? (solo de a cuatro; null si no)
create or replace function public.truco_my_team(p_room uuid)
returns smallint
language sql
stable
security definer
set search_path to 'public'
as $$
  select ((view->>'mySeat')::int % 2)::smallint
  from truco_views
  where room_id = p_room and user_id = auth.uid()
    and (view->>'players')::int = 4 and (view->>'mySeat')::int >= 0;
$$;
grant execute on function public.truco_my_team(uuid) to authenticated;

drop policy if exists "jugadores leen el chat de su mesa" on public.truco_chat;
create policy "jugadores leen el chat de su mesa" on public.truco_chat
  for select to authenticated using (
    truco_in_room(room_id) and created_at > now() - interval '2 days'
    and (team is null or team = truco_my_team(room_id))
  );
drop policy if exists "jugadores escriben en el chat de su mesa" on public.truco_chat;
create policy "jugadores escriben en el chat de su mesa" on public.truco_chat
  for insert to authenticated with check (
    user_id = auth.uid() and truco_in_room(room_id)
    and (team is null or team = truco_my_team(room_id))
  );

-- Limpieza diaria del chat (correr a mano en el editor SQL de Supabase; necesita la extensión pg_cron):
-- select cron.schedule('truco-chat-limpieza', '0 6 * * *', $$delete from public.truco_chat where created_at < now() - interval '2 days'$$);

-- ================= Jugadores de la casa (bots) =================
-- Son cuentas normales (perfil, puntos, ranking) que juega el servidor.
-- Solo los administradores saben cuáles son.
create table if not exists public.truco_bots (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  ai text not null default 'experto' check (ai in ('facil', 'normal', 'dificil', 'experto')),
  created_at timestamptz not null default now()
);
alter table public.truco_bots enable row level security;
revoke all on public.truco_bots from anon, authenticated;
-- Los jugadores de la casa juegan todos en experto (diciembre 2026)
alter table public.truco_bots drop constraint if exists truco_bots_ai_check;
alter table public.truco_bots add constraint truco_bots_ai_check check (ai in ('facil', 'normal', 'dificil', 'experto'));
alter table public.truco_bots alter column ai set default 'experto';
update public.truco_bots set ai = 'experto' where ai <> 'experto';

-- Configuración interna del servidor (por ejemplo, la clave del trabajo programado)
create table if not exists public.truco_config (
  key text primary key,
  value text not null
);
alter table public.truco_config enable row level security;
revoke all on public.truco_config from anon, authenticated;
insert into public.truco_config (key, value)
values ('cron_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

-- Mesas "en juego" en la lista (llenas: no se puede entrar)
alter table public.truco_lobby add column if not exists busy boolean not null default false;

-- Para la administración: cuáles son de la casa
create or replace function public.truco_admin_bot_ids()
returns setof uuid
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not truco_is_admin() then
    raise exception 'Solo para administradores';
  end if;
  return query select user_id from truco_bots;
end;
$$;
grant execute on function public.truco_admin_bot_ids() to authenticated;

-- Estadísticas de la administración sin los jugadores de la casa ni sus mesas
create or replace function public.truco_admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  ar_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  t0 timestamptz := (ar_today::timestamp at time zone 'America/Argentina/Buenos_Aires');
  y0 timestamptz := t0 - interval '1 day';
  m0 timestamptz := (date_trunc('month', ar_today)::timestamp at time zone 'America/Argentina/Buenos_Aires');
  res jsonb;
begin
  if not truco_is_admin() then
    raise exception 'Solo para administradores';
  end if;
  select jsonb_build_object(
    'users_total', (select count(*) from profiles p where not exists (select 1 from truco_bots b where b.user_id = p.id)),
    'users_today', (select count(*) from auth.users u where created_at >= t0 and not exists (select 1 from truco_bots b where b.user_id = u.id)),
    'users_week', (select count(*) from auth.users u where created_at >= now() - interval '7 days' and not exists (select 1 from truco_bots b where b.user_id = u.id)),
    'users_month', (select count(*) from auth.users u where created_at >= m0 and not exists (select 1 from truco_bots b where b.user_id = u.id)),
    'users_google', (select count(distinct user_id) from auth.identities where provider = 'google'),
    'users_with_email', (select count(*) from account_emails where verified),
    'online_now', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where last_seen_at > now() - interval '2 minutes'),
    'online_users', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at > now() - interval '2 minutes'),
    'playing_now', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where playing and last_seen_at > now() - interval '2 minutes'),
    'rooms_playing', (select count(*) from truco_rooms where status = 'playing' and updated_at > now() - interval '15 minutes' and not coalesce((state->>'fake')::boolean, false)),
    'rooms_waiting', (select count(*) from truco_rooms r where status = 'waiting' and updated_at > now() - interval '1 hour' and not exists (select 1 from truco_bots b where b.user_id = r.host_id)),
    'online_games_total', (select count(*) from truco_rooms where status = 'finished' and not coalesce((state->>'fake')::boolean, false)),
    'online_games_today', (select count(*) from truco_rooms where status = 'finished' and updated_at >= t0 and not coalesce((state->>'fake')::boolean, false)),
    'visits_today', (select count(*) from truco_visits where created_at >= t0),
    'visits_yesterday', (select count(*) from truco_visits where created_at >= y0 and created_at < t0),
    'visits_month', (select count(*) from truco_visits where created_at >= m0),
    'visits_total', (select count(*) from truco_visits),
    'visitors_today', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where created_at >= t0),
    'visitors_month', (select count(distinct coalesce(user_id::text, session_id)) from truco_visits where created_at >= m0),
    'active_users_today', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at >= t0),
    'active_users_month', (select count(distinct user_id) from truco_visits where user_id is not null and last_seen_at >= m0),
    'play_hours_month', (select round(coalesce(sum(play_seconds), 0) / 3600.0, 1) from truco_visits where created_at >= m0),
    'avg_minutes_visit', (select round(coalesce(avg(active_seconds), 0) / 60.0, 1) from truco_visits where created_at >= now() - interval '30 days' and active_seconds > 0),
    'installed_share', (select round(100.0 * count(*) filter (where installed) / greatest(count(*), 1)) from truco_visits where created_at >= now() - interval '30 days'),
    'by_day', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'visits', coalesce(v.n, 0), 'signups', coalesce(s.n, 0)) order by d), '[]'::jsonb)
      from generate_series(ar_today - 29, ar_today, interval '1 day') d
      left join (select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as day, count(*) n from truco_visits group by 1) v on v.day = d::date
      left join (select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as day, count(*) n from auth.users u where not exists (select 1 from truco_bots b where b.user_id = u.id) group by 1) s on s.day = d::date
    ),
    'sources', (
      select coalesce(jsonb_agg(x order by (x->>'visits')::int desc), '[]'::jsonb) from (
        select jsonb_build_object(
          'source', coalesce(utm_source, case when referrer is null then 'Directo' else split_part(split_part(referrer, '://', 2), '/', 1) end),
          'campaign', utm_campaign,
          'visits', count(*),
          'signed', count(distinct user_id)
        ) x
        from truco_visits where created_at >= now() - interval '30 days'
        group by coalesce(utm_source, case when referrer is null then 'Directo' else split_part(split_part(referrer, '://', 2), '/', 1) end), utm_campaign
      ) s
    ),
    'devices', (
      select coalesce(jsonb_object_agg(coalesce(device, 'otro'), n), '{}'::jsonb)
      from (select device, count(*) n from truco_visits where created_at >= now() - interval '30 days' group by 1) d
    ),
    'recent', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object(
          'at', v.created_at, 'seen', v.last_seen_at, 'user', p.username, 'name', coalesce(p.first_name, p.username),
          'source', coalesce(v.utm_source, case when v.referrer is null then null else split_part(split_part(v.referrer, '://', 2), '/', 1) end),
          'device', v.device, 'minutes', round(v.active_seconds / 60.0)
        ) x
        from truco_visits v left join profiles p on p.id = v.user_id
        order by v.created_at desc limit 25
      ) r
    )
  ) into res;
  return res;
end;
$$;
grant execute on function public.truco_admin_stats() to authenticated;

-- Los 50 jugadores de la casa están en supabase/bots_seed.sql
-- Turno de la casa cada 30 segundos (necesita pg_cron y pg_net; la clave pública va en lugar de <CLAVE_PUBLICA>):
-- create extension if not exists pg_net;
-- select cron.schedule('truco-casa', '30 seconds', $cron$
--   select net.http_post(
--     url := 'https://piuqvrtqooqppcurueid.supabase.co/functions/v1/truco',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <CLAVE_PUBLICA>',
--       'apikey', '<CLAVE_PUBLICA>',
--       'x-region', 'us-west-2',
--       'x-cron-key', (select value from public.truco_config where key = 'cron_key')
--     ),
--     body := '{"op":"bots_tick"}'::jsonb,
--     timeout_milliseconds := 20000
--   );
-- $cron$);

-- Límite entre las mismas dos personas -------------------------------------------
-- Partidas que sumaron puntos entre dos rivales por día (hora de Argentina).
-- Después de 3 en el día pueden seguir jugando, pero no suman (contra segundas cuentas).
-- Solo la usa el servidor.
create table if not exists public.truco_pair_games (
  day date not null,
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  games integer not null default 0,
  primary key (day, user_a, user_b),
  check (user_a < user_b)
);
alter table public.truco_pair_games enable row level security;

create or replace function public.truco_pair_count(p_day date, p_pairs jsonb) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p jsonb;
begin
  for p in select * from jsonb_array_elements(p_pairs) loop
    insert into truco_pair_games (day, user_a, user_b, games)
    values (p_day, (p ->> 0)::uuid, (p ->> 1)::uuid, 1)
    on conflict (day, user_a, user_b) do update set games = truco_pair_games.games + 1;
  end loop;
end;
$$;
revoke execute on function public.truco_pair_count(date, jsonb) from public, anon, authenticated;
grant execute on function public.truco_pair_count(date, jsonb) to service_role;

-- Voz en la mesa y perfil del truco (biografía y redes) ---------------------------
alter table public.profiles add column if not exists truco_voice text check (truco_voice is null or truco_voice in ('tomas', 'julieta'));
alter table public.profiles drop constraint if exists profiles_truco_voice_check;
alter table public.profiles add constraint profiles_truco_voice_check
  check (truco_voice is null or truco_voice in ('tomas', 'julieta', 'martin', 'denis', 'melani'));
alter table public.profiles add column if not exists truco_bio text
  check (truco_bio is null or char_length(truco_bio) <= 160);
alter table public.profiles add column if not exists truco_links jsonb not null default '{}'::jsonb
  check (
    jsonb_typeof(truco_links) = 'object'
    and octet_length(truco_links::text) <= 600
    and (truco_links->>'instagram' is null or truco_links->>'instagram' ~ '^[A-Za-z0-9._]{1,30}$')
    and (truco_links->>'facebook' is null or truco_links->>'facebook' ~ '^[A-Za-z0-9.\-]{1,50}$')
    and (truco_links->>'twitter' is null or truco_links->>'twitter' ~ '^[A-Za-z0-9_]{1,15}$')
    and (truco_links->>'web' is null or truco_links->>'web' ~ '^https?://[^\s<>"]{1,200}$')
  );

-- Cantidad de amigos de cualquier jugador (las amistades en sí siguen siendo privadas)
create or replace function public.truco_friend_count(p_user uuid) returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int from friendships
  where status = 'accepted' and (requester = p_user or addressee = p_user);
$$;
revoke execute on function public.truco_friend_count(uuid) from public, anon;
grant execute on function public.truco_friend_count(uuid) to authenticated;

-- ================= Avisos: "te toca" y novedades =================
alter table public.truco_settings add column if not exists notify_turn boolean not null default true;
alter table public.truco_settings add column if not exists notify_news boolean not null default true;

-- Quién tiene la app cerrada o en segundo plano durante una partida (para avisarle que le toca).
-- La app anota y borra su propia fila; el servidor marca notified para avisar una sola vez.
create table if not exists public.truco_away (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  since timestamptz not null default now(),
  notified boolean not null default false
);
alter table public.truco_away enable row level security;
drop policy if exists "ver mi ausencia" on public.truco_away;
create policy "ver mi ausencia" on public.truco_away for select using (auth.uid() = user_id);
drop policy if exists "anotar mi ausencia" on public.truco_away;
create policy "anotar mi ausencia" on public.truco_away for insert with check (auth.uid() = user_id);
drop policy if exists "cambiar mi ausencia" on public.truco_away;
create policy "cambiar mi ausencia" on public.truco_away for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "borrar mi ausencia" on public.truco_away;
create policy "borrar mi ausencia" on public.truco_away for delete using (auth.uid() = user_id);

-- ================= Aviso a los administradores: nuevo registro =================
alter table public.truco_settings add column if not exists notify_signups boolean not null default true;

-- Al crearse un perfil, la base le pide al servidor del truco que avise a los administradores.
-- Si algo falla, el registro sigue igual (el aviso no es importante).
create or replace function public.truco_notify_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform net.http_post(
      url := 'https://piuqvrtqooqppcurueid.supabase.co/functions/v1/truco',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer sb_publishable_pGTOCLWitz928WEb9lTfIQ_44rVgLTh',
        'apikey', 'sb_publishable_pGTOCLWitz928WEb9lTfIQ_44rVgLTh',
        'x-region', 'us-west-2',
        'x-cron-key', (select value from public.truco_config where key = 'cron_key')
      ),
      body := jsonb_build_object('op', 'new_user', 'userId', new.id),
      timeout_milliseconds := 10000
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke execute on function public.truco_notify_signup() from public, anon, authenticated;
drop trigger if exists truco_notify_signup on public.profiles;
create trigger truco_notify_signup after insert on public.profiles
  for each row execute function public.truco_notify_signup();

-- ---------- Reportes de errores (los mandan los jugadores, los leen los administradores) ----------
create table if not exists public.truco_reports (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles (id) on delete set null default auth.uid(),
  message text not null check (length(btrim(message)) between 3 and 2000),
  context jsonb not null default '{}'::jsonb, -- dispositivo, pantalla y versión: para reproducir el error
  status text not null default 'nuevo' check (status in ('nuevo', 'resuelto')),
  created_at timestamptz not null default now()
);
create index if not exists truco_reports_created on public.truco_reports (created_at desc);
alter table public.truco_reports enable row level security;

drop policy if exists "jugadores reportan errores" on public.truco_reports;
create policy "jugadores reportan errores" on public.truco_reports for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "admins ven los reportes" on public.truco_reports;
create policy "admins ven los reportes" on public.truco_reports for select to authenticated using (truco_is_admin());
drop policy if exists "admins marcan los reportes" on public.truco_reports;
create policy "admins marcan los reportes" on public.truco_reports for update to authenticated using (truco_is_admin()) with check (truco_is_admin());
drop policy if exists "admins borran los reportes" on public.truco_reports;
create policy "admins borran los reportes" on public.truco_reports for delete to authenticated using (truco_is_admin());

-- Quién reporta lo anota la base, y cada uno puede mandar hasta 10 por hora (contra el spam)
create or replace function public.truco_reports_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.status := 'nuevo';
    new.created_at := now();
    if (select count(*) from truco_reports where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
      raise exception 'Mandaste muchos reportes seguidos. Probá de nuevo en un rato.';
    end if;
  else
    -- Los administradores solo cambian el estado
    new.user_id := old.user_id;
    new.message := old.message;
    new.context := old.context;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists truco_reports_guard on public.truco_reports;
create trigger truco_reports_guard
before insert or update on public.truco_reports
for each row execute function public.truco_reports_guard();

-- Respuestas a los reportes: el administrador contesta y al jugador le aparece en la app
alter table public.truco_reports add column if not exists reply text check (reply is null or length(btrim(reply)) between 1 and 1000);
alter table public.truco_reports add column if not exists replied_at timestamptz;
alter table public.truco_reports add column if not exists replied_by uuid references public.profiles (id) on delete set null;
alter table public.truco_reports add column if not exists reply_seen_at timestamptz;
create index if not exists truco_reports_unseen_reply on public.truco_reports (user_id) where reply is not null and reply_seen_at is null;

-- Responder (solo administradores). Queda como resuelto; si se responde de nuevo, el jugador la vuelve a ver.
create or replace function public.truco_admin_reply_report(p_id bigint, p_reply text)
returns public.truco_reports
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r truco_reports;
  msg text := btrim(coalesce(p_reply, ''));
begin
  if not truco_is_admin() then raise exception 'Solo para administradores'; end if;
  if length(msg) = 0 then raise exception 'Escribí la respuesta.'; end if;
  if length(msg) > 1000 then raise exception 'La respuesta es muy larga (hasta 1000 letras).'; end if;
  update truco_reports
     set reply = msg, replied_at = now(), replied_by = auth.uid(), reply_seen_at = null, status = 'resuelto'
   where id = p_id
  returning * into r;
  if r.id is null then raise exception 'Ese reporte ya no existe.'; end if;
  if r.user_id is null then raise exception 'La cuenta que mandó el reporte ya no existe.'; end if;
  return r;
end;
$$;
revoke all on function public.truco_admin_reply_report(bigint, text) from public, anon;
grant execute on function public.truco_admin_reply_report(bigint, text) to authenticated;

-- Mis respuestas sin ver (lo que pregunté y lo que me contestaron)
create or replace function public.truco_my_report_replies()
returns table (id bigint, message text, reply text, replied_at timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select r.id, r.message, r.reply, r.replied_at from truco_reports r
  where r.user_id = auth.uid() and r.reply is not null and r.reply_seen_at is null
  order by r.replied_at;
$$;
revoke all on function public.truco_my_report_replies() from public, anon;
grant execute on function public.truco_my_report_replies() to authenticated;

-- Ya vi las respuestas
create or replace function public.truco_report_replies_seen(p_ids bigint[])
returns void
language sql
security definer
set search_path to 'public'
as $$
  update truco_reports set reply_seen_at = now() where user_id = auth.uid() and id = any (p_ids) and reply_seen_at is null;
$$;
revoke all on function public.truco_report_replies_seen(bigint[]) from public, anon;
grant execute on function public.truco_report_replies_seen(bigint[]) to authenticated;

-- ---------- Colección (voces, barajas, mesas, diálogos y stickers) ----------
-- Lo que eligió cada jugador. Lo ven todos (así en una mesa online se usa la mesa y la baraja del anfitrión).
-- { "voice": "random" | null, "deck": "<id>" | "random", "mesa": "<id>" | "random", "dialog": "<id>" | null, "stickers": "<id>" | null }
alter table public.profiles add column if not exists truco_collection jsonb not null default '{}'::jsonb;
alter table public.profiles drop constraint if exists profiles_truco_collection_check;
alter table public.profiles add constraint profiles_truco_collection_check
  check (jsonb_typeof(truco_collection) = 'object' and octet_length(truco_collection::text) <= 500);

-- Ítems que se ganan o se regalan (los que tienen todos vienen con la app y no se guardan acá).
-- Solo los carga el servidor o un administrador; cada jugador ve los suyos.
create table if not exists public.truco_items (
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('voices', 'decks', 'mesas', 'dialogs', 'stickers')),
  item_id text not null check (length(item_id) between 1 and 40),
  source text check (length(source) <= 80), -- de dónde salió: "escalera", "regalo", "torneo"…
  created_at timestamptz not null default now(),
  primary key (user_id, kind, item_id)
);
alter table public.truco_items enable row level security;
drop policy if exists "ver mis items" on public.truco_items;
create policy "ver mis items" on public.truco_items for select to authenticated using (user_id = auth.uid() or truco_is_admin());
drop policy if exists "admins regalan items" on public.truco_items;
create policy "admins regalan items" on public.truco_items for insert to authenticated with check (truco_is_admin());
drop policy if exists "admins sacan items" on public.truco_items;
create policy "admins sacan items" on public.truco_items for delete to authenticated using (truco_is_admin());

-- ---------- Trucoins (monedas del juego) ----------
-- Se ganan contra la máquina y sirven para comprar ítems de la colección.
-- Todo lo calcula la base (truco_award / truco_buy): la app solo avisa que ganó o qué quiere comprar.
create table if not exists public.truco_wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
alter table public.truco_wallets enable row level security;
drop policy if exists "ver mi billetera" on public.truco_wallets;
create policy "ver mi billetera" on public.truco_wallets for select to authenticated using (user_id = auth.uid());

-- Cada movimiento: lo ganado (amount > 0) y lo gastado (amount < 0)
create table if not exists public.truco_coin_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  reason text not null, -- libre | escalera | escalera-primera | compra
  ref text,             -- el rival, o el item comprado (kind:item)
  capped boolean not null default false, -- si cuenta para el tope diario
  created_at timestamptz not null default now()
);
create index if not exists truco_coin_log_user on public.truco_coin_log (user_id, created_at desc);
create unique index if not exists truco_coin_log_first_win on public.truco_coin_log (user_id, ref) where reason = 'escalera-primera';
alter table public.truco_coin_log enable row level security;
drop policy if exists "ver mis movimientos" on public.truco_coin_log;
create policy "ver mis movimientos" on public.truco_coin_log for select to authenticated using (user_id = auth.uid());

-- Tienda: lo que se puede comprar y cuánto cuesta (la lee todo el mundo)
create table if not exists public.truco_shop (
  kind text not null check (kind in ('voices', 'decks', 'mesas', 'dialogs', 'stickers')),
  item_id text not null,
  price integer not null check (price > 0),
  active boolean not null default true,
  primary key (kind, item_id)
);
alter table public.truco_shop enable row level security;
drop policy if exists "ver la tienda" on public.truco_shop;
create policy "ver la tienda" on public.truco_shop for select using (true);
insert into public.truco_shop (kind, item_id, price) values
  ('mesas', 'medianoche', 600), ('mesas', 'tango', 600), ('mesas', 'playa', 600),
  ('decks', 'neon', 1000), ('decks', 'deco', 1000)
on conflict (kind, item_id) do update set price = excluded.price, active = true;

-- Escalera: orden de los rivales, premio de la primera victoria y de la revancha
create or replace function public.truco_ladder_prize(p_rival text, out pos integer, out first_prize integer, out replay integer)
language sql immutable as $$
  select x.pos, x.first_prize, x.replay from (values
    ('pibe', 1, 10, 2), ('rosa', 2, 15, 2), ('cacho', 3, 20, 2), ('tia', 4, 25, 2),
    ('abuelo', 5, 40, 5), ('mudo', 6, 45, 5), ('gallego', 7, 50, 5), ('colorada', 8, 60, 5),
    ('profe', 9, 100, 10), ('viuda', 10, 120, 10), ('turco', 11, 150, 10), ('campeon', 12, 250, 10)
  ) as x(rival, pos, first_prize, replay) where x.rival = p_rival;
$$;
create or replace function public.truco_ladder_rival_at(p_pos integer)
returns text language sql immutable as $$
  select x.rival from (values
    ('pibe', 1), ('rosa', 2), ('cacho', 3), ('tia', 4), ('abuelo', 5), ('mudo', 6),
    ('gallego', 7), ('colorada', 8), ('profe', 9), ('viuda', 10), ('turco', 11), ('campeon', 12)
  ) as x(rival, pos) where x.pos = p_pos;
$$;

-- Ganaste una partida contra la máquina: suma las trucoins que corresponden.
-- p_mode libre (con p_level y p_target) o escalera (con p_rival).
-- Tope diario: 50 entre partidas libres y revanchas (la primera victoria contra cada rival no cuenta).
create or replace function public.truco_award(p_mode text, p_level text default null, p_target integer default null, p_rival text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  daily_cap constant integer := 50;
  used integer := 0;
  amount integer := 0;
  why text;
  is_capped boolean := true;
  prize record;
  prev text;
  bal integer;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  -- Una partida dura minutos: dos premios en menos de 60 segundos no son de verdad
  if exists (select 1 from truco_coin_log l where l.user_id = uid and l.amount > 0 and l.created_at > now() - interval '60 seconds') then
    return jsonb_build_object('amount', 0, 'reason', 'muy-rapido', 'balance', coalesce((select w.balance from truco_wallets w where w.user_id = uid), 0));
  end if;

  if p_mode = 'libre' then
    why := 'libre';
    amount := case p_level
      when 'facil' then case when p_target >= 30 then 2 else 1 end
      when 'normal' then case when p_target >= 30 then 5 else 3 end
      when 'dificil' then case when p_target >= 30 then 10 else 5 end
      else 0 end;
  elsif p_mode = 'escalera' then
    select * into prize from truco_ladder_prize(p_rival);
    if prize.pos is null then raise exception 'Rival desconocido'; end if;
    if not exists (select 1 from truco_coin_log l where l.user_id = uid and l.reason = 'escalera-primera' and l.ref = p_rival) then
      -- La primera victoria se cobra en orden: hay que haberle ganado antes al anterior
      prev := truco_ladder_rival_at(prize.pos - 1);
      if prev is null or exists (select 1 from truco_coin_log l where l.user_id = uid and l.reason = 'escalera-primera' and l.ref = prev) then
        why := 'escalera-primera';
        amount := prize.first_prize;
        is_capped := false;
      end if;
    end if;
    if why is null then
      why := 'escalera';
      amount := prize.replay;
    end if;
  else
    raise exception 'Modo desconocido';
  end if;

  if is_capped then
    select coalesce(sum(l.amount), 0) into used from truco_coin_log l
    where l.user_id = uid and l.capped and l.amount > 0
      and (l.created_at at time zone 'America/Argentina/Buenos_Aires')::date = today;
    amount := greatest(0, least(amount, daily_cap - used));
  end if;

  if amount > 0 then
    insert into truco_coin_log (user_id, amount, reason, ref, capped) values (uid, amount, why, p_rival, is_capped);
    insert into truco_wallets (user_id, balance) values (uid, amount)
    on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now();
  end if;
  select w.balance into bal from truco_wallets w where w.user_id = uid;
  return jsonb_build_object(
    'amount', amount,
    'reason', case when amount = 0 and is_capped then 'tope' else why end,
    'balance', coalesce(bal, 0),
    'left_today', case when is_capped then greatest(0, daily_cap - used - amount) end
  );
end;
$$;
revoke all on function public.truco_award(text, text, integer, text) from public, anon;
grant execute on function public.truco_award(text, text, integer, text) to authenticated;

-- Comprar un ítem de la tienda: descuenta las trucoins y lo suma a tu colección
create or replace function public.truco_buy(p_kind text, p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  cost integer;
  bal integer;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select s.price into cost from truco_shop s where s.kind = p_kind and s.item_id = p_item and s.active;
  if cost is null then raise exception 'Ese ítem no está a la venta'; end if;
  if exists (select 1 from truco_items i where i.user_id = uid and i.kind = p_kind and i.item_id = p_item) then
    raise exception 'Ya lo tenés en tu colección';
  end if;
  update truco_wallets w set balance = w.balance - cost, updated_at = now()
  where w.user_id = uid and w.balance >= cost
  returning w.balance into bal;
  if bal is null then raise exception 'No te alcanzan las trucoins'; end if;
  insert into truco_items (user_id, kind, item_id, source) values (uid, p_kind, p_item, 'tienda');
  insert into truco_coin_log (user_id, amount, reason, ref, capped) values (uid, -cost, 'compra', p_kind || ':' || p_item, false);
  return jsonb_build_object('balance', bal);
end;
$$;
revoke all on function public.truco_buy(text, text) from public, anon;
grant execute on function public.truco_buy(text, text) to authenticated;

-- ---------- Ofertas de la tienda ----------
-- sale_price: oferta puesta a mano por un administrador (null = sin oferta)
alter table public.truco_shop add column if not exists sale_price integer check (sale_price is null or sale_price > 0);

-- Oferta del día: un ítem que no tenías, con 30% de descuento (una por día: si la comprás, no sale otra). Cambia a la medianoche (hora de Argentina)
-- y es distinta para cada jugador.
create or replace function public.truco_daily_offer()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  pick record;
begin
  if uid is null then return null; end if;
  select s.kind, s.item_id, s.price into pick
  from truco_shop s
  where s.active
    -- lo que ya tenías antes de hoy no entra; lo que compraste hoy sí (así la oferta queda fija todo el día)
    and not exists (
      select 1 from truco_items i where i.user_id = uid and i.kind = s.kind and i.item_id = s.item_id
        and i.created_at < (today::timestamp at time zone 'America/Argentina/Buenos_Aires')
    )
  order by md5(uid::text || today::text || s.kind || s.item_id)
  limit 1;
  if pick.item_id is null then return null; end if;
  return jsonb_build_object(
    'kind', pick.kind,
    'item_id', pick.item_id,
    'price', pick.price,
    'offer_price', greatest(1, round(pick.price * 0.7)::integer),
    'ends_at', ((today + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'),
    'owned', exists (select 1 from truco_items i where i.user_id = uid and i.kind = pick.kind and i.item_id = pick.item_id)
  );
end;
$$;
revoke all on function public.truco_daily_offer() from public, anon;
grant execute on function public.truco_daily_offer() to authenticated;

-- Comprar: el precio es el de la oferta del día (si es esa), el de la oferta puesta a mano, o el normal
create or replace function public.truco_buy(p_kind text, p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  cost integer;
  offer jsonb;
  bal integer;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select coalesce(s.sale_price, s.price) into cost from truco_shop s where s.kind = p_kind and s.item_id = p_item and s.active;
  if cost is null then raise exception 'Ese ítem no está a la venta'; end if;
  if exists (select 1 from truco_items i where i.user_id = uid and i.kind = p_kind and i.item_id = p_item) then
    raise exception 'Ya lo tenés en tu colección';
  end if;
  offer := truco_daily_offer();
  if offer is not null and offer ->> 'kind' = p_kind and offer ->> 'item_id' = p_item then
    cost := least(cost, (offer ->> 'offer_price')::integer);
  end if;
  update truco_wallets w set balance = w.balance - cost, updated_at = now()
  where w.user_id = uid and w.balance >= cost
  returning w.balance into bal;
  if bal is null then raise exception 'No te alcanzan las trucoins'; end if;
  insert into truco_items (user_id, kind, item_id, source) values (uid, p_kind, p_item, 'tienda');
  insert into truco_coin_log (user_id, amount, reason, ref, capped) values (uid, -cost, 'compra', p_kind || ':' || p_item, false);
  return jsonb_build_object('balance', bal, 'paid', cost);
end;
$$;
revoke all on function public.truco_buy(text, text) from public, anon;
grant execute on function public.truco_buy(text, text) to authenticated;

-- ---------- Consumibles: multiplicadores de trucoins ----------
-- Se compran (se pueden tener varios), se activan de a uno y se gastan solo ganando.
alter table public.truco_shop drop constraint if exists truco_shop_kind_check;
alter table public.truco_shop add constraint truco_shop_kind_check check (kind in ('voices', 'decks', 'mesas', 'dialogs', 'stickers', 'consumables'));
insert into public.truco_shop (kind, item_id, price) values
  ('consumables', 'envion', 75), ('consumables', 'doble', 150), ('consumables', 'racha', 200)
on conflict (kind, item_id) do update set price = excluded.price, active = true;

-- Qué multiplica cada consumible y cuántas partidas ganadas dura
create or replace function public.truco_consumable_info(p_item text, out mult numeric, out wins integer)
language sql immutable as $$
  select x.mult, x.wins from (values ('envion', 1.5, 5), ('doble', 2.0, 5), ('racha', 3.0, 3)) as x(item, mult, wins)
  where x.item = p_item;
$$;

-- Los que tenés guardados
create table if not exists public.truco_consumables (
  user_id uuid not null references public.profiles (id) on delete cascade,
  item_id text not null,
  qty integer not null default 0 check (qty >= 0),
  primary key (user_id, item_id)
);
alter table public.truco_consumables enable row level security;
drop policy if exists "ver mis consumibles" on public.truco_consumables;
create policy "ver mis consumibles" on public.truco_consumables for select to authenticated using (user_id = auth.uid());

-- El que está activo (uno a la vez)
create table if not exists public.truco_boosts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  item_id text not null,
  mult numeric not null,
  wins_left integer not null check (wins_left >= 0),
  started_at timestamptz not null default now()
);
alter table public.truco_boosts enable row level security;
drop policy if exists "ver mi multiplicador" on public.truco_boosts;
create policy "ver mi multiplicador" on public.truco_boosts for select to authenticated using (user_id = auth.uid());

-- Para el tope diario se cuenta lo ganado SIN multiplicar (así el tope sube con el multiplicador)
alter table public.truco_coin_log add column if not exists base integer;
update public.truco_coin_log set base = amount where base is null;
create unique index if not exists truco_coin_log_online on public.truco_coin_log (user_id, ref) where reason in ('online', 'online-perdida');

/** Activar un consumible: lo saca de los guardados y queda multiplicando. */
create or replace function public.truco_activate_boost(p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  info record;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into info from truco_consumable_info(p_item);
  if info.mult is null then raise exception 'Consumible desconocido'; end if;
  if exists (select 1 from truco_boosts b where b.user_id = uid and b.wins_left > 0) then
    raise exception 'Ya tenés un multiplicador activo: terminalo antes de usar otro';
  end if;
  update truco_consumables c set qty = c.qty - 1 where c.user_id = uid and c.item_id = p_item and c.qty > 0;
  if not found then raise exception 'No tenés ese consumible'; end if;
  insert into truco_boosts (user_id, item_id, mult, wins_left, started_at) values (uid, p_item, info.mult, info.wins, now())
  on conflict (user_id) do update set item_id = excluded.item_id, mult = excluded.mult, wins_left = excluded.wins_left, started_at = now();
  return jsonb_build_object('item_id', p_item, 'mult', info.mult, 'wins_left', info.wins);
end;
$$;
revoke all on function public.truco_activate_boost(text) from public, anon;
grant execute on function public.truco_activate_boost(text) to authenticated;

/**
 * Suma trucoins con el tope del día y el multiplicador activo (uso interno).
 * p_base: lo que corresponde sin multiplicar · p_cap: tope diario (sin multiplicar) de ese grupo de premios
 * p_group: qué premios cuentan juntos para el tope ('maquina' u 'online') · p_win: si fue una victoria (gasta el multiplicador)
 */
create or replace function public.truco_credit(p_user uuid, p_base integer, p_reason text, p_ref text, p_cap integer, p_group text, p_win boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  reasons text[] := case p_group when 'online' then array['online', 'online-perdida'] else array['libre', 'escalera'] end;
  used integer := 0;
  base integer := p_base;
  boost record;
  mult numeric := 1;
  amount integer;
begin
  if p_cap is not null then
    select coalesce(sum(l.base), 0) into used from truco_coin_log l
    where l.user_id = p_user and l.reason = any (reasons) and l.amount > 0
      and (l.created_at at time zone 'America/Argentina/Buenos_Aires')::date = today;
    base := greatest(0, least(base, p_cap - used));
  end if;
  if base > 0 and p_win then
    update truco_boosts b set wins_left = b.wins_left - 1 where b.user_id = p_user and b.wins_left > 0
    returning b.mult, b.item_id into boost;
    if boost.mult is not null then mult := boost.mult; end if;
  end if;
  amount := round(base * mult)::integer;
  if amount > 0 then
    insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (p_user, amount, base, p_reason, p_ref, p_cap is not null);
    insert into truco_wallets (user_id, balance) values (p_user, amount)
    on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now();
  end if;
  return jsonb_build_object(
    'amount', amount,
    'mult', mult,
    'left_today', case when p_cap is not null then greatest(0, p_cap - used - base) end,
    'balance', coalesce((select w.balance from truco_wallets w where w.user_id = p_user), 0)
  );
end;
$$;
revoke all on function public.truco_credit(uuid, integer, text, text, integer, text, boolean) from public, anon, authenticated;

-- Contra la máquina (reemplaza la anterior): mismos premios, ahora con el multiplicador
create or replace function public.truco_award(p_mode text, p_level text default null, p_target integer default null, p_rival text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  daily_cap constant integer := 50;
  base integer := 0;
  why text;
  prize record;
  prev text;
  res jsonb;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  -- Una partida dura minutos: dos premios en menos de 60 segundos no son de verdad
  if exists (select 1 from truco_coin_log l where l.user_id = uid and l.amount > 0 and l.reason in ('libre', 'escalera', 'escalera-primera')
             and l.created_at > now() - interval '60 seconds') then
    return jsonb_build_object('amount', 0, 'reason', 'muy-rapido', 'balance', coalesce((select w.balance from truco_wallets w where w.user_id = uid), 0));
  end if;

  if p_mode = 'libre' then
    why := 'libre';
    base := case p_level
      when 'facil' then case when p_target >= 30 then 2 else 1 end
      when 'normal' then case when p_target >= 30 then 5 else 3 end
      when 'dificil' then case when p_target >= 30 then 10 else 5 end
      else 0 end;
  elsif p_mode = 'escalera' then
    select * into prize from truco_ladder_prize(p_rival);
    if prize.pos is null then raise exception 'Rival desconocido'; end if;
    if not exists (select 1 from truco_coin_log l where l.user_id = uid and l.reason = 'escalera-primera' and l.ref = p_rival) then
      prev := truco_ladder_rival_at(prize.pos - 1);
      if prev is null or exists (select 1 from truco_coin_log l where l.user_id = uid and l.reason = 'escalera-primera' and l.ref = prev) then
        -- Primera victoria: premio fijo, sin tope y sin multiplicador
        insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (uid, prize.first_prize, prize.first_prize, 'escalera-primera', p_rival, false);
        insert into truco_wallets (user_id, balance) values (uid, prize.first_prize)
        on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now();
        return jsonb_build_object('amount', prize.first_prize, 'reason', 'escalera-primera', 'mult', 1,
          'balance', (select w.balance from truco_wallets w where w.user_id = uid));
      end if;
    end if;
    why := 'escalera';
    base := prize.replay;
  else
    raise exception 'Modo desconocido';
  end if;

  res := truco_credit(uid, base, why, p_rival, daily_cap, 'maquina', true);
  return res || jsonb_build_object('reason', case when (res ->> 'amount')::int = 0 and base > 0 then 'tope' else why end);
end;
$$;
revoke all on function public.truco_award(text, text, integer, text) from public, anon;
grant execute on function public.truco_award(text, text, integer, text) to authenticated;

/**
 * Online: al terminar la partida, el servidor reparte las trucoins (una sola vez por sala).
 * p_rows: [{ user_id, won }] solo de quienes la terminaron (sin los que abandonaron).
 * Solo mesas públicas: mano a mano 12 ganando / 3 perdiendo · de a 4: 10 / 3. Sin tope diario. Las privadas no dan nada.
 */
create or replace function public.truco_award_online(p_room uuid, p_rows jsonb, p_public boolean, p_players integer)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r jsonb;
  uid uuid;
  won boolean;
  base integer;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    uid := (r ->> 'user_id')::uuid;
    won := coalesce((r ->> 'won')::boolean, false);
    if exists (select 1 from truco_coin_log l where l.user_id = uid and l.ref = p_room::text and l.reason in ('online', 'online-perdida')) then
      continue;
    end if;
    base := case when won then case when p_players = 4 then 10 else 12 end else 3 end;
    perform truco_credit(uid, base, case when won then 'online' else 'online-perdida' end, p_room::text, null, 'online', won); -- online no tiene tope
  end loop;
end;
$$;
revoke all on function public.truco_award_online(uuid, jsonb, boolean, integer) from public, anon, authenticated;
grant execute on function public.truco_award_online(uuid, jsonb, boolean, integer) to service_role;

-- Comprar (reemplaza la anterior): los consumibles se pueden comprar varias veces y no entran en la oferta del día
create or replace function public.truco_buy(p_kind text, p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  cost integer;
  offer jsonb;
  bal integer;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select coalesce(s.sale_price, s.price) into cost from truco_shop s where s.kind = p_kind and s.item_id = p_item and s.active;
  if cost is null then raise exception 'Ese ítem no está a la venta'; end if;
  if p_kind <> 'consumables' then
    if exists (select 1 from truco_items i where i.user_id = uid and i.kind = p_kind and i.item_id = p_item) then
      raise exception 'Ya lo tenés en tu colección';
    end if;
    offer := truco_daily_offer();
    if offer is not null and offer ->> 'kind' = p_kind and offer ->> 'item_id' = p_item then
      cost := least(cost, (offer ->> 'offer_price')::integer);
    end if;
  end if;
  update truco_wallets w set balance = w.balance - cost, updated_at = now()
  where w.user_id = uid and w.balance >= cost
  returning w.balance into bal;
  if bal is null then raise exception 'No te alcanzan las trucoins'; end if;
  if p_kind = 'consumables' then
    insert into truco_consumables (user_id, item_id, qty) values (uid, p_item, 1)
    on conflict (user_id, item_id) do update set qty = truco_consumables.qty + 1;
  else
    insert into truco_items (user_id, kind, item_id, source) values (uid, p_kind, p_item, 'tienda');
  end if;
  insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (uid, -cost, -cost, 'compra', p_kind || ':' || p_item, false);
  return jsonb_build_object('balance', bal, 'paid', cost);
end;
$$;
revoke all on function public.truco_buy(text, text) from public, anon;
grant execute on function public.truco_buy(text, text) to authenticated;

-- La oferta del día no incluye consumibles
create or replace function public.truco_daily_offer()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  pick record;
begin
  if uid is null then return null; end if;
  select s.kind, s.item_id, s.price into pick
  from truco_shop s
  where s.active and s.kind <> 'consumables'
    -- lo que ya tenías antes de hoy no entra; lo que compraste hoy sí (así la oferta queda fija todo el día)
    and not exists (
      select 1 from truco_items i where i.user_id = uid and i.kind = s.kind and i.item_id = s.item_id
        and i.created_at < (today::timestamp at time zone 'America/Argentina/Buenos_Aires')
    )
  order by md5(uid::text || today::text || s.kind || s.item_id)
  limit 1;
  if pick.item_id is null then return null; end if;
  return jsonb_build_object(
    'kind', pick.kind,
    'item_id', pick.item_id,
    'price', pick.price,
    'offer_price', greatest(1, round(pick.price * 0.7)::integer),
    'ends_at', ((today + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'),
    'owned', exists (select 1 from truco_items i where i.user_id = uid and i.kind = pick.kind and i.item_id = pick.item_id)
  );
end;
$$;
revoke all on function public.truco_daily_offer() from public, anon;
grant execute on function public.truco_daily_offer() to authenticated;

-- ---------- Los jugadores de la casa usan cosas de la tienda ----------
-- Cada uno tiene una mesa y una baraja al azar entre TODO el catálogo (las de regalo y las de la tienda),
-- y se vuelven a sortear todos los días: parecen personas con su colección. Se ve cuando son anfitriones.
-- Lo que se sume a la tienda entra solo al sorteo.
create or replace function public.truco_bots_shuffle_looks()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  mesas text[] := array['clasica', 'bodegon', 'bar', 'poker', 'campo', 'cafe', 'club']
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'mesas' and active), '{}');
  decks text[] := array['clasica']
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'decks' and active), '{}');
  n integer;
begin
  update profiles p
  set truco_collection = coalesce(p.truco_collection, '{}'::jsonb) || jsonb_build_object(
    'mesas', mesas[1 + floor(random() * array_length(mesas, 1))::int],
    'decks', decks[1 + floor(random() * array_length(decks, 1))::int]
  )
  where p.id in (select user_id from truco_bots);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.truco_bots_shuffle_looks() from public, anon, authenticated;

select public.truco_bots_shuffle_looks();
select cron.schedule('truco-casa-looks', '17 9 * * *', $cron$select public.truco_bots_shuffle_looks()$cron$);

-- ---------- De regalo solo 2 voces y 2 mesas; el resto se compra ----------
-- De regalo: voces tomas y julieta; mesas clasica y bar.
insert into public.truco_shop (kind, item_id, price) values
  ('voices', 'martin', 250), ('voices', 'denis', 250), ('voices', 'melani', 250),
  ('mesas', 'bodegon', 400), ('mesas', 'poker', 400), ('mesas', 'campo', 400), ('mesas', 'cafe', 400), ('mesas', 'club', 400)
on conflict (kind, item_id) do update set price = excluded.price, active = true;

-- Nadie pierde lo que ya usaba: quien tenía elegida una voz o una mesa que pasó a la tienda, se la queda
insert into public.truco_items (user_id, kind, item_id, source)
select p.id, 'voices', p.truco_voice, 'ya-la-tenia'
from public.profiles p
where p.truco_voice in ('martin', 'denis', 'melani') and p.id not in (select user_id from public.truco_bots)
on conflict do nothing;
insert into public.truco_items (user_id, kind, item_id, source)
select p.id, 'mesas', p.truco_collection ->> 'mesas', 'ya-la-tenia'
from public.profiles p
where p.truco_collection ->> 'mesas' in ('bodegon', 'poker', 'campo', 'cafe', 'club') and p.id not in (select user_id from public.truco_bots)
on conflict do nothing;

-- Solo se puede elegir lo que se tiene (lo de regalo, "aleatoria" o lo comprado).
-- Vale para lo que cambia cada jugador desde la app; el servidor y los administradores (sin sesión de jugador) no se controlan.
create or replace function public.truco_profile_choices_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  owns boolean;
begin
  if uid is null or uid <> new.id then return new; end if;
  if new.truco_voice is distinct from old.truco_voice and new.truco_voice is not null
     and new.truco_voice not in ('tomas', 'julieta')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'voices' and i.item_id = new.truco_voice) then
    raise exception 'Esa voz no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'mesas') is distinct from (old.truco_collection ->> 'mesas')
     and coalesce(new.truco_collection ->> 'mesas', 'random') not in ('random', 'clasica', 'bar')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'mesas' and i.item_id = new.truco_collection ->> 'mesas') then
    raise exception 'Esa mesa no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'decks') is distinct from (old.truco_collection ->> 'decks')
     and coalesce(new.truco_collection ->> 'decks', 'random') not in ('random', 'clasica')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'decks' and i.item_id = new.truco_collection ->> 'decks') then
    raise exception 'Esa baraja no es tuya: se compra en la tienda';
  end if;
  return new;
end;
$$;
drop trigger if exists truco_profile_choices_guard on public.profiles;
create trigger truco_profile_choices_guard
before update of truco_voice, truco_collection on public.profiles
for each row execute function public.truco_profile_choices_guard();

-- Los jugadores de la casa sortean entre todo: lo de regalo (2 mesas) + todo lo de la tienda
create or replace function public.truco_bots_shuffle_looks()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  mesas text[] := array['clasica', 'bar']
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'mesas' and active), '{}');
  decks text[] := array['clasica']
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'decks' and active), '{}');
  n integer;
begin
  update profiles p
  set truco_collection = coalesce(p.truco_collection, '{}'::jsonb) || jsonb_build_object(
    'mesas', mesas[1 + floor(random() * array_length(mesas, 1))::int],
    'decks', decks[1 + floor(random() * array_length(decks, 1))::int]
  )
  where p.id in (select user_id from truco_bots);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.truco_bots_shuffle_looks() from public, anon, authenticated;

-- ---------- Navidad: la baraja de regalo se puede elegir (y la usan los bots) hasta el fin del 8 de enero ----------
create or replace function public.truco_profile_choices_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or uid <> new.id then return new; end if;
  if new.truco_voice is distinct from old.truco_voice and new.truco_voice is not null
     and new.truco_voice not in ('tomas', 'julieta')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'voices' and i.item_id = new.truco_voice) then
    raise exception 'Esa voz no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'mesas') is distinct from (old.truco_collection ->> 'mesas')
     and coalesce(new.truco_collection ->> 'mesas', 'random') not in ('random', 'clasica', 'bar')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'mesas' and i.item_id = new.truco_collection ->> 'mesas') then
    raise exception 'Esa mesa no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'decks') is distinct from (old.truco_collection ->> 'decks')
     and coalesce(new.truco_collection ->> 'decks', 'random') not in ('random', 'clasica')
     -- regalo de Navidad: la tienen todos hasta el fin del 8 de enero (hora de Argentina)
     and not (new.truco_collection ->> 'decks' = 'navidad' and now() < '2027-01-09T03:00:00Z'::timestamptz)
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'decks' and i.item_id = new.truco_collection ->> 'decks') then
    raise exception 'Esa baraja no es tuya: se compra en la tienda';
  end if;
  return new;
end;
$$;

create or replace function public.truco_bots_shuffle_looks()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  mesas text[] := array['clasica', 'bar']
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'mesas' and active), '{}');
  decks text[] := array['clasica']
    || case when now() < '2027-01-09T03:00:00Z'::timestamptz then array['navidad'] else '{}'::text[] end -- regalo de Navidad
    || coalesce((select array_agg(item_id) from truco_shop where kind = 'decks' and active), '{}');
  n integer;
begin
  update profiles p
  set truco_collection = coalesce(p.truco_collection, '{}'::jsonb) || jsonb_build_object(
    'mesas', mesas[1 + floor(random() * array_length(mesas, 1))::int],
    'decks', decks[1 + floor(random() * array_length(decks, 1))::int]
  )
  where p.id in (select user_id from truco_bots);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.truco_bots_shuffle_looks() from public, anon, authenticated;

-- Últimas partidas públicas online de un jugador (para su ficha en la mesa).
-- Respeta la privacidad: si el perfil es privado, solo lo ven sus amigos (y él mismo).
create or replace function public.truco_recent_games(p_user uuid, p_limit integer default 5)
returns table (room_id uuid, played_at timestamptz, won boolean, delta integer, players integer, target integer,
               my_score integer, their_score integer, rivals uuid[], partner uuid)
language sql stable security definer set search_path = public as $$
  with allowed as (
    select auth.uid() is not null and (
      p_user = auth.uid()
      or not coalesce((select s.private_profile from truco_settings s where s.user_id = p_user), false)
      or truco_are_friends(auth.uid(), p_user)
    ) as ok
  ),
  g as (
    select l.room_id, l.created_at, l.delta, r.state,
           (select (e.ord - 1)::int from jsonb_array_elements(r.state -> 'seats') with ordinality as e(seat, ord)
             where e.seat ->> 'userId' = p_user::text limit 1) as seat
    from truco_rating_log l
    join truco_rooms r on r.id = l.room_id
    where l.user_id = p_user and (select ok from allowed)
    order by l.created_at desc
    limit least(greatest(coalesce(p_limit, 5), 1), 10)
  )
  select g.room_id,
         g.created_at,
         (g.state -> 'match' ->> 'winner')::int = g.seat % 2,
         g.delta,
         coalesce((g.state ->> 'players')::int, 2),
         coalesce((g.state -> 'match' -> 'config' ->> 'target')::int, (g.state ->> 'target')::int),
         (g.state -> 'match' -> 'score' ->> (g.seat % 2))::int,
         (g.state -> 'match' -> 'score' ->> (1 - g.seat % 2))::int,
         array(select (e.seat ->> 'userId')::uuid from jsonb_array_elements(g.state -> 'seats') with ordinality as e(seat, ord)
                where (e.ord - 1) % 2 <> g.seat % 2 and e.seat ->> 'type' = 'user'),
         (select (e.seat ->> 'userId')::uuid from jsonb_array_elements(g.state -> 'seats') with ordinality as e(seat, ord)
           where (e.ord - 1) % 2 = g.seat % 2 and (e.ord - 1) <> g.seat and e.seat ->> 'type' = 'user' limit 1)
  from g
  where g.seat is not null
  order by g.created_at desc;
$$;
revoke all on function public.truco_recent_games(uuid, integer) from public, anon;
grant execute on function public.truco_recent_games(uuid, integer) to authenticated;

-- ---------- Regalos de la administración ----------
-- Un administrador regala trucoins, un ítem de la colección o consumibles, a un jugador o a todos.
-- Se acreditan en el momento; el jugador ve el cartel de "¡Te llegó un regalo!" la próxima vez que abre la app.
create table if not exists public.truco_gifts (
  id bigint generated always as identity primary key,
  batch uuid not null,                 -- un mismo envío (a uno o a todos)
  user_id uuid not null references public.profiles (id) on delete cascade,
  coins integer not null default 0 check (coins >= 0),
  kind text,                           -- ítem regalado (null si fueron solo trucoins)
  item_id text,
  qty integer not null default 1 check (qty > 0),
  message text check (length(message) <= 200),
  to_all boolean not null default false, -- se mandó a todos
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists truco_gifts_user on public.truco_gifts (user_id) where seen_at is null;
create index if not exists truco_gifts_batch on public.truco_gifts (batch, created_at desc);
alter table public.truco_gifts enable row level security;
drop policy if exists "ver mis regalos" on public.truco_gifts;
create policy "ver mis regalos" on public.truco_gifts for select to authenticated using (user_id = auth.uid());

-- Regalar: p_user null = a todos (menos los jugadores de la casa).
-- A quien ya tenía el ítem no se le manda de nuevo (salvo que el regalo también traiga trucoins).
create or replace function public.truco_admin_gift(
  p_user uuid, p_coins integer, p_kind text, p_item text, p_qty integer default 1, p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_coins integer := coalesce(p_coins, 0);
  v_qty integer := coalesce(p_qty, 1);
  msg text := nullif(btrim(coalesce(p_message, '')), '');
  is_cons boolean := p_kind = 'consumables';
  is_item boolean := p_kind is not null and p_kind <> 'consumables';
  b uuid := gen_random_uuid();
  n integer;
begin
  if not truco_is_admin() then raise exception 'Solo para administradores'; end if;
  if v_coins < 0 or v_coins > 100000 then raise exception 'Las trucoins van de 0 a 100.000.'; end if;
  if p_kind is not null and not exists (select 1 from truco_shop s where s.kind = p_kind and s.item_id = p_item) then
    raise exception 'Ese ítem no existe.';
  end if;
  if v_coins = 0 and p_kind is null then raise exception 'Elegí qué regalar: trucoins o un ítem.'; end if;
  if is_cons and (v_qty < 1 or v_qty > 20) then raise exception 'Los consumibles van de 1 a 20.'; end if;
  if not is_cons then v_qty := 1; end if;
  if length(msg) > 200 then raise exception 'El mensaje es muy largo (hasta 200 letras).'; end if;
  if p_user is not null and not exists (select 1 from profiles p where p.id = p_user) then
    raise exception 'Ese jugador no existe.';
  end if;

  with t as (
    select p.id from profiles p
    where (p_user is null or p.id = p_user)
      and (p_user is not null or not exists (select 1 from truco_bots x where x.user_id = p.id))
  ),
  ni as (
    insert into truco_items (user_id, kind, item_id, source)
    select t.id, p_kind, p_item, 'regalo' from t where is_item
    on conflict do nothing
    returning user_id
  ),
  r as (
    select t.id, (is_cons or t.id in (select ni.user_id from ni)) as gets_item from t
  ),
  g as (
    insert into truco_gifts (batch, user_id, coins, kind, item_id, qty, message, to_all, created_by)
    select b, r.id, v_coins, case when r.gets_item then p_kind end, case when r.gets_item then p_item end, v_qty, msg, p_user is null, auth.uid()
    from r where v_coins > 0 or r.gets_item
    returning id, user_id
  ),
  w as (
    insert into truco_wallets (user_id, balance)
    select g.user_id, v_coins from g where v_coins > 0
    on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now()
  ),
  l as (
    insert into truco_coin_log (user_id, amount, base, reason, ref, capped)
    select g.user_id, v_coins, v_coins, 'regalo', g.id::text, false from g where v_coins > 0
  ),
  c as (
    insert into truco_consumables (user_id, item_id, qty)
    select g.user_id, p_item, v_qty from g where is_cons
    on conflict (user_id, item_id) do update set qty = truco_consumables.qty + excluded.qty
  )
  select count(*) into n from g;

  return jsonb_build_object('sent', n, 'batch', b);
end;
$$;
revoke all on function public.truco_admin_gift(uuid, integer, text, text, integer, text) from public, anon;
grant execute on function public.truco_admin_gift(uuid, integer, text, text, integer, text) to authenticated;

-- Ya vi mis regalos
create or replace function public.truco_gifts_seen(p_ids bigint[])
returns void
language sql
security definer
set search_path to 'public'
as $$
  update truco_gifts set seen_at = now() where user_id = auth.uid() and id = any (p_ids) and seen_at is null;
$$;
revoke all on function public.truco_gifts_seen(bigint[]) from public, anon;
grant execute on function public.truco_gifts_seen(bigint[]) to authenticated;

-- Últimos envíos (para la administración)
create or replace function public.truco_admin_gift_history(p_limit integer default 30)
returns table (
  batch uuid, created_at timestamptz, coins integer, kind text, item_id text, qty integer, message text,
  recipients integer, seen integer, to_all boolean, to_user uuid, to_username text, to_first_name text, to_last_name text, by_username text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not truco_is_admin() then raise exception 'Solo para administradores'; end if;
  return query
  select g.batch, min(g.created_at), max(g.coins), max(g.kind), max(g.item_id), max(g.qty), max(g.message),
    count(*)::int, count(g.seen_at)::int, bool_or(g.to_all),
    case when count(*) = 1 then (array_agg(g.user_id))[1] end,
    case when count(*) = 1 then (array_agg(p.username))[1] end,
    case when count(*) = 1 then (array_agg(p.first_name))[1] end,
    case when count(*) = 1 then (array_agg(p.last_name))[1] end,
    (array_agg(a.username))[1]
  from truco_gifts g
  left join profiles p on p.id = g.user_id
  left join profiles a on a.id = g.created_by
  group by g.batch
  order by min(g.created_at) desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;
grant execute on function public.truco_admin_gift_history(integer) to authenticated;

-- ---------- Perfiles: solo con sesión ----------
-- Antes cualquiera podía leer todos los perfiles con la clave pública (sin iniciar sesión).
-- La app los lee siempre con sesión y las funciones del servidor usan su propia clave.
alter policy "perfiles visibles" on public.profiles to authenticated;

-- ---------- Avatares: solo de nuestro almacenamiento o de Google ----------
-- Evita que alguien ponga de foto un link propio (para ver la IP de quien mira, o una imagen ofensiva).
alter table public.profiles add constraint profiles_avatar_url_check check (
  avatar_url is null
  or avatar_url ~ '^https://piuqvrtqooqppcurueid\.supabase\.co/storage/v1/object/public/avatars/'
  or avatar_url ~ '^https://lh[0-9]\.googleusercontent\.com/'
);
-- Solo imágenes, hasta 30 MB
update storage.buckets set file_size_limit = 31457280, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] where id = 'avatars';
-- search_path fijo (aviso de seguridad de Supabase)
alter function public.account_emails_guard() set search_path = public;
alter function public.truco_ladder_prize(text) set search_path = public;
alter function public.truco_ladder_rival_at(integer) set search_path = public;
alter function public.truco_consumable_info(text) set search_path = public;

-- ---------- Diálogos y barajas de Boca y River en la tienda ----------
insert into public.truco_shop (kind, item_id, price) values
  ('dialogs', 'neon', 300), ('dialogs', 'fuego', 300), ('dialogs', 'historieta', 300),
  ('decks', 'boca', 1000), ('decks', 'river', 1000)
on conflict (kind, item_id) do update set price = excluded.price, active = true;

-- Que nadie use una voz, mesa, baraja o diálogo que no tiene (reemplaza la anterior: suma los diálogos)
create or replace function public.truco_profile_choices_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null or uid <> new.id then return new; end if;
  if new.truco_voice is distinct from old.truco_voice and new.truco_voice is not null
     and new.truco_voice not in ('tomas', 'julieta')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'voices' and i.item_id = new.truco_voice) then
    raise exception 'Esa voz no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'mesas') is distinct from (old.truco_collection ->> 'mesas')
     and coalesce(new.truco_collection ->> 'mesas', 'random') not in ('random', 'clasica', 'bar')
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'mesas' and i.item_id = new.truco_collection ->> 'mesas') then
    raise exception 'Esa mesa no es tuya: se compra en la tienda';
  end if;
  if (new.truco_collection ->> 'decks') is distinct from (old.truco_collection ->> 'decks')
     and coalesce(new.truco_collection ->> 'decks', 'random') not in ('random', 'clasica')
     -- regalo de Navidad: la tienen todos hasta el fin del 8 de enero (hora de Argentina)
     and not (new.truco_collection ->> 'decks' = 'navidad' and now() < '2027-01-09T03:00:00Z'::timestamptz)
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'decks' and i.item_id = new.truco_collection ->> 'decks') then
    raise exception 'Esa baraja no es tuya: se compra en la tienda';
  end if;
  -- Diálogos: ninguno viene con la app (salvo el de Navidad, de regalo hasta el fin del 8 de enero)
  if (new.truco_collection ->> 'dialogs') is distinct from (old.truco_collection ->> 'dialogs')
     and (new.truco_collection ->> 'dialogs') is not null
     and not (new.truco_collection ->> 'dialogs' = 'navidad' and now() < '2027-01-09T03:00:00Z'::timestamptz)
     and not exists (select 1 from truco_items i where i.user_id = uid and i.kind = 'dialogs' and i.item_id = new.truco_collection ->> 'dialogs') then
    raise exception 'Ese diálogo no es tuyo: se compra en la tienda';
  end if;
  return new;
end;
$function$;

-- El diálogo de Navidad es regalo de temporada: no se vende (queda la fila, sin activar, por quien ya lo compró)
update public.truco_shop set active = false where kind = 'dialogs' and item_id = 'navidad';

-- ================= Invitar amigos: los dos ganan trucoins =================
-- Cada jugador tiene su link (eltrucazo.com/?amigo=usuario). Quien entra por ahí y crea su cuenta queda
-- anotado como invitado; cuando termina su primera partida (contra la compu o online) cobran los dos.
-- Quien invita cobra hasta 30 amigos; el invitado cobra siempre su bienvenida.
create table if not exists public.truco_invites (
  invitee uuid primary key references public.profiles (id) on delete cascade,
  inviter uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (invitee <> inviter)
);
create index if not exists truco_invites_inviter on public.truco_invites (inviter, created_at desc);
alter table public.truco_invites enable row level security;
create policy "ver mis invitaciones" on public.truco_invites for select to authenticated
  using (inviter = auth.uid() or invitee = auth.uid());

/** El invitado se anota con el usuario de quien lo invitó (solo cuentas nuevas que todavía no jugaron). */
create or replace function public.truco_invite_claim(p_username text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  v_inviter profiles%rowtype;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select * into v_inviter from profiles p where p.username = lower(trim(p_username));
  if v_inviter.id is null or v_inviter.id = uid or exists (select 1 from truco_bots b where b.user_id = v_inviter.id) then
    return jsonb_build_object('ok', false, 'reason', 'no-existe');
  end if;
  if exists (select 1 from truco_invites i where i.invitee = uid) then
    return jsonb_build_object('ok', false, 'reason', 'ya-invitado');
  end if;
  -- Solo cuentas recién creadas que todavía no terminaron ninguna partida
  if (select p.created_at from profiles p where p.id = uid) < now() - interval '3 days'
     or exists (select 1 from truco_coin_log l where l.user_id = uid and l.reason in ('libre', 'escalera', 'escalera-primera', 'online', 'online-perdida'))
     or exists (select 1 from truco_rating_log r where r.user_id = uid) then
    return jsonb_build_object('ok', false, 'reason', 'cuenta-vieja');
  end if;
  insert into truco_invites (invitee, inviter) values (uid, v_inviter.id) on conflict do nothing;
  return jsonb_build_object('ok', true, 'inviter', jsonb_build_object(
    'id', v_inviter.id, 'username', v_inviter.username, 'first_name', v_inviter.first_name, 'last_name', v_inviter.last_name));
end;
$$;
revoke all on function public.truco_invite_claim(text) from public, anon;
grant execute on function public.truco_invite_claim(text) to authenticated;

/** Paga la invitación de este jugador si estaba pendiente (uso interno: lo llaman la base y el servidor). */
create or replace function public.truco_invite_pay(p_user uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_prize constant integer := 200;
  v_max constant integer := 30;
  v_inviter uuid;
  v_paid integer;
  v_batch uuid := gen_random_uuid();
  v_who text;
  v_new text;
begin
  update truco_invites i set paid_at = now() where i.invitee = p_user and i.paid_at is null
  returning i.inviter into v_inviter;
  if v_inviter is null then return false; end if;

  select coalesce(nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), '@' || p.username) into v_new from profiles p where p.id = p_user;
  select coalesce(nullif(p.first_name, ''), '@' || p.username) into v_who from profiles p where p.id = v_inviter;

  -- Bienvenida para el invitado
  insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (p_user, v_prize, v_prize, 'invitado', v_inviter::text, false);
  insert into truco_wallets (user_id, balance) values (p_user, v_prize)
  on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now();
  insert into truco_gifts (batch, user_id, coins, message) values (v_batch, p_user, v_prize, 'Bienvenida: te invitó ' || v_who);

  -- Premio para quien invitó (hasta 30 amigos)
  select count(*) into v_paid from truco_coin_log l where l.user_id = v_inviter and l.reason = 'invitacion';
  if v_paid < v_max then
    insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (v_inviter, v_prize, v_prize, 'invitacion', p_user::text, false);
    insert into truco_wallets (user_id, balance) values (v_inviter, v_prize)
    on conflict (user_id) do update set balance = truco_wallets.balance + excluded.balance, updated_at = now();
    insert into truco_gifts (batch, user_id, coins, message) values (v_batch, v_inviter, v_prize, v_new || ' se sumó con tu invitación');
    -- Aviso al celular de quien invitó (si falla, no importa)
    begin
      perform net.http_post(
        url := 'https://piuqvrtqooqppcurueid.supabase.co/functions/v1/truco',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer sb_publishable_pGTOCLWitz928WEb9lTfIQ_44rVgLTh',
          'apikey', 'sb_publishable_pGTOCLWitz928WEb9lTfIQ_44rVgLTh',
          'x-region', 'us-west-2',
          'x-cron-key', (select value from public.truco_config where key = 'cron_key')
        ),
        body := jsonb_build_object('op', 'invite_paid', 'inviter', v_inviter, 'invitee', p_user, 'coins', v_prize),
        timeout_milliseconds := 10000
      );
    exception when others then
      null;
    end;
  end if;
  return true;
end;
$$;
revoke all on function public.truco_invite_pay(uuid) from public, anon, authenticated;
grant execute on function public.truco_invite_pay(uuid) to service_role;

-- Primera partida con premio (contra la compu o online pública): paga la invitación
create or replace function public.truco_invite_on_coin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from truco_invites i where i.invitee = new.user_id and i.paid_at is null) then
    perform truco_invite_pay(new.user_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.truco_invite_on_coin() from public, anon, authenticated;
create or replace trigger truco_invite_on_coin
  after insert on public.truco_coin_log
  for each row when (new.reason in ('libre', 'escalera', 'escalera-primera', 'online', 'online-perdida'))
  execute function public.truco_invite_on_coin();

/** Mis invitados: quién se sumó y si ya cobramos. */
create or replace function public.truco_my_invites()
returns table (user_id uuid, username text, first_name text, last_name text, avatar_url text, created_at timestamptz, paid_at timestamptz)
language sql
security definer
set search_path to 'public'
as $$
  select p.id, p.username, p.first_name, p.last_name, p.avatar_url, i.created_at, i.paid_at
  from truco_invites i join profiles p on p.id = i.invitee
  where i.inviter = auth.uid()
  order by i.created_at desc
  limit 100;
$$;
revoke all on function public.truco_my_invites() from public, anon;
grant execute on function public.truco_my_invites() to authenticated;

-- El historial de regalos de la administración no muestra los premios por invitar
create or replace function public.truco_admin_gift_history(p_limit integer default 30)
returns table (
  batch uuid, created_at timestamptz, coins integer, kind text, item_id text, qty integer, message text,
  recipients integer, seen integer, to_all boolean, to_user uuid, to_username text, to_first_name text, to_last_name text, by_username text
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not truco_is_admin() then raise exception 'Solo para administradores'; end if;
  return query
  select g.batch, min(g.created_at), max(g.coins), max(g.kind), max(g.item_id), max(g.qty), max(g.message),
    count(*)::int, count(g.seen_at)::int, bool_or(g.to_all),
    case when count(*) = 1 then (array_agg(g.user_id))[1] end,
    case when count(*) = 1 then (array_agg(p.username))[1] end,
    case when count(*) = 1 then (array_agg(p.first_name))[1] end,
    case when count(*) = 1 then (array_agg(p.last_name))[1] end,
    (array_agg(a.username))[1]
  from truco_gifts g
  left join profiles p on p.id = g.user_id
  left join profiles a on a.id = g.created_by
  where g.created_by is not null
  group by g.batch
  order by min(g.created_at) desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
end;
$$;
grant execute on function public.truco_admin_gift_history(integer) to authenticated;

-- ================= Consumibles: uno por día =================
-- Se puede comprar un solo consumible por día (hora de Argentina). Los regalos no cuentan.
create or replace function public.truco_consumable_bought_today()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from truco_coin_log l
    where l.user_id = auth.uid() and l.reason = 'compra' and l.ref like 'consumables:%'
      and (l.created_at at time zone 'America/Argentina/Buenos_Aires')::date = (now() at time zone 'America/Argentina/Buenos_Aires')::date
  );
$$;
revoke all on function public.truco_consumable_bought_today() from public, anon;
grant execute on function public.truco_consumable_bought_today() to authenticated;

create or replace function public.truco_buy(p_kind text, p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  cost integer;
  offer jsonb;
  bal integer;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión'; end if;
  select coalesce(s.sale_price, s.price) into cost from truco_shop s where s.kind = p_kind and s.item_id = p_item and s.active;
  if cost is null then raise exception 'Ese ítem no está a la venta'; end if;
  -- De a una compra por persona (dos toques seguidos no pasan los dos)
  perform 1 from truco_wallets w where w.user_id = uid for update;
  if p_kind = 'consumables' and truco_consumable_bought_today() then
    raise exception 'Ya compraste un consumible hoy: mañana podés comprar otro';
  end if;
  if p_kind <> 'consumables' then
    if exists (select 1 from truco_items i where i.user_id = uid and i.kind = p_kind and i.item_id = p_item) then
      raise exception 'Ya lo tenés en tu colección';
    end if;
    offer := truco_daily_offer();
    if offer is not null and offer ->> 'kind' = p_kind and offer ->> 'item_id' = p_item then
      cost := least(cost, (offer ->> 'offer_price')::integer);
    end if;
  end if;
  update truco_wallets w set balance = w.balance - cost, updated_at = now()
  where w.user_id = uid and w.balance >= cost
  returning w.balance into bal;
  if bal is null then raise exception 'No te alcanzan las trucoins'; end if;
  if p_kind = 'consumables' then
    insert into truco_consumables (user_id, item_id, qty) values (uid, p_item, 1)
    on conflict (user_id, item_id) do update set qty = truco_consumables.qty + 1;
  else
    insert into truco_items (user_id, kind, item_id, source) values (uid, p_kind, p_item, 'tienda');
  end if;
  insert into truco_coin_log (user_id, amount, base, reason, ref, capped) values (uid, -cost, -cost, 'compra', p_kind || ':' || p_item, false);
  return jsonb_build_object('balance', bal, 'paid', cost);
end;
$$;
revoke all on function public.truco_buy(text, text) from public, anon;
grant execute on function public.truco_buy(text, text) to authenticated;

-- ================= Tienda: 5 mesas y 6 barajas nuevas =================
insert into public.truco_shop (kind, item_id, price) values
  ('mesas', 'parrilla', 600), ('mesas', 'quincho', 400), ('mesas', 'tribuna', 600), ('mesas', 'fileteado', 600), ('mesas', 'oficina', 400),
  ('decks', 'celeste', 1000), ('decks', 'fileteado', 1000), ('decks', 'racing', 1000),
  ('decks', 'independiente', 1000), ('decks', 'sanlorenzo', 1000), ('decks', 'gaucho', 1000)
on conflict (kind, item_id) do update set price = excluded.price, active = true;

-- ================= Baraja "Ancho de espada": se gana al llegar al nivel 14 =================
-- No está en la tienda. Cuando los puntos llegan al mínimo del nivel 14 (src/server/ranking.js: LEVEL_MIN[13]),
-- queda en truco_items para siempre (aunque después baje de nivel).
create or replace function public.truco_level_rewards()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.points >= 19362 then
    insert into truco_items (user_id, kind, item_id, source) values (new.user_id, 'decks', 'ancho', 'nivel 14')
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.truco_level_rewards() from public, anon, authenticated;
drop trigger if exists truco_level_rewards on public.truco_ratings;
create trigger truco_level_rewards after insert or update of points on public.truco_ratings
  for each row execute function public.truco_level_rewards();
-- Los que ya están en el nivel 14
insert into public.truco_items (user_id, kind, item_id, source)
select r.user_id, 'decks', 'ancho', 'nivel 14' from public.truco_ratings r where r.points >= 19362
on conflict do nothing;

-- ================= Tres diálogos nuevos =================
insert into public.truco_shop (kind, item_id, price) values
  ('dialogs', 'fileteado', 300), ('dialogs', 'pizarra', 300), ('dialogs', 'trapo', 300)
on conflict (kind, item_id) do update set price = excluded.price, active = true;
