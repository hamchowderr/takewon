"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/**
 * The rows a connected-account card repeats: who you are connected as, a lost sign-in,
 * the "bring in by themselves" switch and the teammates also connected.
 */

/** "Connected as Jordan Lee · jordan@…", with Disconnect beside it. */
export function ConnectedAs({
  name,
  email,
  disabled,
  onDisconnect,
}: {
  name: string;
  email?: string | null;
  disabled: boolean;
  onDisconnect: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="min-w-0 truncate">
        Connected as <span className="font-medium">{name}</span>
        {email && <span className="text-muted-foreground"> · {email}</span>}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="shrink-0"
        disabled={disabled}
        onClick={onDisconnect}
      >
        Disconnect
      </Button>
    </div>
  );
}

/** The service stopped taking the sign-in: says so, with Connect Again. */
export function SignInLost({
  service,
  disabled,
  onConnect,
}: {
  service: string;
  disabled: boolean;
  onConnect: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-destructive">
        {service} stopped accepting your sign-in, so nothing new comes in.
      </span>
      <Button size="sm" className="shrink-0" disabled={disabled} onClick={onConnect}>
        Connect Again
      </Button>
    </div>
  );
}

/** A labelled switch with a line on what it does, such as "Bring In New Files by Themselves". */
export function SwitchRow({
  id,
  label,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <p className="text-muted-foreground text-sm">{children}</p>
      </div>
    </div>
  );
}

/** "Also connected on this team: Sam Ortiz (sam@…), …", or nothing when nobody else is. */
export function AlsoConnected<T extends { memberName?: string | null }>({
  others,
  account,
}: {
  others: T[];
  account: (one: T) => string;
}) {
  if (others.length === 0) return null;
  return (
    <p className="text-muted-foreground text-sm">
      Also connected on this team:{" "}
      {others
        .map((one) => (one.memberName ? `${one.memberName} (${account(one)})` : account(one)))
        .join(", ")}
      .
    </p>
  );
}
