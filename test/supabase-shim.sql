-- Imita, só nos testes, o que o Supabase já fornece: auth.users, auth.uid() e os papéis anon/authenticated.
create schema auth;

create table auth.users (id uuid primary key);

create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid
$$;

create role anon nologin;
create role authenticated nologin;

grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- No Supabase real, tabelas novas em public recebem tudo para anon/authenticated por padrão; o shim imita isso
-- para que os testes peguem uma migração que esqueça o revoke.
alter default privileges in schema public grant all on tables to anon, authenticated;
