-- 反应条件 v4：按需条件条目表
-- 由 deploy/migrate-db.sh 在回填数据的同一事务中执行。
-- 旧的 reaction.temperature 等固定列先保留，不再读写；确认新数据稳定后再单独删。

CREATE TABLE IF NOT EXISTS "reaction_condition" (
    "id" TEXT NOT NULL,
    "reactionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT,
    "value" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "reaction_condition_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "reaction_condition_reactionId_idx"
    ON "reaction_condition"("reactionId");

CREATE INDEX IF NOT EXISTS "reaction_condition_key_value_idx"
    ON "reaction_condition"("key", "value");

DO $$
BEGIN
    IF to_regclass('public.reaction') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM pg_constraint
           WHERE conrelid = 'public.reaction_condition'::regclass
             AND conname = 'reaction_condition_reactionId_fkey'
       ) THEN
        ALTER TABLE "reaction_condition"
            ADD CONSTRAINT "reaction_condition_reactionId_fkey"
            FOREIGN KEY ("reactionId") REFERENCES "reaction"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
