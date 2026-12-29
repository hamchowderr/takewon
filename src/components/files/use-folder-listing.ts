"use client";

import { api } from "@convex/_generated/api";
import { useAction, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { connectedArgs, type Listing, withDetails } from "./files-entries";

type Storage = ReturnType<typeof useQuery<typeof api.library.storage.get>>;

/**
 * A folder read from the bucket this recently is shown as saved, without reading it again:
 * going back and forth between folders costs no bucket reads. Changes made here, and the
 * Refresh button, always read it again.
 */
const FRESH_FOR_MS = 60_000;

/**
 * One folder of the team's storage: the last saved listing at once, the bucket's own
 * listing once read (only when the saved one is older than FRESH_FOR_MS, or on refresh),
 * and each file's details as soon as they are known.
 */
export function useFolderListing(organizationId: string, prefix: string, storage: Storage) {
  // Live, so a file's details appear as soon as they are read, without reading the folder again.
  const uploads = useQuery(api.library.storage.listUploads, connectedArgs(storage, organizationId));
  // Also live: details of files that did not come through this app, as each is read.
  const readSince = useQuery(
    api.library.files.detailsIn,
    storage ? { organizationId, prefix } : "skip",
  );
  // The folder as it was last read, shown at once while the bucket is read again.
  const saved = useQuery(
    api.library.files.savedListing,
    storage ? { organizationId, prefix } : "skip",
  );
  const list = useAction(api.library.files.list);

  const [version, setVersion] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const { loaded, setLoaded, failed, reading } = useBucketRead(
    organizationId,
    prefix,
    !!storage,
    version,
    savedAt(saved),
  );

  const live = loaded?.prefix === prefix ? loaded.listing : null;
  const listing = useMemo(
    () => withDetails(live ?? savedAsListing(saved, storage), uploads, readSince),
    [live, saved, storage, uploads, readSince],
  );

  /** Reads the next page of a long folder onto the end of this one. */
  async function loadMore() {
    if (!listing?.next) return;
    setLoadingMore(true);
    try {
      const more = await list({ organizationId, prefix, token: listing.next });
      setLoaded({
        prefix,
        listing: {
          bucket: more.bucket,
          folders: [...listing.folders, ...more.folders],
          files: [...listing.files, ...more.files],
          next: more.next,
        },
      });
    } catch {
      toast.error("The rest of this folder could not be read.");
    } finally {
      setLoadingMore(false);
    }
  }

  return {
    listing,
    live,
    // Still reading the bucket, with the last listing on screen.
    refreshing: reading && !!listing,
    error: failed?.prefix === prefix ? failed.message : null,
    refresh: () => setVersion((current) => current + 1),
    loadMore,
    loadingMore,
  };
}

type Saved = ReturnType<typeof useQuery<typeof api.library.files.savedListing>>;

/** When the saved listing was read: undefined while loading, null when nothing is saved. */
function savedAt(saved: Saved): number | null | undefined {
  return saved === undefined ? undefined : (saved?.readAt ?? null);
}

/** The saved listing in the shape the bucket's own listing has. */
function savedAsListing(saved: Saved, storage: Storage): Listing | null {
  return saved && storage ? { bucket: storage.bucket ?? "", ...saved, next: null } : null;
}

/**
 * Reads the folder from the bucket itself, once the saved listing's age is known: when it
 * is older than FRESH_FOR_MS (or missing) as the folder is opened, and again each time
 * `version` changes. `savedAt` is undefined while still loading, null when nothing is saved.
 */
function useBucketRead(
  organizationId: string,
  prefix: string,
  connected: boolean,
  version: number,
  savedAt: number | null | undefined,
) {
  const list = useAction(api.library.files.list);
  const [loaded, setLoaded] = useState<{ prefix: string; listing: Listing } | null>(null);
  const [failed, setFailed] = useState<{ prefix: string; message: string } | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const now = useClock();
  const key = `${organizationId}|${prefix}|${version}`;
  const stale = savedAt === null || (savedAt !== undefined && now - savedAt >= FRESH_FOR_MS);
  // Read at most once per folder and refresh: the read saves the listing, which then looks
  // fresh, and must not start another read.
  const wanted =
    connected && savedAt !== undefined && (version > 0 || stale) && tried !== key ? key : null;
  useEffect(() => {
    if (!wanted) return;
    list({ organizationId, prefix })
      .then((listing) => {
        setLoaded({ prefix, listing });
        setFailed(null);
      })
      .catch((caught) => {
        setFailed({ prefix, message: errorMessage(caught, "Your storage could not be read.") });
      })
      .finally(() => setTried(wanted));
  }, [wanted, list, prefix, organizationId]);
  return { loaded, setLoaded, failed, reading: wanted !== null };
}

/** The time, to within 15 seconds: enough to judge a saved listing's age by. */
function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
