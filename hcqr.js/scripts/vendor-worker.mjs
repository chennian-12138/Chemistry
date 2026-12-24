// Keep the Apache-licensed inline worker as distributed. No Ketcher editor,
// global application state or dependency on the workspace at build time.
import { readFileSync, writeFileSync } from "node:fs";
const source = readFileSync(process.argv[2], "utf8");
const match = /^var jsContent = (.*);$/m.exec(source);
if (!match || !match[1].includes("indigo"))
  throw Error("Unexpected Indigo worker build");
writeFileSync(
  new URL("../vendor/indigo.js", import.meta.url),
  source.slice(0, source.indexOf("import {")) +
    "export default " +
    match[1] +
    ";\n",
);
