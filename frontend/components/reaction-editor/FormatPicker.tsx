"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

const names: Record<string, string> = {
  9: "小五",
  10.5: "五号",
  12: "小四",
  14: "四号",
  15: "小三",
  16: "三号",
  18: "小二",
  22: "二号",
  24: "小一",
  26: "一号",
  36: "小初",
  42: "初号",
};

const spacing = {
  min: 0,
  max: 120,
  suffix: "pt",
  unit: "磅",
  options: [0, 3, 6, 9, 12, 18, 24, 36],
};
const formats = {
  字号: {
    min: 5,
    max: 96,
    suffix: "pt",
    unit: "磅",
    options: [
      8, 9, 10, 10.5, 11, 12, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42,
      48, 72,
    ],
  },
  行距: {
    min: 1,
    max: 5,
    suffix: "",
    unit: "倍",
    options: [1, 1.15, 1.25, 1.3, 1.5, 1.6, 1.75, 2, 2.5, 3],
  },
  段前: spacing,
  段后: spacing,
};

export function FormatPicker({
  label,
  value,
  fallback,
  onChange,
}: {
  label: keyof typeof formats;
  value: string | null | undefined;
  fallback: string;
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const { unit, suffix, options, min, max } = formats[label];
  const isSize = label === "字号";
  const display = value === null ? "混合" : value || fallback;
  const number = display.endsWith(suffix)
    ? Number(display.slice(0, display.length - suffix.length))
    : NaN;
  const format = (n: number) =>
    isSize && names[n] ? names[n] + " · " + n : n + " " + unit;

  function apply(n: number | null) {
    setOpen(false);
    onChange(n === null ? null : n + suffix);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={label}
          title={label}
          className="h-8 justify-between gap-1 px-2 text-xs font-normal tabular-nums shadow-none"
        >
          {!isSize && <span className="text-muted-foreground">{label}</span>}
          {Number.isFinite(number) ? format(number) : display}
          <ChevronDown className="size-3 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-60 p-2 font-sans text-sm"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="font-medium">
            {label}（{unit}）
          </span>
          <button
            type="button"
            className="text-xs text-primary hover:underline"
            onClick={() => apply(null)}
          >
            恢复默认
          </button>
        </div>
        <div className="grid max-h-[40vh] grid-cols-2 gap-1 overflow-y-auto">
          {options.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={number === n}
              onClick={() => apply(n)}
              className="flex h-8 items-center justify-between rounded px-2 text-left text-xs tabular-nums hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              {format(n)}
              {number === n && <Check className="size-3.5" />}
            </button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-2 border-t pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const n = Number(new FormData(event.currentTarget).get("value"));
            if (Number.isFinite(n) && n >= min && n <= max) apply(n);
          }}
        >
          <input
            aria-label={"自定义" + label}
            type="number"
            min={min}
            max={max}
            step="0.01"
            required
            name="value"
            placeholder={min + " – " + max}
            defaultValue={Number.isFinite(number) ? number : ""}
            onFocus={(event) => event.currentTarget.select()}
            className="h-8 w-full min-w-0 rounded-md border px-2 text-sm"
          />
          <Button type="submit" size="sm">
            应用
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
