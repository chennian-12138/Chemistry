"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Composer, type ComposerRef } from "hcqr.js";
import { sameMolBlock } from "@/lib/rdkit";
import { matchSmartsLocal } from "@/lib/rdkit-wasm";
import { CheckCircle2, CircleAlert, Loader2 } from "lucide-react";

interface SmartValidatorDialogProps {
  Open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  smarts: string;
  onValidate?: (success: boolean) => void;
}

export default function SmartValidatorDialog({ Open, onOpenChange, smarts, onValidate }: SmartValidatorDialogProps) {
  const [isValidating, setIsValidating] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);
  const composerRef = useRef<ComposerRef>(null);
  const requestRef = useRef<AbortController | null>(null);
  const checkedMolecule = useRef<string | null>(null);

  useEffect(() => {
    setResult(null);
    setIsValidating(false);
    checkedMolecule.current = null;
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [Open, smarts]);

  const handleCanvasChange = async () => {
    const previous = checkedMolecule.current;
    if (!previous) return;
    const current = await composerRef.current?.getMolfile();
    if (checkedMolecule.current === previous && !sameMolBlock(previous, current)) {
      checkedMolecule.current = null;
      setResult(null);
    }
  };

  const handleValidate = async () => {
    if (requestRef.current) return;
    if (!smarts.trim()) {
      setResult({ success: false, message: "请先输入 SMARTS 模式。" });
      return;
    }

    const request = new AbortController();
    requestRef.current = request;
    setIsValidating(true);
    setResult(null);
    checkedMolecule.current = null;

    try {
      const canvas = composerRef.current;
      const molBlock = await canvas?.getMolfile();
      if (request.signal.aborted) return;
      if (!molBlock) {
        setResult({ success: false, message: "请先在画布上绘制分子。" });
        return;
      }

      const { matched, matchCount, atomIndices } = await matchSmartsLocal(smarts, molBlock);
      if (request.signal.aborted) return;
      const currentMol = await canvas?.getMolfile();
      if (request.signal.aborted) return;
      if (!sameMolBlock(molBlock, currentMol)) {
        setResult({ success: false, message: "分子已修改，请重新校验。" });
        return;
      }

      checkedMolecule.current = molBlock;
      if (matched) {
        setResult({ success: true, message: matchCount === null
          ? "立体结构匹配成功，存在多个候选位置。"
          : `匹配成功，共找到 ${matchCount} 处。` });
        if (atomIndices.length) canvas?.highlightAtoms(atomIndices);
        onValidate?.(true);
      } else {
        setResult({
          success: false,
          message: "没有找到匹配。可以在当前画布上修改后再次校验。",
        });
        onValidate?.(false);
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setResult({ success: false, message: error instanceof Error ? error.message : "本地校验失败，请重试。" });
        onValidate?.(false);
      }
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null;
        setIsValidating(false);
      }
    }
  };

  return (
    <Dialog open={Open} onOpenChange={onOpenChange} modal={false}>
      {Open && <div className="fixed inset-0 z-50 bg-black/50" aria-hidden="true" />}
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-4xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>验证SMARTS模式</DialogTitle>
          <DialogDescription>绘制分子后，在浏览器本地检验当前 SMARTS 是否匹配。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <div className="h-[clamp(16rem,45dvh,28rem)] w-full overflow-hidden rounded-lg border">
            <Composer ref={composerRef} onChange={handleCanvasChange} className="h-full w-full" />
          </div>
          <div
            role="status"
            className={`flex min-h-10 items-center gap-2 rounded-md px-3 py-2 text-sm ${
              result?.success
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                : result
                  ? "bg-destructive/10 text-destructive"
                  : "text-muted-foreground"
            }`}
          >
            {result?.success ? <CheckCircle2 className="size-4 shrink-0" /> : result ? <CircleAlert className="size-4 shrink-0" /> : null}
            {result?.message ?? (isValidating ? "正在校验…" : "")}
          </div>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">关闭</Button>
          </DialogClose>
          <Button type="button" onClick={handleValidate} disabled={isValidating}>
            {isValidating && <Loader2 className="size-4 animate-spin" />}
            验证匹配
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
