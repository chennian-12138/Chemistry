"use client";

import { useEffect, useState } from "react";
import {
  flexRender, functionalUpdate, getCoreRowModel, getFacetedRowModel,
  getFacetedUniqueValues, getFilteredRowModel, getPaginationRowModel,
  getSortedRowModel, useReactTable, type RowSelectionState,
} from "@tanstack/react-table";
import {
  Check, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ClipboardList,
  Loader2, RefreshCw, Search, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHeader, TableHead, TableRow } from "@/components/ui/table";
import { approveReaction, deleteReaction, rejectReaction } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useReviewStore } from "@/store/review-store";
import { columns, columnStyle, type ReviewItem } from "./reviewColumns";
import { DateRangeFilter, FieldFilter, StatusFilter } from "./reviewFilters";

const PAGE_SIZE = 12;
const EMPTY: ReviewItem[] = [];
const actions = {
  approve: { label: "通过", icon: Check, color: "text-emerald-600" },
  reject: { label: "拒绝", icon: X, color: "text-red-500" },
  delete: { label: "删除", icon: Trash2, color: "text-destructive" },
};
type Action = keyof typeof actions;
type Confirmation = { action: Action; items: ReviewItem[] };

export default function ReviewPage() {
  const { columnFilters, setColumnFilters, pageIndex, setPageIndex, sorting, setSorting } = useReviewStore();
  const [data, setData] = useState<ReviewItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selection, setSelection] = useState<RowSelectionState>({});
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const loading = !data && !loadError;

  function refresh() {
    setSelection({});
    setLoadError(false);
    setData(null);
    setAttempt((n) => n + 1);
  }

  useEffect(() => {
    const request = new AbortController();
    const base = process.env.NEXT_PUBLIC_BETTER_AUTH_URL || "http://localhost:8000";
    fetch(`${base}/api/review/list`, {
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const result = await res.json();
        if (!Array.isArray(result)) throw new Error();
        if (!request.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setLoadError(true);
      });
    return () => request.abort();
  }, [attempt]);

  const pagination = { pageIndex, pageSize: PAGE_SIZE };
  const table = useReactTable({
    data: data ?? EMPTY,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableSortingRemoval: false,
    autoResetPageIndex: false,
    enableRowSelection: (row) => row.original.status === "PENDING",
    state: { rowSelection: selection, columnFilters, sorting, pagination },
    onRowSelectionChange: setSelection,
    onSortingChange: (update) => setSorting(functionalUpdate(update, sorting)),
    onColumnFiltersChange: (update) => {
      setSelection({});
      setColumnFilters(functionalUpdate(update, columnFilters));
    },
    onPaginationChange: (update) => setPageIndex(functionalUpdate(update, pagination).pageIndex),
    meta: {
      busy,
      requestDelete: (item) => setConfirmation({ action: "delete", items: [item] }),
    },
  });

  const pageCount = table.getPageCount();
  const lastPage = Math.max(0, pageCount - 1);
  useEffect(() => {
    if (data && pageIndex > lastPage) setPageIndex(lastPage);
  }, [data, lastPage, pageIndex, setPageIndex]);

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const selected = table.getFilteredSelectedRowModel().rows.map((row) => row.original);
  const name = table.getColumn("name")!;
  const filtered = columnFilters.length > 0;

  async function handleBatch({ action, items }: Confirmation) {
    const reason = rejectReason.trim();
    if (busy || !items.length || (action === "reject" && !reason)) return;
    setBusy(true);
    setConfirmation(null);
    setRejectReason("");
    const completed = new Set<string>();
    // Keep large cross-page selections from flooding the API.
    for (let i = 0; i < items.length; i += 4) {
      await Promise.allSettled(items.slice(i, i + 4).map(async ({ id, updatedAt }) => {
        const result = action === "delete" ? await deleteReaction(id, updatedAt)
          : action === "approve" ? await approveReaction(id, updatedAt)
            : await rejectReaction(id, reason, updatedAt);
        if (result.success) completed.add(id);
      }));
    }
    setData((current) => {
      if (!current) return current;
      if (action === "delete") return current.filter(({ id }) => !completed.has(id));
      const status = action === "approve" ? "APPROVED" : "REJECTED";
      return current.map((item) => completed.has(item.id) ? { ...item, status } : item);
    });
    setSelection((current) => Object.fromEntries(
      Object.entries(current).filter(([id]) => !completed.has(id)),
    ));
    setBusy(false);
    const failed = items.length - completed.size;
    if (failed) toast.error(`已完成 ${completed.size} 条，${failed} 条处理失败。请刷新核对或重试。`);
    else toast.success(`已${actions[action].label} ${completed.size} 条记录`);
  }

  return (
    <section className="mx-auto flex w-full max-w-[1500px] flex-col gap-4 px-3 py-5 sm:px-6 lg:p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">反应审核列表</h1>
        <Button variant="outline" size="sm" onClick={refresh} disabled={loading || busy}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />刷新
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex flex-col gap-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusFilter table={table} />
            {(!!selected.length || busy) && (
              <div className="flex items-center gap-1">
                {busy ? <Loader2 className="size-4 animate-spin" /> : (
                  <Button size="sm" variant="ghost" onClick={() => setSelection({})} title="清除选择">
                    已选 {selected.length} 条 <X className="size-3" />
                  </Button>
                )}
                {(Object.keys(actions) as Action[]).map((action) => {
                  const { icon: Icon, color, label } = actions[action];
                  return (
                    <Button key={action} size="sm" variant="outline" disabled={busy}
                      onClick={() => setConfirmation({ action, items: selected })}>
                      <Icon className={color} />{label}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
              <Input
                type="search" placeholder="搜索反应名称" aria-label="搜索反应名称"
                className="h-8 pl-8" value={(name.getFilterValue() as string) ?? ""}
                onChange={(event) => name.setFilterValue(event.target.value)}
              />
            </div>
            <FieldFilter field="uploadedBy" table={table} />
            <FieldFilter field="mechanismType" table={table} />
            <DateRangeFilter table={table} />
            {filtered && (
              <Button size="sm" variant="ghost" onClick={() => table.resetColumnFilters()}>
                <X className="size-3.5" />清空筛选
              </Button>
            )}
          </div>
        </div>
        <Table className="table-fixed border-t" aria-label="反应审核列表" aria-busy={loading}>
          <TableHeader className="bg-muted/60">
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id} className={cn("text-xs text-muted-foreground", columnStyle[header.id])}
                    aria-sort={header.column.getIsSorted() === "desc" ? "descending" : header.column.getIsSorted() ? "ascending" : undefined}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.length ? rows.map((row) => (
              <TableRow key={row.id} data-state={row.getIsSelected() && "selected"}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className={cn("py-3", columnStyle[cell.column.id])}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            )) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-52">
                  <div role="status" className="flex flex-col items-center gap-3 text-muted-foreground">
                    {loading ? <Loader2 className="size-6 animate-spin" /> : <ClipboardList className="size-8 opacity-50" />}
                    {loading ? "正在加载审核列表…" : loadError ? "暂时无法加载审核列表。"
                      : filtered ? "没有符合筛选条件的反应" : "暂无反应记录"}
                    {loadError && <Button variant="outline" size="sm" onClick={refresh}>重试</Button>}
                  </div>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {!!total && (
          <footer className="flex items-center justify-between gap-2 border-t px-3 py-3 text-xs tabular-nums sm:px-5 sm:text-sm">
            <span className="text-muted-foreground">
              {pageIndex * PAGE_SIZE + 1}–{pageIndex * PAGE_SIZE + rows.length} / 共 {total} 条
            </span>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" className="hidden sm:inline-flex" aria-label="首页"
                onClick={() => table.firstPage()} disabled={!table.getCanPreviousPage()}><ChevronsLeft /></Button>
              <Button variant="outline" size="icon-sm" aria-label="上一页"
                onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}><ChevronLeft /></Button>
              <span className="px-1">{pageIndex + 1} / {pageCount}</span>
              <Button variant="outline" size="icon-sm" aria-label="下一页"
                onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}><ChevronRight /></Button>
              <Button variant="outline" size="icon-sm" className="hidden sm:inline-flex" aria-label="末页"
                onClick={() => table.lastPage()} disabled={!table.getCanNextPage()}><ChevronsRight /></Button>
            </div>
          </footer>
        )}
      </div>

      <AlertDialog open={!!confirmation} onOpenChange={(open) => {
        if (!open) { setConfirmation(null); setRejectReason(""); }
      }}>
        {confirmation && (
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogTitle>确认{actions[confirmation.action].label}？</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                {confirmation.items.length === 1 ? `《${confirmation.items[0].name}》` : `共 ${confirmation.items.length} 个词条`}
                {confirmation.action === "delete" ? "将被永久删除，无法撤销。" :
                  confirmation.action === "reject" ? "将退回给上传者，请填写原因。" : "将通过审核并公开展示。"}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {confirmation.action === "reject" && (
              <Input placeholder="拒绝原因" value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} />
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant={confirmation.action === "approve" ? "default" : "destructive"}
                disabled={busy || (confirmation.action === "reject" && !rejectReason.trim())}
                onClick={() => void handleBatch(confirmation)}>
                确认{actions[confirmation.action].label}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}
