from rdkit import Chem
from rdkit.Chem import AllChem, rdDepictor
from itertools import islice
from collections import Counter
from functools import lru_cache
import json
import re

def smiles_to_kekule_json(smiles: str) -> str:
    """将SMILES转换为Kekule JSON格式"""
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return json.dumps({"error": "Invalid SMILES"})
    
    # 转换为Kekule JSON
    mol.SetProp("_Name", "Molecule")
    json_str = Chem.MolToJSON(mol)
    return json_str

def detect_functional_group(smiles: str, smarts: str) -> dict:
    """检测分子中的官能团，返回匹配的原子索引"""
    mol = Chem.MolFromSmiles(smiles)
    pattern = Chem.MolFromSmarts(smarts)
    
    if mol is None or pattern is None:
        return {"error": "Invalid SMILES or SMARTS", "matches": []}
    
    matches = mol.GetSubstructMatches(pattern)
    # 将tuple转换为list
    matches = [list(match) for match in matches]
    
    # 获取所有匹配的原子索引
    all_atom_indices = set()
    for match in matches:
        all_atom_indices.update(match)
    
    return {
        "smiles": smiles,
        "smarts": smarts,
        "match_count": len(matches),
        "matches": matches,
        "atom_indices": list(all_atom_indices)
    }

def highlight_atoms_in_mol(smiles: str, atom_indices: list) -> str:
    """高亮显示指定原子，返回带有高亮的分子渲染（返回SVG或原子列表供前端处理）"""
    mol = Chem.MolFromSmiles(smiles)
    if mol is None:
        return json.dumps({"error": "Invalid SMILES"})
    
    # 返回原子索引，让前端在Kekule中处理高亮
    return json.dumps({
        "smiles": smiles,
        "highlighted_atoms": atom_indices,
        "atom_count": mol.GetNumAtoms()
    })

_DRAWN_ATOM_INDEX = "_drawnAtomIndex"
_HYDROGEN_COUNT_QUERY = re.compile(r"(?:less_)?AtomImplicitHCount (\d+) (?:= val|<=)")


def _read_mol_block(mol_block: str):
    # Preserve atom order and drawn H atoms until match indices are recorded.
    mol = Chem.MolFromMolBlock(mol_block, sanitize=False, removeHs=False)
    if mol is None or not mol.GetNumAtoms():
        raise ValueError("分子结构为空或无法解析，请检查绘制的结构。")

    editable = Chem.RWMol(mol)
    for atom in mol.GetAtoms():
        index = atom.GetIdx()
        if atom.HasQuery():
            # MDL stores the drawn H count as a query in both V2000 and V3000.
            # Convert that field to a concrete atom without discarding charge or isotope.
            query = atom.DescribeQuery()
            count = _HYDROGEN_COUNT_QUERY.search(query)
            if not count or any(
                not line.strip().startswith(
                    ("AtomAnd", "AtomAtomicNum ", "AtomFormalCharge ", "AtomIsotope ",
                     "AtomImplicitHCount ", "less_AtomImplicitHCount ")
                )
                for line in query.splitlines()
            ):
                raise ValueError(f"第 {index + 1} 个原子包含查询条件，请绘制具体分子。")
            attached = sum(neighbor.GetAtomicNum() == 1 for neighbor in atom.GetNeighbors())
            hydrogen_count = int(count[1])
            if attached > hydrogen_count:
                raise ValueError(f"第 {index + 1} 个原子的氢计数小于已绘制的氢原子数。")
            concrete = Chem.Atom(atom)
            concrete.SetNumExplicitHs(hydrogen_count - attached)
            concrete.SetNoImplicit(True)
            editable.ReplaceAtom(index, concrete, preserveProps=True)
        editable.GetAtomWithIdx(index).SetIntProp(_DRAWN_ATOM_INDEX, index)

    if any(atom.GetAtomicNum() == 0 for atom in editable.GetAtoms()) or any(
        bond.HasQuery() for bond in editable.GetBonds()
    ):
        raise ValueError("分子包含占位原子或查询键，请绘制具体分子。")
    Chem.SanitizeMol(editable)
    Chem.AssignStereochemistry(editable, cleanIt=True, force=True)
    return editable


def _compile_smarts(smarts: str):
    params = Chem.SmartsParserParams()
    params.parseName = False
    query = Chem.MolFromSmarts(smarts.strip(), params)
    if query is None or not query.GetNumAtoms():
        raise ValueError("SMARTS 模式无效，请检查括号、原子和键的写法。")
    return query, Chem.HasQueryHs(query)[0]


