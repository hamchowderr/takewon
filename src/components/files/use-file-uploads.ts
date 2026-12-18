"use client";

import { api } from "@convex/_generated/api";
import { useAction, useMutation } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { inDesktopApp } from "@/lib/desktop";
import {
  pageSendables,
  pickSendables,
  type Sendable,
  useSendFile,
  useSendFromDisk,
  sendEach,
} from "@/lib/send-file";

/** Uploads into one folder, one file at a time, with each file's progress. */
export function useFileUploads(organizationId: string, prefix: string, refresh: () => void) {
  const startUpload = useAction(api.library.files.startUpload);
  const finishUpload = useMutation(api.library.storage.finishUpload);
  const removeUpload = useMutation(api.library.storage.removeUpload);
  const sendFile = useSendFile();
  // In the desktop app the Upload button opens the computer's own picker and sends from
  // disk, like the Library's: big files go up in parts and a stopped one can carry on.
  const fromDisk = useSendFromDisk();
  const [desktop] = useState(inDesktopApp);
  const [inFlight, setInFlight] = useState<Record<string, { name: string; percent: number }>>({});
  const input = useRef<HTMLInputElement>(null);

  async function choose() {
    const files = await pickSendables(desktop, input, fromDisk);
    if (files) await sendAll(files);
  }

  function upload(files: FileList | File[]) {
    return sendAll(pageSendables(files, sendFile));
  }

  function sendAll(files: Sendable[]) {
    return sendEach(files, {
      start: (file) =>
        startUpload({
          organizationId,
          prefix,
          fileName: file.name,
          contentType: file.type,
          size: file.size,
        }),
      finish: (uploadId) => finishUpload({ uploadId }),
      remove: (uploadId) => removeUpload({ uploadId }),
      setInFlight,
      onSent: refresh,
      onStopped: (name) => toast.error(`${name} stopped part way. Carry it on from the Library.`),
    });
  }

  return { input, active: Object.entries(inFlight), choose, upload };
}
