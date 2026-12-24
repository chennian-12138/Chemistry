"use client";

import type { Table } from "@tanstack/react-table";
import type { DateRange } from "react-day-picker";
import { format } from "date-fns";
import { zhCN } from "date-fns/locale";
import { Atom, CalendarDays, Check, ChevronDown, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { REVIEW_STATUS_CONFIG } from "./reviewConfig";
import type { ReviewItem } from "./reviewColumns";

type Props = { table: Table<ReviewItem> };

function toggle(selected: string[], value: string) {
  const next = selected.includes(value)
    ? selected.filter((item) => item !== value)
    : [...selected, value];
  return next.length ? next : undefined;
}

export function StatusFilter({ table }: Props) {
  const column = table.getColumn("status")!;
  const selected = (column.getFilterValue() as string[]) ?? [];
  const counts = column.getFacetedUniqueValues();
  const total = column.getFacetedRowModel().rows.length;

  return (
    <div role="group" aria-label="审核状态（可多选）" className="flex flex-wrap items-center gap-1">
      {["", ...Object.keys(REVIEW_STATUS_CONFIG)].map((key) => {
        const active = key ? selected.includes(key) : !selected.length;
        const config = REVIEW_STATUS_CONFIG[key];
        return (
          <button
            key={key} aria-pressed={active}
            onClick={() => column.setFilterValue(key ? toggle(selected, key) : undefined)}
            className={cn(
              "flex items-center gap-1 rounded-md px-1.5 py-1.5 text-xs transition-colors sm:gap-2 sm:px-3 sm:text-sm",
              active ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {config?.label ?? "全部"}
            <span className={cn("rounded px-1 text-xs tabular-nums", active ? "bg-primary-foreground/15" : "bg-muted")}>
              {key ? counts.get(key) ?? 0 : total}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function FieldFilter({ table, field }: Props & { field: "uploadedBy" | "mechanismType" }) {
  const column = table.getColumn(field)!;
  const selected = (column.getFilterValue() as string[]) ?? [];
  const label = field === "uploadedBy" ? "上传者" : "机理类型";
  const Icon = field === "uploadedBy" ? UsersRound : Atom;
  const values = Array.from(new Set([
    ...selected, ...table.options.data.map((row) => row[field]).filter(Boolean),
  ])).sort((a, b) => a.localeCompare(b, "zh-CN"));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="font-normal" aria-label={label}>
          <Icon className="text-muted-foreground" />
          <span className="max-w-30 truncate">{selected.length === 1 ? selected[0] : label}</span>
          {selected.length > 1 && <span className="text-xs">{selected.length}</span>}
          <ChevronDown className="size-3 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        <Command>
          <CommandInput placeholder={`搜索${label}`} />
          <CommandList>
            <CommandEmpty>没有匹配项</CommandEmpty>
            <CommandGroup>
              {values.map((value) => (
                <CommandItem key={value} value={value} onSelect={() => column.setFilterValue(toggle(selected, value))}>
                  <Check className={cn(!selected.includes(value) && "invisible")} />
                  <span className="truncate" title={value}>{value}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
        {selected.length > 0 && (
          <Button variant="ghost" size="sm" className="w-full" onClick={() => column.setFilterValue(undefined)}>
            清除选择
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function DateRangeFilter({ table }: Props) {
  const column = table.getColumn("createdAt")!;
  const range = column.getFilterValue() as DateRange | undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="font-normal">
          <CalendarDays className="text-muted-foreground" />
          {range?.from
            ? `${format(range.from, "yyyy/MM/dd")} – ${range.to ? format(range.to, "yyyy/MM/dd") : "至今"}`
            : "创建日期"}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          locale={zhCN}
          defaultMonth={range?.from}
          selected={range}
          onSelect={(dates) => column.setFilterValue(dates?.from ? dates : undefined)}
          captionLayout="dropdown"
        />
        {range?.from && (
          <Button variant="ghost" size="sm" className="w-full" onClick={() => column.setFilterValue(undefined)}>
            清除日期
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
