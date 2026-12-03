import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { comoUsuario, criarBanco, criarUsuario } from './banco.js';

const BASE = new URL('../supabase/migrations/20261203120000_inicial.sql', import.meta.url);

describe('migração base', () => {
  it('recusa ser reaplicada quando já há lançamentos (apagaria tudo)', async () => {
    const db = await criarBanco();
    const A = await criarUsuario(db);
    await comoUsuario(
      db,
      A,
      'insert into "Lancamento" ("tipo", "descricao", "categoria", "valorCentavos", "data") values ($1, $2, $3, $4, $5)',
      ['DESPESA', 'Supermercado', 'Alimentação', 41230, '2026-11-23'],
    );

    await expect(db.exec(await readFile(BASE, 'utf8'))).rejects.toThrow(/já tem lançamentos/);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from "Lancamento"');
    expect(rows[0].n).toBe(1);
  });
});
