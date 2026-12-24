"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SectionReference } from "@/types/reaction-doc";

export function SchemeMetaDialog({
  open,
  onOpenChange,
  caption,
  references,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caption: string;
  references: SectionReference[];
  onSave: (value: { caption: string; references: SectionReference[] }) => void;
}) {
  const [nextCaption, setNextCaption] = useState(caption);
  const [nextReferences, setNextReferences] = useState<SectionReference[]>(references);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setNextCaption(caption);
      setNextReferences(references);
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const updateReference = (index: number, patch: Partial<SectionReference>) => {
    setNextReferences((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>图注与参考</DialogTitle>
          <DialogDescription>
            图注和参考会居中显示在反应式下方，小五、灰色、宋体/TNR。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">图注（可选）</label>
            <Input
              value={nextCaption}
              onChange={(event) => setNextCaption(event.target.value)}
              placeholder="如：羟醛缩合"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">参考出处</p>
                <p className="text-xs text-muted-foreground">跟着这张反应式走，可多条。</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setNextReferences((prev) => [...prev, { book: "", page: "", note: "" }])
                }
              >
                <Plus className="h-4 w-4" />
                添加
              </Button>
            </div>

            {nextReferences.length === 0 && (
              <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                暂无参考出处
              </p>
            )}

            <div className="space-y-2">
              {nextReferences.map((reference, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_100px_1fr_auto]"
                >
                  <Input
                    placeholder="教材/出处"
                    value={reference.book}
                    onChange={(event) => updateReference(index, { book: event.target.value })}
                  />
                  <Input
                    placeholder="页码"
                    value={reference.page}
                    onChange={(event) => updateReference(index, { page: event.target.value })}
                  />
                  <Input
                    placeholder="备注（可选）"
                    value={reference.note}
                    onChange={(event) => updateReference(index, { note: event.target.value })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() =>
                      setNextReferences((prev) => prev.filter((_, idx) => idx !== index))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="button"
            onClick={() => {
              onSave({
                caption: nextCaption.trim(),
                references: nextReferences.filter(
                  (item) => item.book.trim() || item.page.trim() || item.note.trim(),
                ),
              });
              onOpenChange(false);
            }}
          >
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
