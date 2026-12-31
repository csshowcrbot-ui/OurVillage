import crypto from "node:crypto";
import {
  IssueCategory,
  IssueStatus,
  MediaOwnerType,
  Prisma,
} from "@prisma/client";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildLineConfigAad,
  decryptSecret,
  encryptSecret,
  verifyLineWebhookSignature,
} from "@/lib/crypto";
import {
  detectImageMimeFromMagicBytes,
  generateStorageKey,
  processAndSanitizeImage,
  RailwayVolumeStorageProvider,
  StorageValidationError,
} from "@/lib/storage";
import { MAX_IMAGE_SIZE_BYTES } from "@/lib/constants";
import {
  buildIssueUpdatePushFlexMessage,
  buildMyIssuesCarouselFlexMessage,
  buildPrivateIssueSafeFlexMessage,
} from "@/lib/line/flex";

const mockPrisma = vi.hoisted(() => ({
  villageLineConfig: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  lineWebhookEvent: {
    create: vi.fn(),
  },
  linePushLog: {
    count: vi.fn(),
    create: vi.fn(),
  },
  issue: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
  },
  villageLineBinding: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
}));

const mockReplyLineMessage = vi.hoisted(() => vi.fn());
const mockPushLineMessage = vi.hoisted(() => vi.fn());
const mockGetLineGroupSummary = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/line/client", () => ({
  replyLineMessage: mockReplyLineMessage,
  pushLineMessage: mockPushLineMessage,
  getLineGroupSummary: mockGetLineGroupSummary,
}));

import { sha256Hex } from "@/lib/crypto";
import { dispatchIssueUpdatePush } from "@/lib/line/push";
import { processLineWebhookEvent } from "@/lib/line/webhook";
import { POST as lineWebhookPost } from "@/app/api/line/webhook/[villageId]/route";

const TEST_KEY_V1 = "aa".repeat(32);

function signBody(rawBody: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("base64");
}

