"use client";

import { Viewer } from "hcqr.js";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/src/i18n/language-provider";

export default function PredictedProducts({ sets }: { sets: string[][] }) {
  const { t } = useI18n();
  if (!sets.length) return null;
  const sideBySide = sets.length > 1 && sets.every((set) => set.length <= 2);

  return (
    <section className="@container space-y-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <ArrowRight className="size-4" />
        {t("rp.predictedProducts")}
        <Badge variant="secondary" className="text-xs">
          {t("rp.productCount").replace("{count}", String(sets.length))}
        </Badge>
      </h4>
      <div className={sideBySide ? "grid gap-4 @3xl:grid-cols-2" : "grid gap-4"}>
        {sets.map((products, i) => (
          <div key={i} className="min-w-0 space-y-2">
            {sets.length > 1 && (
              <p className="text-sm font-medium">{t("rp.productSet")} {i + 1}</p>
            )}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-2">
              {products.map((block, j) => (
                <figure key={j} className="min-w-0 overflow-hidden rounded-lg border">
                  <figcaption className="border-b bg-muted/40 py-1.5 text-center text-xs text-muted-foreground">
                    {t("rp.product")} {j + 1}
                  </figcaption>
                  <div className="h-44 p-1">
                    <Viewer lazy value={block} className="h-full w-full" />
                  </div>
                </figure>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
