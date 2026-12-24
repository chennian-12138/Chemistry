// 数据上传：单篇反应正文 + 元数据 + SMARTS 模式。
// 正文是一个 Tiptap 文档（reactionSection / reactionScheme），不再按“反应式数组 + 描述数组”分离。

"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/auth-client";
import { useRequireAuth } from "@/hooks/use-require-auth";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldSet } from "@/components/ui/field";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import {
  dataupSchema,
  type DataupSchema,
  type DataupPayload,
} from "@/types/dataup-shema";
import {
  docToText,
  emptyReactionDoc,
  hasDocContent,
  normalizeReactionDoc,
  pruneEmptySchemes,
  type ReactionDoc,
} from "@/types/reaction-doc";
import { normalizeConditionEntries } from "@/types/reaction-conditions";
import { useDataUpActions } from "@/hooks/use-dataup-action";
import ReactionMetaData from "./ReactionMetaData";
import SMARTSModuleData from "./SMARTSModuleData";
import { ReactionDocumentEditor } from "@/components/reaction-editor/ReactionDocumentEditor";
import { createReaction, updateReaction, uploadDraft } from "@/lib/api";
import { toast } from "sonner";
import { ListPlus, AlertCircle } from "lucide-react";

function newDraftId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "draft_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

// 默认空值
const defaultValues: DataupSchema = {
  meta: {
    name: "",
    mechanismType: "其他",
    form: "其他",
    tags: "",
    conditions: [],
  },
  smartsPatterns: [
    {
      name: "",
      patternReactants: [
        { smarts: "", name: "", role: "反应物", validated: false },
      ],
      patternRegents: [
        { smarts: "", name: "", role: "反应试剂", validated: false },
      ],
      patternProducts: [
        { smarts: "", name: "", role: "产物", validated: false },
      ],
    },
  ],
  schemaVersion: 3,
};