describe("QA Stage 3 — LINE Webhook signature & replay deduplication", () => {
  const villageId = "vil_qa_001";
  const channelSecret = "qa-channel-secret-xyz";
  const channelAccessToken = "qa-channel-access-token-1234";
  let secretEnc: string;
  let tokenEnc: string;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_V1 = TEST_KEY_V1;
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION = "1";

    const aad = buildLineConfigAad(villageId);
    secretEnc = encryptSecret(channelSecret, aad).ciphertext;
    tokenEnc = encryptSecret(channelAccessToken, aad).ciphertext;

    mockPrisma.villageLineConfig.findUnique.mockResolvedValue({
      id: "cfg_qa_001",
      isWebhookActive: true,
      channelSecretEnc: secretEnc,
      channelAccessTokenEnc: tokenEnc,
      village: {
        id: villageId,
        slug: "daan-longan",
        name: "龍安里",
        isActive: true,
        deletedAt: null,
      },
    });
    mockPrisma.auditLog.create.mockResolvedValue({ id: "audit_1" });
    mockReplyLineMessage.mockResolvedValue({ ok: true, status: 200 });
  });

  it("verifies valid, invalid, and missing x-line-signature headers", () => {
    const body = JSON.stringify({ events: [] });
    const validSig = signBody(body, channelSecret);

    expect(verifyLineWebhookSignature(body, validSig, channelSecret)).toBe(true);
    expect(verifyLineWebhookSignature(body, "wrong-signature==", channelSecret)).toBe(
      false
    );
    expect(verifyLineWebhookSignature(body, null, channelSecret)).toBe(false);
    expect(verifyLineWebhookSignature(body, undefined, channelSecret)).toBe(false);
    expect(verifyLineWebhookSignature(body, "", channelSecret)).toBe(false);
  });

  it("rejects webhook POST with missing or invalid signature with 401 and writes AuditLog", async () => {
    const rawBody = JSON.stringify({ events: [] });

    const missingSigReq = new NextRequest(
      `http://localhost:3000/api/line/webhook/${villageId}`,
      {
        method: "POST",
        body: rawBody,
        headers: { "content-type": "application/json" },
      }
    );
    const missingRes = await lineWebhookPost(missingSigReq, {
      params: Promise.resolve({ villageId }),
    });
    expect(missingRes.status).toBe(401);
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(1);

    const invalidSigReq = new NextRequest(
      `http://localhost:3000/api/line/webhook/${villageId}`,
      {
        method: "POST",
        body: rawBody,
        headers: {
          "content-type": "application/json",
          "x-line-signature": signBody(rawBody, "wrong-secret"),
        },
      }
    );
    const invalidRes = await lineWebhookPost(invalidSigReq, {
      params: Promise.resolve({ villageId }),
    });
    expect(invalidRes.status).toBe(401);
    expect(mockPrisma.auditLog.create).toHaveBeenCalledTimes(2);
  });

  it("accepts valid signature and deduplicates replayed webhookEventId via P2002", async () => {
    const payload = {
      events: [
        {
          type: "message",
          webhookEventId: "evt_unique_001",
          replyToken: "reply_tok_1",
          source: { type: "user", userId: "U_user_1" },
          message: { id: "m1", type: "text", text: "幫助" },
        },
        {
          type: "message",
          webhookEventId: "evt_unique_001",
          replyToken: "reply_tok_2",
          source: { type: "user", userId: "U_user_1" },
          message: { id: "m1", type: "text", text: "幫助" },
        },
      ],
    };
    const rawBody = JSON.stringify(payload);
    const validSig = signBody(rawBody, channelSecret);

    const p2002Error = new Prisma.PrismaClientKnownRequestError(
      "Unique constraint failed",
      {
        code: "P2002",
        clientVersion: "6.6.0",
      }
    );

    mockPrisma.lineWebhookEvent.create
      .mockResolvedValueOnce({ id: "lwe_1" })
      .mockRejectedValueOnce(p2002Error);

    const req = new NextRequest(
      `http://localhost:3000/api/line/webhook/${villageId}`,
      {
        method: "POST",
        body: rawBody,
        headers: {
          "content-type": "application/json",
          "x-line-signature": validSig,
        },
      }
    );

    const res = await lineWebhookPost(req, {
      params: Promise.resolve({ villageId }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.ok).toBe(true);
    expect(json.data.processed).toBe(1);
    expect(mockPrisma.lineWebhookEvent.create).toHaveBeenCalledTimes(2);
    expect(mockReplyLineMessage).toHaveBeenCalledTimes(1);
  });
});

