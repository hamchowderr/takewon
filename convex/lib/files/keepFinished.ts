// Copies a finished run's files into the team's folder with readable names, and writes the
// ad files list beside them.
import { freeName, keyOfUrl, nameProblem, platformFolder } from "@takewon/automation-core";
import type { Doc } from "../../_generated/dataModel";
import { type Bucket, bucketOf, copyObject, listObjects, putText } from "../bucket";
import { fileKindOf } from "../packages";
import { AD_FILES_NAME, type AdFile, adFilesCsv, adFolder, takeFolder } from "../adFiles";
import { copiedBefore } from "../keptCopies";
import { FINISHED_FOLDER, endingOf } from "../teamFiles";

/** A finished run's files, as fileRecords.finishedOfRun gives them. */
export type FinishedOfRun = {
  organizationId: string;
  automationName: string;
  /** The client's folder when the automation was for a client, such as "Clients/Acme/". */
  deliveryFolder: string | null;
  /** Who filmed it, when a step of the automation names a creator. */
  creator: string | null;
  files: FinishedFile[];
};

type FinishedFile = { link: string; name: string; label: string | null; platform: string | null };

/** What was kept: where each run file is now, every key written, and keys no run links to. */
export type KeptFiles = {
  placed: { link: string; key: string }[];
  kept: string[];
  extra: string[];
};

/** The folder a run's files go into: the client's folder or Finished/, then the automation. */
export function finishedFolder(found: Pick<FinishedOfRun, "automationName" | "deliveryFolder">) {
  const folderName = (found.automationName.trim() || "Automation").replace(/[/\\]/g, "-");
  return `${found.deliveryFolder ?? FINISHED_FOLDER}${nameProblem(folderName) ? "Automation" : folderName}/`;
}

/** The file's name with its ending, made safe for a folder. */
export function wantedName(name: string, ending: string): string {
  const full = name.toLowerCase().endsWith(ending) ? name : `${name}${ending}`;
  return full.replace(/[/\\]/g, "-");
}

type Keeping = {
  found: FinishedOfRun;
  config: Bucket;
  whole: Bucket;
  address: { endpoint: string; bucket: string; publicUrl?: string };
  folder: string;
  taken: Set<string>;
  takenOf: (where: string) => Promise<Set<string>>;
  done: KeptFiles;
  adFiles: AdFile[];
  /** Started again after a backend restart: copies the first try made are used as they are. */
  again: boolean;
};

/** Copies one file in, unless it is in the team's folder already or not this team's. */
async function keepOne(keeping: Keeping, file: FinishedFile): Promise<void> {
  const { found, config, whole, done } = keeping;
  const from = keyOfUrl(keeping.address, file.link);
  if (from === null) return;
  // Already in this team's folder: nothing to copy.
  if (from.startsWith(config.root)) {
    done.placed.push({ link: file.link, key: from.slice(config.root.length) });
    return;
  }
  // In another team's folder: not this team's to copy.
  if (from.startsWith("teams/")) return;
  // A clip made for one platform goes in that platform's folder, such as
  // Instagram/Reels/, unless the automation delivers to a client's folder.
  const onPlatform = found.deliveryFolder ? null : platformFolder(file.platform);
  const into = onPlatform ?? keeping.folder;
  const names = onPlatform ? await keeping.takenOf(onPlatform) : keeping.taken;
  // Ad files go in a folder per creator, then per shape, such as Jane/9x16/.
  const sub = onPlatform ? "" : adFolder(file.label, found.creator);
  const wanted = wantedName(file.name, endingOf(from));
  const copied = keeping.again
    ? await copiedBefore(config, whole, from, `${into}${sub}`, wanted)
    : null;
  const name = copied ?? freeName(wanted, (candidate) => names.has(`${sub}${candidate}`));
  names.add(`${sub}${name}`);
  try {
    if (!copied) await copyObject(whole, from, `${config.root}${into}${sub}${name}`);
    done.kept.push(`${into}${sub}${name}`);
    done.placed.push({ link: file.link, key: `${into}${sub}${name}` });
    // Hook and body takes are raw footage for ads, not ads, and thumbnails are pictures
    // for a video, so neither is listed.
    if (file.label && !takeFolder(file.label) && fileKindOf(name) !== "image") {
      keeping.adFiles.push({ name, folder: sub, label: file.label, creator: found.creator });
    }
  } catch {
    // Left where the toolkit put it; the run still links to it there.
  }
}

/** A list of the ad files beside them, ready to fill in and take to an ads manager. */
async function writeAdList(keeping: Keeping): Promise<void> {
  const { config, folder, done } = keeping;
  // Started again: the list the first try wrote is written over, not added to.
  const listName =
    keeping.again && keeping.taken.has(AD_FILES_NAME)
      ? AD_FILES_NAME
      : freeName(AD_FILES_NAME, (candidate) => keeping.taken.has(candidate));
  try {
    await putText(
      config,
      `${folder}${listName}`,
      adFilesCsv(keeping.adFiles),
      "text/csv; charset=utf-8",
    );
    done.kept.push(`${folder}${listName}`);
    done.extra.push(`${folder}${listName}`);
  } catch {
    // The files are kept all the same; only the list is missing.
  }
}

/** Copies the run's files into the team's folder. Nothing is kept without storage. */
export async function keepFinishedFiles(
  connection: Doc<"toolkitConnections"> | null,
  found: FinishedOfRun,
  again = false,
): Promise<KeptFiles> {
  const done: KeptFiles = { placed: [], kept: [], extra: [] };
  const storage = connection?.storage;
  if (!connection || !storage?.endpoint) return done;
  const config = await bucketOf(connection);
  // Names already used in each folder files go into, read once per folder.
  const takenIn = new Map<string, Set<string>>();
  const takenOf = async (where: string) => {
    let names = takenIn.get(where);
    if (!names) {
      names = new Set(
        (await listObjects(config, where, 1)).map((object) => object.key.slice(where.length)),
      );
      takenIn.set(where, names);
    }
    return names;
  };
  const folder = finishedFolder(found);
  const keeping: Keeping = {
    found,
    config,
    whole: { ...config, root: "" },
    address: {
      endpoint: storage.endpoint,
      bucket: storage.bucket,
      ...(storage.publicUrl ? { publicUrl: storage.publicUrl } : {}),
    },
    folder,
    taken: await takenOf(folder),
    takenOf,
    done,
    adFiles: [],
    again,
  };
  for (const file of found.files) await keepOne(keeping, file);
  if (keeping.adFiles.length > 0) await writeAdList(keeping);
  return done;
}
