import { cpSync, readFileSync, writeFileSync } from "node:fs";
cpSync("vendor", "dist/runtime", { recursive: true });
writeFileSync(
  "dist/style.css",
  ["vendor/kekule.css", "src/style.css", "src/composer.css"]
    .map((path) => readFileSync(path, "utf8"))
    .join("\n"),
);
