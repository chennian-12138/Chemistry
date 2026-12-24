"use client";

import { useState } from "react";
import { Controller, useFieldArray, useFormContext } from "react-hook-form";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  CONDITION_DEFS,
  CONDITION_KEYS,
  createConditionEntry,
  type ConditionInput,
  type ConditionKey,
} from "@/types/reaction-conditions";
import type { DataupSchema } from "@/types/dataup-shema";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

const inputClass = "h-9 text-sm";

export default function ReactionConditions() {
  const { control } = useFormContext<DataupSchema>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "meta.conditions",
  });

  const availableKeys = CONDITION_KEYS.filter(
    (key) => !fields.some((field) => field.key === key),
  );

  const handleAdd = (value: string) => {
    if (!value) return;
    append(createConditionEntry(value as ConditionKey | "custom"));
  };

  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">反应条件</p>
          <p className="text-xs text-muted-foreground">
            按需添加；未添加表示未记录，不再用 “-” 占位。未填值的条件不会保存。
          </p>
        </div>

        <select
          className={selectClass + " w-auto min-w-40"}
          value=""
          onChange={(event) => handleAdd(event.target.value)}
          aria-label="添加反应条件"
        >
          <option value="">+ 添加条件</option>
          {availableKeys.map((key) => (
            <option key={key} value={key}>
              {CONDITION_DEFS[key].label}
            </option>
          ))}
          <option value="custom">自定义条件…</option>
        </select>
      </div>

      {fields.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          还没有添加反应条件。需要哪个，就从右上角添加。
        </p>
      ) : (
        <div className="space-y-2">
          {fields.map((field, index) => {
            if (field.key === "custom") {
              return (
                <CustomConditionRow
                  key={field.id}
                  index={index}
                  onRemove={() => remove(index)}
                />
              );
            }

            const def = CONDITION_DEFS[field.key];
            return (
              <BuiltinConditionRow
                key={field.id}
                label={def.label}
                input={def.input}
                options={def.options}
                index={index}
                onRemove={() => remove(index)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function BuiltinConditionRow({
  index,
  label,
  input,
  options,
  onRemove,
}: {
  index: number;
  label: string;
  input: ConditionInput;
  options: readonly string[];
  onRemove: () => void;
}) {
  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted/20 p-2">
      <div className="w-24 shrink-0 pt-1.5 text-xs font-medium">{label}</div>

      <div className="min-w-0 flex-1">
        {input === "flag" ? (
          <p className="pt-1.5 text-xs text-muted-foreground">
            已添加（表示使用{label}）
          </p>
        ) : (
          <ConditionValueInput index={index} options={options} />
        )}
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        aria-label={`删除${label}`}
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

function ConditionValueInput({
  index,
  options,
}: {
  index: number;
  options: readonly string[];
}) {
  const { control } = useFormContext<DataupSchema>();

  return (
    <Controller
      control={control}
      name={`meta.conditions.${index}.value`}
      render={({ field }) => (
        <SelectOrCustomInput
          value={field.value}
          options={options}
          onChange={field.onChange}
        />
      )}
    />
  );
}

function SelectOrCustomInput({
  value,
  options,
  onChange,
}: {
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  // 用户点过“其它…”后保持输入框可见；当前值本身不在选项里时也自动进入自定义模式。
  const [forceCustom, setForceCustom] = useState(false);
  const customMode = forceCustom || (value !== "" && !options.includes(value));

  return (
    <div className="space-y-2">
      <select
        className={selectClass}
        value={customMode ? "__custom__" : value}
        onChange={(event) => {
          const next = event.target.value;
          if (next === "__custom__") {
            setForceCustom(true);
            onChange("");
          } else {
            setForceCustom(false);
            onChange(next);
          }
        }}
      >
        <option value="">请选择</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        <option value="__custom__">其它…</option>
      </select>

      {customMode && (
        <Input
          className={inputClass}
          value={value}
          onChange={(event) => {
            const next = event.target.value;
            if (next !== "" && options.includes(next)) setForceCustom(false);
            onChange(next);
          }}
          placeholder="输入自定义值"
          maxLength={200}
        />
      )}
    </div>
  );
}

function CustomConditionRow({
  index,
  onRemove,
}: {
  index: number;
  onRemove: () => void;
}) {
  const { control } = useFormContext<DataupSchema>();

  return (
    <div className="flex items-start gap-2 rounded-md border bg-muted/20 p-2">
      <div className="w-24 shrink-0 pt-1.5 text-xs font-medium">自定义</div>

      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
        <Controller
          control={control}
          name={`meta.conditions.${index}.label`}
          render={({ field }) => (
            <Input
              {...field}
              className={inputClass}
              placeholder="条件名称，如：催化剂"
              maxLength={50}
            />
          )}
        />

        <Controller
          control={control}
          name={`meta.conditions.${index}.value`}
          render={({ field }) => (
            <Input
              {...field}
              className={inputClass}
              placeholder="条件值，如：Pd/C 5%"
              maxLength={200}
            />
          )}
        />
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        aria-label="删除自定义条件"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
