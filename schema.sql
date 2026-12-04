-- Ejecutar en Supabase: SQL Editor > New query > Run
create extension if not exists "pgcrypto";

create table if not exists albums (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  position int not null default 0,
  cover_photo_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid references albums(id) on delete set null,
  title text not null default '' check (char_length(title) <= 120),
  description text not null default '' check (char_length(description) <= 500),
  original_path text not null,
  web_path text not null,
  thumb_path text not null,
  mime text not null,
  hash text not null unique,
  size_bytes bigint not null,
  width int, height int,
  created_at timestamptz not null default now()
);
create index if not exists photos_album_idx on photos(album_id, created_at desc);

alter table albums add constraint albums_cover_fk
  foreign key (cover_photo_id) references photos(id) on delete set null;

create table if not exists settings (
  id int primary key default 1 check (id = 1),
  baby_name text not null default 'Matheo Agustín Quezada Beroiza',
  birth_date date,
  birth_time text,
  welcome text not null default 'Un pequeño mundo lleno de grandes momentos',
  extra_info text not null default '',
  hero_photo_id uuid references photos(id) on delete set null
);
insert into settings (id) values (1) on conflict do nothing;

insert into albums (name, position) values
  ('Primeros días',0),('Primer mes',1),('Crecimiento',2),('Momentos especiales',3),
  ('Familia',4),('Cumpleaños',5),('Recuerdos',6);

-- Seguridad: RLS activado SIN políticas = ningún acceso con la clave pública (anon).
-- Solo el servidor, con la service_role key, puede leer o escribir.
alter table albums   enable row level security;
alter table photos   enable row level security;
alter table settings enable row level security;
