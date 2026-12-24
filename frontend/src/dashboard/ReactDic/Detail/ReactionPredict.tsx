"use client";

import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  FlaskConical,
  Play,
  Loader2,
  AlertCircle,
  Beaker,
  Atom,
} from "lucide-react";
import { Composer } from "hcqr.js";
import PredictedProducts from "@/components/commonUI/PredictedProducts";
import { useReactionPrediction } from "@/hooks/use-reaction-prediction";
import { Component } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { useI18n } from "@/src/i18n/language-provider";

interface ReactionPredictProps {
  reaction: any;
}

function buildReactionSmarts(reaction: any): string[] {
  if (!reaction?.patterns || reaction.patterns.length === 0) return [];

  return reaction.patterns.map((pattern: any) => {
    const reactants =
      pattern.molecules
        ?.filter((m: any) => m.role === "反应物")
        .map((m: any) => m.smarts?.trim())
        .filter(Boolean) || [];

    const reagents =
      pattern.molecules
        ?.filter((m: any) => m.role === "反应试剂")
        .map((m: any) => m.smarts?.trim())
        .filter(Boolean) || [];

    const products =
      pattern.molecules
        ?.filter((m: any) => m.role === "产物")
        .map((m: any) => m.smarts?.trim())
        .filter(Boolean) || [];

    const reactantStr = reactants.join(".");
    const reagentStr = reagents.join(".");
    const productStr = products.join(".");

    return `${reactantStr}>${reagentStr}>${productStr}`;
  });
}

export default function ReactionPredict({ reaction }: ReactionPredictProps) {
  const { t } = useI18n();
  const [selectedPatternIdx, setSelectedPatternIdx] = useState(0);

  const reactionSmartsList = buildReactionSmarts(reaction);

  // Derive reactant count directly from the current pattern
  const currentPattern = reaction.patterns?.[selectedPatternIdx];
  const reactantCount =
    currentPattern?.molecules?.filter((m: any) => m.role === "反应物" && m.smarts?.trim())
      ?.length ?? 0;

  const reactionSmarts = reactionSmartsList[selectedPatternIdx];

  const { canvasProps, isPredicting, handlePredict, productMolBlocks, diagnostics, unmatched, error } =
    useReactionPrediction(reactionSmarts, reactantCount, String(selectedPatternIdx));

  return (
    <Card className="overflow-hidden shadow-md border-muted/60 transition-all hover:shadow-lg pt-0 pb-5">
      <CardHeader className="bg-gradient-to-r from-primary/5 to-primary/10 border-b pb-4 pt-5 px-6">
        <CardTitle className="text-lg flex items-center gap-2 font-bold">
          <FlaskConical className="w-5 h-5 text-primary" />
          {t("rp.title")}
        </CardTitle>
        <p className="text-muted-foreground text-sm mt-1">
          {t("rp.subtitle")}
          {reactantCount > 0 && (
            <span className="text-primary font-medium ml-1">
              {t("rp.requires").replace("{count}", String(reactantCount))}
            </span>
          )}
        </p>
      </CardHeader>

      <CardContent className=" space-y-5">
        {/* Pattern 选择 */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          {reactionSmartsList.length > 1 && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground">
                {t("rp.selectPattern")}
              </label>
              <div className="flex flex-wrap gap-2">
                {reaction.patterns.map((pattern: any, idx: number) => (
                  <Button
                    key={pattern.id || idx}
                    type="button"
                    size="sm"
                    variant={selectedPatternIdx === idx ? "default" : "outline"}
                    aria-pressed={selectedPatternIdx === idx}
                    onClick={() => setSelectedPatternIdx(idx)}
                  >
                    {pattern.name || `Pattern ${idx + 1}`}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Involved Molecules — 当前选中 pattern 的分子 */}
          {currentPattern?.molecules?.length > 0 && (
            <div className="space-y-2">
              <label className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                <Atom className="w-3.5 h-3.5" />
                {t("rp.roles")}
              </label>
              <div className="flex flex-wrap gap-2">
                {currentPattern.molecules.map((mol: any, mIdx: number) => (
                  <div key={mol.id || mIdx}>
                    <Badge
                      variant="secondary"
                      className="text-[13px] px-1.5 py-0"
                    >
                      <Component />
                      {mol.name || "—"}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <Separator />

        {/* Reactants Input — Compact Viewer with Edit button */}
        <div className="space-y-3">
          <label className="text-sm font-semibold flex items-center gap-2">
            <Beaker className="w-4 h-4 text-primary/80" />
            {t("rp.reactants")} ({reactantCount})
          </label>

          <div
            className="grid gap-4 sm:grid-cols-[repeat(var(--reactant-columns),minmax(0,1fr))]"
            style={{ "--reactant-columns": Math.max(1, Math.min(reactantCount, 3)) } as React.CSSProperties}
          >
            {Array.from({ length: reactantCount }).map((_, idx) => {
              const refKey = `${selectedPatternIdx}-${idx}`;
              const isUnmatched = unmatched.includes(idx);
              return (
                <div key={refKey}>
                  <div
                    className={`text-xs font-medium mb-1.5 pl-1 ${
                      isUnmatched ? "text-destructive" : "text-muted-foreground"
                    }`}
                  >
                    {t("rp.reactantN").replace("{n}", String(idx + 1))}
                    {isUnmatched && t("rp.unmatched")}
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
            onClick={handlePredict}
            disabled={isPredicting || !reactantCount}
            size="lg"
            className="px-8 shadow-md gap-2"
          >
            {isPredicting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                {t("rp.predicting")}
              </>
            ) : (
              <>
                <Play className="w-5 h-5" />
                {t("rp.predict")}
              </>
            )}
          </Button>
        </div>

        {/* Diagnostics */}
        {diagnostics.length > 0 && (
          <div className="space-y-2 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/50 dark:border-amber-900 dark:text-amber-200">
            <p className="text-sm font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4" />
              {t("rp.diagnostics")}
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
      </CardContent>
    </Card>
  );
}
