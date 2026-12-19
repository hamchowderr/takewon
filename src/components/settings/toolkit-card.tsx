"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useQuery } from "convex/react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { siCloudflare, siCoolify, siHostinger } from "simple-icons";
import { toast } from "sonner";

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from "@/components/ai-elements/code-block";
import { ConnectToolkitForm, FORK_REPO } from "@/components/onboarding/connect-toolkit-form";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { useActiveTeam } from "@/lib/team-context";
import {
  AGENT_CONNECTORS,
  RECOMMENDED_SETUP,
  TOOLKIT_IMAGE,
  toolkitAgentPrompt,
} from "@/lib/toolkit-agent-prompt";

import { OpenInAiApps } from "./ai-apps";
import { RunsSettings } from "./runs-settings";
import { SettingRow, SettingsSection } from "./settings-shell";

const COMPOSE_GUIDE = `${FORK_REPO}/blob/main/docker-compose.md`;

type Connection = {
  _id: Id<"toolkitConnections">;
  ours: boolean;
  baseUrl: string;
  apiKeyHint: string;
  status: "ok" | "failing";
  buildNumber: string | null;
  bucket: string | null;
  lastCheckedAt: number;
  lastError: string | null;
};

/**
 * The toolkit doing the team's media work. Ours by default on a copy that lends one, with
 * nothing to set up; any team can point at its own instead (the Otaku Solutions fork, run on
 * its own server or always-on machine), and go back to ours. One toolkit at a time.
 */
export function ToolkitCard() {
  const team = useActiveTeam();
  const connections = useQuery(api.integrations.toolkitConnections.list, {
    organizationId: team.id,
  });
  const offersOurs = useQuery(api.integrations.toolkitConnections.offersOurs, {
    organizationId: team.id,
  });
  const settings = useQuery(api.team.teamSettings.get, { organizationId: team.id });
  const operator = useQuery(api.team.operator.me, {});
  const [opened, setOpened] = useState(false);

  if (connections === undefined || offersOurs === undefined || settings === undefined) {
    return <Skeleton className="h-40 w-full rounded-xl" />;
  }
  const connection: Connection | undefined = connections[0];
  const manager = settings.canEdit;
  const ownOpen = opened || (!connection && !offersOurs);
  // Whoever runs this copy is on the toolkit they lend everyone: they look after that one,
  // and their team has no reason to move to another.
  const runsIt = operator === true && connection?.ours === true;
  // Runs settings belong to whoever runs the toolkit. A team on ours uses the platform's.
  const ownsRuns = connection ? !connection.ours || runsIt : !offersOurs;

  return (
    <div className="flex flex-col gap-10">
      <InUse
        connection={connection}
        offersOurs={offersOurs}
        manager={manager}
        details={runsIt || connection?.ours === false}
      />

      {ownsRuns && <RunsSettings />}

      {manager && !runsIt && (
        <SettingsSection
          title={
            connection && !connection.ours ? "Use A Different Toolkit" : "Use Your Own Toolkit"
          }
          description="Run the toolkit yourself, on your own server or an always-on machine, and the media work and your files stay on it."
          data-testid="own-toolkit"
        >
          {ownOpen ? (
            <OwnToolkit
              onDone={() => {
                toast.success("You're on your own toolkit now.");
                setOpened(false);
              }}
              onCancel={connection || offersOurs ? () => setOpened(false) : undefined}
            />
          ) : (
            <div>
              <Button variant="outline" onClick={() => setOpened(true)}>
                Use Your Own Toolkit
              </Button>
            </div>
          )}
        </SettingsSection>
      )}
    </div>
  );
}

/** The In Use part: the toolkit's status card, or what to do while there is none. */
function InUse({
  connection,
  offersOurs,
  manager,
  details,
}: {
  connection: Connection | undefined;
  offersOurs: boolean;
  manager: boolean;
  details: boolean;
}) {
  if (connection) {
    return (
      <Status connection={connection} offersOurs={offersOurs} manager={manager} details={details} />
    );
  }
  return (
    <SettingsSection title="In Use">
      {offersOurs ? (
        <UseOurs label="Not Connected Yet" manager={manager} />
      ) : (
        <SettingRow
          label="No Toolkit Yet"
          description="Automations start once a toolkit is connected below."
        />
      )}
    </SettingsSection>
  );
}

const checkedAt = (at: number) =>
  at
    ? new Date(at).toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Not yet";

type Fact = [string, React.ReactNode];

/** What the status card lists: when it was checked, and for those who look after it, the rest. */
export function toolkitFacts(connection: Connection, details: boolean): Fact[] {
  const checked: Fact = ["Last Checked", checkedAt(connection.lastCheckedAt)];
  if (!details) return [checked];
  const key: Fact[] = connection.ours ? [] : [["Key", `Ends ${connection.apiKeyHint}`]];
  return [
    checked,
    [
      "Address",
      <span key="address" className="font-mono break-all">
        {connection.baseUrl}
      </span>,
    ],
    ...key,
    ["Build", connection.buildNumber ?? "Not known yet"],
    ["Files Go To", connection.bucket ? `The ${connection.bucket} bucket` : "Not known yet"],
  ];
}

