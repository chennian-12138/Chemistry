"use client";

import { useEffect, useRef, useState } from "react";
import { Composer, type ComposerRef } from "hcqr.js";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { patternIssue } from "@/lib/smarts-generator";
import { getRDKit } from "@/lib/rdkit-wasm";
import {
  checkMappedAtoms,
  buildCoreSmarts,
  extractCore,
  fillMaps,
  queryAtoms,
  type Core,
  type MapHint,
} from "@/lib/smarts-core";
import CoreOptions from "./CoreOptions";

interface GeneratorProps {
  role: "反应物" | "反应试剂" | "产物";
  original: string;
  usedMaps: string[];
  oppositePatterns: string[];
  onClose: () => void;
  onApply: (value: string) => void;
}

export default function SmartsGeneratorDialog({
  role,
  original,
  usedMaps,
  oppositePatterns,
  onClose,
  onApply,
}: GeneratorProps) {
  const [text, setText] = useState(original);
  const [tab, setTab] = useState("draw");
  const [core, setCore] = useState<Core | null>(null);
  const [opposite, setOpposite] = useState<MapHint[]>([]);
  const canvas = useRef<ComposerRef>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const candidate = tab === "core" && core ? buildCoreSmarts(core) : text.trim();
  const missing = tab === "core" && core?.sites.some((s) => !s.map);
  const issue = missing ? "请为每个核心原子设置映射号。" : patternIssue(candidate, usedMaps);
  const [checked, setChecked] = useState<{ value: string; opposite: string[]; error?: string }>();
  const validation =
    checked?.value === candidate && checked.opposite === oppositePatterns ? checked : null;
  const error = issue || validation?.error;

  useEffect(() => {
    if (tab === "draw" || issue) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const rdkit = await getRDKit();
        if (cancelled) return;
        checkMappedAtoms(rdkit, candidate, oppositePatterns);
        setChecked({ value: candidate, opposite: oppositePatterns });
      } catch (e) {
        if (!cancelled)
          setChecked({
            value: candidate,
            opposite: oppositePatterns,
            error: e instanceof Error ? e.message : "无法解析 SMARTS。",
          });
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tab, issue, candidate, oppositePatterns]);

  async function generate(action: "selected" | "all" | "fill") {
    setExporting(true);
    setExportError("");
    try {
      const rdkit = await getRDKit();
      const opposite = oppositePatterns
        .flatMap((pattern) => queryAtoms(rdkit, pattern))
        .filter((a) => a.map);
      const context = { used: usedMaps, previous: queryAtoms(rdkit, original), opposite };
      if (action === "fill") {
        setText(fillMaps(rdkit, text.trim(), context));
        return;
      }
      const editor = canvas.current;
      if (!editor) throw new Error("画布正在加载，请稍后重试。");
      const next = await extractCore(editor, rdkit, context, action === "all");
      setOpposite(opposite);
      setCore(next);
      setTab("core");
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "无法生成 SMARTS，请检查结构。");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      modal={false}
    >
      <div className="fixed inset-0 z-50 bg-black/50" aria-hidden="true" />
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto overscroll-contain sm:max-w-5xl"
        onInteractOutside={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>生成 SMARTS · {role}</DialogTitle>
          <DialogDescription>
            先绘制或粘贴示例分子，再框选参与反应的原子。每个核心原子自动编号，需要单独映射的氢请显式画出。
          </DialogDescription>
        </DialogHeader>
        <Tabs
          value={tab}
          onValueChange={(next) => {
            setExportError("");
            setTab(next);
          }}
        >
          <TabsList className="grid h-auto! w-full grid-cols-3 sm:flex sm:w-fit [&_button]:h-8 max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs">
            <TabsTrigger value="draw" disabled={exporting}>
              框选核心
            </TabsTrigger>
            <TabsTrigger value="core" disabled={!core || exporting}>
              {role === "产物" ? "核对映射" : "外围与映射"}
            </TabsTrigger>
            <TabsTrigger value="text" disabled={exporting}>
              编辑 SMARTS
            </TabsTrigger>
          </TabsList>
          <TabsContent value="draw" forceMount className="space-y-3 data-[state=inactive]:hidden">
            <div className="h-[clamp(18rem,52dvh,31rem)] w-full overflow-hidden rounded-lg border">
              <Composer ref={canvas} className="h-full w-full" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {core
                  ? "修改画布后请重新提取。重新提取将重置外围条件。"
                  : "用左侧选择工具框选原子，或点选一根键。未选部分默认不限。"}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => generate("all")}
                  disabled={exporting}
                >
                  整个结构作为核心
                </Button>
                <Button type="button" onClick={() => generate("selected")} disabled={exporting}>
                  {exporting ? "正在提取…" : "用选区作为核心"}
                </Button>
              </div>
            </div>
          </TabsContent>
          {core && (
            <TabsContent value="core" className="pt-1">
              <CoreOptions
                core={core}
                onChange={setCore}
                product={role === "产物"}
                opposite={opposite}
              />
            </TabsContent>
          )}
          <TabsContent value="text" className="space-y-2">
            <Textarea
              aria-label="编辑 SMARTS"
              placeholder="输入或粘贴 SMARTS"
              spellCheck={false}
              className="font-mono"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setExportError("");
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => generate("fill")}
              disabled={!text.trim() || exporting}
            >
              补齐映射号
            </Button>
          </TabsContent>
          {exportError && (
            <p className="text-sm text-destructive" role="alert">
              {exportError}
            </p>
          )}
        </Tabs>
        <div hidden={tab === "draw"} className="min-w-0 space-y-3">
          {original && (
            <div className="break-all text-sm text-muted-foreground">
              原式　<code>{original}</code>
            </div>
          )}
          {tab === "core" && (
            <div className="flex items-center justify-between gap-2 rounded-md bg-muted px-3 py-2">
              <code className="break-all text-sm">{candidate}</code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setText(candidate);
                  setTab("text");
                }}
              >
                微调
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {error && (
              <p role="alert" className="mr-auto text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              type="button"
              disabled={exporting || !validation || !!error || candidate === original}
              onClick={() => onApply(candidate)}
            >
              {original ? "替换原式" : "填入 SMARTS"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
