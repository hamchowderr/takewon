"use client";

import { api } from "@convex/_generated/api";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useDeferredValue, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ItemBadge, ItemList, ItemRow, MetaLine } from "@/components/ui/item-list";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/catalog";
import { dayAndTime, exactly } from "@/lib/when";

import { PagedList, SearchAndFilter, StatusCounts } from "./email-list";
import { OperatorOnly } from "./operator-only";

type Status = "subscribed" | "pending" | "unsubscribed";
type Filter = Status | "all";

const STATUS: Record<Status, { label: string; dot: "green" | "amber" | "grey" }> = {
  subscribed: { label: "Subscribed", dot: "green" },
  pending: { label: "Not confirmed", dot: "amber" },
  unsubscribed: { label: "Unsubscribed", dot: "grey" },
};

const SOURCE: Record<string, string> = {
  signup: "Sign-up form",
  website: "Website",
  settings: "Settings",
  unsubscribe_link: "Unsubscribe link",
  complaint: "Spam report",
  operator: "You",
};

const ACTION: Record<string, string> = {
  requested: "Asked, waiting to confirm",
  given: "Agreed",
  withdrawn: "Stopped",
};

const exact = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });

export function SubscribersView() {
  return (
    <OperatorOnly>
      <Subscribers />
    </OperatorOnly>
  );
}

function Subscribers() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
  const typed = useDeferredValue(search.trim());
  const counts = useQuery(api.team.news.counts, {});
  const { results, status, loadMore } = usePaginatedQuery(
    api.team.news.list,
    { ...(typed ? { search: typed } : {}), ...(filter !== "all" ? { status: filter } : {}) },
    { initialNumItems: 50 },
  );

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Subscribers</h1>
        <p className="text-muted-foreground text-sm text-pretty">
          Everyone who asked for product news, and the record of when and where they agreed. Website
          sign-ups count once they confirm by email.
        </p>
      </div>

      <StatusCounts statuses={STATUS} counts={counts} />

      <SearchAndFilter
        search={search}
        onSearch={setSearch}
        filter={filter}
        onFilter={setFilter}
        options={[
          { value: "all", label: "All" },
          { value: "subscribed", label: "Subscribed" },
          { value: "pending", label: "Not Confirmed" },
          { value: "unsubscribed", label: "Unsubscribed" },
        ]}
      />

      <PagedList
        status={status}
        empty={
          results.length === 0
            ? typed
              ? `No address starts with "${typed}".`
              : "Nobody here yet."
            : null
        }
        onMore={() => loadMore(50)}
      >
        <ItemList label="Subscribers">
          {results.map((row) => (
            <ItemRow
              key={row._id}
              name={row.email}
              onOpen={() => setOpen(row.email)}
              openLabel={`${row.email}, ${STATUS[row.status].label}`}
              meta={
                <MetaLine>
                  {row.name && <span>{row.name}</span>}
                  <span>{row.userId ? "Has an account" : "No account"}</span>
                  <span>From {SOURCE[row.source] ?? row.source}</span>
                  <span title={exactly(row.updatedAt)}>Changed {dayAndTime(row.updatedAt)}</span>
                </MetaLine>
              }
              badges={
                <ItemBadge dot={STATUS[row.status].dot}>{STATUS[row.status].label}</ItemBadge>
              }
            />
          ))}
        </ItemList>
      </PagedList>

      <Sheet open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {open && <Consent email={open} />}
        </SheetContent>
      </Sheet>
    </>
  );
}

function Consent({ email }: { email: string }) {
  const history = useQuery(api.team.news.history, { email });
  const stopFor = useMutation(api.team.news.stopFor);
  const subscribed = history?.[0] && history[0].action !== "withdrawn";
  const stop = async () => {
    try {
      if (await stopFor({ email })) toast.success(`${email} won't get product news.`);
    } catch (error) {
      toast.error(errorMessage(error, "That didn't work. Try again."));
    }
  };
  return (
    <>
      <SheetHeader>
        <SheetTitle className="break-all">{email}</SheetTitle>
        <SheetDescription>
          Every time this address agreed to or stopped product news.
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 px-4 pb-6">
        {history === undefined ? (
          <Skeleton className="h-32 rounded-xl" />
        ) : (
          <ol className="flex flex-col gap-5">
            {history.map((row) => (
              <li key={row._id} className="flex flex-col gap-1">
                <span className="text-sm font-medium">
                  {ACTION[row.action]} · {SOURCE[row.source] ?? row.source}
                </span>
                <span className="text-muted-foreground text-sm">{exact.format(row.at)}</span>
                {row.wording && (
                  <span className="bg-muted rounded-lg px-3 py-2 text-sm">
                    &ldquo;{row.wording}&rdquo;
                  </span>
                )}
                {row.userAgent && (
                  <span className="text-muted-foreground truncate text-xs">{row.userAgent}</span>
                )}
              </li>
            ))}
          </ol>
        )}
        {subscribed && (
          <Button variant="outline" size="sm" className="self-start" onClick={() => void stop()}>
            Stop product news for this address
          </Button>
        )}
      </div>
    </>
  );
}
