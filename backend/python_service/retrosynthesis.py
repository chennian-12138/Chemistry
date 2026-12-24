"""
逆合成分析核心逻辑。

模板来源：**数据库**中 status=APPROVED 的反应（reaction / reaction_pattern /
molecule_role 三张表），而非静态 CSV。这样既包含导入的 USPTO 模板，也包含站内
审核通过的用户反应，且新反应审核后可热刷（reload_templates）无需重启。

每条模板最终拼成逆合成方向的 Reaction SMARTS：`产物模式 >> 前驱体模式`。
对目标分子套用模板：把目标当作反应物喂给 RDKit 的 RunReactants，
LHS（产物模式）用于匹配目标，RHS（前驱体模式）生成上一步分子。
RunReactants 是 RDKit 原生能力，前端 WASM 不具备，故必须在此服务完成。
"""

import re
import threading
import time

from rdkit import Chem
from rdkit.Chem import AllChem
from db import get_conn
from rdkit_utils import _clean_product, _read_smarts, matches_template

# molecule_role.role 取值
_ROLE_REACTANT = "反应物"
_ROLE_PRODUCT = "产物"
# 反应试剂（如 KMnO4）不作为逆合成拆出的前体，忽略

# 缓存已解析的模板；懒加载 + 双检锁，避免并发重复解析。
_templates = None  # list[dict]: {id, name, smarts, rxn, pattern}
_templates_lock = threading.Lock()
_revision = None
_next_check = 0.0
_CHECK_INTERVAL = 15


def _order_key(name: str) -> int:
    """molecule_role.name 形如 "反应物_2"，按尾部序号排序，保证多分子侧拼接顺序稳定。"""
    m = re.search(r"_(\d+)\s*$", name or "")
    return int(m.group(1)) if m else 0


def _build_retro_smarts(form, reactants, products):
    """把库里一条反应拼成逆合成方向的 Reaction SMARTS（产物模式 >> 前驱体模式）。

    - form=='template'：导入的 USPTO 逆合成模板，存储时 role=反应物 存的就是“匹配目标的
      产物侧”、role=产物 存的是“前驱体侧”，故 反应物 >> 产物 即为逆合成方向。
    - 其它（用户录入的正向反应）：role=反应物 是真实原料、role=产物 是真实产物；逆合成需
      反过来——用产物匹配目标、生成原料，故 产物 >> 反应物。
    """
    if form == "template":
        lhs, rhs = reactants, products
    else:
        lhs, rhs = products, reactants
        if len(products) > 1:
            # expand_one accepts a single target. Only omit byproducts when a
            # single product retains the complete mapped heavy-atom skeleton.
            inputs = [Chem.MolFromSmarts(s) for s in reactants]
            outputs = [Chem.MolFromSmarts(s) for s in products]
            if any(m is None for m in inputs + outputs):
                return None
            skeleton = {atom.GetAtomMapNum() for m in inputs for atom in m.GetAtoms()
                        if atom.GetAtomicNum() != 1}
            if not skeleton or 0 in skeleton:
                return None
            lhs = [s for s, mol in zip(products, outputs) if skeleton.issubset(
                {a.GetAtomMapNum() for a in mol.GetAtoms()}
            )]
            if len(lhs) != 1:
                return None
    if not lhs or not rhs:
        return None
    return f'{".".join(lhs)}>>{".".join(rhs)}'


def _compile_templates(rows):
    # A single reaction entry can contain several independent alternatives.
    grouped = {}
    for rid, pid, rname, form, role, mname, smarts in rows:
        g = grouped.setdefault(
            (rid, pid), {"name": rname, "form": form, "reactants": [], "products": []}
        )
        s = (smarts or "").strip()
        if not s:
            continue
        if role == _ROLE_REACTANT:
            g["reactants"].append((_order_key(mname), s))
        elif role == _ROLE_PRODUCT:
            g["products"].append((_order_key(mname), s))

    loaded = []
    skipped = 0
    for (rid, pid), g in grouped.items():
        reactants = [s for _, s in sorted(g["reactants"])]
        products = [s for _, s in sorted(g["products"])]
        try:
            smarts = _build_retro_smarts(g["form"], reactants, products)
            rxn = AllChem.ReactionFromSmarts(smarts) if smarts else None
            if (rxn is None or rxn.GetNumReactantTemplates() != 1
                    or not rxn.GetNumProductTemplates() or rxn.Validate(silent=True)[1]):
                skipped += 1
                continue
            rxn.GetSubstructParams().useChirality = True
            rxn.Initialize(silent=True)
            pattern = rxn.GetReactantTemplate(0)
            expand = Chem.HasQueryHs(pattern)[0]
        except (ValueError, RuntimeError):
            skipped += 1
            continue
        loaded.append({
            "id": rid, "pattern_id": pid, "name": g["name"], "smarts": smarts,
            "rxn": rxn, "pattern": pattern, "expand": expand,
        })

    print(
        f"[retro] 已从数据库加载 {len(loaded)} 条模板"
        f"（跳过 {skipped} 条无效/缺侧），status=APPROVED"
    )
    return loaded


