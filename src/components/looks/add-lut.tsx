"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation } from "convex/react";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";

/** A look's name from a LUT's file name: "teal_orange-film.cube" is "Teal Orange Film". */
export function nameFromLutFile(fileName: string): string {
  const words = fileName
    .replace(/\.cube$/i, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
  return name.slice(0, 60) || "My LUT";
}

/**
 * Adds a team's own colour table (a .cube LUT, as Premiere, DaVinci Resolve, Final Cut and
 * CapCut export) as a saved look. The file goes to the app's storage, is checked there,
 * and the look grades with it from then on.
 */
export function AddLutLook({
  onSaved,
  onCancel,
}: {
  onSaved: (name: string) => void;
  onCancel: () => void;
}) {
  const team = useActiveTeam();
  const uploadUrl = useMutation(api.style.lookLuts.uploadUrl);
  const add = useAction(api.style.lookLuts.add);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const response = await fetch(await uploadUrl({ organizationId: team.id }), {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: file,
      });
      if (!response.ok) throw new Error("The file did not upload. Try again.");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      const saved = await add({ organizationId: team.id, file: storageId, name });
      toast.success(`Saved the look "${saved.name}"`);
      onSaved(saved.name);
    } catch (caught) {
      toast.error(errorMessage(caught, "The LUT could not be added."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-lut-add>
      <input
        ref={picker}
        type="file"
        accept=".cube"
        className="sr-only"
        aria-label="LUT file"
        onChange={(event) => {
          const chosen = event.target.files?.[0] ?? null;
          setFile(chosen);
          if (chosen) setName(nameFromLutFile(chosen.name));
        }}
      />
      {file ? (
        <Field>
          <FieldLabel htmlFor="lut-look-name">Name the look</FieldLabel>
          <Input
            id="lut-look-name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldDescription>
            {`From ${file.name}. It grades every video this step puts into it.`}
          </FieldDescription>
        </Field>
      ) : (
        <p className="text-muted-foreground text-xs text-pretty">
          A LUT is a colour recipe in a .cube file, the kind Premiere, DaVinci Resolve, Final Cut
          and CapCut use. Add one you already use and it becomes one of your looks.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {file ? (
          <Button size="sm" disabled={saving || !name.trim()} onClick={save}>
            {saving ? "Adding…" : "Add look"}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => picker.current?.click()}>
            <Upload />
            Choose a .cube file
          </Button>
        )}
        <Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
