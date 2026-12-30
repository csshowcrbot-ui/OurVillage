import { IssueCategory, IssueStatus } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  BIND_CODE_REGEX,
  buildLineBindDeepLink,
  generateBindCode,
} from "../binding";
import {
  buildBindingSuccessFlexMessage,
  buildIssueUpdatePushFlexMessage,
  buildPrivateIssueSafeFlexMessage,
  buildPublicIssueFlexMessage,
} from "../flex";

describe("LINE binding helpers", () => {
  it("generates high-entropy BIND-XXXXXXXX codes without ambiguous chars (0/O/1/I)", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const code = generateBindCode();
      expect(code).toMatch(BIND_CODE_REGEX);
      const suffix = code.slice(5);
      expect(suffix).not.toMatch(/[0O1I]/);
      seen.add(code);
    }
    expect(seen.size).toBe(100);
  });

  it("builds valid LINE OA Deep Links", () => {
    expect(buildLineBindDeepLink("@123abcde", "BIND-8K4M9P2X")).toBe(
      "https://line.me/R/oaMessage/@123abcde/?BIND-8K4M9P2X"
    );
    expect(buildLineBindDeepLink("123abcde", "BIND-8K4M9P2X")).toBe(
      "https://line.me/R/oaMessage/@123abcde/?BIND-8K4M9P2X"
    );
    expect(buildLineBindDeepLink(null, "BIND-8K4M9P2X")).toBeNull();
  });
});

describe("LINE Flex Message privacy & structure", () => {
  it("builds public issue Flex Card with expected fields and URL", () => {
    const msg = buildPublicIssueFlexMessage({
      villageSlug: "daan-longan",
      villageName: "龍安里",
      caseNumber: "TPDA01-20261230-001",
      status: IssueStatus.IN_PROGRESS,
      category: IssueCategory.STREETLIGHT,
      title: "新生南路二段 81 巷口路燈不亮",
      locationText: "新生南路二段 81 巷口",
      latestReply: "已通知公園路燈工程管理處派工檢修",
      updatedAt: new Date("2026-12-30T06:30:00.000Z"),
    });

    const serialized = JSON.stringify(msg);
    expect(msg.type).toBe("flex");
    expect(serialized).toContain("TPDA01-20261230-001");
    expect(serialized).toContain("處理中");
    expect(serialized).toContain("路燈照明");
    expect(serialized).toContain("新生南路二段 81 巷口路燈不亮");
    expect(serialized).toContain("已通知公園路燈工程管理處派工檢修");
    expect(serialized).toContain("/v/daan-longan/issues/TPDA01-20261230-001");
  });

  it("ensures private issue safe card leaks zero sensitive details", () => {
    const msg = buildPrivateIssueSafeFlexMessage({
      villageSlug: "daan-longan",
      caseNumber: "TPDA01-20261230-002",
    });

    const serialized = JSON.stringify(msg);
    expect(serialized).toContain("TPDA01-20261230-002");
    expect(serialized).toContain("此為不公開案件，請登入後查看完整進度");
    expect(serialized).toContain("/v/daan-longan/issues/TPDA01-20261230-002");
    expect(serialized).not.toContain("待受理");
    expect(serialized).not.toContain("處理中");
    expect(serialized).not.toContain("已結案");
  });

  it("ensures private issue update push card leaks zero title, status, or reply", () => {
    const secretTitle = "深夜違規噪音檢舉住址細節";
    const secretReply = "已轉報轄區派出所於今晚十一點巡邏";

    const msg = buildIssueUpdatePushFlexMessage({
      villageSlug: "daan-longan",
      villageName: "龍安里",
      caseNumber: "TPDA01-20261230-002",
      title: secretTitle,
      isPublic: false,
      fromStatus: IssueStatus.PENDING,
      toStatus: IssueStatus.IN_PROGRESS,
      replyContent: secretReply,
    });

    const serialized = JSON.stringify(msg);
    expect(serialized).toContain("TPDA01-20261230-002");
    expect(serialized).not.toContain(secretTitle);
    expect(serialized).not.toContain(secretReply);
    expect(serialized).not.toContain("處理中");
    expect(serialized).not.toContain("待受理");
  });

  it("builds binding success card", () => {
    const msg = buildBindingSuccessFlexMessage({
      villageSlug: "daan-longan",
      villageName: "龍安里",
      displayName: "王小明",
    });

    const serialized = JSON.stringify(msg);
    expect(serialized).toContain("龍安里");
    expect(serialized).toContain("王小明");
    expect(serialized).toContain("/v/daan-longan");
  });
});
