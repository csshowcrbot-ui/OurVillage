import { MediaOwnerType, StorageProviderType } from "@prisma/client";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { MAX_IMAGE_SIZE_BYTES } from "./constants";

export interface PutObjectInput {
  storageKey: string;
  buffer: Buffer;
  contentType: string;
}

export interface PutObjectResult {
  storageKey: string;
  sizeBytes: number;
}

export interface GetObjectResult {
  stream: NodeJS.ReadableStream;
  contentType: string;
  contentLength?: number;
}

export interface StorageProvider {
  readonly providerType: StorageProviderType;
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObjectStream(storageKey: string): Promise<GetObjectResult>;
  deleteObject(storageKey: string): Promise<void>;
}

export interface ProcessedImageResult {
  buffer: Buffer;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: "image/webp";
}

export class StorageValidationError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "StorageValidationError";
    this.code = code;
    this.status = status;
  }
}

const STORAGE_KEY_REGEX =
  /^villages\/[a-zA-Z0-9_-]+\/(issues|resolutions|comments|businesses)\/[a-f0-9-]+\.(webp|jpg|png)$/;

const MAX_IMAGE_DIMENSION = 1600;
const WEBP_QUALITY = 82;

const OWNER_TYPE_FOLDER_MAP: Record<MediaOwnerType, string> = {
  ISSUE_REPORT: "issues",
  ISSUE_RESOLUTION: "resolutions",
  ISSUE_COMMENT: "comments",
  BUSINESS_COVER: "businesses",
  BUSINESS_GALLERY: "businesses",
};

/**
 * 依據檔案前導 Magic Bytes 驗證圖片真實格式（僅允許 JPEG / PNG / WebP）。
 */
export function detectImageMimeFromMagicBytes(
  buffer: Buffer
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * 驗證檔案大小（<= 5MB）與 Magic Bytes，並以 sharp 轉檔為 WebP（長邊上限 1600px、品質 82、剝除 EXIF/GPS）。
 */
export async function processAndSanitizeImage(
  inputBuffer: Buffer
): Promise<ProcessedImageResult> {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new StorageValidationError("EMPTY_FILE", "上傳檔案內容為空");
  }

  if (inputBuffer.length > MAX_IMAGE_SIZE_BYTES) {
    throw new StorageValidationError(
      "FILE_TOO_LARGE",
      "單張圖片大小不可超過 5 MB",
      413
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(inputBuffer);
  if (!detectedMime) {
    throw new StorageValidationError(
      "UNSUPPORTED_MEDIA_TYPE",
      "僅支援 JPEG、PNG 或 WebP 格式的圖片檔案",
      415
    );
  }

  try {
    // .rotate() 會先依 EXIF Orientation 自動轉正，後續不呼叫 .withMetadata() 即可完全剝除 EXIF/GPS
    const { data, info } = await sharp(inputBuffer)
      .rotate()
      .resize({
        width: MAX_IMAGE_DIMENSION,
        height: MAX_IMAGE_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      width: info.width,
      height: info.height,
      sizeBytes: data.length,
      mimeType: "image/webp",
    };
  } catch {
    throw new StorageValidationError(
      "INVALID_IMAGE",
      "無法解析此圖片檔案，請重新選擇或拍攝後再試"
    );
  }
}

/**
 * 產生安全的儲存鍵值：`villages/{villageId}/{folder}/{uuid}.webp`
 */
export function generateStorageKey(
  villageId: string,
  ownerType: MediaOwnerType
): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(villageId)) {
    throw new StorageValidationError("INVALID_VILLAGE_ID", "無效的里別識別碼");
  }
  const folder = OWNER_TYPE_FOLDER_MAP[ownerType];
  return `villages/${villageId}/${folder}/${crypto.randomUUID()}.webp`;
}

function assertValidStorageKey(storageKey: string): void {
  if (!STORAGE_KEY_REGEX.test(storageKey)) {
    throw new StorageValidationError("INVALID_STORAGE_KEY", "無效的媒體路徑");
  }
}

function inferContentType(storageKey: string): string {
  if (storageKey.endsWith(".webp")) return "image/webp";
  if (storageKey.endsWith(".png")) return "image/png";
  if (storageKey.endsWith(".jpg")) return "image/jpeg";
  return "application/octet-stream";
}

/**
 * Phase 1：Railway Persistent Volume 本機磁碟儲存實作，含嚴格路徑穿越防護。
 */
export class RailwayVolumeStorageProvider implements StorageProvider {
  readonly providerType: StorageProviderType = StorageProviderType.RAILWAY_VOLUME;
  private readonly baseDir: string;

  constructor(mountPath?: string) {
    const resolvedMount =
      mountPath ||
      process.env.RAILWAY_VOLUME_MOUNT_PATH ||
      path.join(process.cwd(), "data", "uploads");
    this.baseDir = path.resolve(resolvedMount);
  }

  private resolveSafePath(storageKey: string): string {
    assertValidStorageKey(storageKey);
    const targetPath = path.resolve(this.baseDir, storageKey);
    if (!targetPath.startsWith(this.baseDir + path.sep)) {
      throw new StorageValidationError("INVALID_STORAGE_PATH", "非法的儲存路徑");
    }
    return targetPath;
  }

  async putObject(input: PutObjectInput): Promise<PutObjectResult> {
    const targetPath = this.resolveSafePath(input.storageKey);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, input.buffer);
    return {
      storageKey: input.storageKey,
      sizeBytes: input.buffer.length,
    };
  }

  async getObjectStream(storageKey: string): Promise<GetObjectResult> {
    const targetPath = this.resolveSafePath(storageKey);
    const stat = await fsp.stat(targetPath);
    const stream = fs.createReadStream(targetPath);
    return {
      stream,
      contentType: inferContentType(storageKey),
      contentLength: stat.size,
    };
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fsp.rm(targetPath, { force: true });
  }

  /**
   * 供 `/api/health` 確認 Volume 掛載目錄可寫。
   */
  async checkWritable(): Promise<boolean> {
    try {
      await fsp.mkdir(this.baseDir, { recursive: true });
      await fsp.access(this.baseDir, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  }
}

export { RailwayVolumeStorageProvider as LocalVolumeStorageProvider };

let defaultStorageProvider: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (!defaultStorageProvider) {
    const configured = process.env.STORAGE_PROVIDER ?? "RAILWAY_VOLUME";
    if (configured !== "RAILWAY_VOLUME") {
      throw new Error(
        `Storage provider "${configured}" is not yet enabled in Phase 1; use RAILWAY_VOLUME.`
      );
    }
    defaultStorageProvider = new RailwayVolumeStorageProvider();
  }
  return defaultStorageProvider;
}
