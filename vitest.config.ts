import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Criar um PGlite e aplicar as migrações leva alguns segundos, mais com os arquivos rodando em paralelo.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
