// Recursive predicates have their own atoms. Their maps and dots do not
// contribute to the outer reaction's mapped atoms or reactant count.
function inspectPattern(smarts: string) {
  const maps: string[] = [];
  let depth = 0;
  let disconnected = false;
  for (const token of smarts.matchAll(/\[|\]|\.|:(\d+)(?=\])/g)) {
    if (token[0] === "[") depth++;
    if (token[0] === "]") depth--;
    if (depth === 0 && token[0] === ".") disconnected = true;
    if (depth === 1 && token[1]) maps.push(token[1]);
  }
  return { maps, disconnected };
}

export function mapNumbers(smarts: string) {
  return inspectPattern(smarts).maps;
}

export function patternIssue(smarts: string, used: string[]) {
  if (!smarts) return "请先生成或输入 SMARTS。";
  if (/\s/.test(smarts)) return "SMARTS 内不能有空格或换行。";
  const { maps, disconnected } = inspectPattern(smarts);
  if (disconnected) return "每行只填写一个分子，请将其他分子分行录入。";
  const seen = new Set(used);
  for (const id of maps) {
    if (!/^[1-9]\d*$/.test(id)) return "映射号应为正整数。";
    if (seen.has(id)) return `映射号 ${id} 已在同一侧使用，请换一个编号。`;
    seen.add(id);
  }
  return null;
}
