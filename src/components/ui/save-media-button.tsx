"use client";

import { Download, Loader2, Share } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { canShareFile, saveFile } from "@/lib/save-file";

const noChanges = () => () => {};

/** Whether this device would rather share a file of this name than download it. */
function wouldShare(name: string) {
  const type = /\.(mp4|mov|m4v)$/i.test(name) ? "video/mp4" : "application/octet-stream";
  return canShareFile(new File([], name, { type }));
}

/**
 * Download on a computer. On a phone or tablet it saves through the share sheet, where an
 * iPhone offers "Save Video" to Photos: the first tap fetches the file, the second opens
 * the sheet (the sheet only opens straight from a tap, and fetching a video takes longer).
 */
export function SaveMediaButton({
  url,
  name,
  label = "Download",
}: {
  url: string;
  name: string;
  label?: string;
}) {
  const [state, setState] = useState<
    { step: "idle" } | { step: "fetching" } | { step: "ready"; blob: Blob }
  >({ step: "idle" });

  const share = useSyncExternalStore(
    noChanges,
    () => wouldShare(name),
    () => false,
  );

  if (!share) {
    return (
      <Button asChild size="sm">
        <a href={url} download={name} target="_blank" rel="noreferrer">
          <Download />
          {label}
        </a>
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      disabled={state.step === "fetching"}
      onClick={async () => {
        if (state.step === "ready") {
          await saveFile(name, state.blob);
          return;
        }
        setState({ step: "fetching" });
        try {
          const response = await fetch(url);
          if (!response.ok) throw new Error(String(response.status));
          setState({ step: "ready", blob: await response.blob() });
        } catch {
          // The storage won't let the page read it: open it, to save from the player.
          setState({ step: "idle" });
          window.location.assign(url);
        }
      }}
    >
      {state.step === "fetching" ? <Loader2 className="animate-spin" /> : <Share />}
      {state.step === "fetching"
        ? "Getting it ready"
        : state.step === "ready"
          ? "Save or share"
          : "Save to phone"}
    </Button>
  );
}
