// Optional browser integration test for the Chemistry workspace. Only KCJ
// objects are passed into Chromium, never the SQL dump or unrelated columns.
const { chromium } = require("playwright");
const {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} = require("node:fs");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { createInterface } = require("node:readline");
const { createGunzip } = require("node:zlib");
const frontend = resolve(__dirname, "../../frontend");

async function readSamples(file) {
  const samples = [];
  function collect(value, from) {
    if (
      typeof value === "string" &&
      value.trimStart().startsWith("{") &&
      value.includes("Kekule.")
    )
      return collect(JSON.parse(value), from);
    if (!value || typeof value !== "object") return;
    if (value.__type__?.startsWith("Kekule."))
      samples.push({ from, doc: value });
    else for (const child of Object.values(value)) collect(child, from);
  }
  if (!file.endsWith(".gz")) {
    collect(JSON.parse(readFileSync(file, "utf8")), "file");
    return samples;
  }
  const input = createReadStream(file).pipe(createGunzip());
  const escapes = {
    n: "\n",
    t: "\t",
    r: "\r",
    b: "\b",
    f: "\f",
    v: "\v",
    "\\": "\\",
  };
  let table, column, row;
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    if (!table) {
      const match =
        /^COPY public\.(draft|section_reaction) \((.*)\) FROM stdin;/.exec(
          line,
        );
      if (!match) continue;
      table = match[1];
      column = match[2]
        .split(", ")
        .indexOf(table === "draft" ? "data" : "value");
      if (column < 0) throw Error("Unexpected columns for " + table);
      row = 0;
    } else if (line === "\\.") table = undefined;
    else {
      row++;
      const field = line.split("\t")[column];
      if (!field || field === "\\N") continue;
      try {
        collect(
          JSON.parse(field.replace(/\\([\\ntrbfv])/g, (_, k) => escapes[k])),
          table + "/" + row,
        );
      } catch {
        throw Error("Cannot parse " + table + " row " + row);
      }
    }
  }
  return samples;
}

function createApp(dir) {
  symlinkSync(join(frontend, "node_modules"), join(dir, "node_modules"), "dir");
  mkdirSync(join(dir, "app"));
  writeFileSync(
    join(dir, "package.json"),
    '{"name":"kcj-check","private":true}',
  );
  writeFileSync(
    join(dir, "next.config.js"),
    'module.exports={serverExternalPackages:["paper"],devIndicators:false}',
  );
  writeFileSync(
    join(dir, "app/layout.jsx"),
    'import "hcqr.js/style.css";export default function Layout({children}){return <html lang="zh"><body>{children}</body></html>}',
  );
  writeFileSync(
    join(dir, "app/page.jsx"),
    [
      '"use client";',
      'import { useState, useRef, useEffect } from "react";',
      'import { Viewer, Composer } from "hcqr.js";',
      "export default function Check() {",
      "  const [current, set] = useState(null);",
      "  const editor = useRef(null);",
      "  useEffect(() => { window.check = {editor, set}; }, []);",
      "  return <>",
      "    <div style={{width:980}}>{current && <Viewer theme='kekule' pixelRatio={1} key={current.index} autoSize value={current.doc} onReady={current.resolve} onError={current.reject}/>}</div>",
      "    <div id='modern' style={{width:980}}>{current && <Viewer theme='ketcher' key={current.index} autoSize value={current.doc} onReady={current.styled} onError={current.reject}/>}</div>",
      "    <div style={{height:600}}><Composer ref={editor}/></div>",
      '    <iframe id="reference" />',
      "  </>;",
      "}",
    ].join("\n"),
  );
  return spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--webpack",
      "-p",
      "0",
      "-H",
      "127.0.0.1",
    ],
    {
      cwd: dir,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
}

