-- URL Manager, Phase 9: notepads
-- Adds ONE new table. Does not change sheets, folders or links.
-- Run ONCE in Supabase > SQL Editor. All or nothing: any error cancels everything.

begin;

create table public.notes (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sheet_id            uuid unique references public.sheets(id) on delete cascade,
  folder_id           uuid unique references public.folders(id) on delete cascade,
  content             text not null default '' check (char_length(content) <= 20000),
  visible_to_visitors boolean not null default false,
  version             integer not null default 1,
  -- a note belongs to one sheet OR one folder, never both
  check (num_nonnulls(sheet_id, folder_id) = 1)
);

alter table public.notes enable row level security;

grant select on public.notes to anon;
grant select, insert, update, delete on public.notes to authenticated;

-- You: only your own notes, and only on your own sheets and folders
create policy notes_owner on public.notes for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (sheet_id is null or exists (
      select 1 from public.sheets s where s.id = notes.sheet_id and s.user_id = auth.uid()))
    and (folder_id is null or exists (
      select 1 from public.folders f where f.id = notes.folder_id and f.user_id = auth.uid()))
  );

-- Visitors: read only, and only if the switch is on AND the sheet is public
create policy notes_visitor_read on public.notes for select to anon
  using (
    visible_to_visitors and exists (
      select 1 from public.sheets s
      where s.is_public and (
        s.id = notes.sheet_id
        or s.id = (select f.sheet_id from public.folders f where f.id = notes.folder_id)))
  );

-- Live syncing between your devices, for this table only
alter publication supabase_realtime add table public.notes;

commit;