describe("QA Stage 3 — Private issue zero-leakage (flex.ts & webhook.ts)", () => {
  const SECRET_TITLE = "秘密檢舉：鄰居深夜違規施工";
  const SECRET_DESC = "每天凌晨兩點在三樓後陽台敲打牆壁";
  const SECRET_LOCATION = "溫州街 99 巷 88 號 3 樓";
  const SECRET_REPLY = "已通報環保局與轄區員警現場稽查";
  const PRIVATE_CASE = "TPDA01-20261230-009";

  const ALL_STATUS_LABELS = ["待受理", "處理中", "已轉介", "已結案"];

  function assertZeroLeakage(serialized: string) {
    expect(serialized).toContain(PRIVATE_CASE);
    expect(serialized).not.toContain(SECRET_TITLE);
    expect(serialized).not.toContain(SECRET_DESC);
    expect(serialized).not.toContain(SECRET_LOCATION);
    expect(serialized).not.toContain(SECRET_REPLY);
    for (const statusLabel of ALL_STATUS_LABELS) {
      expect(serialized).not.toContain(statusLabel);
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockReplyLineMessage.mockResolvedValue({ ok: true, status: 200 });
  });

  it("flex.ts private safe card, push card, and my-issues carousel leak zero sensitive data", () => {
    const safeCard = buildPrivateIssueSafeFlexMessage({
      villageSlug: "daan-longan",
      caseNumber: PRIVATE_CASE,
    });
    assertZeroLeakage(JSON.stringify(safeCard));

    const pushCard = buildIssueUpdatePushFlexMessage({
      villageSlug: "daan-longan",
      villageName: "龍安里",
      caseNumber: PRIVATE_CASE,
      title: SECRET_TITLE,
      isPublic: false,
      fromStatus: IssueStatus.PENDING,
      toStatus: IssueStatus.IN_PROGRESS,
      replyContent: SECRET_REPLY,
    });
    assertZeroLeakage(JSON.stringify(pushCard));

    const myIssuesCard = buildMyIssuesCarouselFlexMessage({
      villageSlug: "daan-longan",
      villageName: "龍安里",
      issues: [
        {
          caseNumber: PRIVATE_CASE,
          title: SECRET_TITLE,
          status: IssueStatus.REFERRED,
          category: IssueCategory.SAFETY_ORDER,
          isPublic: false,
          locationText: SECRET_LOCATION,
          latestReply: SECRET_REPLY,
          updatedAt: new Date("2026-12-30T08:00:00.000Z"),
        },
      ],
    });
    assertZeroLeakage(JSON.stringify(myIssuesCard));
  });

  it("webhook.ts 1-on-1 direct case lookup for private issue leaks zero details", async () => {
    mockPrisma.issue.findFirst.mockResolvedValue({
      caseNumber: PRIVATE_CASE,
      isPublic: false,
      status: IssueStatus.IN_PROGRESS,
      category: IssueCategory.SAFETY_ORDER,
      title: SECRET_TITLE,
      locationText: SECRET_LOCATION,
      updatedAt: new Date("2026-12-30T08:00:00.000Z"),
      statusLogs: [
        {
          replyContent: SECRET_REPLY,
          createdAt: new Date("2026-12-30T08:00:00.000Z"),
        },
      ],
    });

    await processLineWebhookEvent({
      villageId: "vil_1",
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: "tok",
      event: {
        type: "message",
        replyToken: "rt_private_1",
        source: { type: "user", userId: "U_someone" },
        message: { type: "text", text: PRIVATE_CASE },
      },
    });

    expect(mockReplyLineMessage).toHaveBeenCalledTimes(1);
    const sentMessages = mockReplyLineMessage.mock.calls[0][2];
    assertZeroLeakage(JSON.stringify(sentMessages));
  });

  it("webhook.ts group explicit command lookup for private issue leaks zero details", async () => {
    mockPrisma.issue.findFirst.mockResolvedValue({
      caseNumber: PRIVATE_CASE,
      isPublic: false,
      status: IssueStatus.RESOLVED,
      category: IssueCategory.SAFETY_ORDER,
      title: SECRET_TITLE,
      locationText: SECRET_LOCATION,
      updatedAt: new Date("2026-12-30T08:00:00.000Z"),
      statusLogs: [
        {
          replyContent: SECRET_REPLY,
          createdAt: new Date("2026-12-30T08:00:00.000Z"),
        },
      ],
    });

    await processLineWebhookEvent({
      villageId: "vil_1",
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: "tok",
      event: {
        type: "message",
        replyToken: "rt_group_private",
        source: { type: "group", groupId: "G_123", userId: "U_someone" },
        message: { type: "text", text: `/查 ${PRIVATE_CASE}` },
      },
    });

    expect(mockReplyLineMessage).toHaveBeenCalledTimes(1);
    const sentMessages = mockReplyLineMessage.mock.calls[0][2];
    assertZeroLeakage(JSON.stringify(sentMessages));
  });

  it("webhook.ts stays silent on normal group chatter and blocks bind codes in groups", async () => {
    await processLineWebhookEvent({
      villageId: "vil_1",
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: "tok",
      event: {
        type: "message",
        replyToken: "rt_group_chat",
        source: { type: "group", groupId: "G_123", userId: "U_someone" },
        message: { type: "text", text: "大家早安，今天天氣真好" },
      },
    });
    expect(mockReplyLineMessage).not.toHaveBeenCalled();

    await processLineWebhookEvent({
      villageId: "vil_1",
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: "tok",
      event: {
        type: "message",
        replyToken: "rt_group_bind",
        source: { type: "group", groupId: "G_123", userId: "U_someone" },
        message: { type: "text", text: "綁定 BIND-8K4M9P2X" },
      },
    });
    expect(mockReplyLineMessage).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockReplyLineMessage.mock.calls[0][2])).toContain(
      "請勿在群組中輸入綁定碼"
    );
  });

  it("webhook.ts keyword search strictly filters isPublic: true", async () => {
    mockPrisma.issue.findMany.mockResolvedValue([]);

    await processLineWebhookEvent({
      villageId: "vil_1",
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: "tok",
      event: {
        type: "message",
        replyToken: "rt_search",
        source: { type: "user", userId: "U_someone" },
        message: { type: "text", text: "查詢 秘密檢舉" },
      },
    });

    expect(mockPrisma.issue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          villageId: "vil_1",
          isPublic: true,
          deletedAt: null,
        }),
      })
    );
  });
});