async function check({ doc, index }) {
  const { editor, set } = window.check;
  const reference = document.querySelector("#reference").contentWindow;
  const K = reference.Kekule;
  const viewer = await new Promise((resolve, reject) => {
    let original, modern;
    const ready = () => {
      if (original && modern) resolve(original);
    };
    set({
      doc,
      index,
      reject,
      resolve: (widget) => {
        original = widget;
        ready();
      },
      styled: (widget) => {
        modern = widget;
        ready();
      },
    });
  });
  const canvas = document.querySelector(".hc-viewer canvas");
  const target = reference.document.body.appendChild(
    reference.document.createElement("div"),
  );
  const original = new K.ChemWidget.Viewer(target);
  const raw = JSON.stringify(doc);
  const object = K.IO.loadFormatData(raw, "Kekule-JSON");
  const issues = [];
  let blank = true;
  try {
    original
      .setEnableToolbar(false)
      .setEnableEdit(false)
      .setEnableDirectInteraction(true)
      .setEnableTouchInteraction(true)
      .setPadding(12)
      .setAutofit(false)
      .setAutoShrink(false);
    original.setDimension(canvas.width, canvas.height);
    original.setChemObj(object);
    original.resized();
    original.zoomTo(viewer.getCurrZoom(), true);
    original.setBaseCoordOffset(viewer.getBaseCoordOffset());
    const pixels = (c) =>
      c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const a = pixels(canvas),
      b = pixels(target.querySelector("canvas"));
    if (a.length !== b.length || a.some((v, i) => v !== b[i]))
      issues.push("pixels");
    function isEmpty({ width, height }, data, name) {
      let empty = true;
      for (let i = 3; i < data.length; i += 4) {
        if (!data[i]) continue;
        empty = false;
        const x = (i >> 2) % width;
        if (
          !x ||
          x === width - 1 ||
          i >> 2 < width ||
          i >> 2 >= width * (height - 1)
        ) {
          issues.push(name + " clipping");
          break;
        }
      }
      return empty;
    }
    blank = isEmpty(canvas, a, "kekule");
    const modern = document.querySelector("#modern canvas");
    const viewport = modern.closest(".hc-viewer");
    if (
      modern.width !== viewport.clientWidth * 2 ||
      modern.height !== viewport.clientHeight * 2
    )
      issues.push("resolution");
    if (isEmpty(modern, pixels(modern), "ketcher") !== blank)
      issues.push("visibility");
  } finally {
    original.finalize();
    object.finalize();
    target.remove();
  }
  const api = editor.current;
  await api.setMolecule(raw);
  const saved = JSON.parse(await api.getKCJ());
  if (JSON.stringify(saved) !== raw || (await api.flush()) !== null)
    issues.push("round-trip");
  const items = doc.root?.children?.items ?? [doc];
  const bonds = items
    .filter(
      (n) =>
        n.__type__ === "Kekule.Molecule" && n.renderOptions?.expanded !== false,
    )
    .flatMap((m) => m.ctab?.connectors ?? []);
  const valid = bonds.filter((b) => b.connectedObjs?.length === 2).length;

  // Exercise actual native serialization after an edit. The unedited
  // getKCJ() deliberately returns the original bytes.
  const native = window.Kekule,
    editorInstance = api.getEditor();
  const marker = new native.Molecule();
  marker.setCoord2D({ x: 5, y: 5 });
  const atom = new native.Atom(null, "C");
  atom.setCoord2D({ x: 0, y: 0 });
  marker.appendNode(atom);
  editorInstance.execOperation(
    new native.ChemObjOperation.Add(
      marker,
      api.getChemObj(),
      null,
      editorInstance,
    ),
  );
  const changed = JSON.parse(await api.flush());
  const out = changed?.root?.children?.items ?? [];
  if (out.length !== items.length + 1) issues.push("add");
  const signature = (objs) =>
    objs.flatMap((o) => {
      if (o.__type__ === "Kekule.Molecule")
        return [
          [
            o.__type__,
            (o.ctab?.connectors ?? []).map((b) => [
              b.connectedObjs,
              b.bondOrder,
              b.stereo,
            ]),
          ],
        ];
      if (!/Arrow|Arc$/.test(o.__type__)) return [];
      const pt = (p) =>
        [p.coord2D?.x ?? 0, p.coord2D?.y ?? 0].map((v) => Math.round(v * 1e6));
      return [
        [
          o.__type__,
          pt(o),
          o.ctab.nodes.map((n) => [pt(n), n.coordStickTarget ?? null]),
          o.ctab.connectors.map((b) => b.controlPoints?.map(pt)),
        ],
      ];
    });
  if (
    JSON.stringify(signature(items)) !==
    JSON.stringify(signature(out.slice(0, -1)))
  )
    issues.push("edited geometry");
  editorInstance.undo();
  await api.flush();
  if ((await api.getKCJ()) !== raw) issues.push("undo");

  return { issues, blank, valid, malformed: bonds.length - valid };
}

async function run() {
  const file = process.argv[2];
  if (!file || !existsSync(file))
    throw Error("Provide a local .sql.gz backup or .kcj file");
  const samples = await readSamples(file);
  if (!samples.length) throw Error("No KCJ found");
  const dir = mkdtempSync(join(tmpdir(), "hc-verify-"));
  let server, browser;
  try {
    server = createApp(dir);
    const url = await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(Error("Next startup timeout")),
        30000,
      );
      server.on("exit", () => {
        clearTimeout(timeout);
        reject(Error("Next exited"));
      });
      server.stdout.on("data", (chunk) => {
        const address = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if (address) {
          clearTimeout(timeout);
          resolve(address);
        }
      });
    });
    browser = await chromium.launch();
    const page = await browser.newPage({
      viewport: { width: 1160, height: 900 },
    });
    await page.goto(url, { timeout: 120000 });
    await page.waitForFunction(
      () => !!window.check?.editor.current?.getComposer(),
      null,
      {
        timeout: 90000,
      },
    );
    const ref = await page
      .locator("#reference")
      .elementHandle()
      .then((el) => el.contentFrame());
    const dist = join(frontend, "vendor/kekule/dist");
    // Canvas fallback glyphs for Chinese annotations depend on the document
    // language. Use the same lang in both documents before loading the engine.
    await ref.setContent(
      '<!doctype html><html lang="zh"><head></head><body></body></html>',
    );
    await ref.addStyleTag({ path: join(dist, "themes/default/kekule.css") });
    await ref.addScriptTag({ path: join(dist, "kekule.min.js") });
    const summary = {
      tested: 0,
      unique: new Set(samples.map((s) => JSON.stringify(s.doc))).size,
      bonds: 0,
      blank: [],
      malformed: [],
      failures: [],
    };
    for (const [index, { doc, from }] of samples.entries()) {
      if (index % 50 === 0)
        console.error("Checking", index + 1, "/", samples.length);
      const { issues, blank, valid, malformed } = await page.evaluate(check, {
        doc,
        index,
      });
      summary.tested++;
      summary.bonds += valid;
      if (blank) summary.blank.push(from);
      if (malformed) summary.malformed.push(from);
      if (issues.length) summary.failures.push({ from, issues });
    }
    console.log(JSON.stringify(summary, null, 2));
    if (summary.failures.length) process.exitCode = 1;
  } finally {
    await browser?.close();
    if (server?.exitCode === null && !server.signalCode) {
      const done = once(server, "exit");
      server.kill();
      await done;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
