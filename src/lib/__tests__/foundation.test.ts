import crypto from "node:crypto";
import { describe, expect, it, beforeEach } from "vitest";
import {
  buildLineConfigAad,
  decryptSecret,
  encryptSecret,
  sha256Hex,
  verifyLineWebhookSignature,
} from "@/lib/crypto";
import {
  detectImageMimeFromMagicBytes,
  generateStorageKey,
  RailwayVolumeStorageProvider,
} from "@/lib/storage";
import { formatTaiwanDateYYYYMMDD } from "@/lib/case-number";
import { validateSafeRedirect } from "@/lib/auth";
import { MediaOwnerType } from "@prisma/client";

describe("crypto (AES-256-GCM + AAD + Key Rotation)", () => {
  const keyV1 = "11".repeat(32);
  const keyV2 = "22".repeat(32);

  beforeEach(() => {
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_V1 = keyV1;
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_V2 = keyV2;
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION = "1";
  });

  it("encrypts and decrypts with AAD and supports key rotation", () => {
    const aad = buildLineConfigAad("village_1", "channelSecret");
    const { ciphertext, keyVersion } = encryptSecret("my-line-secret", aad);

    expect(keyVersion).toBe(1);
    expect(ciphertext.startsWith("v1:")).toBe(true);
    expect(decryptSecret(ciphertext, aad)).toBe("my-line-secret");

    // Different AAD (cross-village tampering) must fail
    const wrongAad = buildLineConfigAad("village_2", "channelSecret");
    expect(() => decryptSecret(ciphertext, wrongAad)).toThrow();

    // Rotate current version to v2: old v1 ciphertext still decrypts, new uses v2
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION = "2";
    expect(decryptSecret(ciphertext, aad)).toBe("my-line-secret");

    const v2Result = encryptSecret("rotated-secret", aad);
    expect(v2Result.keyVersion).toBe(2);
    expect(v2Result.ciphertext.startsWith("v2:")).toBe(true);
    expect(decryptSecret(v2Result.ciphertext, aad)).toBe("rotated-secret");
  });

  it("verifies LINE webhook HMAC-SHA256 signatures safely", () => {
    const rawBody = JSON.stringify({ events: [] });
    const secret = "test-channel-secret";
    const sig = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("base64");

    expect(verifyLineWebhookSignature(rawBody, sig, secret)).toBe(true);
    expect(verifyLineWebhookSignature(rawBody, "invalid", secret)).toBe(false);
    expect(verifyLineWebhookSignature(rawBody + " ", sig, secret)).toBe(false);
    expect(sha256Hex("BIND-12345678")).toHaveLength(64);
  });
});

describe("storage (Magic Bytes & Path Traversal)", () => {
  it("detects JPEG, PNG, WebP magic bytes and rejects unknown formats", () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const webp = Buffer.from("RIFF0000WEBP", "ascii");
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    expect(detectImageMimeFromMagicBytes(jpeg)).toBe("image/jpeg");
    expect(detectImageMimeFromMagicBytes(png)).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(webp)).toBe("image/webp");
    expect(detectImageMimeFromMagicBytes(svg)).toBeNull();
  });

  it("rejects path traversal keys", async () => {
    const provider = new RailwayVolumeStorageProvider("/tmp/ourvillage-test");
    await expect(
      provider.deleteObject("../../../etc/passwd")
    ).rejects.toThrow();

    const validKey = generateStorageKey("vil_abc123", MediaOwnerType.ISSUE_REPORT);
    expect(validKey).toMatch(/^villages\/vil_abc123\/issues\/[a-f0-9-]+\.webp$/);
  });
});

describe("case-number & auth redirect helpers", () => {
  it("formats Taiwan UTC+8 date correctly across UTC midnight", () => {
    // 2026-12-30T17:00:00Z is 2026-12-31 01:00:00 UTC+8
    const date = new Date("2026-12-30T17:00:00Z");
    expect(formatTaiwanDateYYYYMMDD(date)).toBe("20261231");
  });

  it("prevents open redirects", () => {
    expect(validateSafeRedirect("/v/daan-longan")).toBe("/v/daan-longan");
    expect(validateSafeRedirect("https://evil.com")).toBe("/");
    expect(validateSafeRedirect("//evil.com")).toBe("/");
    expect(validateSafeRedirect(null, "/me")).toBe("/me");
  });
});
