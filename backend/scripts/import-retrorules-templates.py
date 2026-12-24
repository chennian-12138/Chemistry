#!/usr/bin/env python3
"""
把 RetroRules 的 USPTO 反应模板导入 Chemistry 数据库。

产物是 3 个 CSV + 1 个 import.sql，由 psql 执行（不需要任何 Python 数据库驱动）。

用法：
  python3 backend/scripts/import-retrorules-templates.py \
      --csv backend/data/retrorules_uspto_templates_v3.1.0.csv.gz \
      --min-count 10 \
      --author-id <author-id> \
      --out /tmp/tpl_import

  psql "postgresql://postgres:<密码>@localhost:5432/chemistry" \
       -v ON_ERROR_STOP=1 -f /tmp/tpl_import/import.sql

映射关系：
  reaction         : id = 模板 ID, name = 反应 SMARTS, status = APPROVED, 标签 USPTO模板
  reaction_pattern : 每条模板 1 个
  molecule_role    : 左/右两侧按碎片拆开，role = 反应物 / 产物
"""
import argparse
import csv
import gzip
import json
import os
import sys

# ---------------------------------------------------------------- 片段拆分
def _matching_paren_at_end(s: str) -> bool:
    depth = 0
    for i, ch in enumerate(s):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return i == len(s) - 1
    return False


def _split_top_level(s: str):
    """按顶层 '.' 切分，忽略括号/方括号内部（SMARTS 的原子列表用逗号，不用点）。"""
    parts, buf = [], ""
    paren = bracket = 0
    for ch in s:
        if ch == "[":
            bracket += 1
        elif ch == "]":
            bracket -= 1
        elif ch == "(":
            paren += 1
        elif ch == ")":
            paren -= 1
        if ch == "." and paren == 0 and bracket == 0:
            parts.append(buf)
            buf = ""
        else:
            buf += ch
    parts.append(buf)
    return [p.strip() for p in parts if p.strip()]


def split_fragments(side: str):
    """把一侧拆成独立分子片段；兼容 (A.B).C 这种带括号的写法。"""
    side = side.strip()
    while side.startswith("(") and _matching_paren_at_end(side):
        side = side[1:-1].strip()
    parts = _split_top_level(side)
    if len(parts) > 1:
        out = []
        for p in parts:
            out.extend(split_fragments(p))
        return out
    return [side] if side else []


