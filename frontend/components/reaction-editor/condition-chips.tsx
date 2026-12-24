"use client";

import {
  Activity,
  Atom,
  Clock,
  Droplet,
  Droplets,
  FlaskConical,
  Sun,
  Tag,
  Thermometer,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useI18n } from "@/src/i18n/language-provider";
import type { TranslationKey } from "@/src/i18n/dictionaries";
import {
  CUSTOM_CONDITION_KEY,
  normalizeConditionEntries,
  type ConditionEntry,
  type ConditionKey,
} from "@/types/reaction-conditions";

export const CONDITION_META: Record<
  ConditionKey,
  { i18nKey: TranslationKey; icon: LucideIcon }
> = {
  temperature: { i18nKey: "cond.temperature", icon: Thermometer },
  pressure: { i18nKey: "cond.pressure", icon: Activity },
  duration: { i18nKey: "cond.duration", icon: Clock },
  concentration: { i18nKey: "cond.concentration", icon: Atom },
  solvent: { i18nKey: "cond.solvent", icon: Droplets },
  microwave: { i18nKey: "cond.microwave", icon: Zap },
  light: { i18nKey: "cond.light", icon: Sun },
  acidityBasicity: { i18nKey: "cond.acidityBasicity", icon: FlaskConical },
  hydro: { i18nKey: "cond.hydro", icon: Droplet },
};

const CUSTOM_ICON = Tag;

export function ConditionChips({
  conditions,
  className = "",
}: {
  conditions: ConditionEntry[] | Record<string, unknown> | null | undefined;
  className?: string;
}) {
  const { t } = useI18n();
  const entries = normalizeConditionEntries(conditions);
  if (entries.length === 0) return null;

  return (
    <div className={"flex flex-wrap items-center gap-2 " + className}>
      {entries.map((entry, index) => {
        const isCustom = entry.key === CUSTOM_CONDITION_KEY;
        const icon = isCustom ? CUSTOM_ICON : CONDITION_META[entry.key].icon;
        const label = isCustom
          ? entry.label
          : t(CONDITION_META[entry.key].i18nKey);
        const rawValue = entry.value.trim();
        // “光照: 光照”这类 label 与 value 相同的条件只显示一次。
        const value =
          rawValue.toLowerCase() === label.trim().toLowerCase() ? "" : rawValue;
        const Icon = icon;

        return (
          <span
            key={isCustom ? `custom-${entry.label}-${index}` : entry.key}
            className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-1 text-xs"
          >
            <Icon className="h-3.5 w-3.5 text-primary/70" />
            <span className="text-muted-foreground">{label}</span>
            {value && <span className="font-medium text-foreground">{value}</span>}
          </span>
        );
      })}
    </div>
  );
}
