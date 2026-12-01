"use client";

import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";

import { ClientMark } from "@/components/clients/clients-view";
import { Skeleton } from "@/components/ui/skeleton";
import { useActiveTeam } from "@/lib/team-context";

type Listed = NonNullable<ReturnType<typeof useQuery<typeof api.brandKits.list>>>;
type Summary = Omit<Listed["team"], "name">;

function Swatches({ colors }: { colors: string[] }) {
  if (colors.length === 0) {
    return <span className="text-muted-foreground text-sm">No colours</span>;
  }
  return (
    <span className="flex gap-1" aria-label={`Colours ${colors.join(", ")}`}>
      {colors.map((color, index) => (
        <span
          key={`${color}-${index}`}
          className="size-4 rounded-sm ring-1 ring-black/10"
          style={{ backgroundColor: color }}
        />
      ))}
    </span>
  );
}

function KitRow({
  href,
  name,
  kit,
  line,
}: {
  href: string;
  name: string;
  kit: Summary;
  line: string;
}) {
  return (
    <li>
      <Link
        href={href}
        transitionTypes={["nav-forward"]}
        className="group hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl bg-surface p-3 outline-none transition-colors focus-visible:ring-3"
      >
        <ClientMark name={name} logo={kit.logo} color={kit.colors[0] ?? null} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-base font-medium">{name}</span>
          <span className="text-muted-foreground truncate text-sm">{line}</span>
        </span>
        <span className="hidden w-32 sm:block">
          <Swatches colors={kit.colors} />
        </span>
        <span className="text-muted-foreground hidden w-36 truncate text-sm md:block">
          {kit.heading ?? "The Bold Font"}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="text-muted-foreground size-4 transition-transform group-hover:translate-x-0.5"
        />
      </Link>
    </li>
  );
}

const count = (amount: number, one: string, many: string) =>
  `${amount} ${amount === 1 ? one : many}`;

/**
 * Brand: the team's kit, your own and one for each client, both on top of the team's.
 * Every automation and the agent use these by themselves; a client's work uses its kit,
 * and work you pick "Brand: Me" for uses yours. A team of one sees only the team's kit.
 */
export function BrandKitsView() {
  const team = useActiveTeam();
  const kits = useQuery(api.brandKits.list, { organizationId: team.id });
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Brand</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          Your logos, colours, fonts, intro, outro and music, set once. Every automation uses them
          by itself, and work for a client uses that client&apos;s kit.
        </p>
      </div>
      {kits === undefined ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16 rounded-xl" />
          <Skeleton className="h-16 rounded-xl" />
        </div>
      ) : (
        <div className="reveal flex flex-col gap-8">
          <section className="flex flex-col gap-3">
            <h2 className="text-muted-foreground text-sm font-medium">Your team</h2>
            <ul>
              <KitRow
                href="/brand/team"
                name={kits.team.name}
                kit={kits.team}
                line={
                  kits.team.filled === 0
                    ? "Nothing set yet"
                    : `${count(kits.team.filled, "setting", "settings")} set`
                }
              />
            </ul>
          </section>
          {kits.mine && (
            <section className="flex flex-col gap-3">
              <h2 className="text-muted-foreground text-sm font-medium">Just you</h2>
              <ul>
                <KitRow
                  href="/brand/me"
                  name="My Brand Kit"
                  kit={kits.mine}
                  line={
                    kits.mine.filled === 0
                      ? "Uses your team's kit. Used when you pick Brand: Me."
                      : `${count(kits.mine.filled, "setting", "settings")} of your own. Used when you pick Brand: Me.`
                  }
                />
              </ul>
            </section>
          )}
          <section className="flex flex-col gap-3">
            <h2 className="text-muted-foreground text-sm font-medium">Clients</h2>
            {kits.clients.length === 0 ? (
              <p className="text-muted-foreground max-w-prose rounded-xl bg-surface px-4 py-3 text-sm">
                Each client you add gets a kit of its own, holding only what is different from
                yours.{" "}
                <Link href="/clients" className="text-foreground underline underline-offset-4">
                  Add a client
                </Link>
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {kits.clients.map((client) => (
                  <KitRow
                    key={client.clientId}
                    href={`/brand/clients/${client.clientId}`}
                    name={client.name}
                    kit={client}
                    line={
                      client.filled === 0
                        ? "Uses your team's kit"
                        : `${count(client.filled, "setting", "settings")} of its own`
                    }
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
