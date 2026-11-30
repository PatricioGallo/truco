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
