import { readFileSync } from "node:fs";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

// Postgres (Neon) when DATABASE_URL is set, otherwise an embedded Postgres for local work.
const client: any = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL })
  : new PGlite("./.data");
export const q = async (sql: string, p: any[] = []): Promise<any[]> => (await client.query(sql, p)).rows;

const schema = `
create table if not exists restaurants(id text primary key,name text,city text,cuisine text,description text,lat float8,lng float8,rating float8,open_hours text,is_open boolean,price_band int);
create table if not exists dishes(id text primary key,restaurant_id text references restaurants,name text,veg_type text,jain_friendly boolean,spice_level int,allergens text[],price int,prep_minutes int,rating float8);
create table if not exists users(id serial primary key,email text unique,password text,address text,lat float8,lng float8,city text,diet text not null,allergens text[] not null,budget int not null);
create table if not exists tokens(hash text primary key,user_id int not null references users);
create table if not exists cart_items(user_id int references users,dish_id text references dishes,qty int check(qty>0),primary key(user_id,dish_id));
create table if not exists confirmations(id text primary key,user_id int references users,cart text,total int,expires_at timestamptz,used boolean default false);
create table if not exists orders(id text primary key,user_id int references users,restaurant_id text,items jsonb,total int,eta int,cancelled boolean default false,created_at timestamptz default now())`;

export async function init() {
  for (const s of schema.split(";")) await q(s);
  for (const t of ["restaurants", "dishes"]) {
    const json = readFileSync(`data/${t}.json`, "utf8");
    await q(`insert into ${t} select * from json_populate_recordset(null::${t},$1) on conflict do nothing`, [json]);
  }
}
