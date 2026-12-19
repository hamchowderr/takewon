"use client";

import { api } from "@convex/_generated/api";
import { FEATURE_LABELS, REGISTERED_FEATURES } from "@takewon/license";
import { useAction, useMutation, useQuery } from "convex/react";
import { Folder, LockOpen, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";

import { FEATURE_PITCH } from "@/components/plan/feature-pitch";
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import { useTour } from "@/components/ui/tour";
import { errorMessage } from "@/lib/catalog";

const ICONS = { automation_folders: Folder, run_history_search: Search } as const;

/**
 * The free Registered key, offered as n8n offers its free key: what it unlocks, the
 * owner's email filled in, Skip and Send Me a Free Key. The key arrives by email with an
 * Activate Licence Key button back to this copy.
 */
function FreeKeyDialog({
  open,
  onOpenChange,
  email: suggested,
  onSkip,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
  onSkip?: () => void;
}) {
  const send = useAction(api.licence.freeKey.send);
  const [email, setEmail] = useState(suggested);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function onSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setRefusal(null);
    try {
      const { sentTo } = await send({ email });
      onOpenChange(false);
      toast.success(
        `Your free licence key is on its way to ${sentTo}. Open the email and press Activate Licence Key.`,
      );
    } catch (caught) {
      setRefusal(errorMessage(caught, "The key could not be sent. Try again."));
    } finally {
      setBusy(false);
    }
  }

  function skip() {
    onSkip?.();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip?.();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <form onSubmit={onSend} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Get Extra Features for Free (Forever)</DialogTitle>
            <DialogDescription>
              Get a free licence key for the features below. They stay yours for good.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-3">
            {REGISTERED_FEATURES.map((feature) => {
              const Icon = ICONS[feature];
              return (
                <li key={feature} className="flex gap-3">
                  <Icon aria-hidden className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                  <div>
                    <p className="font-medium">{FEATURE_LABELS[feature]}</p>
                    <p className="text-muted-foreground">{FEATURE_PITCH[feature].benefit}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col gap-2">
            <Label htmlFor="free-key-email">Email to Send Your Licence Key To</Label>
            <Input
              id="free-key-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              aria-invalid={refusal !== null}
              aria-describedby={refusal ? "free-key-refusal" : undefined}
              onChange={(event) => {
                setEmail(event.target.value);
                setRefusal(null);
              }}
            />
            {refusal && (
              <p id="free-key-refusal" className="text-destructive" role="alert">
                {refusal}
              </p>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            The features included may change, but once unlocked, you keep them for good.
          </p>
          <DialogFooter className="sm:justify-between">
            <Button type="button" variant="ghost" onClick={skip}>
              Skip
            </Button>
            <Button type="submit" disabled={busy || !email.trim()}>
              {busy ? "Sending" : "Send Me a Free Key"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Opens the free-key window by itself for the person who runs a copy with no key, once
 * setting up is done: never on top of the welcome tour, and never again after Skip or Send.
 */
export function FreeKeyOffer() {
  const offer = useQuery(api.licence.freeKey.offer);
  const skip = useMutation(api.licence.freeKey.skip);
  const activeTourId = useTour()?.activeTourId ?? null;
  const tourAsked = useSearchParams().has("tour");
  const touring = activeTourId !== null || tourAsked;
  const [closed, setClosed] = useState(false);
  if (!offer?.prompt || touring || closed) return null;
  return (
    <FreeKeyDialog
      open
      email={offer.email}
      onOpenChange={(open) => !open && setClosed(true)}
      onSkip={() => void skip({}).catch(() => undefined)}
    />
  );
}

/**
 * Plan & Usage's Unlock line, as n8n has above its plan: for the person who runs a copy
 * with no key, it opens the free-key window whenever they want it.
 */
export function FreeKeyUnlock() {
  const offer = useQuery(api.licence.freeKey.offer);
  const [open, setOpen] = useState(false);
  if (!offer) return null;
  return (
    <>
      <Item variant="muted" size="sm" data-free-key-unlock>
        <ItemMedia variant="icon">
          <LockOpen aria-hidden />
        </ItemMedia>
        <ItemContent className="min-w-48">
          <ItemTitle>Unlock</ItemTitle>
          <ItemDescription className="line-clamp-none">
            {offer.sentTo
              ? `Your free key was sent to ${offer.sentTo}. Open the email and press Activate Licence Key.`
              : "Selected features for free (forever)."}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            {offer.sentTo ? "Send Again" : "Get a Free Key"}
          </Button>
        </ItemActions>
      </Item>
      {open && <FreeKeyDialog open onOpenChange={setOpen} email={offer.sentTo ?? offer.email} />}
    </>
  );
}
