export function numberedGroup(label?: string) {
  return /^R([1-9]|[12]\d|3[0-2])$/.test(label ?? "");
}
export function isPlaceholder(K: any, node: any) {
  return (
    node instanceof K.RGroup &&
    !node.getNodeCount() &&
    numberedGroup(node.getAbbr())
  );
}

// The bundled MDL reader/writer maps all R groups to plain R and ignores
// M  RGP. Preserve the atom index and group number in the V2000 property.
export function writeRGroups(K: any, mol: any, raw: string) {
  const lines = raw.split("\n");
  const pairs: string[] = [];
  const pad = (n: number) => String(n).padStart(4);
  const v3 = lines[3]?.includes("V3000");
  mol.getNodes().forEach((node: any, index: number) => {
    if (!isPlaceholder(K, node)) return;
    const number = Number(node.getAbbr().slice(1));
    if (v3) {
      const line = lines.findIndex((s) =>
        s.startsWith("M  V30 " + (index + 1) + " R "),
      );
      if (line !== -1)
        lines[line] =
          lines[line].replace(" R ", " R# ") + " RGROUPS=(1 " + number + ")";
      return;
    }
    const row = lines[4 + index];
    if (row?.slice(31, 34).trim() !== "R") return;
    lines[4 + index] = row.slice(0, 31) + "R# " + row.slice(34);
    pairs.push(pad(index + 1) + pad(number));
  });
  const end = lines.findIndex((s) => s.startsWith("M  END"));
  if (end >= 0)
    for (let i = 0; i < pairs.length; i += 8) {
      const batch = pairs.slice(i, i + 8);
      lines.splice(
        end + Math.floor(i / 8),
        0,
        "M  RGP" + String(batch.length).padStart(3) + batch.join(""),
      );
    }
  return lines.join("\n");
}
export function restoreRGroups(K: any, mol: any, raw: string) {
  if (!(mol instanceof K.Molecule)) return;
  function assign(index: number, n: number) {
    if (
      !Number.isInteger(index) ||
      index < 1 ||
      index > mol.getNodeCount() ||
      !numberedGroup("R" + n)
    )
      return;
    const node = mol.getNodeAt(index - 1);
    if (node instanceof K.RGroup && !node.getNodeCount())
      node.setPropValues({ abbr: "R" + n, name: "R" + n });
  }
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("M  END")) break;
    if (line.startsWith("M  RGP")) {
      const [count, ...nums] = line.slice(6).trim().split(/\s+/).map(Number);
      for (let i = 0; i < Math.min(count, nums.length / 2); i++)
        assign(nums[2 * i], nums[2 * i + 1]);
    }
    const match = line.match(/^M  V30 (\d+) R#? .* RGROUPS=\(1 (\d+)\)/);
    if (match) assign(+match[1], +match[2]);
  }
}
