"use client";

import type React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  FlaskConical,
  Play,
  Loader2,
  AlertCircle,
  Beaker,
  Atom,
  CheckCircle2,
  Component,
} from "lucide-react";
import { Composer } from "hcqr.js";
import PredictedProducts from "@/components/commonUI/PredictedProducts";
import { useReactionPrediction } from "@/hooks/use-reaction-prediction";
import { Separator } from "@/components/ui/separator";

interface SmartsPattern {
  name: string;
  patternReactants: { smarts: string; name: string; role: string }[];
  patternRegents: { smarts: string; name: string; role: string }[];
  patternProducts: { smarts: string; name: string; role: string }[];
}

interface ReactionPredictDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pattern: SmartsPattern;
  onValidate: (success: boolean) => void;
}

function buildReactionSmartsFromPattern(pattern: SmartsPattern): string {
  const reactants = pattern.patternReactants
    .map((m) => m.smarts.trim())
    .filter(Boolean);
  const reagents = pattern.patternRegents
    .map((m) => m.smarts.trim())
    .filter(Boolean);
  const products = pattern.patternProducts
    .map((m) => m.smarts.trim())
    .filter(Boolean);

  return `${reactants.join(".")}>${reagents.join(".")}>${products.join(".")}`;
}

export default function ReactionPredictDialog({
  open,
  onOpenChange,
  pattern,
  onValidate,
}: ReactionPredictDialogProps) {
  const reactionSmarts = buildReactionSmartsFromPattern(pattern);
  const reactantCount = pattern.patternReactants.filter(
    (r) => r.smarts.trim(),
  ).length;

  // All molecules for display
  const allMolecules = [
    ...pattern.patternReactants.map((m) => ({
      ...m,
      roleLabel: "反应物",
    })),
    ...pattern.patternRegents.map((m) => ({
      ...m,
      roleLabel: "试剂",
    })),
    ...pattern.patternProducts.map((m) => ({
      ...m,
      roleLabel: "产物",
    })),
  ];

  const { canvasProps, isPredicting, handlePredict, productMolBlocks, diagnostics, unmatched, error } =
    useReactionPrediction(reactionSmarts, reactantCount, open ? "open" : "closed", onValidate);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal={false}>
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
          aria-hidden="true"
        />
      )}
      <DialogContent
        className="max-h-[90vh] max-w-none overflow-y-auto sm:max-w-4xl"
        onInteractOutside={(e) => e.preventDefault()}
        onFocusOutside={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <FlaskConical className="w-5 h-5 text-primary" />
            反应预测校验
            {productMolBlocks.length > 0 && (
              <Badge
                variant="default"
                className="bg-green-500 text-white ml-2"
              >
                <CheckCircle2 className="w-3 h-3 mr-1" />
                校验通过
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            绘制反应物分子，验证 SMARTS 模式是否能正确预测出产物
            {reactantCount > 0 && (
              <span className="text-primary font-medium ml-1">
                （该反应需要 {reactantCount} 个反应物）
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Involved Molecules Summary */}
          {allMolecules.length > 0 && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                <Atom className="w-3.5 h-3.5" />
                参与分子
              </label>
              <div className="flex flex-wrap gap-2">
                {allMolecules.map((mol, mIdx) => (
                  <Badge
                    key={mIdx}
                    variant="secondary"
                    className="text-[13px] px-1.5 py-0"
                  >
                    <Component className="w-3 h-3 mr-1" />
                    {mol.name || mol.smarts || "—"}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <Separator />

          {/* Reactants Input */}
          <div className="space-y-3">
            <label className="text-sm font-semibold flex items-center gap-2">
              <Beaker className="w-4 h-4 text-primary/80" />
              反应物 ({reactantCount})
            </label>

            <div
              className="grid gap-4 sm:grid-cols-[repeat(var(--reactant-columns),minmax(0,1fr))]"
              style={{ "--reactant-columns": Math.max(1, Math.min(reactantCount, 3)) } as React.CSSProperties}
            >
              {Array.from({ length: reactantCount }).map((_, idx) => {
                const refKey = `predict-${idx}`;
                const isUnmatched = unmatched.includes(idx);
                return (
                  <div key={refKey}>
                    <div
                      className={`text-xs font-medium mb-1.5 pl-1 ${
                        isUnmatched
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }`}
                    >
                      反应物 {idx + 1}
                      {isUnmatched && "（与反应模式不匹配）"}
                    </div>
                    <div
                      className={`w-full h-[280px] rounded-lg overflow-hidden border bg-background ${
                        isUnmatched
                          ? "border-destructive ring-2 ring-destructive/40"
                          : "border-muted/60"
                      }`}
                    >
                      <Composer {...canvasProps(idx)} className="h-full w-full" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Predict Button */}
          <div className="flex justify-center p-1">
            <Button
              type="button"
              onClick={handlePredict}
              disabled={isPredicting || !reactantCount}
              size="lg"
              className="px-8 shadow-md gap-2"
            >
              {isPredicting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  正在推断产物...
                </>
              ) : (
                <>
                  <Play className="w-5 h-5" />
                  预测产物
                </>
              )}
            </Button>
          </div>

          {/* Diagnostics */}
          {diagnostics.length > 0 && (
            <div className="space-y-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/50 dark:border-amber-900 dark:text-amber-200">
              <p className="text-sm font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                SMARTS 模板诊断
              </p>
              <ul className="list-disc list-inside space-y-1">
                {diagnostics.map((d, i) => (
                  <li key={i} className="text-sm">
                    {d}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="flex items-start gap-3 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p className="text-sm">{error}</p>
            </div>
          )}

          <PredictedProducts sets={productMolBlocks} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
