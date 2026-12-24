import { copyFileSync, mkdirSync } from "node:fs";
const dir = "example-dist/licenses";
mkdirSync(dir, { recursive: true });
copyFileSync("LICENSE", dir + "/hcqr.js");
for (const name of [
  "Indigo-LICENSE",
  "Kekule-LICENSE",
  "Ketcher-LICENSE",
  "Ketcher-NOTICE",
  "HCQR-NOTICE",
]) {
  copyFileSync("vendor/" + name, dir + "/" + name);
}
for (const name of ["react", "react-dom", "scheduler", "lexical"])
  copyFileSync(
    "node_modules/" + name + "/LICENSE",
    dir + "/" + name + "-LICENSE",
  );