/** The line under the card's title: who runs the toolkit and what that means. */
export function statusNote(ours: boolean, details: boolean): string {
  if (!ours) return "Run by your team. The media work and your files stay on it.";
  return details
    ? "Lent to every team on this copy of takewon. Only you see its details."
    : "We run the toolkit, keep it updated and store your files. Nothing to set up.";
}

function StatusLight({
  ok,
  details,
  checking,
  onRecheck,
}: {
  ok: boolean;
  details: boolean;
  checking: boolean;
  onRecheck: () => Promise<void>;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex items-center gap-2 text-sm">
        <span
          aria-hidden="true"
          className={
            ok ? "size-2 rounded-full bg-emerald-500" : "bg-destructive size-2 rounded-full"
          }
        />
        {ok ? "Working" : "Not Answering"}
      </span>
      {details && (
        <Button size="sm" variant="outline" disabled={checking} onClick={() => void onRecheck()}>
          {checking ? "Checking" : "Check Again"}
        </Button>
      )}
    </div>
  );
}

function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {facts.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-muted-foreground text-xs">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The toolkit in use, as one status card: whether it is working, when it was last checked,
 * and (for a team's own toolkit, or for whoever runs ours) its address, key, build and
 * bucket. A customer on ours sees no address or key: there is nothing for them to set.
 */
function Status({
  connection,
  offersOurs,
  manager,
  details,
}: {
  connection: Connection;
  offersOurs: boolean;
  manager: boolean;
  details: boolean;
}) {
  const { checking, onRecheck } = useRecheck(
    connection._id,
    connection.ours ? "The toolkit you run is working." : "Your toolkit is working.",
  );
  const ok = connection.status === "ok";
  const error = ok ? null : connection.lastError;
  const canGoBack = !connection.ours && offersOurs && manager;
  return (
    <section
      aria-label="Toolkit in Use"
      className="bg-surface flex flex-col gap-5 rounded-xl p-5"
      data-testid={connection.ours && details ? "toolkit-you-run" : undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-base font-medium">
            {connection.ours ? "Ours, Run for You" : "Your Own Toolkit"}
          </h2>
          <p className="text-muted-foreground text-sm text-pretty">
            {statusNote(connection.ours, details)}
          </p>
        </div>
        <StatusLight ok={ok} details={details} checking={checking} onRecheck={onRecheck} />
      </div>
      <FactList facts={toolkitFacts(connection, details)} />
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      {canGoBack && <UseOurs label="Or Go Back to Ours" manager={manager} />}
    </section>
  );
}

/** Checks a toolkit again, saying how it went. */
function useRecheck(connectionId: Id<"toolkitConnections">, working: string) {
  const recheck = useAction(api.integrations.toolkitConnections.recheck);
  const [checking, setChecking] = useState(false);
  async function onRecheck() {
    setChecking(true);
    try {
      const result = await recheck({ connectionId });
      if (result.ok) toast.success(working);
      else toast.error("The toolkit did not pass the check.");
    } catch (caught) {
      toast.error(errorMessage(caught, "The check could not run. Try again in a moment."));
    } finally {
      setChecking(false);
    }
  }
  return { checking, onRecheck };
}

/** Puts the team on the toolkit we run, in place of any other. */
function UseOurs({ label, manager }: { label: string; manager: boolean }) {
  const team = useActiveTeam();
  const connectOurs = useAction(api.integrations.toolkitConnections.connectOurs);
  const [busy, setBusy] = useState(false);

  async function onUse() {
    setBusy(true);
    try {
      const result = await connectOurs({ organizationId: team.id });
      if (result.ok) toast.success("You're on our toolkit.");
      else if (result.reason === "busy") toast.error(result.detail);
      else toast.error("Our toolkit did not answer just now. Try again in a minute.");
    } catch (caught) {
      toast.error(errorMessage(caught, "Our toolkit did not answer just now."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingRow
      label={label}
      description="We run the toolkit, keep it updated and store your files."
    >
      {manager && (
        <Button size="sm" disabled={busy} onClick={() => void onUse()}>
          {busy ? "Connecting" : "Use Ours"}
        </Button>
      )}
    </SettingRow>
  );
}

/**
 * Running your own: a prompt for the team's own AI agent to set it up, the setup we run
 * ours on, the steps by hand, then its address and key, tested before it is saved.
 */
function OwnToolkit({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const team = useActiveTeam();
  return (
    <div className="flex flex-col gap-8">
      <AgentPrompt />
      <AgentConnectors />
      <RecommendedSetup />
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">Or Do It Yourself</h3>
        <ol className="text-muted-foreground flex list-decimal flex-col gap-3 pl-5 text-sm">
          <li>
            <span className="text-foreground font-medium">Run the toolkit.</span> Use the Otaku
            Solutions version of the NCA Toolkit, free and open source:{" "}
            <a
              className="text-foreground inline-flex items-center gap-0.5 underline underline-offset-4"
              href={FORK_REPO}
              target="_blank"
              rel="noreferrer"
            >
              github.com/hamchowderr/no-code-architects-toolkit
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </a>
            . Its ready-built image is{" "}
            <span className="text-foreground font-mono">{TOOLKIT_IMAGE}</span>. Run it with Docker
            or Coolify on a server, or on a computer that stays on, following{" "}
            <a
              className="text-foreground underline underline-offset-4"
              href={COMPOSE_GUIDE}
              target="_blank"
              rel="noreferrer"
            >
              the Docker guide
            </a>
            .
          </li>
          <li>
            <span className="text-foreground font-medium">Give it storage.</span> Uploads and
            finished files go to the toolkit&apos;s own bucket. Any S3-style storage works, such as
            Cloudflare R2, Backblaze B2, DigitalOcean Spaces or Amazon S3: set S3_ENDPOINT_URL,
            S3_BUCKET_NAME, S3_ACCESS_KEY, S3_SECRET_KEY and S3_REGION on the toolkit, and let the
            bucket take uploads from this dashboard (CORS for PUT, GET and HEAD with the
            Content-Type header, exposing ETag).
          </li>
          <li>
            <span className="text-foreground font-medium">Pick a key.</span> Set API_KEY on the
            toolkit to a long random value, then put its address and that key below. We test both,
            and its storage, before switching you over.
          </li>
        </ol>
      </div>
      <ConnectToolkitForm organizationId={team.id} onConnected={onDone} />
      {onCancel && (
        <div>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

const noChange = () => () => {};

/** This dashboard's address, which the bucket must accept uploads from. */
function useDashboardAddress(): string {
  return useSyncExternalStore(
    noChange,
    () => window.location.origin,
    () => "",
  );
}

/** One prompt for any AI agent: installs, updates or replaces the team's toolkit. */
function AgentPrompt() {
  const prompt = toolkitAgentPrompt(useDashboardAddress());
  return (
    <div className="flex flex-col gap-3" data-testid="agent-prompt">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Have Your AI Agent Do It</h3>
        <p className="text-muted-foreground text-sm">
          Run it in Claude Code, Codex or Cursor on a computer that can reach your server, or open
          it in Claude or ChatGPT. It installs the toolkit, updates the one you run, or replaces one
          that is not ours, then gives you the address and key to put below.
        </p>
      </div>
      <CodeBlock
        code={prompt}
        language="markdown"
        className="[&_pre]:max-h-72 [&_pre]:overflow-auto [&_pre]:text-xs [&_pre]:leading-relaxed [&_pre]:whitespace-pre-wrap"
      >
        <CodeBlockHeader>
          <CodeBlockTitle>Prompt for your AI agent</CodeBlockTitle>
          <CodeBlockActions>
            <OpenInAiApps
              prompt={prompt}
              trigger={
                <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs">
                  Open in
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </Button>
              }
            />
            <CodeBlockCopyButton
              aria-label="Copy Prompt"
              onError={() => toast.error("Copy the prompt by hand: the browser did not allow it.")}
            />
          </CodeBlockActions>
        </CodeBlockHeader>
      </CodeBlock>
    </div>
  );
}

const CONNECTOR_LOGOS = { cloudflare: siCloudflare, coolify: siCoolify, hostinger: siHostinger };

/** The providers' own connectors, so the agent does the setup and the team only signs in. */
function AgentConnectors() {
  return (
    <div className="flex flex-col gap-3" data-testid="agent-connectors">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Connectors that let your agent do it for you</h3>
        <p className="text-muted-foreground text-sm">
          Add these to your agent and it makes the bucket, the address and the toolkit itself. You
          only sign in, approve, and pay for a server if you need one. The prompt asks your agent to
          add them, and to tell you how when it can&apos;t.
        </p>
      </div>
      <ul className="flex flex-col gap-4 text-sm">
        {AGENT_CONNECTORS.map((connector) => {
          const logo = CONNECTOR_LOGOS[connector.id];
          return (
            <li key={connector.id} className="flex gap-3">
              <svg
                viewBox="0 0 24 24"
                fill={`#${logo.hex}`}
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              >
                <path d={logo.path} />
              </svg>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="font-medium">
                  {connector.name}
                  <span className="text-muted-foreground font-normal"> · {connector.when}</span>
                </p>
                <p className="text-muted-foreground">{connector.does}</p>
                <p className="text-muted-foreground">{connector.access}</p>
                <code className="text-xs break-all">{connector.url}</code>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** What our own toolkit runs on, the setup we recommend. */
function RecommendedSetup() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium">Recommended Setup</h3>
        <p className="text-muted-foreground text-sm">
          The same setup our own toolkit runs on. The prompt above uses it.
        </p>
      </div>
      <dl className="flex flex-col gap-3 text-sm">
        {RECOMMENDED_SETUP.map((item) => (
          <div key={item.label} className="flex flex-col gap-0.5">
            <dt className="font-medium">{item.label}</dt>
            <dd className="text-muted-foreground break-words">{item.detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