def _load_templates(force=False):
    global _templates, _revision, _next_check
    if not force and _templates is not None and time.monotonic() < _next_check:
        return _templates
    with _templates_lock:
        if not force and _templates is not None and time.monotonic() < _next_check:
            return _templates
        # A failed read must not poison the cache with an empty list. Check the
        # approved set lazily per worker instead of reloading on every approval.
        with get_conn() as conn, conn.cursor() as cur:
            cur.execute("""SELECT COUNT(*), MAX("updatedAt") FROM reaction
                           WHERE status = 'APPROVED'""")
            revision = cur.fetchone()
            refresh = force or _templates is None or revision != _revision
            if refresh:
                cur.execute("""
                    SELECT r.id, rp.id, r.name, r.form, mr.role, mr.name, mr.smarts
                    FROM reaction r
                    JOIN reaction_pattern rp ON rp."reactionId" = r.id
                    JOIN molecule_role mr ON mr."patternId" = rp.id
                    LEFT JOIN (
                        SELECT link."A" AS id
                        FROM "_ReactionToReactionTag" link
                        JOIN reaction_tag tag ON link."B" = tag.id
                        WHERE tag.name = '演示路线'
                    ) priority ON priority.id = r.id
                    WHERE r.status = 'APPROVED' AND mr.role IN ('反应物', '产物')
                    ORDER BY (priority.id IS NOT NULL) DESC, r.id, rp.id, mr.id
                """)
                rows = cur.fetchall()
        if refresh:
            _templates = _compile_templates(rows)
            _revision = revision
        _next_check = time.monotonic() + _CHECK_INTERVAL
        return _templates


def reload_templates() -> int:
    return len(_load_templates(force=True))


def template_count() -> int:
    return len(_load_templates())


def canonical_smiles(smiles: str):
    """返回 canonical SMILES，非法输入返回 None。"""
    mol = Chem.MolFromSmiles(smiles)
    return Chem.MolToSmiles(mol) if mol is not None else None


def expand_one(smiles: str, max_results: int = 25) -> dict:
    """对单个分子做一步逆合成展开。

    返回 { target, precursorSets: [{templateId, templateName, templateSmarts, precursors[]}], count }。
    每个 precursorSet 代表一种“断键方法”及其给出的上一步分子。
    """
    target = Chem.MolFromSmiles(smiles)
    if target is None or not target.GetNumAtoms():
        return {"error": "无效的 SMILES", "target": smiles, "precursorSets": [], "count": 0}

    target_canon = Chem.MolToSmiles(target)
    templates = _load_templates()

    results = []
    seen = set()
    expanded = None
    for t in templates:
        if t["expand"] and expanded is None:
            expanded = Chem.AddHs(target)
        mol = expanded if t["expand"] else target
        try:
            if not matches_template(mol, t["pattern"]):
                continue
            outcomes = t["rxn"].RunReactants((mol,))
        except (ValueError, RuntimeError):
            continue

        for outcome in outcomes:
            precursors = []
            ok = True
            for pmol in outcome:
                try:
                    pmol = _clean_product(pmol, t["expand"])
                    if any(not atom.GetAtomicNum() for atom in pmol.GetAtoms()):
                        raise ValueError("unresolved precursor atom")
                    smi = Chem.MolToSmiles(Chem.RemoveHs(pmol))
                except Exception:
                    ok = False
                    break
                if not smi:
                    ok = False
                    break
                precursors.append(smi)

            if not ok or not precursors:
                continue
            # 排除自反应（前驱体与目标完全相同）
            if len(precursors) == 1 and precursors[0] == target_canon:
                continue

            key = (t["id"], tuple(sorted(precursors)))
            if key in seen:
                continue
            seen.add(key)

            results.append(
                {
                    "templateId": t["pattern_id"],
                    "reactionId": t["id"],
                    "templateName": t["name"],
                    "templateSmarts": t["smarts"],
                    "precursors": precursors,
                }
            )
            if len(results) >= max_results:
                break
        if len(results) >= max_results:
            break

    return {"target": target_canon, "precursorSets": results, "count": len(results)}


def match_molecules(query: str, mode: str, candidates: list) -> list:
    """在候选分子中找出与 query 匹配的 id。

    candidates: [{"id": str, "smiles": str}, ...]
    mode: "exact"(canonical SMILES 相等) | "substructure"(子结构包含)
    query: SMILES 或 SMARTS。
    """
    if mode == "exact":
        q_canon = canonical_smiles(query)
        if not q_canon:
            return []
    else:
        try:
            qmol, expand = _read_smarts(query)
        except ValueError:
            return []

    matched = []
    for c in candidates:
        smi = c.get("smiles")
        cid = c.get("id")
        if not smi or not cid:
            continue
        m = Chem.MolFromSmiles(smi)
        if m is None:
            continue
        try:
            if mode == "exact":
                if Chem.MolToSmiles(m) == q_canon:
                    matched.append(cid)
            else:
                if matches_template(Chem.AddHs(m) if expand else m, qmol):
                    matched.append(cid)
        except Exception:
            continue
    return matched
