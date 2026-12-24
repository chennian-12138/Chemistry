// A KCJ document has its own reference length and native display page.
// Keep the internal page scale constant across themes. At 100% both widgets
// use the same ratio between a Kekule reference bond and a CSS pixel.
export type RenderTheme = "ketcher" | "kekule" | "publication";
export const themes: Record<RenderTheme, string> = {
  ketcher: "Ketcher",
  kekule: "Kekule 原版",
  publication: "论文黑白",
};
export const profiles = {
  ketcher: {
    bond: 40,
    line: 1.45,
    atom: 13,
    formula: 18,
    charge: 12,
    gap: 1 / 7,
    glyph: 1.5,
    color: true,
  },
  publication: {
    bond: 40,
    line: 1.35,
    atom: 14,
    formula: 17,
    charge: 11,
    gap: 0.135,
    glyph: 1.5,
    color: false,
  },
} as const;
export const scaleOf = (theme: RenderTheme) =>
  theme === "kekule" ? 1 : profiles[theme].bond / 25;

export function configure(K: any, widget: any, theme: RenderTheme) {
  const config = new K.Render.Render2DConfigs();
  if (theme !== "kekule") {
    const p = profiles[theme],
      unit = scaleOf(theme);
    const lengths = config.getLengthConfigs();
    lengths.setDefBondLength(25);
    lengths.setAtomFontSize(p.atom / unit);
    lengths.setLabelFontSize(p.formula / unit);
    lengths.setChargeMarkFontSize(p.charge / unit);
    lengths.setBondLineWidth(p.line);
    lengths.setGlyphStrokeWidth(p.glyph);
    lengths.setMultipleBondSpacingRatio(p.gap);
    lengths.setMultipleBondMaxAbsSpacing(null);
    const display = config.getMoleculeDisplayConfigs();
    display.setPropValues({
      bondLineCap: "round",
      bondLineJoin: "round",
      glyphLineCap: "round",
      glyphLineJoin: "round",
      defHydrogenDisplayLevel: K.Render.HydrogenDisplayLevel.LABELED,
    });
    const fonts = config.getTextFontConfigs();
    fonts.setPropValues({
      atomFontFamily: "Arial, Helvetica, sans-serif",
      labelFontFamily: "Arial, Helvetica, sans-serif",
    });
    config.getColorConfigs().setPropValues({
      useAtomSpecifiedColor: false,
      atomColor: "#000000",
      labelColor: "#000000",
      bondColor: "#000000",
      glyphStrokeColor: "#000000",
      glyphFillColor: "#000000",
    });
  }
  widget.setRenderConfigs(config);
}
