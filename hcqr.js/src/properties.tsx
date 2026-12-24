import { useState } from "react";
import { Dialog } from "./panels.js";
import { bonds } from "./catalog.js";
import { bondChoices } from "./controllers.js";
import { icons } from "./ketcher/icons.js";
import type { Session } from "./session.js";

function atomChanges(K: any, atom: any, form: FormData) {
  const raw = String(form.get("symbol")).trim();
  const symbol = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  if (K.ChemicalElementsDataUtil.getElementInfo(symbol)?.symbol !== symbol)
    throw Error("请填写有效的元素符号");
  const mass = Number(form.get("mass"));
  const charge = Number(form.get("charge"));
  const hydrogens = form.get("hydrogens");
  const props: Record<string, unknown> = {};
  if (symbol !== atom.getSymbol() || mass !== (atom.getMassNumber() ?? 0)) {
    // Some builds return the last isotope record for out-of-range input.
    if (
      mass &&
      K.IsotopesDataUtil.getIsotopeInfo(symbol, mass)?.massNumber !== mass
    )
      throw Error("内核没有该元素的这个同位素，请检查质量数");
    props.isotopeId = K.IsotopesDataUtil.getIsotopeId(
      symbol,
      mass || undefined,
    );
  }
  if (charge !== (atom.getCharge() ?? 0)) props.charge = charge;
  // Explicit zero suppresses implicit hydrogens. Only an empty input
  // restores valence-based estimation.
  const value = hydrogens === "" ? null : Number(hydrogens);
  if (value !== (atom.getExplicitHydrogenCount() ?? null))
    props.explicitHydrogenCount = value;
  return props;
}

export function Properties({
  session: s,
  target,
  close,
}: {
  session: Session;
  target: any;
  close: () => void;
}) {
  const { editor, K } = s;
  const atom = target instanceof K.Atom;
  const choices = bondChoices(K);
  const sameBond = (option: (typeof choices)[number]) =>
    option.bondType === target.getBondType() &&
    option.bondOrder === target.getBondOrder();
  const inverted = (value: number) => K.BondStereo.getInvertedDirection(value);
  const start = atom
    ? -1
    : choices.findIndex(
        (option) => sameBond(option) && option.stereo === target.getStereo(),
      );
  const reversed =
    atom || start >= 0
      ? -1
      : choices.findIndex(
          (option) =>
            sameBond(option) && inverted(option.stereo) === target.getStereo(),
        );
  const [selected, select] = useState(Math.max(start, reversed));
  const [reverse, setReverse] = useState(reversed >= 0);
  const [error, setError] = useState("");
  const canReverse = [3, 4, 5].includes(selected);
  return (
    <Dialog
      title={atom ? "原子属性" : "化学键属性"}
      icon={atom ? "atoms" : "bond-single"}
      close={close}
    >
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          try {
            if (target.getOwner() !== editor.getChemObj())
              throw Error("文档已切换，请重新选择对象");
            let props: Record<string, unknown> = {};
            if (atom)
              props = atomChanges(K, target, new FormData(ev.currentTarget));
            else if (
              selected >= 0 &&
              (selected !== Math.max(start, reversed) ||
                (canReverse && reverse !== reversed >= 0))
            ) {
              const option = choices[selected];
              props = {
                ...option,
                stereo:
                  canReverse && reverse
                    ? inverted(option.stereo)
                    : option.stereo,
              };
            }
            if (Object.keys(props).length)
              editor.execOperation(
                new K.ChemObjOperation.Modify(target, props, editor),
              );
            close();
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        }}
      >
        {atom ? (
          <div className="hq-properties">
            <label>
              元素符号
              <input
                name="symbol"
                data-focus
                required
                maxLength={3}
                autoComplete="off"
                defaultValue={target.getSymbol()}
                onFocus={(ev) => ev.target.select()}
              />
            </label>
            <label>
              同位素质量数
              <input
                name="mass"
                type="number"
                min="1"
                step="1"
                placeholder="自然丰度"
                defaultValue={target.getMassNumber() ?? ""}
              />
            </label>
            <label>
              电荷
              <input
                name="charge"
                type="number"
                required
                step="any"
                defaultValue={target.getCharge() ?? 0}
              />
            </label>
            <label>
              显式氢数
              <input
                name="hydrogens"
                type="number"
                min="0"
                step="1"
                placeholder="自动"
                defaultValue={target.getExplicitHydrogenCount() ?? ""}
              />
            </label>
          </div>
        ) : (
          <>
            <div className="hq-bond-options">
              {bonds.map((b, i) => (
                <button
                  type="button"
                  key={b.label}
                  aria-pressed={selected === i}
                  data-focus={i === Math.max(0, selected) || undefined}
                  onClick={() => select(i)}
                >
                  {icons[b.icon]}
                  {b.label}
                </button>
              ))}
            </div>
            {selected < 0 && <p>当前为特殊键。选择一种键后才会更改。</p>}
            {canReverse && (
              <label className="hq-direction">
                楔形方向
                <select
                  value={reverse ? "reverse" : "forward"}
                  onChange={(ev) => setReverse(ev.target.value === "reverse")}
                >
                  <option value="forward">沿绘制方向</option>
                  <option value="reverse">反向</option>
                </select>
              </label>
            )}
          </>
        )}
        {error && (
          <p className="hq-inline-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={close}>
            取消
          </button>
          <button type="submit" className="hq-primary">
            应用
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
