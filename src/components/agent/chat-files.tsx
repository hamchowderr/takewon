"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useAction, useMutation } from "convex/react";
import type { FileUIPart } from "ai";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Attachment, AttachmentPreview, Attachments } from "@/components/ai-elements/attachments";
import { errorMessage } from "@/lib/catalog";
import { useSendFile } from "@/lib/send-file";
import { useActiveTeam } from "@/lib/team-context";

/**
 * Files attached in the agent chat go to the team's bucket as uploads (Uploads/Chat/, in
 * the Library, starting no automation), never into a database. The message carries only
 * `takewon-file:<upload id>`; the agent reads the file from the bucket when it needs it
 * (packages/agent takewon/chat-files.ts), and the chat shows it from a fresh link.
 */

export const CHAT_FILE_SCHEME = "takewon-file:";

/** What the composer takes: pictures, PDFs and text files the model reads, and videos. */
export const CHAT_ATTACH_ACCEPT =
  "image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/markdown,text/csv,video/mp4,video/quicktime,video/webm";
/** The largest video the chat takes. Bigger ones go in through the Library. */
export const MAX_CHAT_VIDEO_BYTES = 200 * 1024 * 1024;
/** The largest picture, PDF or text file: what the models read (Anthropic's cap). */
export const MAX_CHAT_READ_BYTES = 5 * 1024 * 1024;
export const CHAT_ATTACH_ERRORS = {
  accept: "Attach a picture, a PDF, a text file or a video.",
  max_files: "Attach up to 4 files.",
  max_file_size: "A video can be up to 200 MB here. Bigger ones go in through the Library.",
} as const;

/** The upload a chat file link points at, or null. */
export function chatUploadOf(url: string): string | null {
  return url.startsWith(CHAT_FILE_SCHEME) ? url.slice(CHAT_FILE_SCHEME.length) : null;
}

/** Why a file can't go to the agent, or null when it can. */
export function chatFileProblem(file: { size: number; type: string; name: string }): string | null {
  if (file.type.startsWith("video/")) return null;
  if (file.size > MAX_CHAT_READ_BYTES) {
    return `${file.name} is over 5 MB. Pictures, PDFs and text files can be up to 5 MB.`;
  }
  return null;
}

/**
 * Sends the composer's files to the bucket and hands back the same files as links. Null
 * when one could not be sent (the reason is shown), so the message waits in the box.
 */
export function useStoreChatFiles() {
  const team = useActiveTeam();
  const startUpload = useAction(api.storage.startUpload);
  const sendFile = useSendFile();
  const finishUpload = useMutation(api.storage.finishUpload);
  const removeUpload = useMutation(api.storage.removeUpload);

  return useCallback(
    async (files: FileUIPart[]): Promise<FileUIPart[] | null> => {
      const stored: FileUIPart[] = [];
      for (const part of files) {
        if (chatUploadOf(part.url)) {
          stored.push(part);
          continue;
        }
        const blob = await (await fetch(part.url)).blob();
        const file = new File([blob], part.filename || "Attachment", {
          type: part.mediaType || blob.type,
        });
        const problem = chatFileProblem(file);
        if (problem) {
          toast.error(problem);
          return null;
        }
        let uploadId: Id<"uploads"> | null = null;
        try {
          const started = await startUpload({
            organizationId: team.id,
            fileName: file.name,
            contentType: file.type,
            size: file.size,
            purpose: "chat",
          });
          uploadId = started.uploadId;
          await sendFile(started, file, () => {});
          await finishUpload({ uploadId });
        } catch (caught) {
          if (uploadId) await removeUpload({ uploadId }).catch(() => {});
          toast.error(errorMessage(caught, `${file.name} did not upload.`));
          return null;
        }
        stored.push({ ...part, url: `${CHAT_FILE_SCHEME}${uploadId}` });
      }
      return stored;
    },
    [team.id, startUpload, sendFile, finishUpload, removeUpload],
  );
}

/** A file attached in the chat, shown from a fresh link to its upload. */
export function ChatFile({
  link,
  mediaType,
  filename,
}: {
  link: string;
  mediaType: string;
  filename?: string;
}) {
  const uploadId = chatUploadOf(link);
  const linkFor = useAction(api.storage.linkFor);
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!uploadId) return;
    let live = true;
    linkFor({ uploadId: uploadId as Id<"uploads"> })
      .then((found) => live && setUrl(found))
      // A removed upload stays a labelled chip.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [uploadId, linkFor]);
  if (mediaType.startsWith("video/") && url) {
    return (
      <video
        controls
        playsInline
        src={url}
        className="max-h-64 w-full rounded-lg"
        aria-label={filename ?? "Video"}
      />
    );
  }
  return (
    <Attachments variant="grid">
      <Attachment
        data={{ id: uploadId ?? link, type: "file", url: url ?? "", mediaType, filename }}
      >
        <AttachmentPreview />
      </Attachment>
    </Attachments>
  );
}

/** What a ChatPanel takes to send its attachments to the bucket: spread it on the panel. */
export function useChatFileProps() {
  const storeFiles = useStoreChatFiles();
  return {
    storeFiles,
    attach: {
      accept: CHAT_ATTACH_ACCEPT,
      maxFiles: 4,
      maxFileSize: MAX_CHAT_VIDEO_BYTES,
      errors: CHAT_ATTACH_ERRORS,
    },
  };
}