# Per-worker cache of read-only patterns. Recursive queries carry match state,
# so don't share those or keep arbitrarily large user input alive.
_cached_smarts = lru_cache(maxsize=1024)(_compile_smarts)


def _read_smarts(smarts: str):
    text = smarts.strip()
    if len(text) > 512 or "$(" in text:
        return _compile_smarts(text)
    return _cached_smarts(text)


def _matching_molecule(mol, needs_graph_hydrogen: bool):
    return Chem.AddHs(mol) if needs_graph_hydrogen else Chem.RemoveHs(mol)


# RDKit's recursive match limit applies to pairs of (carbon, forbidden atom).
# Check existence separately for the generator's whole-substrate C–H rules,
# without increasing that limit for arbitrary uploaded queries. Keep these two
# patterns in sync with frontend/lib/ch-queries.mjs.
_CH_EXCLUSIONS = {
    Chem.MolToSmarts(Chem.MolFromSmarts(f"[#1]-[CX4;+0;{scope};!$([CX4].{atom})]")):
        Chem.MolFromSmarts(atom)
    for scope, atom in (("R0", "[!#1;!C,!X4,!+0,R]"), ("z0", "[F,Cl,Br,I]"))
}


def _excluded_substrate(mol, query):
    if query.GetNumAtoms() != 2 or query.GetAtomWithIdx(0).GetAtomicNum() != 1:
        return False
    core = re.sub(r":\d+\]", "]", Chem.MolToSmarts(query))
    forbidden = _CH_EXCLUSIONS.get(re.sub(r"&H[123]\]$", "]", core))
    return forbidden is not None and mol.HasSubstructMatch(forbidden)


def matches_template(mol, query):
    return not _excluded_substrate(mol, query) and mol.HasSubstructMatch(query, useChirality=True)


def mol_block_to_smiles(mol_block: str) -> str:
    return Chem.MolToSmiles(_matching_molecule(_read_mol_block(mol_block), False))


def find_smart_pattern_in_kekule_json(smarts: str, kekule_json: str) -> dict:
    """Match against a MOL block and return indices in the original drawing."""
    try:
        query, expand = _read_smarts(smarts)
        original = _read_mol_block(kekule_json)
        mol = _matching_molecule(original, expand)
        hits = () if _excluded_substrate(mol, query) else mol.GetSubstructMatches(query, useChirality=True)
        matches = [
            [
                atom.GetIntProp(_DRAWN_ATOM_INDEX)
                for index in match
                if (atom := mol.GetAtomWithIdx(index)).HasProp(_DRAWN_ATOM_INDEX)
            ]
            for match in hits
        ]
    except ValueError as error:
        return {"error": str(error), "matches": [], "matched": False}
    return {
        "smarts": smarts,
        "match_count": len(matches),
        "matches": matches,
        "atom_indices": sorted({index for match in matches for index in match}),
        "matched": bool(matches),
    }


def match_smarts_batch(smarts_list: list, mol_blocks: list, *, strict_drawings=False) -> list:
    """Return matched[query][drawing], preparing each representation only once."""
    queries = []
    for smarts in smarts_list:
        try:
            queries.append(_read_smarts(smarts))
        except ValueError:
            queries.append((None, False))

    mols = []
    needs_hydrogen = any(expand for _, expand in queries)
    needs_implicit = any(query is not None and not expand for query, expand in queries)
    for index, mol_block in enumerate(mol_blocks, 1):
        try:
            mol = _read_mol_block(mol_block)
            mols.append((
                _matching_molecule(mol, False) if needs_implicit else None,
                _matching_molecule(mol, True) if needs_hydrogen else None,
            ))
        except ValueError as error:
            if strict_drawings:
                raise ValueError(f"第 {index} 个分子无效。{error}") from error
            mols.append((None, None))

    return [
        [
            bool(query is not None and pair[expand] is not None
                 and matches_template(pair[expand], query))
            for pair in mols
        ]
        for query, expand in queries
    ]


_EXACT_QUERY = re.compile(r"(?:AtomType|AtomAtomicNum|AtomFormalCharge|AtomHCount|AtomIsotope) -?\d+ = val")
_MAX_ASSIGNMENTS = 128
_MAX_PRODUCTS_PER_ASSIGNMENT = 256
_MAX_PRODUCT_SETS = 64


