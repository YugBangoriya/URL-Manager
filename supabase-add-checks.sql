-- URL Manager, Phase 10: tick marks (owner only)
-- Adds ONE new table. Does not change sheets, folders, links or notes.
-- Run ONCE in Supabase > SQL Editor. All or nothing: any error cancels everything.
--
-- A row means one of two things, never both:
--   sheet_id set: the "Tick boxes" switch of that sheet (is_on = switch is on)
--   link_id set : the tick of that card (is_on = ticked)
-- Turning the switch off or unticking a card only changes is_on. The app never removes a row
-- (nobody can: removing rows is not granted). A row goes away only when its sheet or card is removed.
-- Visitors get no access at all: no grant and no policy, so they can never read a tick.

begin;

create table public.checks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sheet_id   uuid unique references public.sheets(id) on delete cascade,
  link_id    uuid unique references public.links(id) on delete cascade,
  is_on      boolean not null default true,
  created_at timestamptz not null default now(),
  -- a row belongs to one sheet OR one card, never both
  check (num_nonnulls(sheet_id, link_id) = 1)
);

alter table public.checks enable row level security;

-- Clear any automatic permissions first, then grant only what is needed (read, add, change)
revoke all on public.checks from anon;
revoke all on public.checks from authenticated;
grant select, insert, update on public.checks to authenticated;

-- You: only your own rows, and only on your own sheets and cards
create policy checks_owner on public.checks for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (sheet_id is null or exists (
      select 1 from public.sheets s where s.id = checks.sheet_id and s.user_id = auth.uid()))
    and (link_id is null or exists (
      select 1 from public.links l where l.id = checks.link_id and l.user_id = auth.uid()))
  );

-- Visitors: deliberately no policy and no grant

commit;
