// Keep the downloadable HTML self-contained, with the dashboard's SVG renderer.
import { readFile, writeFile } from "node:fs/promises";
import ts from "typescript";

const source = new URL("../src/loading/chemistry.ts", import.meta.url);
const preview = new URL("../public/chem-loading.html", import.meta.url);
const html = await readFile(preview, "utf8");
const { outputText } = ts.transpileModule(await readFile(source, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});
const section = /\/\/ BEGIN generated chemistry renderer\n[\s\S]*?(?=\/\/ END generated chemistry renderer)/;
if (!section.test(html)) throw Error("Missing renderer markers in chem-loading.html");
const updated = html.replace(section, () => "// BEGIN generated chemistry renderer\n" + outputText);
if (updated !== html) await writeFile(preview, updated);
