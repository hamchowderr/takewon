/**
 * Saving a file from the app. On a computer it downloads. On a phone or tablet that can
 * share files (iPhone, iPad, Android), it opens the share sheet instead, because that is
 * the only place an iPhone offers "Save Video" to Photos or "Save to Files", and a download
 * link to another site's storage does nothing there.
 */

/** Whether this is a touch device whose browser can hand this kind of file to the share sheet. */
export function canShareFile(file: File): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  if (typeof window.matchMedia !== "function" || !window.matchMedia("(pointer: coarse)").matches) {
    return false;
  }
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Downloads the file the way a computer does. */
export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser a moment to start the download before the address is let go.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Shares the file on a phone or tablet, and downloads it everywhere else. Returns how it
 * went: "cancelled" when the person closed the share sheet without picking anything.
 */
export async function saveFile(
  name: string,
  blob: Blob,
): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // The share sheet would not open (it needs a fresh tap): fall back to a download.
    }
  }
  downloadBlob(name, blob);
  return "downloaded";
}

/** Saves several files at once: one share sheet for all of them on a phone, else downloads. */
export async function saveFiles(
  files: { name: string; blob: Blob }[],
): Promise<"shared" | "downloaded" | "cancelled"> {
  const all = files.map(
    ({ name, blob }) => new File([blob], name, { type: blob.type || "application/octet-stream" }),
  );
  if (all.length > 0 && canShareFile(all[0]!) && navigator.canShare({ files: all })) {
    try {
      await navigator.share({ files: all });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  for (const { name, blob } of files) downloadBlob(name, blob);
  return "downloaded";
}
