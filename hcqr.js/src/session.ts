import { plainText, type Lines } from "./render/labels.js";
import { isPlaceholder, numberedGroup } from "./rgroups.js";
import { installSelection } from "./render/selection.js";
import { installPaper } from "./render/paper.js";
import { Typography } from "./typography.js";
import { RenderStyle } from "./render/index.js";
import type { RenderTheme } from "./render/theme.js";
import { toSmiles } from "./layout.js";
import { LegacyFields, readStructure } from "./document.js";
import { exportMolecules, highlight, snapshot } from "./chemistry.js";
import { formulaEdit, parseFormula } from "./formula.js";
import type { Point } from "./kcj-normalize.js";

// A single Composer owns the document and its native operation history.
// React only owns the controls. No second chemical graph is kept in sync.
export class Session {
  readonly composer: any;
  readonly style: RenderStyle;
  readonly paper: ReturnType<typeof installPaper>;
  readonly typography: Typography;
  readonly editor: any;
  private fields = new LegacyFields();
  private revision = 0;
  private loading = false;
  private disposed = false;
  private pristine: string | null = null;
  private originalRoot: any;
  private initialSerialization = "";
  private committed: string | null = null;
  private published: string | null = null;
  private dirty = false;
  private generation = 0;
  private smilesJob?: Promise<string | null>;
  cachedSmiles: string | null = null;
  private resetExport() {
    this.generation++;
    this.smilesJob = undefined;
    this.cachedSmiles = null;
  }
  private task: Promise<void> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private observer: ResizeObserver;
  private frame = 0;
  private originalObject: any;
  private change = () => {
    if (this.loading || this.disposed) return;
    this.resetExport();
    this.dirty = true;
    this.notify();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.send().catch(this.fail);
    }, 180);
  };
  constructor(
    readonly K: any,
    readonly host: HTMLElement,
    private publish: (raw: string) => Promise<void>,
    private notify: () => void,
    private fail: (error: unknown) => void,
    theme: RenderTheme,
  ) {
    const element = host.appendChild(document.createElement("div"));
    const c = (this.composer = new K.Editor.Composer(element));
    c.setPredefinedSetting("fullFunc");
    this.editor = c.getEditor();
    const config = new K.Editor.ChemSpaceEditorConfigs();
    config.getInteractionConfigs().setAutoExpandClientSizeAfterLoading(false);
    const markers = config.getUiMarkerConfigs();
    markers.setHotTrackerOpacity(0);
    markers.setSelectionMarkerOpacity(0);
    markers.setSelectionMarkerEmphasisOpacity(0);
    markers.setSelectionMarkerStrokeColor("#167782");
    markers.setSelectionMarkerFillColor("#4fb3bf");
    markers.setSelectingMarkerStrokeColor("#167782");
    markers.setSelectingBrushMarkerStrokeColor("#167782");
    markers.setTrackMarkerStrokeColor("#167782");
    this.editor.setEditorConfigs(config);
    this.paper = installPaper(this.editor);
    installSelection(K, this.editor);
    // The native selection controller postpones starting a drag by 50ms
    // but reads the start point *before* resolving that delay on pointerup.
    // A fast click would use the previous point and record a zero-length
    // move instead of selecting the intended atom or text block.
    const select = this.editor.getIaController("SelectIaController");
    const release = select.react_pointerup.bind(select);
    select.react_pointerup = (ev: any) => {
      if (
        ev.getButton() === K.X.Event.MouseButton.LEFT &&
        select.getState() ===
          K.Editor.BasicManipulationIaController.State.SUSPENDING
      )
        select.execSuspendedImmediateOperation();
      return release(ev);
    };
    this.style = new RenderStyle(K, this.editor, theme);
    this.typography = new Typography(K, this.editor, this.style, this.notify);
    this.editor.setInitialZoom(this.style.scale);
    this.editor.on("userModificationDone", this.change);
    this.editor.on("operChange", this.change);
    this.editor.on("load", this.onLoad);
    this.editor.on("selectionChange", this.notify);
    this.editor.on("zoomChange", this.notify);
    this.observer = new ResizeObserver(() => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => this.resize());
    });
    this.observer.observe(host);
    this.resize();
  }
  // New/open from the native advanced toolbar must also invalidate the
  // previous KCJ, even if operation history has been reset.
  private onLoad = () => {
    if (
      !this.loading &&
      !this.disposed &&
      this.editor.getChemObj() !== this.originalRoot
    ) {
      this.change();
    }
  };
  resize() {
    if (this.disposed || !this.host.clientHeight || !this.host.clientWidth)
      return;
    this.composer.setDimension(this.host.clientWidth, this.host.clientHeight);
    this.composer.resized();
  }
  // Native input widgets live in document.body. Their default hide event
  // is deferred and can arrive after React has finalized the draw bridge.
  // Finish only this editor's active input before reading or disposing it.
  finishInput(commit: boolean) {
    const holder = this.editor.getEmbeddedSetterHolder();
    const types = this.K.Editor.EmbeddedSetter;
    for (const type of [
      types.TextBlock,
      types.Formula,
      types.ChemConditionSymbol,
      types.MolAtom,
    ]) {
      const setter = type && holder.getSetter(type, true);
      const widget = setter?.getSetterWidget?.() ?? setter?.getAtomSetter?.();
      if (!widget?.isShown?.()) continue;
      if (commit && setter.getSetterWidget) setter.applySetter(widget);
      widget.dismiss(null, null, null, { instantly: true });
    }
  }
  dispose() {
    this.disposed = true;
    this.revision++;
    this.resetExport();
    this.observer.disconnect();
    this.paper.dispose();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.finishInput(false);
    // Detach native change listeners while the draw bridge still exists.
    this.composer.setChemObj(null);
    this.composer.finalize();
    this.originalObject?.finalize?.();
    this.host.replaceChildren();
  }
  load(value: string, user = false) {
    const ticket = ++this.revision;
    const next = (async () => {
      const entry = value.trim() ? await readStructure(this.K, value) : null;
      if (this.disposed || ticket !== this.revision) {
        entry?.object.finalize?.();
        return;
      }
      this.loading = true;
      this.resetExport();
      clearTimeout(this.timer);
      try {
        this.finishInput(false);
        const editor = this.editor;
        const doc = entry?.doc;
        const old = this.originalObject;
        const fields = new LegacyFields(entry?.object, doc);
        // Ketcher used a nominal page even when objects were drawn left
        // of the origin. Only those legacy documents and unpaged imports
        // need a native page expansion. Unedited KCJ remains byte-exact.
        editor
          .getEditorConfigs()
          .getInteractionConfigs()
          .setAutoExpandClientSizeAfterLoading(
            !doc?.size2D ||
              !!(doc._ketcherCoordinateSystem && !doc._hcNativeScale),
          );
        if (entry) {
          // Only imported structures without a KCJ page need room above
          // them for "fit" to center vertically when the viewport is tall.
          const space = editor.getEditorConfigs().getChemSpaceConfigs();
          const padding = space.getDefPadding();
          if (!doc)
            space.setDefPadding(Math.max(padding, this.host.clientHeight / 2));
          try {
            this.composer.setChemObj(entry.object);
          } finally {
            space.setDefPadding(padding);
          }
        } else this.composer.newDoc();
        this.originalRoot = editor.getChemObj();
        this.originalObject = entry?.object;
        if (old && old !== this.originalObject) old.finalize?.();
        this.fields = fields;
        this.pristine = doc ? value : null;
        this.dirty = false;
        this.resize();
        this.fit();
        // Kekule sometimes records a zero-distance move after a click.
        // Compare native output with its own baseline before using the
        // original bytes, since old KCJ may have aliases and other defaults.
        this.initialSerialization = this.fields.save(this.K, this.originalRoot);
        this.committed = this.published = user
          ? null
          : (this.pristine ?? this.initialSerialization);
      } finally {
        this.loading = false;
      }
      if (user) this.change();
      else this.notify();
    })();
    // A failed file import leaves the previous document usable.
    this.task = next.catch(() => undefined);
    return next;
  }
  async ready() {
    let current;
    do {
      current = this.task;
      await current;
    } while (current !== this.task);
  }
  fit() {
    const e = this.editor;
    const objects = e.getChemObj()?.getChildren() ?? [];
    if (!objects.length) return;
    const box = objects.reduce((box: any, object: any) => {
      const next = object.getExposedContainerBox?.(this.K.CoordMode.COORD2D);
      return box && next
        ? this.K.BoxUtils.getContainerBox(box, next)
        : (box ?? next);
    }, null);
    if (box) {
      const view = e.getVisibleClientObjBox();
      const scale = Math.min(
        (view.x2 - view.x1) / (box.x2 - box.x1 + 1.6),
        (view.y2 - view.y1) / (box.y2 - box.y1 + 1.6),
      );
      if (scale > 0 && Number.isFinite(scale))
        e.zoomTo(
          Math.min(this.style.scale, Math.max(0.1, e.getCurrZoom() * scale)),
        );
    }
    e.scrollClientToObject(objects);
  }
  kcj(): string {
    const root = this.editor.getChemObj();
    if (
      this.pristine &&
      root === this.originalRoot &&
      this.editor.getOperHistory().getCurrIndex() < 0
    )
      return this.pristine;
    const value = this.fields.save(this.K, root);
    return this.pristine &&
      root === this.originalRoot &&
      value === this.initialSerialization
      ? this.pristine
      : value;
  }
  private async send() {
    const raw = this.kcj();
    if (raw !== this.published) {
      const generation = this.generation;
      await this.publish(raw);
      if (generation === this.generation) this.published = raw;
    }
    return raw;
  }
  async flush(): Promise<string | null> {
    await this.ready();
    if (this.disposed) return null;
    this.finishInput(true);
    if (!this.dirty) return null;
    clearTimeout(this.timer);
    const generation = this.generation;
    const value = await this.send();
    if (generation !== this.generation) return this.flush();
    this.dirty = false;
    if (value === this.committed) return null;
    this.committed = value;
    return value;
  }
  smiles() {
    if (!this.smilesJob) {
      const generation = this.generation;
      const mol = this.export("mol")[0];
      if (!mol) return Promise.resolve(null);
      this.smilesJob = toSmiles(mol)
        .then((value) => {
          if (generation === this.generation) this.cachedSmiles = value;
          return value;
        })
        .catch((error) => {
          if (generation === this.generation) this.smilesJob = undefined;
          throw error;
        });
    }
    return this.smilesJob;
  }
  export(format: "mol" | "blocks") {
    return exportMolecules(this.K, this.editor.getChemObj(), format);
  }
  snapshot() {
    return snapshot(this.K, this.editor, this.fields);
  }
  highlight(ids: number[]) {
    highlight(this.K, this.editor, ids);
  }
  notifyZoom() {
    this.notify();
  }
  run(name: string, index?: number) {
    const action = this.composer.execBoundEditorAction(name);
    if (index !== undefined)
      action?.getAttachedActions?.().getActionAt(index)?.execute();
    this.notify();
  }
  point(clientX: number, clientY: number) {
    const rect = this.editor.getEditClientElem().getBoundingClientRect();
    const coord = { x: clientX - rect.left, y: clientY - rect.top };
    const hit = this.editor.getTopmostBoundInfoAtCoord(
      coord,
      null,
      this.editor.getCurrBoundInflation(),
    )?.obj;
    return { coord: this.editor.screenCoordToObj(coord) as Point, hit };
  }
  placeAtom(
    symbol: string,
    coord: Point,
    hit: any,
    list?: { exclude: boolean; symbols: string[] },
  ) {
    const K = this.K;
    const data = list
      ? {
          nodeClass: K.VariableAtom,
          props: list.exclude
            ? { disallowedIsotopeIds: list.symbols, allowedIsotopeIds: null }
            : { allowedIsotopeIds: list.symbols, disallowedIsotopeIds: null },
        }
      : numberedGroup(symbol)
        ? { nodeClass: K.RGroup, props: { abbr: symbol, name: symbol } }
        : symbol === "*"
          ? {
              nodeClass: K.Pseudoatom,
              props: { atomType: K.PseudoatomType.ANY },
            }
          : { nodeClass: K.Atom, props: { isotopeId: symbol } };
    if (
      hit instanceof K.ChemStructureNode &&
      (!(hit instanceof K.StructureFragment) || isPlaceholder(K, hit))
    ) {
      const op =
        K.Editor.OperationUtils.createNodeModificationOperationFromData(
          hit,
          data,
          this.editor,
        );
      if (op) this.editor.execOperation(op);
    } else {
      const mol = new K.Molecule();
      const atom = new data.nodeClass();
      atom.setPropValues(data.props);
      atom.setCoord2D({ x: 0, y: 0 });
      mol.appendNode(atom);
      this.add(mol, coord);
    }
  }
  formulaAt(hit: any) {
    const K = this.K;
    if (
      !(hit instanceof K.Molecule) ||
      !K.Editor.EmbeddedSetter.Formula.isValidTarget(hit)
    )
      return;
    // Only handle standalone formula labels. An arbitrary folded molecule
    // can contain a hand-drawn graph that cannot be recovered from a label.
    const shorthand =
      hit.getNodeCount() === 1 &&
      hit.getNodeAt(0) instanceof K.SubGroup &&
      hit.getCustomRtLabel();
    if (!shorthand && (hit.getNodeCount() || !hit.hasFormula())) return;
    return {
      target: hit,
      text: hit.getDisplayLabelText() as string,
      coord: hit.getCoord2D() as Point,
    };
  }
  placeFormula(input: string, coord: Point, target?: any) {
    const K = this.K,
      e = this.editor;
    if (target) {
      const label = this.formulaAt(target);
      if (!label || !e.getChemObj().getChildren().includes(target))
        throw Error("结构简式已更改，请重新选择");
      if (input.trim() === label.text) return;
    }
    const { molecule } = parseFormula(K, input);
    if (target) {
      e.execOperation(formulaEdit(K, e, target, molecule));
      return;
    }
    const mol = this.K.IO.loadFormatData(
      JSON.stringify(molecule),
      "Kekule-JSON",
    );
    this.add(mol, coord);
  }
  placeText(
    coord: Point,
    target: any,
    lines: Lines,
    fontFamily: string,
    fontSize: number,
  ) {
    const { editor: e, K } = this;
    if (target && target.getOwner() !== e.getChemObj())
      throw Error("当前文字已被移除");
    const block = target ?? new K.TextBlock();
    const text = plainText(lines);
    if (!text.trim()) return;
    const base = { fontFamily, fontSize };
    const renderOptions = { ...block.getRenderOptions(), ...base };
    const info = { ...block.getInfo(), hcqrText: { lines, base } };
    const attrs = { text, renderOptions, info, needRecalcSize: true };
    if (target) e.execOperation(new K.ChemObjOperation.Modify(block, attrs, e));
    else {
      block.setPropValues(attrs);
      this.add(block, coord);
    }
  }
  private add(mol: any, coord: Point) {
    mol.setCoord2D(coord);
    const e = this.editor;
    e.execOperation(
      new this.K.ChemObjOperation.Add(mol, e.getChemObj(), null, e),
    );
  }
}
