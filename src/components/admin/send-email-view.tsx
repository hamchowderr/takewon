"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { toast } from "sonner";

import { fromInputValue, toInputValue } from "@/components/calendar/dates";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/catalog";

import { AUDIENCES, type Audience, OperatorOnly } from "./operator-only";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SendEmailView() {
  return (
    <OperatorOnly>
      <SendEmailForm />
    </OperatorOnly>
  );
}

type Audiences = NonNullable<FunctionReturnType<typeof api.team.broadcasts.audiences>>;
type Draft = FunctionArgs<typeof api.team.broadcasts.create>["draft"];

/** What the person writes: the subject, heading, message and the button. */
type Words = { subject: string; heading: string; body: string; label: string; url: string };
const NO_WORDS: Words = { subject: "", heading: "", body: "", label: "", url: "" };

/** The email to send: the heading only when written, the button only when either half is. */
export function draftOf(words: Words, audience: Audience): Draft {
  const { subject, heading, body, label, url } = words;
  return {
    subject,
    body,
    audience,
    ...(heading.trim() ? { heading } : {}),
    ...(label.trim() || url.trim() ? { button: { label, url } } : {}),
  };
}

/** "1 person", "1,200 people". */
export function peopleText(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "person" : "people"}`;
}

/** What stops any email going: email not set up, or no postal address to put in it. */
function SetupNotes({ audiences }: { audiences: Audiences }) {
  return (
    <>
      {!audiences.sending && (
        <p className="bg-amber-500/10 text-amber-900 rounded-lg px-4 py-3 text-sm">
          Email isn&rsquo;t set up yet, so nothing can be sent. Set it up in Settings, Integrations,
          Email.
        </p>
      )}
      {audiences.needsAddress && (
        <p className="bg-amber-500/10 text-amber-900 rounded-lg px-4 py-3 text-sm">
          Set EMAIL_POSTAL_ADDRESS so these emails carry your postal address, as US law asks.
        </p>
      )}
    </>
  );
}

/** Who gets it, with how many each list reaches. Trial and paying teams only with trials on. */
function AudiencePicker({
  audiences,
  value,
  onChange,
}: {
  audiences: Audiences;
  value: Audience;
  onChange: (next: Audience) => void;
}) {
  const options = (Object.keys(AUDIENCES) as Audience[]).filter(
    (key) => audiences.hasTrials || (key !== "trial_teams" && key !== "paid_teams"),
  );
  return (
    <Field>
      <FieldLabel>Who gets it</FieldLabel>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as Audience)}
        aria-label="Who gets it"
        className="gap-1"
      >
        {options.map((key) => (
          <label
            key={key}
            className="hover:bg-muted/60 has-data-checked:bg-muted flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5"
          >
            <RadioGroupItem value={key} className="mt-0.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-baseline justify-between gap-3 text-sm font-medium">
                {AUDIENCES[key].label}
                <span className="text-muted-foreground tabular-nums font-normal">
                  {audiences.counts[key].toLocaleString()}
                </span>
              </span>
              <span className="text-muted-foreground text-sm">{AUDIENCES[key].note}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </Field>
  );
}

/** The subject, heading, message and button. */
function WordsFields({
  words,
  onChange,
}: {
  words: Words;
  onChange: (key: keyof Words, value: string) => void;
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="email-subject">Subject</FieldLabel>
        <Input
          id="email-subject"
          value={words.subject}
          maxLength={150}
          onChange={(event) => onChange("subject", event.target.value)}
          placeholder="New in takewon: Best Moments"
        />
        <FieldDescription>
          Say plainly what&rsquo;s inside. Honest subjects are the law.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="email-heading">Heading</FieldLabel>
        <Input
          id="email-heading"
          value={words.heading}
          maxLength={150}
          onChange={(event) => onChange("heading", event.target.value)}
          placeholder="The subject, unless you write another"
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="email-body">Message</FieldLabel>
        <Textarea
          id="email-body"
          value={words.body}
          rows={10}
          onChange={(event) => onChange("body", event.target.value)}
          placeholder="Leave a blank line between paragraphs."
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="email-button-label">Button</FieldLabel>
          <Input
            id="email-button-label"
            value={words.label}
            maxLength={60}
            onChange={(event) => onChange("label", event.target.value)}
            placeholder="Try it"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="email-button-url">Button link</FieldLabel>
          <Input
            id="email-button-url"
            value={words.url}
            inputMode="url"
            onChange={(event) => onChange("url", event.target.value)}
            placeholder="https://app.takewon.com/library"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </Field>
      </div>
    </>
  );
}

/** The email as it will look, drawn by the backend a moment after each change. */
function EmailPreview({ draft }: { draft: Draft }) {
  const shown = useDeferredValue(draft);
  const preview = useQuery(api.team.broadcasts.preview, { draft: shown });
  return (
    <section aria-label="Preview" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-sm font-medium">Preview</h2>
        <p className="text-muted-foreground truncate text-sm">
          {preview ? preview.subject : "Loading"}
        </p>
      </div>
      {preview ? (
        <iframe
          title="Email preview"
          srcDoc={preview.html}
          sandbox=""
          className="bg-muted h-[640px] w-full rounded-xl"
        />
      ) : (
        <Skeleton className="h-[640px] rounded-xl" />
      )}
    </section>
  );
}

/** The last check before it goes, naming how many it reaches and when. */
function ConfirmSend({
  open,
  onOpenChange,
  sending,
  onSend,
  audience,
  reach,
  at,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sending: boolean;
  onSend: () => void;
  audience: Audience;
  reach: number;
  at: number | null;
}) {
  const people = peopleText(reach);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !sending && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {at ? `Schedule for ${people}?` : `Send to ${people} now?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {AUDIENCES[audience].label}
            {at
              ? `, on ${when.format(at)}. You can call it off until then.`
              : ". It can't be taken back once it goes."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={sending}>Cancel</AlertDialogCancel>
          <Button disabled={sending} onClick={onSend}>
            {sending ? "Sending" : at ? "Schedule" : "Send"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function SendEmailForm() {
  const router = useRouter();
  const audiences = useQuery(api.team.broadcasts.audiences, {});
  const create = useMutation(api.team.broadcasts.create);
  const sendTest = useAction(api.team.broadcasts.sendTest);

  const [audience, setAudience] = useState<Audience>("news");
  const [words, setWords] = useState<Words>(NO_WORDS);
  const [timing, setTiming] = useState<"now" | "later">("now");
  const [sendAt, setSendAt] = useState(() => toInputValue(Date.now() + 60 * 60 * 1000));
  const [testing, setTesting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const draft = draftOf(words, audience);
  if (!audiences) return <Skeleton className="h-96 rounded-xl" />;
  const reach = audiences.counts[audience];
  const at = timing === "later" ? fromInputValue(sendAt) : null;
  const ready = words.subject.trim() !== "" && words.body.trim() !== "" && audiences.sending;

  const test = async () => {
    setTesting(true);
    try {
      const result = await sendTest({ draft });
      if (result.ok) toast.success(`Test sent to ${result.to}.`);
      else toast.error(result.detail);
    } catch (error) {
      toast.error(errorMessage(error, "That didn't work. Try again."));
    } finally {
      setTesting(false);
    }
  };

  const send = async () => {
    setSending(true);
    try {
      const id = await create({ draft, ...(at ? { sendAt: at } : {}) });
      toast.success(at ? `Booked for ${when.format(at)}.` : "Sending now.");
      router.push(`/admin/emails/${id}`);
    } catch (error) {
      toast.error(errorMessage(error, "That didn't work. Try again."));
      setSending(false);
      setConfirming(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Send An Email</h1>
        <p className="text-muted-foreground text-sm text-pretty">
          Write it once, check the preview, send yourself a test, then send it now or later. Every
          email carries your postal address and a one-click unsubscribe.
        </p>
      </div>

      <SetupNotes audiences={audiences} />

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <FieldGroup>
          <AudiencePicker audiences={audiences} value={audience} onChange={setAudience} />
          <WordsFields
            words={words}
            onChange={(key, value) => setWords((now) => ({ ...now, [key]: value }))}
          />
          <Field>
            <FieldLabel>When</FieldLabel>
            <Segmented
              aria-label="When"
              value={timing}
              onValueChange={setTiming}
              options={[
                { value: "now", label: "Send now" },
                { value: "later", label: "Send later" },
              ]}
              className="max-w-xs"
            />
            {timing === "later" && (
              <DateTimePicker
                label="Send at"
                value={sendAt}
                onChange={setSendAt}
                className="max-w-sm"
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!ready || reach === 0 || (timing === "later" && !at)}
              onClick={() => setConfirming(true)}
            >
              <Send aria-hidden="true" />
              {timing === "later" ? "Schedule" : "Send"}
            </Button>
            <Button variant="outline" disabled={!ready || testing} onClick={() => void test()}>
              {testing ? "Sending test" : "Send me a test"}
            </Button>
          </div>
        </FieldGroup>

        <EmailPreview draft={draft} />
      </div>

      <ConfirmSend
        open={confirming}
        onOpenChange={setConfirming}
        sending={sending}
        onSend={() => void send()}
        audience={audience}
        reach={reach}
        at={at}
      />
    </>
  );
}
