// Runs in a clean browser without the Chemistry app or a database.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";

const config = { host: "127.0.0.1", port: 0 };
const built = process.argv.includes("--built");
const server = built
  ? await preview({ preview: config })
  : await createServer({ server: config });
let browser;
try {
  if (!built) await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1050, height: 650 },
  });
  page.setDefaultTimeout(9500);
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.message.slice(0, 160));
  });
  const btn = (name, scope = page) =>
    scope.getByRole("button", { name, exact: true });
  const click = async (name, scope) => btn(name, scope).click();
  const draw = async (x, y = 300) => page.mouse.click(x, y);
  const count = () =>
    page.evaluate(() => window.editor.current.getChemObj().getChildCount());
  const raw = () => page.evaluate(() => window.editor.current.getKCJ());
  const smiles = () => page.evaluate(() => window.editor.current.getSmiles());
  const key = (key) => page.keyboard.press(key);
  await page.goto(url);
  await click("化学键");
  await click("双键");
  await draw(166);
  assert.equal(await smiles(), "C=C");
  await key("Control+z");
  assert.equal(await count(), 0);
  await key("Control+Shift+z");
  assert.equal(await count(), 1);
  await click("苯环");
  await draw(355);
  await click("芳香化");
  const orders = () =>
    page.evaluate(() =>
      window.editor.current
        .getChemObj()
        .getChildAt(1)
        .getConnectors()
        .map((b) => b.getBondOrder()),
    );
  assert.deepEqual(await orders(), Array(6).fill(10));
  await click("转换为交替单双键");
  assert.equal((await orders()).filter((x) => x === 2).length, 3);
  await click("反应箭头与符号");
  await click("可逆箭头");
  await draw(464);
  await click("输入结构简式");
  await draw(680);
  await page.getByPlaceholder("CH3CH2OH、AlCl3").fill("CH3CH2OH");
  await key("Enter");
  await page.locator("dialog.hq-panel").waitFor({ state: "detached" });
  const before = await raw();
  assert.match(before, /ReactionArrow/);
  const label = (node) => node.text ?? node.items.map(label).join("");
  const formula = JSON.parse(before).root.children.items.at(-1);
  assert.equal(label(formula.renderOptions.customRtLabel), "CH3CH2OH");
  await page.mouse.dblclick(680, 300);
  const formulaInput = page.getByPlaceholder("CH3CH2OH、AlCl3");
  assert.equal(await formulaInput.inputValue(), "CH3CH2OH");
  await formulaInput.fill("AlCl3");
  await key("Enter");
  const updated = JSON.parse(await raw()).root.children.items.at(-1);
  assert.equal(updated.id, formula.id);
  assert.deepEqual(updated.coord2D, formula.coord2D);
  assert.equal(label(updated.renderOptions.customRtLabel), "AlCl3");
  assert.equal(updated.ctab.nodes[0].ctab.nodes.length, 4);
  await click("撤销");
  assert.equal(
    label(
      JSON.parse(await raw()).root.children.items.at(-1).renderOptions
        .customRtLabel,
    ),
    "CH3CH2OH",
  );
  await page.evaluate(
    (value) => window.editor.current.setMolecule(value),
    before,
  );
  assert.equal(await raw(), before);
  assert.equal(await page.evaluate(() => window.editor.current.flush()), null);
  await click("元素周期表");
  await page.getByRole("searchbox").fill("Cl");
  await key("Enter");
  await draw(860);
  assert.match(await raw(), /"isotopeId":"Cl"/);
  await click("结构模板库");
  await page.getByLabel("模板分类").selectOption("alpha-D-Sugars");
  await page.getByRole("searchbox").fill("alpha-D-Allopyranose");
  await page.locator(".hq-preview canvas").first().waitFor();
  await click("alpha-D-Allopyranose");
  await draw(480, 470);
  assert.equal(await count(), 6);
  await click("撤销");
  assert.equal(await count(), 5);
  await click("重做");
  assert.equal(await count(), 6);
  await click("全屏");
  await click("文字");
  await draw(701, 397);
  const input = page.getByRole("textbox", { name: "文字内容" });
  await input.waitFor();
  assert.ok(
    await input.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + 4, r.y + 4));
    }),
  );
  await page.keyboard.type("hcqr");
  await click("应用");
  assert.match(
    await page.evaluate(() => window.editor.current.flush()),
    /hcqr/,
  );
  await click("退出全屏");
  await page.setViewportSize({ width: 390, height: 396 });
  await click("化学键");
  await click("配位键");
  await page.mouse.click(214, 166, { button: "right" });
  await click("全选");
  await key("Delete");
  assert.equal(await count(), 0);
  await page.setViewportSize({ width: 1050, height: 730 });
  await page.goto(url + "?preview");
  const mainViewer = page.locator(".hc-viewer-root");
  await mainViewer.evaluate(
    (el) => (el.style.transform = "translateY(2000px)"),
  );
  await click("苯环");
  await draw(380, 220);
  await click("反应箭头与符号");
  await click("可逆箭头");
  await draw(495, 220);
  await page.evaluate(() => window.editor.current.flush());
  await page.locator(".hc-viewer-toolbar").waitFor();
  assert.equal(await mainViewer.locator("canvas").count(), 0);
  await mainViewer.evaluate((el) => el.style.removeProperty("transform"));
  await page.locator(".hc-viewer canvas").first().waitFor();
  // Moving the window to another display need not trigger ResizeObserver.
  // Check both native layers and the bounds of the drawn ring and arrow.
  const density = (ratio) =>
    page.waitForFunction((ratio) => {
      const view = document.querySelector(".hc-viewer");
      const layers = [...view.querySelectorAll("canvas")];
      return (
        layers.length === 2 &&
        layers.every((layer) => {
          const rect = layer.getBoundingClientRect();
          return (
            layer.width === view.clientWidth * ratio &&
            layer.height === view.clientHeight * ratio &&
            Math.abs(rect.width - view.clientWidth) < 0.01 &&
            Math.abs(rect.height - view.clientHeight) < 0.01
          );
        })
      );
    }, ratio);
  const currentView = () =>
    mainViewer.evaluate((root) => {
      const w = window.Kekule.Widget.getWidgetOnElem(
        root.querySelector(".hc-viewer > .K-Widget"),
      );
      const context = w.getDrawContext();
      const box = w.getBoundInfoRecorder().getContainerBox(context);
      const ratio = context.canvas.width / w.getContextDimension().width;
      // A horizontal scan through the ring crosses three vertical strokes.
      // Sample the pixels, since the outer bounds alone miss a widened gap.
      const row = context.getImageData(
        0,
        context.canvas.height >> 1,
        context.canvas.width,
        1,
      ).data;
      const lines = [];
      for (let i = 3; i < row.length && lines.length < 3; i += 4) {
        if (row[i] >= 128 && !(row[i - 4] >= 128)) lines.push((i >> 2) / ratio);
      }
      return {
        zoom: w.getCurrZoom(),
        offset: w.getBaseCoordOffset(),
        gap: Math.min(lines[1] - lines[0], lines[2] - lines[1]),
        bounds: [box.x1, box.y1, box.x2, box.y2].map((v) => v / ratio),
      };
    });
  await density(2);
  await mainViewer.locator(".hc-viewer-zoom").click();
  await mainViewer.getByLabel("输入缩放百分比").fill("120");
  await key("Enter");
  const hostBox = await mainViewer.locator(".hc-viewer").boundingBox();
  const y = hostBox.y + hostBox.height / 2;
  const prev = await currentView();
  await page.mouse.move(680, y);
  await page.mouse.down();
  await page.mouse.move(705, y, { steps: 5 });
  await page.mouse.up();
  const panned = await currentView();
  assert.ok(Math.abs(panned.zoom - 1.6 * 1.2) < 1e-6);
  assert.ok(Math.abs(panned.offset.x - prev.offset.x - 25) < 1);
  const cdp = await page.context().newCDPSession(page);
  // Chromium reevaluates emulated media queries on a viewport change.
  // Keep the application's CSS size fixed while nudging the outer window.
  const viewport = page.viewportSize();
  await page.evaluate(
    (w) => (document.body.style.width = w + "px"),
    viewport.width,
  );
  for (const deviceScaleFactor of [3, 1.25, 2, 1]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      ...viewport,
      width: viewport.width + Math.round(4 * (deviceScaleFactor - 1)),
      deviceScaleFactor,
      mobile: false,
    });
    await density(deviceScaleFactor === 3 ? 3 : 2);
    await page.waitForFunction(
      (r) =>
        [...document.querySelectorAll(".hq-host canvas")].every(
          (c) => c.width === r * c.clientWidth,
        ),
      deviceScaleFactor === 3 ? 3 : 2,
    );
    const state = await currentView();
    assert.equal(state.zoom, panned.zoom);
    assert.deepEqual(state.offset, panned.offset);
    assert.ok(
      Math.abs(state.gap - (40 * 1.2) / 7) < 0.6,
      "double bond gap " + state.gap,
    );
    state.bounds.forEach((v, i) =>
      assert.ok(Math.abs(v - panned.bounds[i]) < 1),
    );
  }
  await cdp.detach();
  await page.evaluate(() => document.body.style.removeProperty("width"));
  await click("全屏", mainViewer);
  await btn("退出全屏", mainViewer).waitFor();
  await density(2);
  await click("退出全屏", mainViewer);
  await btn("全屏", mainViewer).waitFor();
  await density(2);
  await click("编辑结构");
  const dlg = page.getByRole("dialog", { name: "编辑结构" });
  await click("文字", dlg);
  const rect = await dlg.locator(".hq-host").boundingBox();
  await draw(rect.x + 110, rect.y + 110);
  await input.waitFor();
  await page.keyboard.type("second");
  await click("应用", dlg);
  await click("保存", dlg);
  await page.waitForFunction(() =>
    window.editor.current.exportToKekuleJson()?.includes("second"),
  );
  await click("O");
  await draw(670, 210);
  await key("Escape");
  const flush = () => page.evaluate(() => window.editor.current.flush());
  await flush();
  const saved = await raw();
  const history = () =>
    page.evaluate(() =>
      window.editor.current.getEditor().getOperHistory().getCurrIndex(),
    );
  const index = await history();
  const ink = async (theme, red) => {
    // Check pixels of actual canvas layers, excluding the colored toolbar.
    await page.waitForFunction(
      ({ theme, red }) =>
        [".hq-host", ".hc-viewer"].every((selector) => {
          const host = document.querySelector(selector);
          if (host?.parentElement.dataset.theme !== theme) return false;
          const canvas = host.querySelector("canvas");
          if (!canvas || !canvas.width || !canvas.height) return false;
          const data = canvas
            .getContext("2d")
            .getImageData(0, 0, canvas.width, canvas.height).data;
          let count = 0,
            oxygen = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 100) continue;
            count++;
            if (data[i] > 200 && data[i + 1] < 70 && data[i + 2] < 80) oxygen++;
          }
          return count > 10 && (red === undefined || oxygen > 5 === red);
        }),
      { theme, red },
    );
  };
  await ink("ketcher", true);
  const view = () =>
    page.evaluate(() =>
      window.editor.current.getEditor().getVisibleClientScreenBox(),
    );
  const initialView = await view();
  const originalCanvas = await page
    .locator(".hc-viewer canvas")
    .first()
    .elementHandle();
  for (const [title, theme, red] of [
    ["论文黑白", "publication", false],
    ["Kekule 原版", "kekule"],
    ["Ketcher", "ketcher", true],
  ]) {
    await click("绘制主题");
    await click(title);
    await ink(theme, red);
    assert.equal(await originalCanvas.evaluate((el) => el.isConnected), true);
    assert.equal(await raw(), saved, "theme changed KCJ");
    assert.equal(await history(), index, "theme changed undo history");
    assert.equal(await flush(), null);
  }
  assert.deepEqual(
    await view(),
    initialView,
    "round-trip theme change displaced the page",
  );
  await click("绘制主题");
  await click("论文黑白");
  await page.goto(url);
  await page.locator('.hq-root[data-theme="publication"]').waitFor();
  await click("绘制主题");
  await click("Ketcher");
  await click("输入结构简式");
  await draw(510, 270);
  await formulaInput.fill("Fe(NO3)3");
  await key("Enter");
  const checkFormula = async (text, nodes) => {
    const values = await page.evaluate(() => {
      const obj = window.editor.current.getChemObj().getChildAt(0);
      return [
        obj.getDisplayLabelText(),
        obj.getNodeCount(),
        obj.isLabelExposed(),
      ];
    });
    assert.deepEqual(values, [text, nodes, true]);
  };
  await checkFormula("Fe(NO3)3", 0);
  for (const [from, to] of [
    ["Fe(NO3)3", "CH3CH2OH"],
    ["CH3CH2OH", "Fe(NO3)3"],
  ]) {
    await page.mouse.dblclick(510, 270);
    assert.equal(await formulaInput.inputValue(), from);
    await formulaInput.fill(to);
    await key("Enter");
    await checkFormula(to, Number(to === "CH3CH2OH"));
    await click("撤销");
    await checkFormula(from, Number(from === "CH3CH2OH"));
    await click("重做");
    await checkFormula(to, Number(to === "CH3CH2OH"));
  }
  await page.goto(url + "?preview");
  await click("单键");
  await draw(420, 202);
  await key("Escape");
  assert.equal(await btn("框选").getAttribute("aria-pressed"), "true");
  await page.mouse.dblclick(420, 202);
  const atom = page.getByRole("dialog", { name: "原子属性" });
  await atom.getByLabel("元素符号").fill("N");
  await atom.getByLabel("同位素质量数").fill("100");
  await click("应用", atom);
  await atom.getByRole("alert").waitFor();
  await atom.getByLabel("同位素质量数").fill("15");
  await atom.getByLabel("电荷").fill("1");
  await atom.getByLabel("显式氢数").fill("0");
  await click("应用", atom);
  const molecule = async () =>
    JSON.parse(await raw()).root.children.items[0].ctab;
  const nitrogen = (await molecule()).nodes[0];
  assert.equal(nitrogen.isotopeId, "N15");
  assert.equal(nitrogen.charge, 1);
  assert.equal(nitrogen.explicitHydrogenCount, 0);
  await page.mouse.dblclick(437, 192);
  const bond = page.getByRole("dialog", { name: "化学键属性" });
  await click("虚楔键", bond);
  await bond.getByLabel("楔形方向").selectOption("reverse");
  await click("应用", bond);
  assert.equal((await molecule()).connectors[0].stereo, 4);
  await click("撤销");
  assert.equal((await molecule()).connectors[0].stereo ?? 0, 0);
  await click("重做");
  assert.equal((await molecule()).connectors[0].stereo, 4);
  await page.goto(url + "?preview");
  const family = page.getByLabel("字体", { exact: true });
  const size = page.getByLabel("字号", { exact: true });
  const preset = page.getByLabel("预设字号", { exact: true });
  const scope = () => page.locator(".hq-font-scope").innerText();
  const enterSize = async (n) => {
    await size.fill(String(n));
    await size.press("Enter");
  };
  const item = async (index = 0) =>
    JSON.parse(await raw()).root.children.items[index];
  await click("O");
  await draw(260, 210);
  await click("N");
  await draw(390, 210);
  await click("框选");
  const previousIndex = await history();
  await draw(260, 210);
  assert.equal(await scope(), "原子");
  assert.equal(await history(), previousIndex);
  assert.equal(await size.inputValue(), "13");
  assert.equal(
    await btn("O").evaluate((el) => getComputedStyle(el).fontWeight),
    "400",
  );
  await family.selectOption({ label: "Times New Roman" });
  await enterSize(17.5);
  assert.equal(await size.inputValue(), "17.5");
  const styled = (await item()).ctab.nodes[0];
  assert.match(styled.renderOptions.fontFamily, /Times New Roman/);
  assert.equal(styled.renderOptions.fontSize, 17.5 / 1.6);
  assert.equal(
    (await item(1)).ctab.nodes[0].renderOptions?.fontFamily,
    undefined,
  );
  await draw(390, 210);
  assert.equal(await size.inputValue(), "13");
  await draw(260, 210);
  await click("恢复默认字体和字号");
  assert.equal(
    (await item()).ctab.nodes[0].renderOptions?.fontFamily,
    undefined,
  );
  await click("撤销");
  assert.equal(await size.inputValue(), "17.5");
  await draw(630, 280);
  assert.equal(await scope(), "全图默认");
  await preset.selectOption("14");
  assert.equal(JSON.parse(await raw()).renderOptions.fontSize, 14 / 1.6);
  await click("文字");
  assert.equal(await scope(), "新文字");
  await family.selectOption({ label: "等宽" });
  await enterSize(18);
  await draw(512, 220);
  await input.waitFor();
  await input.pressSequentially("Notes 注释");
  assert.equal(await input.evaluate((el) => el.style.fontSize), "18px");
  const textSize = page.getByLabel("文字字号");
  await textSize.fill("200");
  await page.getByRole("alert").filter({ hasText: "144" }).waitFor();
  await textSize.fill("24");
  await textSize.press("Enter");
  assert.equal(await input.evaluate((el) => el.style.fontSize), "24px");
  assert.equal(await input.textContent(), "Notes 注释");
  assert.ok(
    await input.evaluate((el) => el.scrollHeight <= el.clientHeight + 2),
  );
  await input.press("Control+Enter");
  await input.waitFor({ state: "hidden" });
  await flush();
  const note = await item(2);
  assert.equal(note.renderOptions.fontFamily, "monospace");
  assert.equal(note.renderOptions.fontSize, 15);
  assert.equal(note.text, "Notes 注释");
  await click("撤销");
  assert.equal(await count(), 2);
  await click("重做");
  assert.equal((await item(2)).renderOptions.fontSize, 15);
  await click("框选");
  await draw(810, 260);
  const data = await raw();
  await page.evaluate((v) => window.editor.current.setMolecule(v), data);
  assert.equal(await raw(), data);
  assert.equal(await flush(), null);
  // Verify real canvas fonts in both widgets. Inspect only the draws
  // performed by the test page, without shipping any instrumentation.
  await page.evaluate(() => {
    window.fontsObserved = [];
    const proto = CanvasRenderingContext2D.prototype;
    const fill = proto.fillText;
    proto.fillText = function (value, ...args) {
      if (value === "Notes 注释") {
        const view = this.canvas.closest(".hc-viewer");
        const ratio = view ? this.canvas.width / view.clientWidth : 1;
        if (this.font === `${24 * ratio}px serif`)
          window.fontsObserved.push(view ? "viewer" : "composer");
      }
      return fill.call(this, value, ...args);
    };
  });
  await page.evaluate(() => {
    const e = window.editor.current.getEditor();
    e.setSelection([e.getChemObj().getChildAt(2)]);
  });
  await family.selectOption({ label: "系统衬线" });
  await flush();
  await page.waitForFunction(() => new Set(window.fontsObserved).size === 2);
  await page.setViewportSize({ width: 390, height: 550 });
  await click("字体与字号");
  await preset.selectOption("16");
  assert.equal((await item(2)).renderOptions.fontSize, 10);
  assert.ok(
    await family.evaluate((el) => el.getBoundingClientRect().left >= 0),
  );
  // The page is larger than its viewport. Test input after a scroll that
  // moves all three backing stores, with a real operation in the drag layer.
  await page.setViewportSize({ width: 1050, height: 730 });
  await page.goto(url + "?preview");
  // A warm mount inside a tab/dialog can show the same document again
  // after React and Kekule have both finished initialising the widget.
  await btn("苯环").waitFor();
  const replacePainter = (viewer) =>
    page.evaluate((viewer) => {
      const widget = viewer
        ? window.Kekule.Widget.getWidgetOnElem(
            document.querySelector(".hc-viewer > .K-Widget"),
          )
        : window.editor.current.getEditor();
      const painter = widget.getPainter();
      const doc = widget.getChemObj();
      if (viewer) widget.setChemObj(doc);
      else widget.doWidgetShowStateChanged(true);
      return painter !== widget.getPainter() && doc === widget.getChemObj();
    }, viewer);
  assert.ok(await replacePainter(false));
  await click("苯环");
  await draw(335, 220);
  await key("Escape");
  await flush();
  await density(2);
  assert.equal(
    await page
      .locator(".hc-viewer > .K-Widget")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(255, 255, 255)",
  );
  const checkPaper = async (ratio) =>
    page.waitForFunction((ratio) => {
      const e = window.editor.current.getEditor(),
        host = e.getEditClientElem().parentElement;
      return [e.getObjContext(), e.getOperContext(), e.getUiContext()].every(
        ({ canvas: c }) =>
          c.width === ratio * c.clientWidth &&
          c.height === ratio * c.clientHeight &&
          c.clientHeight <= host.clientHeight + 192 &&
          c.offsetTop <= host.scrollTop &&
          c.offsetTop + c.clientHeight >= host.scrollTop + host.clientHeight,
      );
    }, ratio);
  await checkPaper(2);
  const checkBenzene = async (viewer) => {
    const lengths = await page.evaluate((viewer) => {
      const e = viewer
        ? window.Kekule.Widget.getWidgetOnElem(
            document.querySelector(".hc-viewer > .K-Widget"),
          )
        : window.editor.current.getEditor();
      const ctx = viewer ? e.getDrawContext() : e.getObjContext();
      const ratio = viewer
        ? ctx.canvas.width / e.getContextDimension().width
        : 1;
      const lines = [];
      let start;
      const move = ctx.moveTo,
        line = ctx.lineTo;
      ctx.moveTo = function (x, y) {
        start = [x, y];
        move.call(this, x, y);
      };
      ctx.lineTo = function (x, y) {
        if (start) lines.push(Math.hypot(x - start[0], y - start[1]));
        line.call(this, x, y);
      };
      try {
        e.repaint();
      } finally {
        ctx.moveTo = move;
        ctx.lineTo = line;
      }
      return lines.map((length) => (length * 1.6) / (ratio * e.getCurrZoom()));
    }, viewer);
    assert.equal(lengths.filter((n) => Math.abs(n - 40) < 0.01).length, 6);
    assert.equal(lengths.filter((n) => n > 30 && n < 35).length, 3);
  };
  await checkBenzene(false);
  await checkBenzene(true);
  assert.ok(await replacePainter(true));
  await checkBenzene(true);
  await page.mouse.move(300, 220);
  await page.locator(".hq-hover").first().waitFor();
  await draw(300, 220);
  await page.mouse.move(600, 260);
  await page.locator(".hq-selected").first().waitFor();
  const scroll = async (top) =>
    page.evaluate(
      (y) =>
        (window.editor.current
          .getEditor()
          .getEditClientElem().parentElement.scrollTop = y),
      top,
    );
  await scroll(905);
  await checkPaper(2);
  await click("O");
  await draw(485, 220);
  await key("Escape");
  await page.mouse.move(485, 220);
  await page.mouse.down();
  await page.mouse.move(555, 245, { steps: 12 });
  await page.mouse.up();
  const atomScreen = () =>
    page.evaluate(() => {
      const e = window.editor.current.getEditor(),
        box = e.getEditClientElem().getBoundingClientRect();
      const pt = e.objCoordToScreen(
        e.getChemObj().getChildAt(1).getNodeAt(0).getAbsCoord2D(),
      );
      return [Math.round(pt.x + box.x), Math.round(pt.y + box.y)];
    });
  assert.deepEqual(await atomScreen(), [555, 245]);
  await click("撤销");
  assert.deepEqual(await atomScreen(), [485, 220]);
  await click("R 基");
  await click("R1");
  await draw(485, 220);
  await key("Escape");
  await page.mouse.dblclick(485, 220);
  await click("R12");
  assert.equal((await item(1)).ctab.nodes[0].abbr, "R12");
  await click("撤销");
  assert.equal((await item(1)).ctab.nodes[0].abbr, "R1");
  await click("重做");
  const savedGroup = await raw();
  const file = await page.evaluate(() => window.editor.current.getMolfile());
  assert.match(file, /M  RGP\s+1\s+7\s+12/);
  await page.evaluate((v) => window.editor.current.setMolecule(v), file);
  const snapshot = () =>
    page.evaluate(() =>
      window.editor.current
        .getSnapshot()
        .then((s) => s.atoms.map((a) => a.element)),
    );
  assert.ok((await snapshot()).includes("R12"));
  await page.evaluate((v) => window.editor.current.setMolecule(v), savedGroup);
  assert.ok((await snapshot()).includes("R12"));
  await page.goto(url + "?preview");
  await click("文字");
  await draw(345, 210);
  await input.waitFor();
  await input.pressSequentially("H");
  await click("下标");
  await page.keyboard.type("2");
  await click("下标");
  await page.keyboard.type("O");
  await click("特殊符号");
  await click("·");
  await click("加粗");
  await page.keyboard.type("test");
  await key("Enter");
  await click("斜体");
  await page.keyboard.type("note");
  await click("应用");
  await flush();
  const rich = await raw();
  const block = await item();
  assert.equal(block.text, "H2O·test\nnote");
  assert.equal(block.info.hcqrText.lines[0][1].format, 32);
  assert.equal(block.info.hcqrText.lines[1][0].format, 3);
  await page.mouse.dblclick(358, 219);
  await input.locator("sub").waitFor();
  await key("Control+a");
  await page.keyboard.type("changed");
  await click("取消");
  assert.equal(await raw(), rich);
  await page.mouse.dblclick(358, 219);
  await input.locator("sub").waitFor();
  await key("Control+a");
  await page.keyboard.type("changed");
  await click("应用");
  assert.equal((await item()).text, "changed");
  await click("撤销");
  assert.equal((await item()).text, block.text);
  await page.evaluate((v) => window.editor.current.setMolecule(v), rich);
  assert.equal(await raw(), rich);
  // Use all seven toolbar actions, including both connectors of the twin
  // arc. Pick regions must contain the actual heads in both renderers.
  await page.goto(url + "?preview");
  const tools = [
    "反应箭头",
    "可逆箭头",
    "共振箭头",
    "逆合成箭头",
    "双电子转移",
    "单电子转移",
    "成键电子转移",
  ];
  for (const [i, name] of tools.entries()) {
    await click("反应箭头与符号");
    await click(name);
    await draw(210 + (i % 4) * 165, i < 4 ? 165 : 245);
  }
  await key("Escape");
  await flush();
  await page.waitForFunction(() => {
    const view = document.querySelector(".hc-viewer > .K-Widget");
    return (
      view &&
      window.Kekule.Widget.getWidgetOnElem(view)
        ?.getChemObj()
        ?.getChildCount() === 7
    );
  });
  const arrows = await raw();
  const geometry = () =>
    page.evaluate(() => {
      const editor = window.editor.current.getEditor();
      const viewer = window.Kekule.Widget.getWidgetOnElem(
        document.querySelector(".hc-viewer > .K-Widget"),
      );
      return [editor, viewer].map((w) => {
        const ctx = w === editor ? w.getObjContext() : w.getDrawContext();
        const bounds = w.getBoundInfoRecorder();
        const glyphs = w.getChemObj().getChildren();
        return glyphs.flatMap((glyph) =>
          glyph.getConnectors().map((connector) => {
            const shapes = bounds.getBound(ctx, connector);
            const origin = shapes[0].coords[0];
            const zoom =
              (w.getCurrZoom() / 1.6) *
              (w === editor
                ? 1
                : ctx.canvas.width / w.getContextDimension().width);
            return shapes.map((shape) =>
              shape.coords.map(({ x, y }) => [
                Math.round(((x - origin.x) * 100) / zoom),
                Math.round(((y - origin.y) * 100) / zoom),
              ]),
            );
          }),
        );
      });
    });
  const [editPaths, viewPaths] = await geometry();
  assert.deepEqual(
    editPaths.map((path) => path.length),
    [3, 4, 7, 6, 3, 2, 2, 2],
  );
  assert.deepEqual(editPaths, viewPaths);
  await click("绘制主题");
  await click("Kekule 原版");
  await click("绘制主题");
  await click("Ketcher");
  assert.equal(await raw(), arrows);
  assert.deepEqual((await geometry())[0], editPaths);
  await click("撤销");
  assert.equal(await count(), 6);
  await click("重做");
  assert.equal(await count(), 7);
  assert.deepEqual(errors, []);
  console.log(
    "Verified draw, shortcuts, aromaticity, KCJ round trip, elements, templates, text, narrow view, context menu, Viewer density, pan, zoom, fullscreen, editing, formula editing, render themes, font selection, inline text formatting and seven arrow tools",
  );
} finally {
  await browser?.close();
  await server.close();
}
