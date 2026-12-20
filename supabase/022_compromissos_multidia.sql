-- TAREFA AG-02 — Compromissos de vários dias e dia inteiro (reversível e retrocompatível)
-- NÃO aplicar automaticamente em produção sem autorização explícita.
-- Mantém 1 único registro por compromisso contínuo (sem duplicar linhas por dia).

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS end_date DATE NULL,
  ADD COLUMN IF NOT EXISTS all_day BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'tasks_end_date_gte_due_date_chk'
      AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_end_date_gte_due_date_chk
      CHECK (end_date IS NULL OR due_date IS NULL OR end_date >= due_date);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_user_due_end_date
  ON public.tasks (user_id, due_date, end_date)
  WHERE due_date IS NOT NULL;

-- ============================================================================
-- ROLLBACK (reversão segura):
-- DROP INDEX IF EXISTS public.idx_tasks_user_due_end_date;
-- ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_end_date_gte_due_date_chk;
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS all_day;
-- ALTER TABLE public.tasks DROP COLUMN IF EXISTS end_date;
-- ============================================================================
