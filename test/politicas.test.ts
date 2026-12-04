import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { comoUsuario, criarBanco, criarUsuario } from './banco.js';

const INSERIR =
  'insert into "Lancamento" ("tipo", "descricao", "categoria", "valorCentavos", "data") values ($1, $2, $3, $4, $5) returning "id"';
const L = ['DESPESA', 'Supermercado', 'Alimentação', 41230, '2026-11-23'];

describe('políticas do Lancamento', () => {
  let db: PGlite;
  let A: string;
  let B: string;
  const inserirComo = async (sub: string, valores = L) =>
    (await comoUsuario<{ id: string }>(db, sub, INSERIR, valores))[0].id;

  beforeAll(async () => {
    db = await criarBanco();
    A = await criarUsuario(db);
    B = await criarUsuario(db);
  });

  it('anon não lê, não insere, não altera e não apaga', async () => {
    await expect(comoUsuario(db, null, 'select * from "Lancamento"')).rejects.toThrow(/permission denied/);
    await expect(comoUsuario(db, null, INSERIR, L)).rejects.toThrow(/permission denied/);
    await expect(comoUsuario(db, null, 'update "Lancamento" set "valorCentavos" = 1')).rejects.toThrow(/permission denied/);
    await expect(comoUsuario(db, null, 'delete from "Lancamento"')).rejects.toThrow(/permission denied/);
  });

  it('insere com o dono vindo do token', async () => {
    const id = await inserirComo(A);
    const [linha] = await comoUsuario<{ usuarioId: string }>(db, A, 'select "usuarioId" from "Lancamento" where id = $1', [id]);
    expect(linha.usuarioId).toBe(A);
  });

  it('recusa informar o usuarioId no insert, de outro ou o próprio', async () => {
    for (const dono of [B, A]) {
      await expect(
        comoUsuario(
          db,
          A,
          'insert into "Lancamento" ("usuarioId", "tipo", "descricao", "categoria", "valorCentavos", "data") values ($1, $2, $3, $4, $5, $6)',
          [dono, ...L],
        ),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it('não deixa um usuário ver, alterar ou apagar lançamento de outro', async () => {
    const id = await inserirComo(A);
    expect(await comoUsuario(db, B, 'select id from "Lancamento" where id = $1', [id])).toEqual([]);
    expect(
      await comoUsuario(db, B, 'update "Lancamento" set "valorCentavos" = 1 where id = $1 returning id', [id]),
    ).toEqual([]);
    expect(await comoUsuario(db, B, 'delete from "Lancamento" where id = $1 returning id', [id])).toEqual([]);
    const [linha] = await comoUsuario<{ valorCentavos: number }>(db, A, 'select "valorCentavos" from "Lancamento" where id = $1', [id]);
    expect(linha.valorCentavos).toBe(41230);
  });

  it('não deixa mover o lançamento e permite alterar o próprio', async () => {
    const id = await inserirComo(A);
    await expect(comoUsuario(db, A, 'update "Lancamento" set "usuarioId" = $1 where id = $2', [B, id])).rejects.toThrow(
      /permission denied/,
    );
    const alterado = await comoUsuario<{ valorCentavos: number }>(
      db,
      A,
      'update "Lancamento" set "valorCentavos" = 50000 where id = $1 returning "valorCentavos"',
      [id],
    );
    expect(alterado).toEqual([{ valorCentavos: 50000 }]);
  });

  it('aplica as regras de validação no banco', async () => {
    const casos: [unknown[], string][] = [
      [['RECEITA', 'Aluguel', 'Moradia', 1000, '2026-11-05'], 'categoria_do_tipo'],
      [['DESPESA', 'x', 'Lazer', 0, '2026-11-05'], 'valor_faixa'],
      [['DESPESA', 'x', 'Lazer', 2000000001, '2026-11-05'], 'valor_faixa'],
      [['DESPESA', 'x', 'Lazer', 1000, '0026-11-23'], 'data_faixa'],
      [['DESPESA', '   ', 'Lazer', 1000, '2026-11-05'], 'descricao_tamanho'],
    ];
    for (const [valores, restricao] of casos) {
      await expect(comoUsuario(db, A, INSERIR, valores)).rejects.toThrow(restricao);
    }
  });

  it('aceita as categorias com acento', async () => {
    const casos = [
      ['RECEITA', 'Salário'],
      ['DESPESA', 'Alimentação'],
      ['DESPESA', 'Saúde'],
      ['DESPESA', 'Educação'],
    ];
    for (const [tipo, categoria] of casos) {
      await expect(inserirComo(A, [tipo, 'x', categoria, 1000, '2026-11-05'])).resolves.toEqual(expect.any(String));
    }
  });

  it('saldo_antes soma receitas − despesas do próprio usuário antes do dia; anon não executa', async () => {
    const SALDO = 'select public.saldo_antes($1)::int as saldo';
    const C = await criarUsuario(db);
    const D = await criarUsuario(db);
    await inserirComo(C, ['RECEITA', 'Salário', 'Salário', 100000, '2026-10-05']);
    await inserirComo(C, ['DESPESA', 'Aluguel', 'Moradia', 30000, '2026-10-31']);
    await inserirComo(C, ['DESPESA', 'Mercado', 'Alimentação', 5000, '2026-11-01']);
    await inserirComo(D, ['RECEITA', 'Salário', 'Salário', 999999, '2026-10-05']);

    expect(await comoUsuario(db, C, SALDO, ['2026-11-01'])).toEqual([{ saldo: 70000 }]);
    expect(await comoUsuario(db, C, SALDO, ['2026-12-01'])).toEqual([{ saldo: 65000 }]);
    expect(await comoUsuario(db, C, SALDO, ['2026-10-01'])).toEqual([{ saldo: 0 }]);
    await expect(comoUsuario(db, null, SALDO, ['2026-11-01'])).rejects.toThrow(/permission denied for function/);
  });

  it('apagar o usuário apaga os lançamentos dele', async () => {
    const C = await criarUsuario(db);
    await inserirComo(C);
    await db.query('delete from auth.users where id = $1', [C]);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from "Lancamento" where "usuarioId" = $1', [C]);
    expect(rows[0].n).toBe(0);
  });
});