def _exact_formal_charge(atom):
    query = atom.DescribeQuery()
    if "AtomOr" in query or "AtomXor" in query:
        return None
    charges = re.findall(r"AtomFormalCharge (-?\d+) = val", query)
    return int(charges[0]) if len(charges) == 1 else None


def _concrete_atom(atom):
    return bool(atom.GetAtomicNum()) and all(
        line.strip() == "AtomAnd" or _EXACT_QUERY.fullmatch(line.strip())
        for line in atom.DescribeQuery().splitlines()
    )


def _prepare_reaction(rxn):
    """Validate original maps before normalizing fixed atoms on this request's copy."""
    errors, warnings = [], []
    reactant_maps = {}
    reactant_counts = Counter()
    for template in rxn.GetReactants():
        for atom in template.GetAtoms():
            if number := atom.GetAtomMapNum():
                reactant_maps[number] = atom
                reactant_counts[number] += 1

    for number, count in sorted(reactant_counts.items()):
        if count > 1:
            errors.append(f"反应物侧的 atom map {number} 重复出现 {count} 次。请给不同原子分配不同编号。")

    agent_maps = {}
    for template in rxn.GetAgents():
        for atom in template.GetAtoms():
            if number := atom.GetAtomMapNum():
                agent_maps.setdefault(number, []).append(atom)

    fixed_agents, new_atoms = [], []
    product_counts = Counter()
    for index, template in enumerate(rxn.GetProducts(), 1):
        # A new numbered atom must belong to a fragment anchored to a drawn
        # reactant. Otherwise a wholly mistyped product could look successful.
        anchored = {
            idx for fragment in Chem.GetMolFrags(template)
            if any(template.GetAtomWithIdx(i).GetAtomMapNum() in reactant_maps for i in fragment)
            for idx in fragment
        }
        for atom in template.GetAtoms():
            number = atom.GetAtomMapNum()
            source = reactant_maps.get(number)
            if number:
                product_counts[number] += 1
                if number in agent_maps:
                    agents = agent_maps[number]
                    if source is not None or len(agents) != 1:
                        errors.append(f"atom map {number} 在反应物和试剂中有多个来源，请使用唯一编号。")
                    elif not _concrete_atom(agents[0]) or not _concrete_atom(atom):
                        errors.append(
                            f"atom map {number} 只出现在试剂侧，元素或属性不明确。"
                            "请明确产物结构，或将供给原子的试剂移到反应物侧。"
                        )
                    elif agents[0].GetAtomicNum() != atom.GetAtomicNum():
                        errors.append(f"atom map {number} 在试剂与产物中的元素不一致。")
                    elif atom.GetIdx() not in anchored:
                        errors.append(f"atom map {number} 所在的产物片段未关联反应物，请核对映射。")
                    else:
                        fixed_agents.append(atom)
                elif source is None:
                    if atom.GetIdx() in anchored and _concrete_atom(atom):
                        new_atoms.append(atom)
                    else:
                        errors.append(
                            f"产物侧的 atom map {number} 在反应物侧不存在。"
                            "请更正编号；新建的产物原子应写为无编号的具体元素。"
                        )

            # RDKit replaces a mapped [*:n] with its matched reactant atom.
            query = atom.DescribeQuery()
            mapped_wildcard = source is not None and query.strip() == "AtomNull"
            if not mapped_wildcard and not _concrete_atom(atom):
                errors.append(
                    f"产物 {index} 的第 {atom.GetIdx() + 1} 个原子 {atom.GetSmarts()} "
                    "无法生成具体结构。请使用具体元素，或用 [*:编号] 保留同编号的反应物原子。"
                )
            elif (
                source is not None and atom.GetAtomicNum() and source.GetAtomicNum()
                and source.GetAtomicNum() != atom.GetAtomicNum()
                and _concrete_atom(source)
            ):
                errors.append(
                    f"atom map {number} 在反应物侧为 {source.GetSymbol()}，"
                    f"在产物侧为 {atom.GetSymbol()}。请让同一编号对应同一元素。"
                )

            if source is not None and _exact_formal_charge(atom) is None:
                charge = _exact_formal_charge(source)
                if charge:
                    symbol = atom.GetSymbol() if atom.GetAtomicNum() else source.GetSymbol()
                    example = f"（例如 [{symbol}+0:{number}]）" if symbol != "*" else ""
                    warnings.append(
                        f"映射 {number} 的产物原子会继承反应物的 {charge:+d} 电荷。"
                        f"若产物应为中性，请在产物侧明确写出 +0{example}。"
                    )

    for number, count in sorted(product_counts.items()):
        if count > 1:
            errors.append(f"产物侧的 atom map {number} 重复出现 {count} 次。请保留唯一对应的产物原子。")
    if new_atoms and (missing := reactant_maps.keys() - product_counts.keys()):
        numbers = "、".join(map(str, sorted(missing)))
        errors.append(f"反应物编号 {numbers} 在产物中缺失，同时出现了新编号。请核对映射，新原子请省略编号。")
    if not errors:
        # Agents aren't passed to RunReactants. Only the explicit product
        # specification supplies these atoms, never an inferred agent molecule.
        for atoms, description in [(fixed_agents, "来自试剂"), (new_atoms, "仅出现在产物侧")]:
            if atoms:
                numbers = "、".join(str(atom.GetAtomMapNum()) for atom in atoms)
                warnings.append(f"编号 {numbers} {description}，按产物模板中的固定结构生成。")
                for atom in atoms:
                    atom.SetAtomMapNum(0)
    return list(dict.fromkeys(errors)), warnings


