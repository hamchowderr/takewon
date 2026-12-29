import type { Id } from "@convex/_generated/dataModel";
import { CALENDAR_PLATFORMS } from "@takewon/automation-core";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PickList } from "@/components/ui/pick-list";
import { errorMessage } from "@/lib/catalog";

export type Panel =
  | { mode: "waiting" }
  | { mode: "slots" }
  | { mode: "out" }
  | { mode: "add"; at?: number; platform?: string }
  | { mode: "post"; id: Id<"calendarPosts"> }
  | { mode: "due"; id: Id<"deliverables"> };

export type Client = { _id: Id<"clients">; name: string };

export async function attempt(work: () => Promise<unknown>, failure: string) {
  try {
    await work();
    return true;
  } catch (caught) {
    toast.error(errorMessage(caught, failure));
    return false;
  }
}

export function Heading({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      {onBack && (
        <Button size="icon-sm" variant="ghost" aria-label="Back" onClick={onBack}>
          <ArrowLeft />
        </Button>
      )}
      <h2 className="flex-1 text-sm font-semibold">{children}</h2>
    </div>
  );
}

export function PlatformSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <PickList
      id={id}
      className="w-full"
      value={value}
      onChange={onChange}
      options={CALENDAR_PLATFORMS.map((platform) => ({
        value: platform.id,
        label: platform.label,
      }))}
    />
  );
}

export function ClientSelect({
  id,
  clients,
  value,
  onChange,
  none,
}: {
  id: string;
  clients: Client[];
  value: string;
  onChange: (value: string) => void;
  none: string;
}) {
  return (
    <PickList
      id={id}
      className="w-full"
      value={value}
      onChange={onChange}
      options={[
        { value: "", label: none },
        ...clients.map((client) => ({ value: client._id, label: client.name })),
      ]}
    />
  );
}

export function Field({
  id,
  label,
  children,
  hint,
}: {
  id: string;
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}
