import { describe, expect, test } from "vitest";
import { captionSetupText, NO_CAPTION_SETUP, tidyCaptionSetup } from "./captions";
import {
  DETECT_LANGUAGE,
  isSpokenLanguage,
  SPOKEN_LANGUAGES,
  spokenLanguageOf,
  withSpokenLanguage,
} from "./spoken-language";

const TALK = { media_url: "https://r2.example/talk.mp4" };

describe("spokenLanguageOf", () => {
  test("is English until a team picks another", () => {
    expect(spokenLanguageOf(undefined)).toBe("en");
    expect(spokenLanguageOf("de")).toBe("de");
  });

  test("is nothing when the team has it detected", () => {
    expect(spokenLanguageOf(DETECT_LANGUAGE)).toBeNull();
  });
});

describe("withSpokenLanguage", () => {
  test("tells a transcribe step the team's language", () => {
    expect(withSpokenLanguage("media-transcribe", TALK, "ja")).toEqual({ ...TALK, language: "ja" });
  });

  test("keeps a language the step set, even detect", () => {
    expect(withSpokenLanguage("media-transcribe", { ...TALK, language: "auto" }, "ja")).toEqual({
      ...TALK,
      language: "auto",
    });
  });

  test("fills a blank language", () => {
    expect(withSpokenLanguage("media-transcribe", { ...TALK, language: "" }, undefined)).toEqual({
      ...TALK,
      language: "en",
    });
  });

  test("leaves a caption step that already has the words", () => {
    const heard = { video_url: TALK.media_url, segments: [] };
    expect(withSpokenLanguage("video-caption", heard, "ja")).toEqual(heard);
  });

  test("leaves steps that hear nothing", () => {
    expect(withSpokenLanguage("media-to-mp3", TALK, "ja")).toEqual(TALK);
  });
});

describe("the list of languages", () => {
  test("holds each of the speech model's 100 codes once", () => {
    const codes = SPOKEN_LANGUAGES.map((language) => language.code);
    expect(new Set(codes).size).toBe(100);
    expect(isSpokenLanguage("cy")).toBe(true);
    expect(isSpokenLanguage("pt-BR")).toBe(false);
  });

  test("is in order by name", () => {
    const names = SPOKEN_LANGUAGES.map((language) => language.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});

describe("the team's caption setup", () => {
  test("keeps a language the speech model knows", () => {
    const tidied = tidyCaptionSetup({ ...NO_CAPTION_SETUP, language: "auto" });
    expect(tidied).toEqual({ ok: true, setup: { ...NO_CAPTION_SETUP, language: "auto" } });
  });

  test("refuses one it does not", () => {
    expect(tidyCaptionSetup({ ...NO_CAPTION_SETUP, language: "klingon" })).toMatchObject({
      ok: false,
    });
  });

  test("tells the agent which language videos are heard in", () => {
    expect(captionSetupText(NO_CAPTION_SETUP)).toMatch(/heard as English/);
    expect(captionSetupText({ ...NO_CAPTION_SETUP, language: "auto" })).toMatch(/detected/);
  });
});
