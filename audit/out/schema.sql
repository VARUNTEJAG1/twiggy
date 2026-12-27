create table restaurants (id text primary key, name text not null, city text not null, cuisine text not null,
  description text not null, lat double precision not null, lng double precision not null, rating numeric(2,1) not null,
  open_hours text not null, is_open boolean not null, price_band smallint not null, flagged boolean not null);
create table dishes (id text primary key, restaurant_id text not null references restaurants(id), name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')), jain_friendly boolean not null,
  spice_level smallint not null, spice_band text not null, allergens text[] not null, price integer not null check (price>0),
  prep_minutes integer not null check (prep_minutes>0), rating numeric(2,1) not null, search_text text not null,
  check (not jain_friendly or veg_type='veg'));
create index on dishes (restaurant_id);
create index on dishes using gin (to_tsvector('simple', search_text));
