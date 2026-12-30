import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

export interface EncryptedSecretResult {
  ciphertext: string;
  keyVersion: number;
}

/**
 * 組合各里 LINE 設定專用的 AAD（Additional Authenticated Data），
 * 防止資料庫密文遭跨里或跨欄位複製替換。
 */
export function buildLineConfigAad(villageId: string, field?: string): string {
  return field
    ? `village:${villageId}:line-config:${field}`
    : `village:${villageId}:line-config`;
}

export function getCurrentEncryptionKeyVersion(): number {
  const raw = process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION ?? "1";
  const version = Number.parseInt(raw, 10);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(
      "Invalid LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION; must be a positive integer."
    );
  }
  return version;
}

function getEncryptionKey(version: number): Buffer {
  const envName = `LINE_CREDENTIAL_ENCRYPTION_KEY_V${version}`;
  const hexKey = process.env[envName]?.trim();
  if (!hexKey || !HEX_KEY_REGEX.test(hexKey)) {
    throw new Error(
      `Missing or invalid ${envName}: must be a 64-character hex string (32 bytes).`
    );
  }
  return Buffer.from(hexKey, "hex");
}

/**
 * 以 AES-256-GCM 加密機密字串，輸出格式：
 * `v{version}:{iv_base64url}:{authTag_base64url}:{ciphertext_base64url}`
 */
export function encryptSecret(
  plaintext: string,
  aad: string,
  version: number = getCurrentEncryptionKeyVersion()
): EncryptedSecretResult {
  const key = getEncryptionKey(version);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const ciphertext = [
    `v${version}`,
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");

  return { ciphertext, keyVersion: version };
}

/**
 * 解密由 `encryptSecret` 產生的 AES-256-GCM 密文，支援多版本主金鑰輪替。
 */
export function decryptSecret(payload: string, aad: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || !parts[0].startsWith("v")) {
    throw new Error("Invalid encrypted secret format.");
  }

  const version = Number.parseInt(parts[0].slice(1), 10);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error("Invalid encryption key version in payload.");
  }

  const key = getEncryptionKey(version);
  const iv = Buffer.from(parts[1], "base64url");
  const authTag = Buffer.from(parts[2], "base64url");
  const encrypted = Buffer.from(parts[3], "base64url");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Invalid IV or authentication tag length.");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_BYTES,
  });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * 計算 SHA-256 十六進位雜湊（用於 LineBindToken.tokenHash 等一次性短碼雜湊）。
 */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * 驗證 LINE Messaging API Webhook 的 `x-line-signature`（HMAC-SHA256 + timingSafeEqual）。
 */
export function verifyLineWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  channelSecret: string
): boolean {
  if (!signatureHeader || !channelSecret) {
    return false;
  }

  const expected = crypto
    .createHmac("sha256", channelSecret)
    .update(rawBody)
    .digest();

  let actual: Buffer;
  try {
    actual = Buffer.from(signatureHeader, "base64");
  } catch {
    return false;
  }

  if (actual.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(actual, expected);
}
