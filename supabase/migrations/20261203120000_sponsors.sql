-- Sponsors shown in a "Sponsored by" row on the site, managed from /admin/sponsors.
create table if not exists public.sponsors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  -- Path of the logo inside the public "sponsor-logos" storage bucket.
  logo_path text not null,
  url text check (url is null or url ~* '^https?://'),
  sort_order integer not null default 0,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.sponsors enable row level security;

-- Public bucket: logos are meant to be seen by everyone. Only the server (service role) can upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sponsor-logos', 'sponsor-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