export default function DataUp() {
  const { data: session } = useSession();
  const { requireAuth, loginPrompt } = useRequireAuth();
  const [showWelcome, setShowWelcome] = useState(false);
  const [docVersion, setDocVersion] = useState(0);

  const docRef = useRef<ReactionDoc>(emptyReactionDoc());
  const contentDirtyRef = useRef(false);
  const draftIdRef = useRef<string>(newDraftId());

  useEffect(() => {
    if (session?.user) {
      const userRole = (session.user as any)?.role?.toLowerCase();
      const storageKey = "dataupVisited_" + session.user.id;
      if (
        (userRole === "user" || !userRole) &&
        !localStorage.getItem(storageKey)
      ) {
        setShowWelcome(true);
        localStorage.setItem(storageKey, "true");
      }
    }
  }, [session]);

  const methods = useForm<DataupSchema>({
    resolver: zodResolver(dataupSchema),
    defaultValues,
    mode: "onBlur",
  });

  const { register, unregister } = useDataUpActions();

  const setEditorContent = useCallback((next: ReactionDoc) => {
    docRef.current = next;
    contentDirtyRef.current = false;
    setDocVersion((version) => version + 1);
  }, []);

  const handleDocChange = useCallback((next: ReactionDoc) => {
    docRef.current = next;
    contentDirtyRef.current = true;
  }, []);

  const handleLoadData = useCallback(
    (data: any) => {
      const content = normalizeReactionDoc(data?.content, data?.reactionSections);
      const {
        content: _content,
        reactionSections: _sections,
        contentText: _contentText,
        schemaVersion: _schemaVersion,
        draftId,
        ...rest
      } = data ?? {};

      methods.reset({
        ...rest,
        meta: {
          ...(rest.meta ?? {}),
          // 新草稿是条件数组；旧草稿可能是对象或只在小节里，统一归一化。
          conditions: normalizeConditionEntries(
            rest.meta?.conditions,
            data?.reactionSections,
          ),
        },
      } as DataupSchema);
      draftIdRef.current =
        typeof draftId === "string" && draftId ? draftId : newDraftId();
      setEditorContent(content);
    },
    [methods, setEditorContent],
  );

  const handleReset = useCallback(() => {
    methods.reset(defaultValues);
    draftIdRef.current = newDraftId();
    setEditorContent(emptyReactionDoc());
  }, [methods, setEditorContent]);

  const handleSubmit = useCallback(async () => {
    if (!requireAuth()) return;
    const data = methods.getValues();

    if (!data.meta.name?.trim()) {
      toast.error("请填写反应名称", { position: "top-center" });
      return;
    }

    if (!Array.isArray(data.smartsPatterns) || data.smartsPatterns.length === 0) {
      toast.error("请至少添加一个 SMARTS 反应模式", { position: "top-center" });
      return;
    }

    let hasUnvalidatedSMARTS = false;

    for (const pattern of data.smartsPatterns) {
      for (const reactant of pattern.patternReactants) {
        if (reactant.smarts && !reactant.validated) {
          hasUnvalidatedSMARTS = true;
          break;
        }
      }
      for (const regent of pattern.patternRegents) {
        if (regent.smarts && !regent.validated) {
          hasUnvalidatedSMARTS = true;
          break;
        }
      }
      for (const product of pattern.patternProducts) {
        if (product.smarts && !product.validated) {
          hasUnvalidatedSMARTS = true;
          break;
        }
      }
    }

    if (hasUnvalidatedSMARTS) {
      toast.error("请校验所有SMARTS模式", { position: "top-center" });
      return;
    }

    let hasUnvalidatedPrediction = false;
    for (const pattern of data.smartsPatterns) {
      if (!pattern.reactionPredictValidated) {
        hasUnvalidatedPrediction = true;
        break;
      }
    }

    if (hasUnvalidatedPrediction) {
      toast.error("请完成所有反应模式的反应预测校验", {
        position: "top-center",
      });
      return;
    }

    const content = pruneEmptySchemes(docRef.current);
    if (!hasDocContent(content)) {
      toast.error("请填写反应正文，至少写一段文字或插入一张反应式", {
        position: "top-center",
      });
      return;
    }

    try {
      const dataToSubmit: DataupPayload = {
        ...data,
        smartsPatterns: data.smartsPatterns.map(
          ({ reactionPredictValidated, ...pattern }) => ({
            ...pattern,
            patternReactants: pattern.patternReactants.map(
              ({ validated, ...rest }) => rest,
            ),
            patternRegents: pattern.patternRegents.map(
              ({ validated, ...rest }) => rest,
            ),
            patternProducts: pattern.patternProducts.map(
              ({ validated, ...rest }) => rest,
            ),
          }),
        ),
        content,
        contentText: docToText(content),
        schemaVersion: 3,
      };

      const result = data.id
        ? await updateReaction(data.id, dataToSubmit)
        : await createReaction(dataToSubmit);

      if (result.success) {
        toast.success(data.id ? "修改成功！等待审核" : "提交成功！等待审核", {
          position: "top-center",
        });
      } else {
        toast.error("提交失败：" + (result.error || "未知错误"), {
          position: "top-center",
        });
      }
    } catch {
      toast.error("提交失败，请检查网络", { position: "top-center" });
    }
  }, [methods, requireAuth]);

  const handleExport = useCallback(() => {
    const data = methods.getValues();
    const payload = {
      ...data,
      content: docRef.current,
      contentText: docToText(docRef.current),
      schemaVersion: 3,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = (data.meta.name || "reaction") + ".json";
    a.click();
    URL.revokeObjectURL(url);
  }, [methods]);

  const handleSaveDraft = useCallback(
    async (silent?: boolean) => {
      const data = methods.getValues();
      const content = docRef.current;
      const storageKey = session?.user?.id
        ? "dataup_draft_history_" + session.user.id
        : "dataup_draft_history_default";

      const draftsStr = localStorage.getItem(storageKey);
      let drafts: any[] = [];
      try {
        if (draftsStr) {
          const parsed = JSON.parse(draftsStr);
          drafts = Array.isArray(parsed) ? parsed : [];
        }
      } catch {
        drafts = [];
      }

      const reactionName = data.meta.name?.trim() || "未命名草稿";
      const fullData = {
        ...data,
        content,
        contentText: docToText(content),
        schemaVersion: 3,
        draftId: draftIdRef.current,
      };

      const existingIdx = drafts.findIndex(
        (draft: any) =>
          (data.id && draft.fullData?.id === data.id) ||
          (draftIdRef.current && draft.draftId === draftIdRef.current) ||
          (data.draftId && draft.draftId === data.draftId) ||
          (reactionName !== "未命名草稿" && draft.name === reactionName),
      );

      if (existingIdx !== -1) {
        drafts[existingIdx] = {
          ...drafts[existingIdx],
          draftId: draftIdRef.current,
          name: reactionName,
          updatedAt: Date.now(),
          fullData,
        };
      } else {
        drafts.push({
          draftId: draftIdRef.current,
          name: reactionName,
          updatedAt: Date.now(),
          fullData,
        });
      }

      let localSaved = true;
      try {
        localStorage.setItem(storageKey, JSON.stringify(drafts));
      } catch {
        localSaved = false;
      }
      contentDirtyRef.current = false;

      if (!silent) {
        if (!requireAuth()) return;
        try {
          await uploadDraft(data.id, reactionName, fullData);
          toast.success(
            localSaved ? "云端暂存成功！" : "云端暂存成功，但本地草稿空间不足",
            { position: "top-center" },
          );
        } catch {
          toast.error(
            localSaved
              ? "云端暂存失败，已保存在本地"
              : "云端暂存失败，且本地草稿空间不足",
            { position: "top-center" },
          );
        }
      }
    },
    [methods, session, requireAuth],
  );

  useEffect(() => {
    register({
      reset: handleReset,
      exportJSON: handleExport,
      submit: handleSubmit,
      loadData: (data) => handleLoadData(data),
      saveDraft: handleSaveDraft,
    });

    return () => unregister();
  }, [
    register,
    unregister,
    handleSubmit,
    handleExport,
    handleLoadData,
    handleSaveDraft,
    handleReset,
  ]);

  // 每分钟自动暂存；正文是受控 ref，所以额外检查 contentDirty。
  useEffect(() => {
    const timer = setInterval(() => {
      const isDirty = Object.keys(methods.formState.dirtyFields).length > 0;
      if (isDirty || contentDirtyRef.current) {
        handleSaveDraft(true);
      }
    }, 60000);

    return () => clearInterval(timer);
  }, [methods, handleSaveDraft]);

  return (
    <>
      {loginPrompt}
      {showWelcome && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="mx-4 max-w-md space-y-6 rounded-xl bg-white p-8 text-center shadow-2xl">
            <h2 className="text-2xl font-bold text-gray-800">
              欢迎来到 DataUp
            </h2>
            <p className="leading-relaxed text-gray-600">
              现在可以把反应写成一整篇文章：文字、反应式、机理和实例自由穿插，
              不再被固定的「反应式 + 描述」结构限制。
            </p>
            <Button
              size="lg"
              className="w-full"
              onClick={() => setShowWelcome(false)}
            >
              我知道了
            </Button>
          </div>
        </div>
      )}

      <FormProvider {...methods}>
        <form
          className="mx-auto max-w-6xl space-y-8 p-6"
          onSubmit={(event) => event.preventDefault()}
        >
          {methods.watch("id") && (
            <div className="relative flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-800 shadow-sm dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              <div className="flex items-center gap-2 text-base font-semibold">
                <AlertCircle className="h-5 w-5" />
                正在修改退回的反应草稿
              </div>
              <p className="pl-7 text-sm opacity-90">
                请仔细参考审核人员的意见进行修改，重新提交后将重新进入审核队列。
              </p>
              {methods.watch("reviewInfo")?.rejectionReason && (
                <div className="ml-7 mt-2 rounded-md border border-amber-100 bg-white p-3 text-sm dark:border-amber-900/50 dark:bg-black/40">
                  <span className="mr-2 font-semibold">审核意见:</span>
                  {methods.watch("reviewInfo")?.rejectionReason}
                </div>
              )}
            </div>
          )}

          <FieldSet className="w-full!">
            <FieldGroup>
              <Field>
                {/* 第一部分：反应元数据 */}
                <ReactionMetaData />
              </Field>

              {/* 第二部分：SMARTS 模式（动态数组） */}
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>SMARTS 反应模式</CardTitle>
                    <CardAction
                      onClick={() => {
                        const currentPatterns =
                          methods.getValues("smartsPatterns");
                        methods.setValue("smartsPatterns", [
                          ...currentPatterns,
                          {
                            name: "",
                            patternReactants: [
                              { smarts: "", name: "", role: "反应物" },
                            ],
                            patternRegents: [
                              { smarts: "", name: "", role: "反应试剂" },
                            ],
                            patternProducts: [
                              { smarts: "", name: "", role: "产物" },
                            ],
                          },
                        ]);
                      }}
                    >
                      <Button type="button" variant="outline" size="sm">
                        <ListPlus className="h-4 w-4" />
                        添加反应模式
                      </Button>
                    </CardAction>
                  </div>
                </CardHeader>

                {methods.watch("smartsPatterns").map((_, index) => (
                  <SMARTSModuleData
                    key={index}
                    index={index}
                    onRemove={
                      methods.watch("smartsPatterns").length > 1
                        ? () => {
                            const current = methods.getValues("smartsPatterns");
                            methods.setValue(
                              "smartsPatterns",
                              current.filter((_, i) => i !== index),
                            );
                          }
                        : undefined
                    }
                  />
                ))}
              </Card>

              {/* 第三部分：整篇反应正文（Word 页面） */}
              <Card>
                <CardHeader>
                  <CardTitle>反应正文</CardTitle>
                  <CardDescription>
                    用标题组织文章，选中多段可统一排版。反应式可添加图注和参考出处。
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-3 md:p-5">
                  <ReactionDocumentEditor
                    key={docVersion}
                    value={docRef.current}
                    onChange={handleDocChange}
                    title={methods.watch("meta.name") || "未命名反应"}
                    framed={false}
                  />
                </CardContent>
              </Card>
            </FieldGroup>
          </FieldSet>
        </form>
      </FormProvider>
    </>
  );
}
