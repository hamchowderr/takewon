"use client";

import { KIND_WORDS, wantedKind } from "@takewon/automation-core";
import { useState } from "react";

import { ShareLinkNote } from "@/components/steps/share-link-note";
import {
  AUTO,
  BRAND,
  FileChoice,
  FIXED,
  type FieldKind,
  type JsonSchema,
  kindOf,
  type StepFieldList,
  UNSET,
  UploadPicker,
} from "@/components/steps/step-fields";
import { StructuredField, structuredHint } from "@/components/steps/structured-field";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fieldLabel } from "@/lib/catalog";

type BrandSetting = {
  word: string;
  set: boolean;
  /** Named things to pick from instead, such as the tracks in the music library. */
  choices?: { value: string; label: string }[];
  /** What the automatic choice is called when there are named ones to pick from. */
  usual?: string;
};

type Automatic = {
  field: string | null;
  /** Where a file setting can come from besides a fixed file: the start, earlier steps. */
  sources?: { value: string; label: string }[];
  /** Settings an earlier step fills in when left empty, with a line saying from where. */
  filled?: Record<string, string>;
  /**
   * Settings the team's brand fills in when left empty: what it is called ("logo") and
   * whether Settings has one yet.
   */
  brand?: Record<string, BrandSetting>;
};

type FieldProps = {
  name: string;
  field: JsonSchema;
  id: string;
  value: string;
  onChange: (value: string) => void;
};

/** A list setting the step before fills in: every file that reaches the step. */
function AutomaticList({ name, field }: { name: string; field: JsonSchema }) {
  return (
    <Field>
      <FieldLabel>{(field.title ?? fieldLabel(name)).replace(/ URLs?$/, "s")}</FieldLabel>
      <FieldDescription>
        Automatic. Uses every {KIND_WORDS[wantedKind(name)]} that reaches this step, in the order
        the steps before made them.
      </FieldDescription>
    </Field>
  );
}

/** Which way a file setting gets its file: a source, a fixed file, the brand or automatic. */
function fileMode(
  pointed: { value: string } | undefined,
  value: string,
  fixed: boolean,
  brand: BrandSetting | undefined,
  filledForYou: boolean,
): string {
  if (pointed) return pointed.value;
  if (value !== "" || fixed) return FIXED;
  if (brand) return BRAND;
  return filledForYou ? AUTO : FIXED;
}

/** The line under a file setting, saying where its file comes from. */
function fileHint(
  mode: string,
  name: string,
  field: JsonSchema,
  brand: BrandSetting | undefined,
  pointed: { label: string } | undefined,
): string | undefined {
  if (mode === AUTO) return `Uses the nearest ${KIND_WORDS[wantedKind(name)]} before this step.`;
  if (mode === BRAND) {
    return brand?.set
      ? `Set once on the Brand page.`
      : `Not set yet. Add your ${brand?.word} on the Brand page.`;
  }
  if (mode === FIXED) return "The same file on every run.";
  if (brand?.choices?.some((choice) => choice.value === mode)) {
    return "From your music library on the Brand page.";
  }
  if (pointed) return `Takes ${pointed.label.charAt(0).toLowerCase()}${pointed.label.slice(1)}.`;
  return field.description;
}

/** What a file setting offers and which of those it uses now. */
function fileSourceOf(
  name: string,
  field: JsonSchema,
  value: string,
  automatic: Automatic,
  fixed: boolean,
) {
  const filledForYou = automatic.field === name;
  const brand = automatic.brand?.[name];
  // A setting picked from a library, such as music, is not fed by earlier steps.
  const sources = brand?.choices ? [] : (automatic.sources ?? []);
  const pointed = [...sources, ...(brand?.choices ?? [])].find((source) => source.value === value);
  return {
    filledForYou,
    brand,
    sources,
    pointed,
    mode: fileMode(pointed, value, fixed, brand, filledForYou),
    label: (field.title ?? fieldLabel(name)).replace(/ URLs?$/, ""),
  };
}

