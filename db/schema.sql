-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- Access rule: Row Level Security is ON and there are NO policies, so the public (anon) key can read nothing.
-- Only the Vercel functions can reach the data, using the server-side service_role key.
-- Authorisation (user vs administrator) is enforced in api/index.js.
create extension if not exists pgcrypto;

create table public.users (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  email         text not null,
  password_hash text not null,                       -- scrypt "salt:hash", never the password
  role          text not null default 'user' check (role in ('user', 'admin')),
  created_at    timestamptz not null default now()
);
create unique index users_email_key on public.users (lower(email));

create table public.detections (                      -- one row per saved run (one image, one model choice)
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  model_id     text not null,                        -- rubiks | wallet | coins | indoor | all
  model_title  text not null,
  source_name  text not null default '',
  threshold    numeric(4,2) not null,                -- 0.05 to 0.95
  total        integer not null,                     -- number of boxes kept at that threshold
  counts       jsonb not null default '{}',          -- {"Coins": 3}
  detections   jsonb not null default '[]',          -- [{label, score, left, top, right, bottom}]
  inference_ms numeric(10,1) not null,
  width        integer, height integer,              -- original image size (box coordinates use it)
  thumb        text,                                 -- small JPEG data URL for reopening the record
  batch_id     text,                                 -- groups images saved from one "Detect" click
  created_at   timestamptz not null default now()
);
create index detections_user_created on public.detections (user_id, created_at desc);

create table public.feedback (                        -- incorrect-detection reports
  id           uuid primary key default gen_random_uuid(),
  detection_id uuid not null references public.detections(id) on delete cascade,
  user_id      uuid not null references public.users(id) on delete cascade,
  type         text not null check (type in ('wrong_label', 'false_detection', 'missed_object')),
  note         text not null default '',
  created_at   timestamptz not null default now()
);
create index feedback_detection on public.feedback (detection_id);

alter table public.users      enable row level security;
alter table public.detections enable row level security;
alter table public.feedback   enable row level security;
