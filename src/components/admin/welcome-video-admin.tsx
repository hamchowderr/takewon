"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/catalog";

import { OperatorOnly } from "./operator-only";

/**
 * Platform Admin, Welcome Video: the video every new team watches at the end of onboarding,
 * and can bring into its library to try editing on. Until one is set, a placeholder plays.
 */
export function WelcomeVideoAdmin() {
  return (
    <OperatorOnly>
      <div className="flex max-w-2xl flex-col gap-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Welcome Video</h1>
          <p className="text-muted-foreground text-sm">
            New teams watch it on the last onboarding screen, and can edit a copy of it or upload
            their own recording instead.
          </p>
        </div>
        <WelcomeVideoForm />
      </div>
    </OperatorOnly>
  );
}

function WelcomeVideoForm() {
  const playing = useQuery(api.library.welcomeVideo.get, {});
  const current = useQuery(api.library.welcomeVideo.forOperator, {});
  const save = useMutation(api.library.welcomeVideo.set);
  const [link, setLink] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (playing === undefined || current === undefined || current === null) return null;
  const shown = link ?? current.url ?? "";

  async function store(url: string | undefined, said: string) {
    setSaving(true);
    try {
      await save(url ? { url } : {});
      setLink(null);
      toast.success(said);
    } catch (caught) {
      toast.error(errorMessage(caught, "The welcome video did not save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void store(shown.trim(), "Saved. New teams see this video from now on.");
  }

  return (
    <div className="grid gap-6">
      <section aria-label="Now playing" className="grid gap-2">
        <h2 className="text-sm font-medium">
          {playing?.placeholder ? "Now playing: the placeholder" : "Now playing"}
        </h2>
        <video
          key={playing?.url}
          src={playing?.url}
          controls
          preload="metadata"
          className="bg-muted aspect-video w-full rounded-xl"
        />
      </section>
      <form onSubmit={onSubmit} className="bg-surface grid gap-3 rounded-xl p-4">
        <Label htmlFor="welcome-video-link">Link to your video file</Label>
        <Input
          id="welcome-video-link"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={shown}
          onChange={(event) => setLink(event.target.value)}
        />
        <p className="text-muted-foreground text-sm">
          A link that plays the file itself, such as an MP4 in your bucket. Teams that edit it get
          their own copy.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {current.url && (
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => void store(undefined, "The placeholder plays again.")}
            >
              Use the Placeholder
            </Button>
          )}
          <Button type="submit" disabled={saving || !shown.trim() || shown === current.url}>
            Save
          </Button>
        </div>
      </form>
    </div>
  );
}