describe("QA Stage 3 — AES-256-GCM AAD tamper detection & Storage security", () => {
  beforeEach(() => {
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_V1 = TEST_KEY_V1;
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION = "1";
  });

  it("detects cross-village AAD swap, ciphertext tampering, authTag tampering, and malformed payloads", () => {
    const aadA = buildLineConfigAad("vil_A");
    const aadB = buildLineConfigAad("vil_B");

    const enc1 = encryptSecret("top-secret-token", aadA);
    const enc2 = encryptSecret("top-secret-token", aadA);
    // Random IV must produce distinct ciphertexts
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(decryptSecret(enc1.ciphertext, aadA)).toBe("top-secret-token");

    // Cross-village AAD mismatch must throw
    expect(() => decryptSecret(enc1.ciphertext, aadB)).toThrow();

    // Tamper ciphertext byte
    const parts = enc1.ciphertext.split(":");
    const tamperedCipher = Buffer.from(parts[3], "base64url");
    tamperedCipher[0] ^= 0xff;
    const tamperedPayload = [
      parts[0],
      parts[1],
      parts[2],
      tamperedCipher.toString("base64url"),
    ].join(":");
    expect(() => decryptSecret(tamperedPayload, aadA)).toThrow();

    // Tamper authTag byte
    const tamperedTag = Buffer.from(parts[2], "base64url");
    tamperedTag[0] ^= 0x01;
    const tamperedTagPayload = [
      parts[0],
      parts[1],
      tamperedTag.toString("base64url"),
      parts[3],
    ].join(":");
    expect(() => decryptSecret(tamperedTagPayload, aadA)).toThrow();

    // Malformed payloads
    expect(() => decryptSecret("not-a-valid-payload", aadA)).toThrow();
    expect(() => decryptSecret("v0:aa:bb:cc", aadA)).toThrow();
  });

  it("validates image magic bytes and rejects oversized/empty/malicious payloads", async () => {
    expect(detectImageMimeFromMagicBytes(Buffer.from("<html><script>alert(1)</script></html>"))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.from("%PDF-1.7\n1 0 obj"))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.from("GIF89a00000000"))).toBeNull();
    expect(detectImageMimeFromMagicBytes(Buffer.from([0xff, 0xd8]))).toBeNull();

    // Empty file -> 400 EMPTY_FILE
    await expect(processAndSanitizeImage(Buffer.alloc(0))).rejects.toMatchObject({
      code: "EMPTY_FILE",
      status: 400,
    });

    // Oversized file -> 413 FILE_TOO_LARGE
    const oversized = Buffer.alloc(MAX_IMAGE_SIZE_BYTES + 1);
    oversized[0] = 0xff;
    oversized[1] = 0xd8;
    oversized[2] = 0xff;
    await expect(processAndSanitizeImage(oversized)).rejects.toMatchObject({
      code: "FILE_TOO_LARGE",
      status: 413,
    });

    // SVG masquerading as image -> 415 UNSUPPORTED_MEDIA_TYPE
    const svgBuf = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );
    await expect(processAndSanitizeImage(svgBuf)).rejects.toMatchObject({
      code: "UNSUPPORTED_MEDIA_TYPE",
      status: 415,
    });
  });

  it("blocks path traversal and invalid keys in RailwayVolumeStorageProvider and generateStorageKey", async () => {
    const provider = new RailwayVolumeStorageProvider("/tmp/ourvillage-qa-vol");

    const maliciousKeys = [
      "../.env",
      "..\\..\\.env",
      "villages/vil_1/issues/../../secret.webp",
      "villages/vil_1/issues/evil.svg",
      "villages/vil_1/issues/evil.js",
      "/etc/passwd",
      "villages/../etc/passwd.webp",
    ];

    for (const key of maliciousKeys) {
      await expect(
        provider.putObject({
          storageKey: key,
          buffer: Buffer.from("x"),
          contentType: "image/webp",
        })
      ).rejects.toBeInstanceOf(StorageValidationError);
      await expect(provider.getObjectStream(key)).rejects.toBeInstanceOf(
        StorageValidationError
      );
      await expect(provider.deleteObject(key)).rejects.toBeInstanceOf(
        StorageValidationError
      );
    }

    expect(() =>
      generateStorageKey("../evil", MediaOwnerType.ISSUE_REPORT)
    ).toThrow(StorageValidationError);
  });
});

