"use client";

import Link from "next/link";
import type { ColumnDef, FilterFn, RowData } from "@tanstack/react-table";
import type { DateRange } from "react-day-picker";
import { endOfDay, format, startOfDay } from "date-fns";
import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BadgeStatus } from "./reviewConfig";

export type ReviewItem = {
  id: string;
  name: string;
  uploadedBy: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  mechanismType: string;
  form: string;
};

declare module "@tanstack/react-table" {
  interface TableMeta<TData extends RowData> {
    requestDelete?: (item: TData) => void;
    busy?: boolean;
  }
}

// Compact layouts fold the metadata into the reaction name cell.
export const columnStyle: Record<string, string> = {
  select: "w-10 text-center [&:has([role=checkbox])]:pr-2 sm:w-12",
  uploadedBy: "hidden w-[16%] lg:table-cell",
  mechanismType: "hidden w-[18%] xl:table-cell",
  createdAt: "hidden w-40 md:table-cell",
  status: "w-24 sm:w-28",
  action: "w-20 pr-3 text-right sm:w-28 sm:pr-5",
};

const oneOf: FilterFn<ReviewItem> = (row, id, values: string[]) =>
  !values.length || values.includes(row.getValue(id));

export const columns: ColumnDef<ReviewItem>[] = [
  {
    id: "select",
    header: ({ table }) => {
      const selectable = table.getRowModel().rows.some((row) => row.getCanSelect());
      return (
        <Checkbox
          checked={selectable && (table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate"))}
          disabled={!selectable || table.options.meta?.busy}
          onCheckedChange={(checked) => table.toggleAllPageRowsSelected(checked === true)}
          aria-label="选择本页待审核词条"
        />
      );
    },
    cell: ({ row, table }) => row.getCanSelect() && (
      <Checkbox
        checked={row.getIsSelected()}
        disabled={table.options.meta?.busy}
        onCheckedChange={(checked) => row.toggleSelected(checked === true)}
        aria-label={`选择${row.original.name}`}
      />
    ),
  },
  {
    accessorKey: "name",
    header: "反应名称",
    filterFn: "includesString",
    cell: ({ row }) => {
      const item = row.original;
      return (
        <div className="min-w-0 space-y-1">
          <Link
            href={`/dashboard/review/${item.id}`}
            prefetch={false}
            className="block truncate font-medium underline-offset-4 hover:underline"
            title={item.name}
          >
            {item.name}
          </Link>
          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {item.form && <span className="truncate">{item.form}</span>}
            <span className="truncate xl:hidden">{item.mechanismType}</span>
            <span className="truncate lg:hidden">{item.uploadedBy}</span>
            <span className="md:hidden">{format(item.createdAt, "yyyy-MM-dd")}</span>
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "mechanismType",
    header: "机理类型",
    filterFn: oneOf,
    cell: ({ row }) => <div className="truncate" title={row.original.mechanismType}>{row.original.mechanismType || "—"}</div>,
  },
  {
    accessorKey: "uploadedBy",
    header: "上传者",
    filterFn: oneOf,
    cell: ({ row }) => <div className="truncate" title={row.original.uploadedBy}>{row.original.uploadedBy}</div>,
  },
  {
    accessorKey: "createdAt",
    header: ({ column }) => {
      const Arrow = column.getIsSorted() === "desc" ? ArrowDown : ArrowUp;
      return (
        <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={column.getToggleSortingHandler()}>
          创建时间 <Arrow className="size-3.5" />
        </button>
      );
    },
    cell: ({ row }) => (
      <time className="text-muted-foreground tabular-nums" dateTime={row.original.createdAt}>
        {format(row.original.createdAt, "yyyy-MM-dd HH:mm")}
      </time>
    ),
    filterFn: (row, id, { from, to }: DateRange) => {
      const time = new Date(row.getValue<string>(id));
      return (!from || time >= startOfDay(from)) && (!to || time <= endOfDay(to));
    },
  },
  {
    accessorKey: "status",
    header: "审核状态",
    filterFn: oneOf,
    cell: ({ row }) => <BadgeStatus status={row.original.status} />,
  },
  {
    id: "action",
    header: "操作",
    cell: ({ row, table }) => {
      const item = row.original;
      const pending = item.status === "PENDING";
      const action = pending ? "审核" : "查看";
      return (
        <div className="flex items-center justify-end gap-0.5">
          {pending && (
            <Button variant="ghost" size="icon-sm" disabled={table.options.meta?.busy}
              className="text-muted-foreground hover:text-destructive"
              aria-label={`删除${item.name}`} title="删除"
              onClick={() => table.options.meta?.requestDelete?.(item)}>
              <Trash2 />
            </Button>
          )}
          <Button asChild variant="ghost" size="sm" className="gap-0.5 px-1!">
            <Link href={`/dashboard/review/${item.id}`} prefetch={false} aria-label={`${action}${item.name}`}>
              <span className="hidden sm:inline">{action}</span><ChevronRight />
            </Link>
          </Button>
        </div>
      );
    },
  },
];
