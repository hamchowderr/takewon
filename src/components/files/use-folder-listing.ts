"use client";

import { api } from "@convex/_generated/api";
import { useAction, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { errorMessage } from "@/lib/catalog";

import { connectedArgs, type Listing, withDetails } from "./files-entries";

type Storage = ReturnType<typeof useQuery<typeof api.library.storage.get>>;

/**
 * One folder of the team's storage: the last saved listing at once, the bucket's own
 * listing once read, and each file's details as soon as they are known.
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
  const { loaded, setLoaded, failed } = useBucketRead(
    organizationId,
    prefix,
    storage !== undefined && storage !== null,
    version,
  );

  const live = loaded?.prefix === prefix ? loaded.listing : null;
  const listing = useMemo(
    () =>
      withDetails(
        live ?? (saved && storage ? { bucket: storage.bucket ?? "", ...saved, next: null } : null),
        uploads,
        readSince,
      ),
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
    refreshing: !live && !!saved,
    error: failed?.prefix === prefix ? failed.message : null,
    refresh: () => setVersion((current) => current + 1),
    loadMore,
    loadingMore,
  };
}

/** Reads the folder from the bucket itself, again each time `version` changes. */
function useBucketRead(
  organizationId: string,
  prefix: string,
  connected: boolean,
  version: number,
) {
  const list = useAction(api.library.files.list);
  const [loaded, setLoaded] = useState<{ prefix: string; listing: Listing } | null>(null);
  const [failed, setFailed] = useState<{ prefix: string; message: string } | null>(null);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    list({ organizationId, prefix })
      .then((listing) => {
        if (!live) return;
        setLoaded({ prefix, listing });
        setFailed(null);
      })
      .catch((caught) => {
        if (live) {
          setFailed({ prefix, message: errorMessage(caught, "Your storage could not be read.") });
        }
      });
    return () => {
      live = false;
    };
  }, [connected, list, prefix, organizationId, version]);
  return { loaded, setLoaded, failed };
}
