"use client";
import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DataupSchema } from "@/types/dataup-shema";
import { ReactionContent } from "@/components/reaction-editor/ReactionDocumentEditor";
import { ConditionChips } from "@/components/reaction-editor/condition-chips";
import { normalizeReactionDoc } from "@/types/reaction-doc";
import { approveReaction, rejectReaction } from "@/lib/api";
import { toast } from "sonner";
import { REVIEW_STATUS_CONFIG } from "./reviewTable/reviewConfig";
import { format } from "date-fns";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Atom,
  Beaker,
  Loader2,
  FlaskConical,
  CalendarDays,
} from "lucide-react";
import ReactionPredictDialog from "@/src/dashboard/DataUp/ReactionPredictDialog";

interface ReviewDetail {
  id: string;
  name: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  uploadedBy: string;
  fullData: DataupSchema;
}

/** 分子角色列（反应物 / 试剂 / 产物） */
function MoleculeColumn({
  title,
  molecules,
}: {
  title: string;
  molecules: { name?: string; smarts?: string }[];
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-muted-foreground">{title}</p>
      {molecules.length === 0 && (
        <p className="text-xs text-muted-foreground/50 italic">无</p>
      )}
      {molecules.map((mol, mIdx) => (
        <div
          key={mIdx}
          className="flex flex-col gap-1 p-3 rounded-lg border border-muted/50 bg-background shadow-sm"
        >
          <span className="font-medium text-foreground">{mol.name || "—"}</span>
          <code className="text-xs text-muted-foreground font-mono bg-muted/40 px-2 py-1 rounded break-all">
            {mol.smarts || "—"}
          </code>
        </div>
      ))}
    </div>
  );
}