def _compatible_assignments(candidates, molecule_keys):
    """Yield assignments in template order without traversing impossible permutations."""
    order = sorted(range(len(candidates)), key=lambda slot: len(candidates[slot]))
    assignment = [-1] * len(order)

    def feasible(slots, used):
        matched = {}

        def assign(slot, visited):
            for index in candidates[slot]:
                if index in used or index in visited:
                    continue
                visited.add(index)
                if index not in matched or assign(matched[index], visited):
                    matched[index] = slot
                    return True
            return False

        return all(assign(slot, set()) for slot in slots)

    def visit(depth, used):
        if depth == len(order):
            yield tuple(assignment)
            return
        if not feasible(order[depth:], used):
            return
        slot = order[depth]
        seen = set()
        for index in candidates[slot]:
            key = molecule_keys[index]
            if index in used or key in seen:
                continue
            seen.add(key)
            assignment[slot] = index
            yield from visit(depth + 1, used | {index})

    yield from visit(0, set())


def _clean_product(product, expanded_reactants):
    # Collapse graph H before sanitizing, then restore exact product-side H counts.
    # An inherited graph H must not add to an explicit count declared by the template.
    if expanded_reactants:
        product = Chem.RemoveHs(product, sanitize=False)
        for atom in product.GetAtoms():
            if atom.HasProp("_QueryHCount"):
                attached = sum(neighbor.GetAtomicNum() == 1 for neighbor in atom.GetNeighbors())
                count = atom.GetIntProp("_QueryHCount")
                if attached > count:
                    raise ValueError("产物模板的氢计数小于显式连接的氢原子数。")
                atom.SetNumExplicitHs(count - attached)
    Chem.SanitizeMol(product)
    return product


