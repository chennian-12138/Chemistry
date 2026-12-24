-- 为中英双语全文案/数据库内容增加 translations JSONB 列。
-- 用法：psql "$DATABASE_URL" -f backend/scripts/apply-translations-schema.sql
-- 生产升级统一使用 deploy/migrate-db.sh。
ALTER TABLE reaction ADD COLUMN IF NOT EXISTS translations jsonb;
ALTER TABLE reaction_tag ADD COLUMN IF NOT EXISTS translations jsonb;
ALTER TABLE reaction_pattern ADD COLUMN IF NOT EXISTS translations jsonb;
ALTER TABLE molecule_role ADD COLUMN IF NOT EXISTS translations jsonb;
ALTER TABLE section_description ADD COLUMN IF NOT EXISTS translations jsonb;