describe("QA Stage 4 — LINE Group Binding & Public-Only Group Push", () => {
  const villageId = "vil_group_qa_01";
  const accessToken = "qa-group-access-token-9999";
  let tokenEnc: string;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_V1 = TEST_KEY_V1;
    process.env.LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION = "1";
    tokenEnc = encryptSecret(accessToken, buildLineConfigAad(villageId)).ciphertext;

    mockReplyLineMessage.mockResolvedValue({ ok: true, status: 200 });
    mockPushLineMessage.mockResolvedValue({ ok: true, status: 200 });
    mockGetLineGroupSummary.mockResolvedValue({
      groupId: "C_group_12345",
      groupName: "龍安里里民大小事群組",
    });
    mockPrisma.linePushLog.count.mockResolvedValue(0);
    mockPrisma.linePushLog.create.mockResolvedValue({ id: "log_1" });
    mockPrisma.villageLineConfig.update.mockResolvedValue({});
  });

  it("NEVER pushes private issues (isPublic: false) to LINE group even when groupPushEnabled is true", async () => {
    mockPrisma.villageLineConfig.findUnique.mockResolvedValue({
      isWebhookActive: true,
      pushEnabled: false,
      groupPushEnabled: true,
      notifyGroupId: "C_group_secret_check",
      monthlyPushQuota: 200,
      channelAccessTokenEnc: tokenEnc,
    });

    const result = await dispatchIssueUpdatePush({
      villageId,
      villageSlug: "daan-longan",
      villageName: "龍安里",
      issueId: "iss_private_1",
      caseNumber: "TPDA01-20261231-001",
      title: "不公開檢舉案件",
      isPublic: false,
      fromStatus: IssueStatus.PENDING,
      toStatus: IssueStatus.IN_PROGRESS,
      replyContent: "機密回覆內容",
      reporterId: "usr_reporter_1",
    });

    expect(result.sentCount).toBe(0);
    expect(mockPushLineMessage).not.toHaveBeenCalled();
  });

  it("pushes public issues (isPublic: true) to notifyGroupId when groupPushEnabled is true and logs targetGroupId", async () => {
    mockPrisma.villageLineConfig.findUnique.mockResolvedValue({
      isWebhookActive: true,
      pushEnabled: false,
      groupPushEnabled: true,
      notifyGroupId: "C_group_public_ok",
      monthlyPushQuota: 200,
      channelAccessTokenEnc: tokenEnc,
    });

    const result = await dispatchIssueUpdatePush({
      villageId,
      villageSlug: "daan-longan",
      villageName: "龍安里",
      issueId: "iss_public_1",
      caseNumber: "TPDA01-20261231-002",
      title: "溫州街路燈不亮",
      isPublic: true,
      fromStatus: IssueStatus.PENDING,
      toStatus: IssueStatus.RESOLVED,
      replyContent: "已修復完成並重新點亮",
      reporterId: "usr_reporter_1",
    });

    expect(result.sentCount).toBe(1);
    expect(mockPushLineMessage).toHaveBeenCalledTimes(1);
    expect(mockPushLineMessage).toHaveBeenCalledWith(
      accessToken,
      "C_group_public_ok",
      expect.any(Array),
      expect.any(String)
    );
    expect(mockPrisma.linePushLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          villageId,
          userId: "usr_reporter_1",
          issueId: "iss_public_1",
          targetGroupId: "C_group_public_ok",
          status: "SENT",
        }),
      })
    );
  });

  it("parses and redeems group bind command '綁定群組 GRP-XXXXXXXX' in group webhook and clears token hash", async () => {
    const rawCode = "GRP-8K4M9P2X";
    const tokenHash = sha256Hex(rawCode);
    const futureExpiry = new Date(Date.now() + 5 * 60 * 1000);

    mockPrisma.villageLineConfig.findUnique.mockResolvedValue({
      id: "cfg_group_1",
      groupBindTokenHash: tokenHash,
      groupBindTokenExpiresAt: futureExpiry,
    });
    mockPrisma.villageLineConfig.updateMany.mockResolvedValue({ count: 1 });

    await processLineWebhookEvent({
      villageId,
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: accessToken,
      event: {
        type: "message",
        replyToken: "rt_group_bind_ok",
        source: { type: "group", groupId: "C_group_12345", userId: "U_admin" },
        message: { type: "text", text: `綁定群組 ${rawCode}` },
      },
    });

    expect(mockGetLineGroupSummary).toHaveBeenCalledWith(
      accessToken,
      "C_group_12345"
    );
    expect(mockPrisma.villageLineConfig.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          villageId,
          groupBindTokenHash: tokenHash,
        }),
        data: expect.objectContaining({
          notifyGroupId: "C_group_12345",
          notifyGroupName: "龍安里里民大小事群組",
          groupPushEnabled: true,
          groupBindTokenHash: null,
          groupBindTokenExpiresAt: null,
        }),
      })
    );
    expect(mockReplyLineMessage).toHaveBeenCalledTimes(1);
    expect(mockReplyLineMessage).toHaveBeenCalledWith(
      accessToken,
      "rt_group_bind_ok",
      [
        {
          type: "text",
          text: "已成功綁定本群組接收『龍安里』公開案件進度推播！（僅推播公開案件，不公開案件絕不顯示於群組）",
        },
      ]
    );
  });

  it("clears notifyGroupId and disables groupPushEnabled on group leave event", async () => {
    mockPrisma.villageLineConfig.updateMany.mockResolvedValue({ count: 1 });

    await processLineWebhookEvent({
      villageId,
      villageSlug: "daan-longan",
      villageName: "龍安里",
      channelAccessToken: accessToken,
      event: {
        type: "leave",
        source: { type: "group", groupId: "C_group_12345" },
      },
    });

    expect(mockPrisma.villageLineConfig.updateMany).toHaveBeenCalledWith({
      where: {
        villageId,
        notifyGroupId: "C_group_12345",
      },
      data: {
        notifyGroupId: null,
        notifyGroupName: null,
        groupPushEnabled: false,
      },
    });
  });
});
