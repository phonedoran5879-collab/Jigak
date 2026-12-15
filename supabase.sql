-- 지각 온라인 — Supabase SQL Editor에 통째로 붙여넣고 Run 하세요 (한 번만).

-- 1) 플레이어 세이브: 구글 계정 1개당 1줄, 본인만 읽고 쓸 수 있음
create table if not exists public.saves (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       text   not null,          -- 게임 세이브(압축 코드)
  saved_at   bigint not null default 0,-- 게임 안 저장 시각(ms)
  name       text,
  device     text,
  updated_at timestamptz default now()
);
alter table public.saves enable row level security;
drop policy if exists "saves_select_own" on public.saves;
drop policy if exists "saves_insert_own" on public.saves;
drop policy if exists "saves_update_own" on public.saves;
create policy "saves_select_own" on public.saves for select using (auth.uid() = user_id);
create policy "saves_insert_own" on public.saves for insert with check (auth.uid() = user_id);
create policy "saves_update_own" on public.saves for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2) 서버 월드 상태(땅·연합·랭킹·신종·시세…): 서버(service_role 키)만 접근
create table if not exists public.world (
  id         text primary key,
  data       text not null,            -- 압축된 월드 JSON
  updated_at timestamptz default now()
);
alter table public.world enable row level security;   -- 정책 없음 = 일반 사용자 접근 불가

-- 3) 권한 (새 Supabase 프로젝트는 표 권한을 명시해야 할 수 있음 — 다시 실행해도 안전)
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update on public.saves to authenticated;
grant all on public.saves to service_role;
grant all on public.world to service_role;
notify pgrst, 'reload schema';
