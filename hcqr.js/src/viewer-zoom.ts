// Ketcher micro mode, packages/ketcher-react/src/script/ui/action/zoom.ts.
// Fit may return a value below the first step for a wide reaction.
const levels = [
  0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 2,
  2.5, 3, 3.5, 4,
];
const descending = [...levels].reverse();

export function nextZoom(current: number, direction: 1 | -1) {
  // A fitted zoom of 0.9998 already reads as 100% in the selector.
  const rounded = Math.round(current * 100) / 100;
  return direction > 0
    ? levels.find((level) => level > rounded)
    : descending.find((level) => level < rounded);
}

export function parseZoom(value: string) {
  const input = value.trim();
  if (!/^\d+(?:\.\d+)?\s*[%％]?$/.test(input)) return;
  const number = Number(input.replace(/[%％]$/, ""));
  if (!Number.isFinite(number) || number <= 0) return;
  return Math.min(descending[0], Math.max(levels[0], Math.round(number) / 100));
}
