import { ed25519 } from "@noble/curves/ed25519.js";
import { describe, expect, it } from "vitest";
import {
  KEY_MESSAGES,
  MAX_CLOCK_SKEW_SECONDS,
  PUBLIC_KEYS,
  canonicalJson,
  coversBuild,
  publicKeyFor,
  signKey,
  signRefundList,
  verifyKey,
  verifyRefundList,
  type LicencePayload,
  type RefundListPayload,
} from "../src";
import vectors from "./vectors.json";

// Fixed vectors: the issuing side must produce and accept exactly these strings too.
const keys = { [vectors.kid]: vectors.publicKey };
const issuedAt = vectors.keys.paid.payload.iat;
const now = issuedAt + 60;
const paid = vectors.keys.paid.payload as LicencePayload;

/** Flips one character of the text at `index` to another base64url character. */
function flip(text: string, index: number): string {
  const c = text[index] === "A" ? "B" : "A";
  return text.slice(0, index) + c + text.slice(index + 1);
}

describe("licence key vectors", () => {
  it("uses the RFC 8032 test key pair", () => {
    expect(publicKeyFor(vectors.privateKey)).toBe(vectors.publicKey);
  });

  it("signs each payload to exactly the stored key", () => {
    expect(signKey(paid, vectors.privateKey)).toBe(vectors.keys.paid.key);
    expect(signKey(vectors.keys.registered.payload as LicencePayload, vectors.privateKey)).toBe(
      vectors.keys.registered.key,
    );
    expect(
      signRefundList(vectors.refundList.payload as RefundListPayload, vectors.privateKey),
    ).toBe(vectors.refundList.text);
  });
});

describe("verifyKey", () => {
  it("accepts a paid key offline with only the public key", () => {
    const check = verifyKey(vectors.keys.paid.key, keys, now);
    expect(check).toEqual({ ok: true, licence: paid });
  });

  it("accepts a key with spaces or a line break around it", () => {
    expect(verifyKey(`  ${vectors.keys.paid.key}\n`, keys, now).ok).toBe(true);
  });

  it("refuses the key when any character of the payload or signature changes", () => {
    const key = vectors.keys.paid.key;
    const firstDot = key.indexOf(".");
    const secondDot = key.indexOf(".", firstDot + 1);
    for (let i = firstDot + 1; i < key.length; i++) {
      if (i === secondDot) continue;
      const check = verifyKey(flip(key, i), keys, now);
      expect(check.ok, `character ${i}`).toBe(false);
    }
  });

  it("refuses a key signed by another key pair under a trusted key id", () => {
    const other = "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb";
    const check = verifyKey(signKey(paid, other), keys, now);
    expect(check).toMatchObject({ ok: false, problem: "bad_signature" });
  });

  it("asks for an update when the key id is unknown to this build", () => {
    const check = verifyKey(vectors.keys.paid.key, { newer: vectors.publicKey }, now);
    expect(check).toEqual({ ok: false, problem: "unknown_kid", message: KEY_MESSAGES.unknown_kid });
    expect(KEY_MESSAGES.unknown_kid).toBe(
      "This key is newer than this copy of takewon. Update takewon, then paste it again.",
    );
  });

  it("refuses a key issued more than 5 minutes after this clock", () => {
    const early = issuedAt - MAX_CLOCK_SKEW_SECONDS - 1;
    expect(verifyKey(vectors.keys.paid.key, keys, early)).toMatchObject({
      problem: "issued_in_future",
    });
    expect(verifyKey(vectors.keys.paid.key, keys, issuedAt - MAX_CLOCK_SKEW_SECONDS).ok).toBe(true);
  });

  it("refuses text that is not a key", () => {
    for (const text of [
      "",
      "hello",
      "TKW1.abc",
      "TKW2.a.b",
      `TKW1.${"!".repeat(8)}.${"A".repeat(86)}`,
    ]) {
      expect(verifyKey(text, keys, now)).toMatchObject({ ok: false, problem: "malformed" });
    }
  });

  it("refuses a refund list pasted as a key", () => {
    const asKey = vectors.refundList.text.replace(/^TKWR1/, "TKW1");
    expect(verifyKey(asKey, keys, now).ok).toBe(false);
  });

  it("refuses a correctly signed key with a missing field", () => {
    const rest: Partial<LicencePayload> = { ...paid };
    delete rest.email;
    const key = signKey(rest as LicencePayload, vectors.privateKey);
    expect(verifyKey(key, keys, now)).toMatchObject({ problem: "malformed" });
  });

  it("keeps only feature names this build knows", () => {
    const key = signKey({ ...paid, features: ["sharing", "from_the_future"] }, vectors.privateKey);
    const check = verifyKey(key, keys, now);
    expect(check.ok && check.licence.features).toEqual(["sharing"]);
  });

  it("by default trusts only the production key, not the test key pair", () => {
    expect(Object.keys(PUBLIC_KEYS)).toEqual(["k1"]);
    expect(verifyKey(vectors.keys.paid.key, undefined, now)).toMatchObject({
      problem: "unknown_kid",
    });
  });

  it("ships a production public key that is a valid Ed25519 point", () => {
    expect(() => ed25519.Point.fromHex(PUBLIC_KEYS.k1 as string)).not.toThrow();
  });
});

describe("coversBuild", () => {
  it("covers builds up to and including updatesUntil", () => {
    expect(coversBuild(paid, paid.updatesUntil as number)).toBe(true);
    expect(coversBuild(paid, (paid.updatesUntil as number) + 1)).toBe(false);
  });

  it("covers every build when updatesUntil is null", () => {
    expect(coversBuild({ updatesUntil: null }, Number.MAX_SAFE_INTEGER)).toBe(true);
  });
});

describe("verifyRefundList", () => {
  const listNow = vectors.refundList.payload.iat + 60;

  it("reads the revoked licence ids from a signed list", () => {
    const check = verifyRefundList(vectors.refundList.text, keys, listNow);
    expect(check.ok && [...check.revoked]).toEqual(["lic_test_refunded"]);
  });

  it("refuses a key passed as a refund list", () => {
    const asList = vectors.keys.paid.key.replace(/^TKW1/, "TKWR1");
    expect(verifyRefundList(asList, keys, listNow).ok).toBe(false);
  });

  it("refuses a list with a changed signature", () => {
    const text = vectors.refundList.text;
    expect(verifyRefundList(flip(text, text.length - 5), keys, listNow).ok).toBe(false);
  });
});

describe("canonicalJson", () => {
  it("sorts object keys at every level and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[2,{"y":2,"z":1}]},"b":1}',
    );
  });
});
