-- No Supabase, o schema public é exposto pela Data API (PostgREST) aos papéis anon e authenticated, que recebem
-- permissão total nas tabelas novas. O app só acessa o banco pelo Prisma, conectado como dono das tabelas (que não
-- é afetado por RLS). Então: RLS ligado sem políticas e nenhuma permissão para esses papéis, agora e nas próximas
-- tabelas. Onde os papéis não existem (Postgres local e de teste), a segunda parte não faz nada.

ALTER TABLE "Usuario" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Lancamento" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  papel text;
BEGIN
  FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = papel) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', papel);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', papel);
    END IF;
  END LOOP;
END $$;
