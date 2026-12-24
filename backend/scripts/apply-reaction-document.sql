-- 兼容 2026-10 旧库和中间版本。保留旧表和固定列，正文由 migrate-deploy.ts 回填。
ALTER TABLE public.reaction
    ADD COLUMN IF NOT EXISTS content jsonb,
    ADD COLUMN IF NOT EXISTS "contentText" text,
    ADD COLUMN IF NOT EXISTS "schemaVersion" integer NOT NULL DEFAULT 3,
    ADD COLUMN IF NOT EXISTS temperature text,
    ADD COLUMN IF NOT EXISTS pressure text,
    ADD COLUMN IF NOT EXISTS duration text,
    ADD COLUMN IF NOT EXISTS concentration text,
    ADD COLUMN IF NOT EXISTS solvent text,
    ADD COLUMN IF NOT EXISTS microwave text,
    ADD COLUMN IF NOT EXISTS "acidityBasicity" text,
    ADD COLUMN IF NOT EXISTS hydro text;

ALTER TABLE public.reaction ALTER COLUMN "schemaVersion" SET DEFAULT 3;

-- 一次性回填要和数据同事务、同备份。用户清空条件后，重跑升级不能把旧值写回来。
CREATE TABLE IF NOT EXISTS public._chemistry_migrations (
    id text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
