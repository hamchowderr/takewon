"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation } from "convex/react";
import { ArrowRight, Check, Copy, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { integrationsTabHref } from "@/components/settings/settings-pages";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { hookUrl } from "@/lib/automations";
import { errorMessage } from "@/lib/catalog";
import { WEBHOOK_REFERENCE } from "@/lib/docs-links";

const EXAMPLE_BODY = '{ "file_url": "https://example.com/episode-12.mp4" }';

/** A curl call to the address, ready to paste into a terminal. */
function curlExample(address: string) {
  return [
    `curl -X POST '${address}' \\`,
    "  -H 'content-type: application/json' \\",
    `  -d '${EXAMPLE_BODY}'`,
  ].join("\n");
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : label}
    </Button>
  );
}

/**
 * A Webhook trigger's settings: the address, an example call for a terminal and for n8n,
 * a test call that works while the automation is off, and where the reference and the
 * AI apps (MCP) are.
 */
export function WebhookTriggerFields({
  automationId,
  hookToken,
}: {
  automationId: string;
  hookToken: string;
}) {
  const address = hookUrl(automationId, hookToken);
  const curl = curlExample(address);
  return (
    <>
      <Field>
        <FieldLabel htmlFor="trigger-address">Address</FieldLabel>
        <Input id="trigger-address" readOnly value={address} className="font-mono text-xs" />
        <div>
          <CopyButton text={address} label="Copy address" />
        </div>
        <FieldDescription>
          Send a POST here to start a run once the automation is switched on. To hand it a file,
          send JSON with the file&apos;s link as <code>file_url</code>, or several links as{" "}
          <code>files</code>. Anything else you send is kept with the run. Treat the address like a
          password.
        </FieldDescription>
        <FieldDescription>
          The answer says where to read how the run went. Add <code>callback_url</code> to be sent
          its end when it finishes, signed with the token. Send the same{" "}
          <code>Idempotency-Key</code> header again and no second run starts. The token can go in an{" "}
          <code>X-Takewon-Token</code> header instead of the address.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel id="trigger-example">Example Call</FieldLabel>
        <pre
          aria-labelledby="trigger-example"
          className="bg-background overflow-x-auto rounded-md px-3 py-2 font-mono text-xs leading-5 whitespace-pre-wrap break-all"
        >
          {curl}
        </pre>
        <div>
          <CopyButton text={curl} label="Copy example" />
        </div>
        <FieldDescription>
          From n8n: add an HTTP Request node, set Method to POST and URL to the address, turn on
          Send Body, pick JSON and put the file&apos;s link in <code>file_url</code>.
        </FieldDescription>
      </Field>
      <TestCall automationId={automationId} />
      <FieldDescription className="flex flex-col items-start gap-1">
        <a
          href={WEBHOOK_REFERENCE}
          target="_blank"
          rel="noopener"
          className="underline-offset-4 hover:underline"
        >
          Read the webhook reference
        </a>
        <Link href={integrationsTabHref("mcp")} className="underline-offset-4 hover:underline">
          Connect an AI app or n8n through MCP instead
        </Link>
      </FieldDescription>
    </>
  );
}

/** Sends one call from here, while the automation is on or off, and links to its run. */
function TestCall({ automationId }: { automationId: string }) {
  const send = useMutation(api.automations.hooks.sendTestCall);
  const [body, setBody] = useState(EXAMPLE_BODY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState<string | null>(null);

  async function sendIt() {
    setError(null);
    setRunId(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(body || "{}");
    } catch {
      setError("This is not JSON yet. Check the brackets and quotes.");
      return;
    }
    setBusy(true);
    try {
      setRunId(await send({ automationId: automationId as Id<"automations">, body: parsed }));
    } catch (caught) {
      setError(errorMessage(caught, "The test call could not start a run. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Field>
      <FieldLabel htmlFor="trigger-test-body">Test Call</FieldLabel>
      <Textarea
        id="trigger-test-body"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        className="font-mono text-xs"
        rows={3}
      />
      <FieldDescription>
        Starts one run of what the canvas shows with this body, as if it came to the address. It
        works while the automation is off.
      </FieldDescription>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={sendIt}>
          <Send />
          {busy ? "Sending" : "Send test call"}
        </Button>
        {runId && (
          <Button asChild variant="ghost" size="sm">
            <Link href={`/automations/${automationId}/runs/${runId}`}>
              See the test run
              <ArrowRight />
            </Link>
          </Button>
        )}
      </div>
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}
