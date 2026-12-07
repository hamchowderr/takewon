import { describe, expect, it } from "vitest";
import {
  EDITION_FEATURES,
  UPDATES_SECONDS,
  issueBusinessKey,
  issueRegisteredKey,
  registeredLicence,
  verifyKey,
  type PaidInvoice,
} from "../src";
import vectors from "./vectors.json";

const keys = { [vectors.kid]: vectors.publicKey };
const signing = { kid: vectors.kid, privateKeyHex: vectors.privateKey };
// Paid Dec 6, 2026.
const paidAt = Date.UTC(2026, 11, 6) / 1000;
const invoice: PaidInvoice = {
  id: "in_1Salt",
  paidAt,
  email: " Ops@SaltHouse.example ",
  name: "Salt House Studio",
};

function opened(key: string) {
  const check = verifyKey(key, keys, paidAt + 60);
  if (!check.ok) throw new Error(check.message);
  return check.licence;
}

describe("a Business key for a paid invoice", () => {
  it("unlocks every paid feature for the buyer, with a year of updates", () => {
    const licence = opened(issueBusinessKey(invoice, signing, { publicKeys: keys }));
    expect(licence.edition).toBe("paid");
    expect(licence.features).toEqual([...EDITION_FEATURES.paid]);
    expect(licence.email).toBe("ops@salthouse.example");
    expect(licence.name).toBe("Salt House Studio");
    expect(licence.order).toBe("in_1Salt");
    expect(licence.lid).toBe("lic_in_1Salt");
    expect(licence.iat).toBe(paidAt);
    expect(licence.updatesUntil).toBe(paidAt + UPDATES_SECONDS);
  });

  it("is the same key every time the same invoice is paid", () => {
    const first = issueBusinessKey(invoice, signing, { publicKeys: keys });
    expect(issueBusinessKey({ ...invoice }, signing, { publicKeys: keys })).toBe(first);
    expect(
      issueBusinessKey({ ...invoice, id: "in_2Other" }, signing, { publicKeys: keys }),
    ).not.toBe(first);
  });

  it("a renewal adds a year to the old end of updates", () => {
    const oldEnd = paidAt + 20 * 24 * 60 * 60;
    const key = issueBusinessKey({ ...invoice, id: "in_3Renew" }, signing, {
      publicKeys: keys,
      renews: { updatesUntil: oldEnd },
    });
    expect(opened(key).updatesUntil).toBe(oldEnd + UPDATES_SECONDS);
  });

  it("a renewal after updates ended runs a year from the payment day", () => {
    const key = issueBusinessKey({ ...invoice, id: "in_4Late" }, signing, {
      publicKeys: keys,
      renews: { updatesUntil: paidAt - 90 * 24 * 60 * 60 },
    });
    expect(opened(key).updatesUntil).toBe(paidAt + UPDATES_SECONDS);
  });

  it("uses the email when the invoice has no name", () => {
    expect(
      opened(issueBusinessKey({ ...invoice, name: " " }, signing, { publicKeys: keys })).name,
    ).toBe("ops@salthouse.example");
  });

  it("refuses a signing key that builds would not trust", () => {
    expect(() => issueBusinessKey(invoice, signing)).toThrow(/does not match/);
    expect(() =>
      issueBusinessKey(
        invoice,
        { kid: "test1", privateKeyHex: "11".repeat(32) },
        { publicKeys: keys },
      ),
    ).toThrow(/does not match/);
  });

  it("refuses an invoice with no email or no id", () => {
    expect(() =>
      issueBusinessKey({ ...invoice, email: "" }, signing, { publicKeys: keys }),
    ).toThrow(/no email/);
    expect(() => issueBusinessKey({ ...invoice, id: " " }, signing, { publicKeys: keys })).toThrow(
      /no id/,
    );
  });
});

describe("a free Registered key", () => {
  const registration = { email: " Rosa@Saltwater.example ", at: paidAt, lid: "lic_reg_1" };

  it("unlocks the Registered extras for every version, with no order", () => {
    const licence = opened(issueRegisteredKey(registration, signing, { publicKeys: keys }));
    expect(licence.edition).toBe("registered");
    expect(licence.features).toEqual([...EDITION_FEATURES.registered]);
    expect(licence.email).toBe("rosa@saltwater.example");
    expect(licence.lid).toBe("lic_reg_1");
    expect(licence.iat).toBe(paidAt);
    expect(licence.updatesUntil).toBeNull();
    expect(licence.order).toBeNull();
  });

  it("refuses a signing key that builds would not trust", () => {
    expect(() => issueRegisteredKey(registration, signing)).toThrow(/does not match/);
  });

  it("refuses a registration with no email or no licence id", () => {
    expect(() => registeredLicence({ ...registration, email: "rosa" }, "k1")).toThrow(/email/);
    expect(() => registeredLicence({ ...registration, lid: " " }, "k1")).toThrow(/licence id/);
  });
});
