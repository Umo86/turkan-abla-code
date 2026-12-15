create table if not exists public.site_revisions (
 page text not null check(page in ('privacy','terms','cookiePolicy','about')),
 locale text not null check(locale in ('en','tr')),
 version int not null check(version>0),
 content jsonb not null,
 editor uuid not null,
 published_at timestamptz not null default now(),
 primary key(page,locale,version)
);
alter table public.site_revisions enable row level security;
create table if not exists public.failed_notifications (
 business_id uuid not null references public.businesses(id) on delete cascade,
 source_id uuid not null,
 kind text not null check(kind in ('confirmation','business','receipt')),
 failed_at timestamptz not null default now(),
 claimed_at timestamptz,
 attempts int not null default 0,
 primary key(business_id,source_id,kind)
);
alter table public.failed_notifications enable row level security;
