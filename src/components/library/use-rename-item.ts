"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { type KeyboardEvent, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { followedMessage } from "./followed";

/** Renaming a library file in place: the name being typed, and saving it when left. */
export function useRenameItem(itemId: Id<"libraryItems">, title: string) {
  const rename = useMutation(api.library.library.rename);
  const [editing, setEditing] = useState<string | null>(null);
  async function save() {
    const next = editing?.trim();
    setEditing(null);
    if (!next || next === title) return;
    try {
      const result = await rename({ itemId, title: next });
      if (result?.followed) toast.success(followedMessage(result.followed));
    } catch (caught) {
      toast.error(errorMessage(caught, "The name could not be changed."));
    }
  }
  // The text box's own handlers: Enter saves, Escape keeps the old name.
  const field = {
    value: editing ?? "",
    onChange: (event: { target: { value: string } }) => setEditing(event.target.value),
    onBlur: () => void save(),
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") setEditing(null);
    },
  };
  return { editing, setEditing, field };
}
