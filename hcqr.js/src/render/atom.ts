import { ELEMENT_COLORS } from "./colors.js";
import { profiles, type RenderTheme } from "./theme.js";

export type ThemeGetter = () => RenderTheme;
// Same isolated-atom leftH setting as ketcher-core's elements table.
const leftH = new Set(["O", "F", "S", "Cl", "Se", "Br", "I"]);

export function styleAtoms(K: any, r: any, theme: ThemeGetter) {
  const direction = r._decideNodeLabelCharDirection.bind(r);
  r._decideNodeLabelCharDirection = (ctx: any, node: any) => {
    if (theme() === "ketcher" && node instanceof K.Atom) {
      const D = K.Render.TextDirection;
      const links = r._getStandardizedLinkedObjRelCoords(ctx, node, null);
      if (!links.length) return leftH.has(node.getSymbol()) ? D.RTL : D.LTR;
      if (links.length === 1) return links[0].x > 1e-6 ? D.RTL : D.LTR;
    }
    // Congested labels can also run vertically in a native document.
    return direction(ctx, node);
  };
  const label = r._needNodeDrawLabel.bind(r);
  r._needNodeDrawLabel = (node: any, options: any) => {
    if (
      theme() === "ketcher" &&
      node instanceof K.Atom &&
      node.getAtomicNumber() === 6
    ) {
      const mode =
        K.Render.RenderOptionUtils.getNodeDisplayMode(
          node.getOverriddenRenderOptions(),
        ) ?? options.nodeDisplayMode;
      if (
        mode !== K.Render.NodeLabelDisplayMode.HIDDEN &&
        (node.getLinkedConnectors().length <= 1 ||
          node.getCharge() ||
          node.getRadical())
      )
        return true;
    }
    return label(node, options);
  };
  const native = r.handleNodeSpecifiedRenderOptions.bind(r);
  r.handleNodeSpecifiedRenderOptions = (node: any, parent: any) => {
    const options = native(node, parent),
      name = theme();
    if (name === "kekule" || !(node instanceof K.Atom)) return options;
    const local = node.getOverriddenRenderOptions() ?? {};
    const color =
      local.color ??
      local.atomColor ??
      (profiles[name].color ? ELEMENT_COLORS[node.getSymbol()] : undefined) ??
      "#000000";
    // Derive options from this draw only. setRenderOption on a live atom
    // would leak palette, label visibility and font settings into saved KCJ.
    const styled = Object.create(options);
    styled.color = color;
    styled.atomColor = color;
    styled.useAtomSpecifiedColor = false;
    styled.atomFontSize =
      local.atomFontSize ?? local.fontSize ?? options.atomFontSize;
    styled.subFontSizeRatio = local.subFontSizeRatio ?? 0.72;
    styled.supFontSizeRatio = local.supFontSizeRatio ?? 0.72;
    return styled;
  };
}