def predict_products_of_reaction_smiles(
    smart: str, reactant_smiles_list: list, *, mol_blocks: bool = False,
) -> dict:
    diagnostics = []

    def response(product_sets=None, error=None, unmatched=None):
        return {
            "productSets": product_sets or [],
            "error": error,
            "diagnostics": diagnostics,
            "unmatchedReactants": unmatched or [],
        }

    try:
        rxn = AllChem.ReactionFromSmarts(smart.strip())
    except ValueError:
        rxn = None
    if rxn is None or not rxn.GetNumReactantTemplates() or not rxn.GetNumProductTemplates():
        return response(error="Reaction SMARTS 无效。请填写反应物和产物，并检查各段的括号与分隔符。")

    errors, diagnostics = _prepare_reaction(rxn)
    if errors:
        diagnostics = errors[1:] + diagnostics
        return response(error=errors[0])
    if rxn.Validate(silent=True)[1]:
        return response(error="RDKit 无法初始化反应模板，请检查反应物和产物的原子映射。")

    templates = list(rxn.GetReactants())
    if len(reactant_smiles_list) != len(templates):
        return response(error=(
            f"此模板需要 {len(templates)} 个反应物，实际收到 {len(reactant_smiles_list)} 个。"
            "试剂侧的结构不计入反应物。"
        ))

    expand_slots = [Chem.HasQueryHs(template)[0] for template in templates]
    try:
        rxn.GetSubstructParams().useChirality = True
        rxn.Initialize(silent=True)
    except ValueError:
        return response(error="RDKit 无法初始化反应模板，请检查 SMARTS。")

    reactants = []
    expanded = []
    for index, value in enumerate(reactant_smiles_list):
        try:
            mol = _read_mol_block(value) if mol_blocks else Chem.MolFromSmiles(value)
            if mol is None or not mol.GetNumAtoms():
                raise ValueError("结构为空或无法解析。")
            if mol_blocks:
                mol = _matching_molecule(mol, False)
            reactants.append(mol)
            if any(expand_slots):
                expanded.append(Chem.AddHs(mol))
        except ValueError as error:
            return response(error=f"反应物 {index + 1} 无效。{error}", unmatched=[index])

    candidates = [
        [
            index for index, mol in enumerate(expanded if expand else reactants)
            if matches_template(mol, template)
        ]
        for template, expand in zip(templates, expand_slots)
    ]
    matched_indices = {index for row in candidates for index in row}
    unmatched = [index for index in range(len(reactants)) if index not in matched_indices]
    if unmatched:
        joined = "、".join(str(index + 1) for index in unmatched)
        return response(
            error=f"反应物 {joined} 与任何反应物模板都不匹配，请检查结构、氢计数、电荷和立体化学。",
            unmatched=unmatched,
        )
    missing_slots = [str(index + 1) for index, row in enumerate(candidates) if not row]
    if missing_slots:
        return response(error=f"反应物模板 {'、'.join(missing_slots)} 没有匹配的分子，请检查绘图和模板。")

    seen = set()
    results = []
    last_product_error = None
    truncated = False
    tried = False
    keys = [Chem.MolToSmiles(mol) for mol in reactants]
    assignments = _compatible_assignments(candidates, keys)
    for attempt, assignment in enumerate(islice(assignments, _MAX_ASSIGNMENTS + 1)):
        if attempt == _MAX_ASSIGNMENTS:
            truncated = True
            break
        tried = True
        inputs = tuple(
            (expanded if expand else reactants)[index]
            for index, expand in zip(assignment, expand_slots)
        )
        try:
            outcomes = rxn.RunReactants(inputs, maxProducts=_MAX_PRODUCTS_PER_ASSIGNMENT)
        except ValueError as error:
            last_product_error = str(error)
            continue
        truncated |= len(outcomes) == _MAX_PRODUCTS_PER_ASSIGNMENT
        for outcome in outcomes:
            try:
                cleaned = [_clean_product(mol, any(expand_slots)) for mol in outcome]
                for mol in cleaned:
                    for atom in mol.GetAtoms():
                        if not atom.GetAtomicNum():
                            raise ValueError("产物中仍有未解析的占位原子。")
                        if atom.HasProp("old_mapno") and atom.HasProp("react_idx"):
                            origin = inputs[atom.GetIntProp("react_idx")].GetAtomWithIdx(
                                atom.GetIntProp("react_atom_idx")
                            )
                            if origin.GetAtomicNum() != atom.GetAtomicNum():
                                raise ValueError(f"atom map {atom.GetIntProp('old_mapno')} 的前后元素不一致。")
                key = tuple(sorted(Chem.MolToSmiles(mol) for mol in cleaned))
                if key in seen:
                    continue
                # RunReactants copies the input coordinates and can leave new
                # atoms at (0, 0). Lay out each unique product from scratch.
                for mol in cleaned:
                    rdDepictor.Compute2DCoords(mol, clearConfs=True)
                results.append([Chem.MolToMolBlock(mol) for mol in cleaned])
                seen.add(key)
            except ValueError as error:
                last_product_error = str(error)
            if len(results) >= _MAX_PRODUCT_SETS:
                break
        if len(results) >= _MAX_PRODUCT_SETS:
            truncated = True
            break

    if truncated:
        diagnostics.append("匹配组合较多，系统已限制搜索范围，可能还有其他产物。")
    if results:
        return response(product_sets=results)
    if last_product_error:
        return response(error=f"模板已匹配，但产物无法生成有效结构。{last_product_error}")
    if not tried:
        return response(error="反应物无法与各模板一一对应，请检查是否缺少某一类反应物。")
    return response(error="未能推断出产物，请检查反应物模板与产物中的键、氢计数和电荷。")