export default function ReviewDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [data, setData] = useState<ReviewDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<string>("PENDING");
  const [rejectReason, setRejectReason] = useState("");
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [decisionError, setDecisionError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const decisionTrigger = useRef<HTMLButtonElement | null>(null);
  const [predictDialogState, setPredictDialogState] = useState<{
    open: boolean;
    patternIdx: number;
  }>({ open: false, patternIdx: 0 });
  const id = params?.id as string;

  useEffect(() => {
    if (!id) return;
    const request = new AbortController();
    setLoading(true);
    setLoadError("");
    setData(null);
    setDecision(null);
    setPredictDialogState({ open: false, patternIdx: 0 });

    async function loadDetail() {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_BETTER_AUTH_URL}/api/review/${id}`,
          { credentials: "include", signal: request.signal },
        );
        if (res.status === 404) return;
        if (!res.ok) throw new Error();
        const result: ReviewDetail = await res.json();
        if (request.signal.aborted) return;
        setData(result);
        setStatus(result.status);
      } catch {
        if (!request.signal.aborted) setLoadError("暂时无法加载审核详情，请重试。");
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }

    void loadDetail();
    return () => request.abort();
  }, [id, loadAttempt]);

  const handleDecision = async () => {
    if (!decision || actionLoading) return;
    const reason = rejectReason.trim();
    if (decision === "reject" && !reason) return;
    setActionLoading(true);
    setDecisionError("");
    try {
      const approved = decision === "approve";
      const result = approved
        ? await approveReaction(id, data?.updatedAt)
        : await rejectReaction(id, reason, data?.updatedAt);
      if (!result.success) {
        setDecisionError(result.error || "操作失败，请重试。");
        return;
      }

      const nextStatus = approved ? "APPROVED" : "REJECTED";
      setStatus(nextStatus);
      if (data) setData({ ...data, status: nextStatus, updatedAt: result.updatedAt });
      setDecision(null);
      toast.success(approved ? "审核通过" : "已拒绝", { position: "top-center" });
    } catch {
      setDecisionError("暂时无法提交审核结果，请重试。");
    } finally {
      setActionLoading(false);
    }
  };

  // --- Loading State ---
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-6">
        <div className="relative flex items-center justify-center">
          <div className="absolute inset-0 bg-primary/20 rounded-full blur-xl animate-pulse" />
          <Loader2 className="w-16 h-16 text-primary animate-spin relative z-10" />
        </div>
        <p className="text-lg font-medium text-muted-foreground animate-pulse tracking-wide">
          正在加载审核详情...
        </p>
      </div>
    );
  }

  // --- Not Found ---
  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-8">
        <div className="bg-muted/30 p-8 rounded-full mb-6">
          <Beaker className="w-16 h-16 text-muted-foreground opacity-60" />
        </div>
        <h2 className="text-2xl font-semibold mb-3">{loadError ? "加载失败" : "词条不存在"}</h2>
        <p className="text-muted-foreground text-lg mb-10">
          {loadError || "该词条可能已被删除。"}
        </p>
        <div className="flex gap-2">
          {loadError && <Button onClick={() => setLoadAttempt((attempt) => attempt + 1)}>重试</Button>}
          <Button variant="outline" onClick={() => router.push("/dashboard/review")}>
            <ArrowLeft className="size-4" />
            返回列表
          </Button>
        </div>
      </div>
    );
  }

  const { meta, smartsPatterns, content, reactionSections } = data.fullData;
  const statusInfo =
    REVIEW_STATUS_CONFIG[status] ?? REVIEW_STATUS_CONFIG.PENDING;
  const StatusIcon = statusInfo.icon;
  const actionsSlot = document.getElementById("review-navbar-actions");

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 pb-10 pt-4 sm:px-6 lg:px-10">
      <div className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
                {meta.name}
              </h1>
              <Badge
                variant="outline"
                className={`gap-1.5 px-2.5 py-1 text-xs font-medium ${statusInfo.className}`}
              >
                <StatusIcon className="w-3.5 h-3.5" />
                {statusInfo.label}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="secondary"
                className="bg-primary/10 text-primary uppercase tracking-widest text-xs px-2.5 py-0.5 font-semibold"
              >
                {meta.mechanismType || "未知机理"}
              </Badge>
              <Badge variant="outline" className="text-xs px-2.5 py-0.5">
                {meta.form || "未知形式"}
              </Badge>
              {meta.tags &&
                meta.tags
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .map((tag, i) => (
                    <Badge
                      key={i}
                      variant="outline"
                      className="text-muted-foreground text-xs px-2.5 py-0.5 bg-background"
                    >
                      {tag}
                    </Badge>
                  ))}
            </div>
            {meta.conditions && <ConditionChips conditions={meta.conditions} />}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">上传者:</span>
            <span className="font-medium">{data.uploadedBy}</span>
            {data.createdAt && (
              <>
                <span className="text-muted-foreground/50">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5" />
                  {format(new Date(data.createdAt), "yyyy-MM-dd")}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* SMARTS Patterns */}
      <Card className="shadow-sm">
        <CardHeader className="bg-muted/20 border-b px-6 py-5">
          <CardTitle className="text-lg flex items-center gap-2 font-bold">
            <Atom className="w-5 h-5 text-primary" />
            SMARTS 反应模式 ({smartsPatterns.length}个)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6 px-4 sm:px-6">
          {smartsPatterns.map((pattern, idx) => (
            <div key={idx} className="space-y-4">
              <div className="flex items-center justify-between gap-3 border-l-4 border-primary pl-3 bg-muted/20 py-1.5 pr-2 rounded-r-md">
                <h4 className="text-base font-semibold">
                  {pattern.name || `Pattern ${idx + 1}`}
                </h4>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 shrink-0"
                  onClick={() =>
                    setPredictDialogState({ open: true, patternIdx: idx })
                  }
                >
                  <FlaskConical className="w-4 h-4" />
                  反应预测校验
                </Button>
              </div>

              {/* 分子角色列表 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pl-1">
                <MoleculeColumn
                  title="反应物"
                  molecules={pattern.patternReactants}
                />
                <MoleculeColumn
                  title="反应试剂"
                  molecules={pattern.patternRegents}
                />
                <MoleculeColumn
                  title="产物"
                  molecules={pattern.patternProducts}
                />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Reaction Predict Dialog */}
      {data && smartsPatterns.length > 0 && (
        <ReactionPredictDialog
          open={predictDialogState.open}
          onOpenChange={(open) =>
            setPredictDialogState((prev) => ({ ...prev, open }))
          }
          pattern={smartsPatterns[predictDialogState.patternIdx]}
          onValidate={() => {
            // In review mode, validation is informational only
          }}
        />
      )}

      {/* Reaction Body（v2 单文档） */}
      <Card className="shadow-sm overflow-hidden">
        <CardHeader className="bg-muted/20 border-b px-6 py-5">
          <CardTitle className="text-lg flex items-center gap-2 font-bold">
            <Beaker className="w-5 h-5 text-primary/80" />
            反应正文
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <ReactionContent
            doc={normalizeReactionDoc(content, reactionSections)}
            className="mx-auto max-w-3xl"
          />
        </CardContent>
      </Card>

      {actionsSlot && createPortal(
        <div className="flex items-center gap-1" aria-label="审核操作">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="返回审核列表"
            aria-label="返回审核列表"
            onClick={() => router.push("/dashboard/review")}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="通过审核"
            aria-label="通过审核"
            disabled={actionLoading}
            className="text-emerald-700 dark:text-emerald-400"
            onClick={(event) => {
              decisionTrigger.current = event.currentTarget;
              setDecisionError("");
              setDecision("approve");
            }}
          >
            <CheckCircle2 className="size-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="拒绝词条"
            aria-label="拒绝词条"
            disabled={actionLoading}
            className="text-destructive"
            onClick={(event) => {
              decisionTrigger.current = event.currentTarget;
              setRejectReason("");
              setDecisionError("");
              setDecision("reject");
            }}
          >
            <XCircle className="size-4" />
          </Button>
          <AlertDialog
            open={decision !== null}
            onOpenChange={(open) => {
              if (!open && !actionLoading) setDecision(null);
            }}
          >
            <AlertDialogContent
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                decisionTrigger.current?.focus();
              }}
            >
              <AlertDialogHeader>
                <AlertDialogTitle>{decision === "reject" ? "拒绝该词条？" : "确认通过审核？"}</AlertDialogTitle>
                <AlertDialogDescription>
                  {decision === "reject"
                    ? "拒绝原因会反馈给上传者。"
                    : `词条「${meta.name}」将被标记为已通过。`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <form
                className="space-y-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleDecision();
                }}
              >
                {decision === "reject" && (
                  <Input
                    aria-label="拒绝原因"
                    placeholder="请输入拒绝原因"
                    value={rejectReason}
                    onChange={(event) => setRejectReason(event.target.value)}
                    disabled={actionLoading}
                    required
                  />
                )}
                {decisionError && <p role="alert" className="text-sm text-destructive">{decisionError}</p>}
                <AlertDialogFooter>
                  <AlertDialogCancel type="button" variant="outline" disabled={actionLoading}>取消</AlertDialogCancel>
                  <Button
                    type="submit"
                    variant={decision === "reject" ? "destructive" : "default"}
                    disabled={actionLoading || (decision === "reject" && !rejectReason.trim())}
                  >
                    {actionLoading ? "提交中…" : decision === "reject" ? "确认拒绝" : "确认通过"}
                  </Button>
                </AlertDialogFooter>
              </form>
            </AlertDialogContent>
          </AlertDialog>
        </div>,
        actionsSlot,
      )}
    </div>
  );
}