/** A file setting in an automation: automatic, the brand's, an earlier step's, or fixed. */
function FileSourceField({
  name,
  field,
  id,
  value,
  onChange,
  automatic,
  fixed,
  onFixed,
}: FieldProps & { automatic: Automatic; fixed: boolean; onFixed: (fixed: boolean) => void }) {
  const { filledForYou, brand, sources, pointed, mode, label } = fileSourceOf(
    name,
    field,
    value,
    automatic,
    fixed,
  );
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={mode}
        onValueChange={(next) => {
          onFixed(next === FIXED);
          onChange(next === AUTO || next === FIXED || next === BRAND ? "" : next);
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {filledForYou && <SelectItem value={AUTO}>Automatic</SelectItem>}
          {brand && (
            <SelectItem value={BRAND}>{brand.usual ?? `Your team's ${brand.word}`}</SelectItem>
          )}
          {[...(brand?.choices ?? []), ...sources].map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
          <SelectItem value={FIXED}>
            {brand ? "A different file for this step" : "A fixed file"}
          </SelectItem>
        </SelectContent>
      </Select>
      {mode === FIXED && <FileChoice value={value} onChange={onChange} label={label} />}
      <FieldDescription>{fileHint(mode, name, field, brand, pointed)}</FieldDescription>
    </Field>
  );
}

/** A setting with a few set answers, or yes and no. */
function ChoiceInput({
  field,
  id,
  value,
  onChange,
  yesno,
  required,
}: Omit<FieldProps, "name"> & { yesno: boolean; required: boolean }) {
  const words = (option: string) =>
    yesno ? (option === "true" ? "Yes" : "No") : (field.choiceLabels?.[option] ?? option);
  return (
    <Select value={value || UNSET} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!required && (
          <SelectItem value={UNSET}>
            {field.default !== undefined
              ? `Default (${field.choiceLabels?.[String(field.default)] ?? field.default})`
              : "Toolkit default"}
          </SelectItem>
        )}
        {(yesno ? ["true", "false"] : (field.enum ?? [])).map((option) => (
          <SelectItem key={option} value={option}>
            {words(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** What an empty text setting shows: who fills it in, or its default. */
function placeholderOf(
  name: string,
  field: JsonSchema,
  kind: FieldKind,
  automatic: Automatic | undefined,
): string | undefined {
  if (automatic?.field === name) return "From the step before";
  if (automatic?.filled?.[name]) return "Automatic";
  const brand = automatic?.brand?.[name];
  if (brand?.set) return `Your team's ${brand.word}`;
  if (field.default !== undefined) return String(field.default);
  return kind === "url" ? "https://" : undefined;
}

/** The line under a setting: who fills it in when left empty, or what it is for. */
function FieldHint({
  name,
  field,
  kind,
  value,
  automatic,
}: {
  name: string;
  field: JsonSchema;
  kind: FieldKind;
  value: string;
  automatic: Automatic | undefined;
}) {
  if (automatic?.field === name) {
    return (
      <FieldDescription>
        Leave empty to use each file from the step before. Fill it in to use one fixed file instead.
      </FieldDescription>
    );
  }
  const filled = automatic?.filled?.[name];
  if (filled && !value) return <FieldDescription>{filled}</FieldDescription>;
  const hint = (kind === "json" && structuredHint(field)) || field.description;
  return hint ? <FieldDescription>{hint}</FieldDescription> : null;
}

type InputProps = FieldProps & { required: boolean; automatic: Automatic | undefined };

/** A setting that holds structured data, such as a list. */
function StructuredInput({ name, field, id, value, onChange, automatic }: InputProps) {
  return (
    <StructuredField
      schema={field}
      name={name}
      value={value}
      onChange={onChange}
      id={id}
      pickFile={
        automatic
          ? undefined
          : ({ onPick, label, text }) => (
              <UploadPicker onPick={onPick} ariaLabel={label} label={text} />
            )
      }
    />
  );
}

/** A setting typed in as a number, an address or text. */
function TextInput({ name, field, id, value, onChange, required, automatic }: InputProps) {
  const kind = kindOf(field);
  const url = kind === "url";
  return (
    <Input
      id={id}
      type={kind === "number" ? "number" : url && !automatic ? "url" : "text"}
      step={field.type === "integer" ? 1 : "any"}
      inputMode={url ? "url" : undefined}
      placeholder={placeholderOf(name, field, kind, automatic)}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required={required}
      autoComplete="off"
    />
  );
}

/** The input for a setting: a choice, structured data, or a line of text. */
function SettingInput(props: InputProps) {
  const kind = kindOf(props.field);
  if (kind === "choice" || kind === "yesno") {
    return <ChoiceInput {...props} yesno={kind === "yesno"} />;
  }
  return kind === "json" ? <StructuredInput {...props} /> : <TextInput {...props} />;
}

/** Any other setting, with its label and the line under it. */
function PlainField({
  name,
  field,
  id,
  value,
  onChange,
  required,
  automatic,
}: FieldProps & { required: boolean; automatic: Automatic | undefined }) {
  const kind = kindOf(field);
  const isRequired = required && !automatic;
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>
          {field.title ?? fieldLabel(name)}
          {!required && <span className="text-muted-foreground font-normal">optional</span>}
        </FieldLabel>
        {kind === "url" && !automatic && <UploadPicker onPick={onChange} />}
      </div>
      <SettingInput
        name={name}
        field={field}
        id={id}
        value={value}
        onChange={onChange}
        required={isRequired}
        automatic={automatic}
      />
      {kind === "url" && <ShareLinkNote value={value} />}
      <FieldHint name={name} field={field} kind={kind} value={value} automatic={automatic} />
    </Field>
  );
}

/**
 * The inputs for a step, built from its schema in the catalog.
 *
 * In an automation (`automatic` names the field the step before fills in) nothing is
 * required and address fields take plain text, so they can hold {{placeholders}}.
 */
export function StepFields({
  fields,
  values,
  onChange,
  automatic,
  idPrefix = "field",
}: {
  fields: StepFieldList;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
  automatic?: Automatic;
  idPrefix?: string;
}) {
  // File settings a person has switched to "a fixed file" but not filled in yet.
  const [fixed, setFixed] = useState<Record<string, boolean>>({});
  return (
    <>
      {fields.map(({ name, schema: field, required }) => {
        const kind = kindOf(field);
        const props = {
          name,
          field,
          id: `${idPrefix}-${name}`,
          value: values[name] ?? "",
          onChange: (value: string) => onChange(name, value),
        };
        if (automatic?.field === name && kind === "json" && !values[name]) {
          return <AutomaticList key={name} name={name} field={field} />;
        }
        if (automatic && kind === "url") {
          return (
            <FileSourceField
              key={name}
              {...props}
              automatic={automatic}
              fixed={fixed[name] ?? false}
              onFixed={(on) => setFixed((current) => ({ ...current, [name]: on }))}
            />
          );
        }
        return <PlainField key={name} {...props} required={required} automatic={automatic} />;
      })}
    </>
  );
}
