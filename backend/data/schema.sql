create table if not exists restaurants (id text primary key, name text not null, city text not null, cuisine text not null,
  description text not null, lat double precision not null, lng double precision not null, rating numeric(2,1) not null,
  open_hours text not null, is_open boolean not null, price_band smallint not null, flagged boolean not null);
create table if not exists dishes (id text primary key, restaurant_id text not null references restaurants(id), name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')), jain_friendly boolean not null,
  spice_level smallint not null, spice_band text not null, allergens text[] not null, price integer not null check (price>0),
  prep_minutes integer not null check (prep_minutes>0), rating numeric(2,1) not null, search_text text not null,
  check (not jain_friendly or veg_type='veg'));
create index if not exists dishes_restaurant on dishes (restaurant_id);
create index if not exists dishes_search on dishes using gin (to_tsvector('simple', search_text));

create table if not exists users (id bigint generated always as identity primary key, email text unique not null,
  password_hash text, diet text not null check (diet in ('veg','jain','eggetarian','nonveg')), allergens text[] not null default '{}',
  city text not null, address text not null, lat double precision not null, lng double precision not null,
  budget integer check (budget > 0), created_at timestamptz not null default now());
create table if not exists tokens (token_hash text primary key, user_id bigint not null references users(id) on delete cascade,
  expires_at timestamptz not null);
create table if not exists cart_items (user_id bigint not null references users(id) on delete cascade,
  dish_id text not null references dishes(id), quantity integer not null check (quantity between 1 and 50),
  primary key (user_id, dish_id));
create table if not exists confirmations (id text primary key, user_id bigint not null references users(id) on delete cascade,
  cart_hash text not null, total integer not null, expires_at timestamptz not null, used_at timestamptz);
create table if not exists orders (id bigint generated always as identity primary key,
  user_id bigint not null references users(id) on delete cascade, confirmation_id text unique not null references confirmations(id),
  restaurant_id text not null references restaurants(id), items jsonb not null, total integer not null, address text not null,
  eta_minutes integer not null, status text not null default 'PLACED', created_at timestamptz not null default now());
create index if not exists orders_user on orders (user_id);
