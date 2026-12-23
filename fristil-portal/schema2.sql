-- Fristil artistportal: del 2 (automatikk). Kjør etter schema.sql.

-- 1) Ny innlogget bruker får automatisk en artistprofil
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)), 'artist')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- 2) Når alle har sagt ja: lag oppgaver med frister (1 mnd før levering for låt, 2 mnd for produsent;
--    under 1 mnd igjen: 2 uker og 3 uker)
create or replace function public.create_tasks_when_approved() returns trigger
language plpgsql security definer set search_path = public as $$
declare s public.songs; song_due date; prod_due date; r record; vocal_ids uuid[];
begin
  if new.answer <> 'ja' then return new; end if;
  if not public.song_approved(new.song_id) then return new; end if;
  if exists (select 1 from public.tasks where song_id = new.song_id) then return new; end if;
  select * into s from public.songs where id = new.song_id;
  if s.levering < current_date + interval '1 month' then
    song_due := s.levering - 14; prod_due := s.levering - 21;
  else
    song_due := (s.levering - interval '1 month')::date; prod_due := (s.levering - interval '2 months')::date;
  end if;
  for r in select artist_id from public.requests where song_id = s.id loop
    if s.type = 'Låt' then
      if r.artist_id = s.produsent_id then
        insert into public.tasks(song_id, artist_id, type, due) values (s.id, r.artist_id, 'Beat', prod_due);
      else
        insert into public.tasks(song_id, artist_id, type, due) values (s.id, r.artist_id, 'Vokal', song_due);
      end if;
    else
      insert into public.tasks(song_id, artist_id, type, due) values (s.id, r.artist_id, s.type, song_due);
    end if;
  end loop;
  if s.type = 'Låt' and (s.has_intro or s.has_outro) then
    select array_agg(artist_id) into vocal_ids from public.requests
      where song_id = s.id and artist_id is distinct from s.produsent_id;
    if vocal_ids is null then select array_agg(artist_id) into vocal_ids from public.requests where song_id = s.id; end if;
    for r in select unnest(vocal_ids) as artist_id loop
      if s.has_intro then insert into public.tasks(song_id, artist_id, type, due) values (s.id, r.artist_id, 'Intro', song_due); end if;
      if s.has_outro then insert into public.tasks(song_id, artist_id, type, due) values (s.id, r.artist_id, 'Outro', song_due); end if;
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists requests_approved on public.requests;
create trigger requests_approved after update of answer on public.requests
for each row execute function public.create_tasks_when_approved();

-- 3) Admin kan sette klar for faktura / betalt via vanlige oppdateringer (RLS tillater allerede admin).
-- 4) Navn på alle artister, uten honorar, til admin-valglister
create or replace function public.list_artists() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select id, name from public.profiles where role = 'artist' and public.is_admin() order by name;
$$;
grant execute on function public.list_artists() to authenticated;

-- 5) Navn på de som har skrevet i en chat (uten telefonnummer o.l.)
create or replace function public.chat_names(p_song bigint) returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.name from public.profiles p
  where (public.is_admin() or (public.has_request(p_song) and public.song_approved(p_song)))
    and (p.id in (select author_id from public.messages where song_id = p_song)
         or p.id in (select artist_id from public.requests where song_id = p_song));
$$;
grant execute on function public.chat_names(bigint) to authenticated;
