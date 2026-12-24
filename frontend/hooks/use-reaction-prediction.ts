"use client";

import { useEffect, useRef, useState } from "react";
import type { ComposerRef } from "hcqr.js";
import { predictProducts, sameMolBlock } from "@/lib/rdkit";
import { useI18n } from "@/src/i18n/language-provider";

interface Result {
  drawings?: string[];
  products?: string[][];
  diagnostics?: string[];
  unmatched?: number[];
  error?: string;
}

// Both the dictionary and the upload/review dialog use the same drawing
// snapshot, cancellation and validation rules.
export function useReactionPrediction(
  smarts: string, count: number, scope: string, onValidate?: (success: boolean) => void,
) {
  const { t } = useI18n();
  const canvases = useRef(new Map<number, ComposerRef>());
  const active = useRef<AbortController | null>(null);
  const [isPredicting, setIsPredicting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    setResult(null);
    setIsPredicting(false);
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [smarts, count, scope]);

  const canvasProps = (index: number) => ({
    ref: (node: ComposerRef | null) => {
      if (node) canvases.current.set(index, node);
      else canvases.current.delete(index);
    },
    onChange: async () => {
      if (!result || active.current) return;
      // The editor debounces changes. A notification may refer to the drawing
      // we just predicted, not a subsequent edit.
      const original = result.drawings?.[index];
      const current = await canvases.current.get(index)?.getMolfile();
      if (original && sameMolBlock(original, current)) return;
      setResult((latest) => latest === result ? null : latest);
    },
  });

  async function handlePredict() {
    if (active.current) return;
    if (!smarts || smarts === ">>" || !count) {
      setResult({ error: t("rp.errNoSmarts") });
      return;
    }
    const request = new AbortController();
    active.current = request;
    setIsPredicting(true);
    setResult(null);
    try {
      const drawings: string[] = [];
      for (let i = 0; i < count; i++) {
        const editor = canvases.current.get(i);
        const block = await editor?.getMolfile();
        if (request.signal.aborted) return;
        if (!block) {
          setResult({
            error: t(editor ? "rp.errDraw" : "rp.errEditor").replace("{n}", String(i + 1)),
            unmatched: [i],
          });
          return;
        }
        drawings.push(block);
      }
      const response = await predictProducts(smarts, drawings, request.signal);
      if (request.signal.aborted) return;
      const current = await Promise.all(drawings.map((_, i) => canvases.current.get(i)?.getMolfile()));
      if (request.signal.aborted) return;
      if (drawings.some((block, i) => !sameMolBlock(block, current[i]))) {
        setResult({ error: t("rp.errChanged") });
        return;
      }
      const { data, success, error } = response;
      const products = success ? data?.productSets : undefined;
      const valid = !!products?.length;
      setResult({
        drawings, products, diagnostics: data?.diagnostics, unmatched: data?.unmatchedReactants,
        error: valid ? undefined : data?.error || error || t(success ? "rp.errInfer" : "rp.errFailed"),
      });
      onValidate?.(valid);
    } catch {
      if (!request.signal.aborted) setResult({ error: t("rp.errGeneric") });
    } finally {
      if (active.current === request) {
        active.current = null;
        setIsPredicting(false);
      }
    }
  }

  return {
    canvasProps, isPredicting, handlePredict, error: result?.error,
    productMolBlocks: result?.products ?? [], diagnostics: result?.diagnostics ?? [],
    unmatched: result?.unmatched ?? [],
  };
}
