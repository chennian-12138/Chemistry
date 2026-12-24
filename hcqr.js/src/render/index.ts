import { styleText } from "./labels.js";
import { styleAtoms } from "./atom.js";
import { styleBonds } from "./bond.js";
import { styleArrows } from "./arrows.js";
import { scaleViewerBonds } from "./resolution.js";
import { configure, profiles, scaleOf, type RenderTheme } from "./theme.js";

// prepareDrawing bubbles up from each concrete renderer. Decorating these
// instances once also covers newly inserted fragments without changing the
// shared Kekule class registry, renderer prototypes or chemical objects.
export class RenderStyle {
  private seen = new WeakSet<object>();
  // At small zoom the whole paper may fit. Native scrolling then clamps
  // the viewport to (0,0). Retain the intended centre until the user pans,
  // zooms, resizes the viewport or loads a different document.
  private viewport?: { box: number[]; center: { x: number; y: number } };
  constructor(
    private K: any,
    private widget: any,
    public theme: RenderTheme,
  ) {
    // Kekule replaces its painter when a tab/dialog becomes visible, even
    // for the same document. Subscribe before its first draw, when the
    // root renderer may not exist yet. Each widget owns its painters.
    const create = widget.createNewPainter.bind(widget);
    widget.createNewPainter = (object: any) => {
      const painter = create(object);
      this.viewport = undefined;
      painter?.on("prepareDrawing", this.prepare);
      return painter;
    };
    if (theme !== "kekule") configure(K, widget, theme);
  }
  get scale() {
    return scaleOf(this.theme);
  }
  private prepare = ({ target: r }: any) => {
    if (!r || this.seen.has(r)) return;
    this.seen.add(r);
    const name = () => this.theme;
    if (r instanceof this.K.Render.ChemCtab2DRenderer) {
      styleAtoms(this.K, r, name);
      styleBonds(this.K, r, name);
      if (this.widget instanceof this.K.ChemWidget.Viewer) scaleViewerBonds(r);
    } else if (r instanceof this.K.Render.TextBlock2DRenderer) {
      styleText(this.K, r);
    } else if (r instanceof this.K.Render.PathGlyphCtab2DRenderer) {
      styleArrows(this.K, r, name);
      const native = r.extractGlyphDrawOptions.bind(r);
      r.extractGlyphDrawOptions = (opts: any) => {
        const out = native(opts),
          theme = this.theme;
        if (theme === "kekule") return out;
        const obj = r.getChemObj().getParent?.();
        const local = obj?.getOverriddenRenderOptions?.();
        const width =
          local?.strokeWidth ??
          local?.glyphStrokeWidth ??
          opts.strokeWidth ??
          opts.glyphStrokeWidth ??
          profiles[theme].glyph;
        out.strokeWidth =
          (width * (opts.unitLength || 1) * (opts.zoom || 1)) / this.scale;
        return out;
      };
    }
  };
  private viewBox() {
    const box = this.widget.getVisibleClientObjBox?.();
    return box && [box.x1, box.y1, box.x2, box.y2];
  }
  switch(theme: RenderTheme) {
    if (theme === this.theme) return;
    const ratio = this.widget.getCurrZoom() / this.scale;
    const view = this.viewBox();
    const previous = this.scale;
    this.theme = theme;
    configure(this.K, this.widget, theme);
    this.widget.setInitialZoom(this.scale);
    if (previous !== this.scale) {
      this.widget.zoomTo(this.scale * ratio);
      if (view) {
        const last = this.viewport;
        const center =
          last && last.box.every((v, i) => Math.abs(v - view[i]) < 1e-6)
            ? last.center
            : { x: (view[0] + view[2]) / 2, y: (view[1] + view[3]) / 2 };
        this.widget.scrollClientToCoord(center, this.K.Editor.CoordSys.CHEM, {
          scrollToCenter: true,
        });
        this.viewport = { box: this.viewBox(), center };
      }
    }
    this.widget.repaint();
  }
}
