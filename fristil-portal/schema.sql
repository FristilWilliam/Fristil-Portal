-- Fristil artistportal: databaseoppsett (versjon 1)
-- Kjøres én gang i Supabase: SQL Editor -> New query -> lim inn -> Run.

-- ============ Tabeller ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role text not null default 'artist' check (role in ('admin','artist')),
  phone text,
  created_at timestamptz not null default now()
);

create table public.songs (
  id bigint generated always as identity (start with 1000) primary key, -- Track ID
  kunde_navn text not null,
  kunde_id text not null,
  type text not null default 'Låt' check (type in ('Låt','Intro','Outro')),
  has_intro boolean not null default false,
  has_outro boolean not null default false,
  levering date not null,
  produsent_id uuid references public.profiles(id),
  notat text,
  onskeskjema_url text,
  messenger_url text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.requests (
  id bigint generated always as identity primary key,
  song_id bigint not null references public.songs(id) on delete cascade,
  artist_id uuid not null references public.profiles(id),
  fee integer not null check (fee >= 0),
  answer text not null default 'venter' check (answer in ('venter','ja','nei','utløpt')),
  sent_at timestamptz,
  answered_at timestamptz,
  klar_for_faktura_at timestamptz,
  fakturert_belop integer,
  fakturert_dato date,
  betalt_at timestamptz,
  unique (song_id, artist_id)
);

create table public.tasks (
  id bigint generated always as identity primary key,
  song_id bigint not null references public.songs(id) on delete cascade,
  artist_id uuid not null references public.profiles(id),
  type text not null check (type in ('Beat','Vokal','Mix','Intro','Outro','Cover','Canvas','Lineup','Annet')),
  due date not null,
  done_at timestamptz
);

create table public.messages (
  id bigint generated always as identity primary key,
  song_id bigint not null references public.songs(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table public.log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  action text not null,
  song_id bigint,
  detail jsonb
);

create index on public.requests (artist_id);
create index on public.requests (song_id);
create index on public.tasks (artist_id, due);
create index on public.messages (song_id, created_at);

-- ============ Hjelpefunksjoner ============
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.has_request(p_song bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests
                 where song_id = p_song and artist_id = auth.uid() and sent_at is not null);
$$;

-- Låta er godkjent når alle forespørsler er ja
create or replace function public.song_approved(p_song bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests where song_id = p_song)
     and not exists (select 1 from public.requests where song_id = p_song and answer <> 'ja');
$$;

-- Navn på artistene på en låt, uten honorar. Bare for den som selv er med.
create or replace function public.song_artist_names(p_song bigint)
returns table (artist_id uuid, name text, answer text)
language sql stable security definer set search_path = public as $$
  select r.artist_id, p.name, r.answer
  from public.requests r join public.profiles p on p.id = r.artist_id
  where r.song_id = p_song and (public.is_admin() or public.has_request(p_song));
$$;

-- ============ Tilgangsregler (RLS) ============
alter table public.profiles enable row level security;
alter table public.songs enable row level security;
alter table public.requests enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;
alter table public.log enable row level security;

-- profiles: alle innloggede ser egen profil, admin ser alle
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_admin_write on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- songs: admin alt, artist ser låter de har fått forespørsel på
create policy songs_read on public.songs for select to authenticated
  using (public.is_admin() or public.has_request(id));
create policy songs_admin_write on public.songs for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- requests: artist ser bare egne rader (og dermed bare eget honorar). Endring går via funksjoner under.
create policy requests_read on public.requests for select to authenticated
  using (public.is_admin() or (artist_id = auth.uid() and sent_at is not null));
create policy requests_admin_write on public.requests for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- tasks: artist ser egne oppgaver når låta er godkjent
create policy tasks_read on public.tasks for select to authenticated
  using (public.is_admin() or (artist_id = auth.uid() and public.song_approved(song_id)));
create policy tasks_admin_write on public.tasks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- messages: admin alltid, artister først når låta er godkjent og de er med
create policy messages_read on public.messages for select to authenticated
  using (public.is_admin() or (public.has_request(song_id) and public.song_approved(song_id)));
create policy messages_insert on public.messages for insert to authenticated
  with check (author_id = auth.uid()
              and (public.is_admin() or (public.has_request(song_id) and public.song_approved(song_id))));

-- log: bare admin
create policy log_admin on public.log for select to authenticated using (public.is_admin());

-- ============ Handlinger artisten kan gjøre (bare disse, ingen direkte endring) ============
create or replace function public.answer_request(p_request bigint, p_answer text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  if p_answer not in ('ja','nei') then raise exception 'Ugyldig svar'; end if;
  select * into r from public.requests where id = p_request and artist_id = auth.uid();
  if not found then raise exception 'Fant ikke forespørselen'; end if;
  if r.answer <> 'venter' then raise exception 'Allerede besvart'; end if;
  if r.sent_at is null or r.sent_at < now() - interval '7 days' then
    raise exception 'Forespørselen er utløpt';
  end if;
  update public.requests set answer = p_answer, answered_at = now() where id = p_request;
  insert into public.log(actor_id, action, song_id, detail)
    values (auth.uid(), 'svar', r.song_id, jsonb_build_object('answer', p_answer));
end $$;

create or replace function public.complete_task(p_task bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.tasks set done_at = now()
   where id = p_task and artist_id = auth.uid() and done_at is null and public.song_approved(song_id);
  if not found then raise exception 'Kan ikke markere oppgaven'; end if;
end $$;

create or replace function public.mark_invoiced(p_request bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.requests
     set fakturert_belop = fee, fakturert_dato = current_date
   where id = p_request and artist_id = auth.uid()
     and klar_for_faktura_at is not null and fakturert_belop is null;
  if not found then raise exception 'Ikke klar for faktura'; end if;
end $$;

-- ============ Tilganger til API-et ============
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.songs, public.requests, public.tasks, public.messages, public.log to authenticated;
grant insert, update, delete on public.profiles, public.songs, public.requests, public.tasks to authenticated; -- RLS begrenser til admin
grant insert on public.messages to authenticated;
grant execute on function public.is_admin(), public.has_request(bigint), public.song_approved(bigint),
  public.song_artist_names(bigint), public.answer_request(bigint, text), public.complete_task(bigint),
  public.mark_invoiced(bigint) to authenticated;
revoke execute on all functions in schema public from anon;
