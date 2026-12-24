"use client";

import React from "react";
import { Badge } from "@/components/ui/badge";
import { CalendarDays } from "lucide-react";
import { format } from "date-fns";
import { ConditionChips } from "@/components/reaction-editor/condition-chips";

interface HeaderProps {
  reaction: any;
}

export default function Header({ reaction }: HeaderProps) {
  return (
    <div className="mb-8 space-y-4 text-center">
      <h1 className="reaction-title">{reaction.name}</h1>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Badge
          variant="secondary"
          className="bg-primary/10 text-primary uppercase tracking-widest text-xs px-2.5 py-0.5 font-semibold"
        >
          {reaction.mechanismType || "Unknown"}
        </Badge>
        {reaction.tags?.map((tag: string, i: number) => (
          <Badge
            key={i}
            variant="outline"
            className="text-muted-foreground text-xs px-2.5 py-0.5 bg-background"
          >
            {tag}
          </Badge>
        ))}
      </div>

      {reaction.conditions && (
        <ConditionChips conditions={reaction.conditions} className="justify-center" />
      )}

      {(reaction.author || reaction.createdAt) && (
        <div className="inline-flex items-center justify-center gap-2 rounded-full border bg-muted/40 px-4 py-2 text-sm text-muted-foreground shadow-sm">
          {reaction.author && (
            <>
              <span className="font-medium text-foreground">by</span>
              <span className="font-medium">{reaction.author.name || "Anonymous"}</span>
            </>
          )}
          {reaction.author && reaction.createdAt && (
            <span className="text-muted-foreground/50">·</span>
          )}
          {reaction.createdAt && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5" />
              {format(new Date(reaction.createdAt), "yyyy-MM-dd")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
