-- Run once in a NEW Supabase project via SQL Editor. No legacy data is imported.
begin;
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 80),
 bio text not null default '' check (char_length(bio)<=400)
);
create table public.admins (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.songs (
 id uuid primary key default gen_random_uuid(),
 title text not null, nepali text not null, artist text not null,
 genre text not null check (genre in ('Folk','Modern','Lok Dohori','Pop','Film','Classical','Bhajan','Rap')),
 audio text not null unique, cover text not null default '',
 lyrics text not null, duration integer not null default 0 check(duration>=0),
 created bigint not null
);
create table public.performances (
 id uuid primary key default gen_random_uuid(), owner uuid not null references public.profiles(id) on delete cascade,
 song_id text not null, title text not null, caption text not null default '' check(char_length(caption)<=400),
 media text not null unique, visibility text not null default 'private' check(visibility in ('public','private')),
 created bigint not null
);
create table public.favorites (
 user_id uuid not null references public.profiles(id) on delete cascade,
 song_id text not null, primary key(user_id,song_id)
);
create table public.likes (
 user_id uuid not null references public.profiles(id) on delete cascade,
 performance_id uuid not null references public.performances(id) on delete cascade,
 primary key(user_id,performance_id)
);
create table public.comments (
 id uuid primary key default gen_random_uuid(),
 performance_id uuid not null references public.performances(id) on delete cascade,
 owner uuid not null references public.profiles(id) on delete cascade,
 body text not null check(char_length(body) between 1 and 500), created bigint not null
);
create index songs_created_idx on public.songs(created desc);
create index performances_created_idx on public.performances(created desc);
create index performances_owner_idx on public.performances(owner);
create index performances_visibility_idx on public.performances(visibility);
create index comments_performance_idx on public.comments(performance_id,created);
create index likes_performance_idx on public.likes(performance_id);
-- The Node API is the only access layer. Browser clients have no grants or RLS policies.
alter table public.profiles enable row level security;
alter table public.admins enable row level security;
alter table public.songs enable row level security;
alter table public.performances enable row level security;
alter table public.favorites enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
revoke all on public.profiles,public.admins,public.songs,public.performances,public.favorites,public.likes,public.comments from public,anon,authenticated;
grant select,insert,update,delete on public.profiles,public.admins,public.songs,public.performances,public.favorites,public.likes,public.comments to service_role;
-- All media remains private; authenticated server streams it after database access checks.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('sursathi-media','sursathi-media',false,26214400,array['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/webm','audio/ogg','audio/mp4','audio/aac','audio/flac','video/webm','video/mp4']);
commit;
