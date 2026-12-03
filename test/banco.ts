import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const raiz = new URL('..', import.meta.url);

/** Postgres em processo com o shim do Supabase e todas as migrações aplicadas em ordem. */
export async function criarBanco(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(await readFile(new URL('test/supabase-shim.sql', raiz), 'utf8'));
  const pasta = new URL('supabase/migrations/', raiz);
  for (const arquivo of (await readdir(pasta)).filter((a) => a.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(arquivo, pasta), 'utf8'));
  }
  return db;
}

export async function criarUsuario(db: PGlite): Promise<string> {
  const id = randomUUID();
  await db.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}

/** Executa como o papel que a Data API usaria: `authenticated` com o JWT de `sub`, ou `anon` quando `sub` é null. */
export async function comoUsuario<T>(db: PGlite, sub: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    if (sub === null) {
      await tx.query('set local role anon');
    } else {
      await tx.query('set local role authenticated');
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub })]);
    }
    return (await tx.query<T>(sql, params)).rows;
  });
}
