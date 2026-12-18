import { audioAlign } from "./audio/align";
import { audioBeats } from "./audio/beats";
import { audioConcatenate } from "./audio/concatenate";
import { codeExecutePython } from "./code/execute-python";
import { ffmpegCompose } from "./ffmpeg/compose";
import { imageScreenshotWebpage } from "./image/screenshot-webpage";
import { imageToVideo } from "./image/to-video";
import { mediaConvert } from "./media/convert";
import { mediaDownload } from "./media/download";
import { mediaGenerateAss } from "./media/generate-ass";
import { mediaCheck } from "./media/check";
import { mediaLook } from "./media/look";
import { mediaMetadata } from "./media/metadata";
import { mediaSilenceDetect } from "./media/silence-detect";
import { mediaToMp3 } from "./media/to-mp3";
import { mediaTranscribe } from "./media/transcribe";
import { storageUploadGcp } from "./storage/upload-gcp";
import { storageUploadS3 } from "./storage/upload-s3";
import { videoCaption } from "./video/caption";
import { videoBackground } from "./video/background";
import { videoConcatenate } from "./video/concatenate";
import { videoCut } from "./video/cut";
import { videoCutout } from "./video/cutout";
import { videoMotion } from "./video/motion";
import { videoReframe } from "./video/reframe";
import { videoScreens } from "./video/screens";
import { videoSplit } from "./video/split";
import { videoSyncCheck } from "./video/sync-check";
import { videoThumbnail } from "./video/thumbnail";
import { videoTrim } from "./video/trim";

export const steps = [
  audioAlign,
  audioBeats,
  audioConcatenate,
  codeExecutePython,
  ffmpegCompose,
  imageScreenshotWebpage,
  imageToVideo,
  mediaConvert,
  mediaDownload,
  mediaGenerateAss,
  mediaMetadata,
  mediaSilenceDetect,
  mediaToMp3,
  mediaTranscribe,
  storageUploadGcp,
  storageUploadS3,
  videoBackground,
  videoCaption,
  videoConcatenate,
  videoCut,
  videoReframe,
  videoSplit,
  videoThumbnail,
  videoTrim,
] as const;

/** Steps the runner sends for other steps; never shown in a step list. */
export const hiddenSteps = [
  mediaCheck,
  mediaLook,
  videoCutout,
  videoMotion,
  videoScreens,
  videoSyncCheck,
] as const;

export {
  audioBeats,
  audioConcatenate,
  codeExecutePython,
  ffmpegCompose,
  imageScreenshotWebpage,
  imageToVideo,
  mediaConvert,
  mediaDownload,
  mediaCheck,
  mediaGenerateAss,
  mediaLook,
  mediaMetadata,
  mediaSilenceDetect,
  mediaToMp3,
  mediaTranscribe,
  storageUploadGcp,
  storageUploadS3,
  videoBackground,
  videoCaption,
  videoConcatenate,
  videoCut,
  videoCutout,
  videoMotion,
  videoReframe,
  videoScreens,
  videoSplit,
  videoSyncCheck,
  videoThumbnail,
  videoTrim,
};
export {
  BLOCK_FIELD_KINDS,
  type BlockFieldKind,
  type BlockFieldValue,
  blockSchema,
  TOOLKIT_SOUNDS,
  type ToolkitBlock,
  type ToolkitSound,
} from "./video/motion";