# ---------------------------------------------------------------- 主流程
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True)
    ap.add_argument("--out", default="/tmp/tpl_import")
    ap.add_argument("--min-count", type=int, default=10,
                    help="只导 REACTIONS_COUNT >= 该值的模板")
    ap.add_argument("--author-id", required=True,
                    help="挂到哪个 user.id 下（外键）")
    ap.add_argument("--tag", default="USPTO模板")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)

    rows = []
    with gzip.open(args.csv, "rt", encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            try:
                cnt = int(r["REACTIONS_COUNT"])
            except (TypeError, ValueError):
                continue
            if cnt >= args.min_count:
                rows.append(r)

    if not rows:
        sys.exit("没有满足条件的模板")

    # 去重（同一 TEMPLATE_ID 只保留一次）
    seen, uniq = set(), []
    for r in rows:
        tid = r["TEMPLATE_ID"].strip()
        if tid in seen:
            continue
        seen.add(tid)
        uniq.append(r)
    rows = uniq

    f_rxn = open(os.path.join(args.out, "reactions.csv"), "w", newline="", encoding="utf-8")
    f_pat = open(os.path.join(args.out, "patterns.csv"), "w", newline="", encoding="utf-8")
    f_mol = open(os.path.join(args.out, "molecules.csv"), "w", newline="", encoding="utf-8")
    w_rxn, w_pat, w_mol = (csv.writer(x) for x in (f_rxn, f_pat, f_mol))
    w_rxn.writerow(["id", "name", "rcount", "radius", "template_id"])
    w_pat.writerow(["id", "name", "reaction_id"])
    w_mol.writerow(["id", "smarts", "name", "role", "pattern_id"])

    n_pat = n_mol = 0
    skipped = []
    for r in rows:
        tid = r["TEMPLATE_ID"].strip()
        smarts = r["TEMPLATE"].strip()
        if ">>" not in smarts:
            skipped.append((tid, "no >>"))
            continue
        lhs, rhs = smarts.split(">>", 1)
        left = split_fragments(lhs)
        right = split_fragments(rhs)
        if not left or not right:
            skipped.append((tid, "empty side"))
            continue

        radius = r.get("RADIUS_MAX") or r.get("RADIUS_MIN") or ""
        w_rxn.writerow([tid, smarts, r.get("REACTIONS_COUNT", ""), radius, tid])

        pat_id = f"PAT:{tid}"
        w_pat.writerow([pat_id, "模板", tid])
        n_pat += 1

        for i, frag in enumerate(left, 1):
            w_mol.writerow([f"MOL:{tid}:R{i}", frag, frag, "反应物", pat_id])
            n_mol += 1
        for i, frag in enumerate(right, 1):
            w_mol.writerow([f"MOL:{tid}:P{i}", frag, frag, "产物", pat_id])
            n_mol += 1

    f_rxn.close(); f_pat.close(); f_mol.close()

    sql = f"""\\set ON_ERROR_STOP on
BEGIN;

-- 标签：用来一键识别/清理这批测试数据
INSERT INTO reaction_tag (id, name)
VALUES ('tag_uspto_tpl', {sql_str(args.tag)})
ON CONFLICT (name) DO NOTHING;

CREATE TEMP TABLE _tpl_rxn (id text, name text, rcount int, radius int, template_id text) ON COMMIT DROP;
CREATE TEMP TABLE _tpl_pat (id text, name text, reaction_id text) ON COMMIT DROP;
CREATE TEMP TABLE _tpl_mol (id text, smarts text, name text, role text, pattern_id text) ON COMMIT DROP;

\\copy _tpl_rxn FROM '{args.out}/reactions.csv' WITH (FORMAT csv, HEADER true)
\\copy _tpl_pat FROM '{args.out}/patterns.csv' WITH (FORMAT csv, HEADER true)
\\copy _tpl_mol FROM '{args.out}/molecules.csv' WITH (FORMAT csv, HEADER true)

INSERT INTO reaction (id, name, translations, "mechanismType", form, status, "authorId", "createdAt", "updatedAt")
SELECT id, name,
       jsonb_build_object('_meta', jsonb_build_object(
           'source', 'RetroRules',
           'templateId', template_id,
           'reactionsCount', rcount,
           'radius', radius,
           'license', 'CC BY 4.0',
           'url', 'https://retrorules.org')),
       '模板', '模板', 'APPROVED', {sql_str(args.author_id)}, now(), now()
FROM _tpl_rxn
ON CONFLICT (id) DO NOTHING;

INSERT INTO reaction_pattern (id, name, "reactionId")
SELECT id, name, reaction_id FROM _tpl_pat
ON CONFLICT (id) DO NOTHING;

INSERT INTO molecule_role (id, smarts, name, role, "patternId")
SELECT id, smarts, name, role, pattern_id FROM _tpl_mol
ON CONFLICT (id) DO NOTHING;

INSERT INTO "_ReactionToReactionTag" ("A", "B")
SELECT r.id, t.id
FROM reaction r
JOIN reaction_tag t ON t.name = {sql_str(args.tag)}
WHERE r.id LIKE 'RR:%'
ON CONFLICT DO NOTHING;

COMMIT;
"""
    with open(os.path.join(args.out, "import.sql"), "w", encoding="utf-8") as f:
        f.write(sql)

    print(f"模板行数   : {len(rows) - len(skipped)}")
    print(f"pattern 行 : {n_pat}")
    print(f"molecule   : {n_mol}")
    if skipped:
        print(f"跳过       : {len(skipped)}  (示例 {skipped[:3]})")
    print(f"输出目录   : {args.out}")


def sql_str(s: str) -> str:
    return "'" + str(s).replace("'", "''") + "'"


if __name__ == "__main__":
    main()
