// Selection geometry still belongs to Kekule, including its resize handles
// and hit regions. Paint the Ketcher plates beneath the ink so they cannot
// tint element labels or obscure an aromatic bond.
export function installSelection(K: any, editor: any) {
  const client = editor.getEditClientElem() as HTMLElement;
  const plates = document.createElement("div");
  plates.className = "hq-plates";
  plates.setAttribute("aria-hidden", "true");
  client.prepend(plates);
  const render = editor.repaintUiMarker.bind(editor);
  let last: number[][] = [];
  editor.repaintUiMarker = () => {
    if (editor.isUpdatingUiMarkers()) return;
    render();
    const recorder = editor.getBoundInfoRecorder();
    if (!recorder) return;
    const ctx = editor.getObjContext();
    const rows: number[][] = [];
    const draw = (objects: any[], hover: boolean) => {
      const seen = new Set<any>();
      for (const obj of objects ?? []) {
        for (const info of recorder.getBelongedInfos(ctx, obj) ?? []) {
          if (!info.boundInfo || seen.has(info.obj)) continue;
          seen.add(info.obj);
          const box = K.Render.MetaShapeUtils.getContainerBox(info.boundInfo);
          if (!box) continue;
          let x = (box.x1 + box.x2) / 2,
            y = (box.y1 + box.y2) / 2;
          let w = Math.max(19, box.x2 - box.x1 + 9),
            h = Math.max(19, box.y2 - box.y1 + 6),
            angle = 0;
          const bond = info.obj instanceof K.Bond;
          if (bond) {
            const [a, b] = info.boundInfo.coords ?? [];
            if (
              a &&
              b &&
              info.boundInfo.shapeType === K.Render.MetaShapeType.LINE
            ) {
              angle = Math.atan2(b.y - a.y, b.x - a.x);
              w = Math.hypot(b.x - a.x, b.y - a.y) + 8;
              h = Math.max(12, (info.boundInfo.width || 1) + 8);
            }
          }
          if ([x, y, w, h, angle].every(Number.isFinite))
            rows.push([x, y, w, h, angle, Number(hover)]);
        }
      }
    };
    if (editor.getUiSelectionAreaMarker().getVisible())
      draw(editor.getSelection(), false);
    if (editor.getUiHotTrackMarker().getVisible())
      draw(editor.getHotTrackedObjs(), true);
    if (
      rows.length === last.length &&
      rows.every((row, i) => row.every((n, j) => last[i][j] === n))
    )
      return;
    last = rows;
    plates.replaceChildren(
      ...rows.map((row) => {
        const [x, y, w, h, angle, hover] = row;
        const plate = document.createElement("div");
        plate.className = hover ? "hq-hover" : "hq-selected";
        Object.assign(plate.style, {
          left: x - w / 2 + "px",
          top: y - h / 2 + "px",
          width: w + "px",
          height: h + "px",
          transform: "rotate(" + angle + "rad)",
        });
        return plate;
      }),
    );
  };
}
