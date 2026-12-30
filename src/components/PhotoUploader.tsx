"use client";

import React, { useRef, useState } from "react";
import type { MediaOwnerType } from "@prisma/client";
import { Camera, Loader2, Trash2, UploadCloud } from "lucide-react";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_ISSUE_IMAGES,
} from "@/lib/constants";
import { apiFetch } from "./api-client";

export interface UploadedPhoto {
  mediaId: string;
  url: string;
}

interface PhotoUploaderProps {
  villageId: string;
  ownerType: MediaOwnerType;
  value: UploadedPhoto[];
  onChange: (photos: UploadedPhoto[]) => void;
  maxFiles?: number;
  label?: string;
  helperText?: string;
}

/**
 * 前端 Canvas 圖片壓縮（長邊 <= 1600px，JPEG 0.82）以提升手機與 LINE WebView 上傳速度
 */
async function compressImageIfNeeded(file: File): Promise<File> {
  if (typeof window === "undefined") return file;
  if (file.size <= 800 * 1024 && file.type === "image/webp") return file;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1600;
      let { width, height } = img;
      if (width <= maxDim && height <= maxDim && file.size <= 1.5 * 1024 * 1024) {
        resolve(file);
        return;
      }

      if (width > height && width > maxDim) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else if (height > maxDim) {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "");
          resolve(new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.82
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}

export function PhotoUploader({
  villageId,
  ownerType,
  value,
  onChange,
  maxFiles = MAX_ISSUE_IMAGES,
  label = "上傳現場照片（選填，最多 5 張）",
  helperText = "支援手機拍照或從相簿選取 JPG / PNG / WebP，系統會自動壓縮並移除照片 GPS 定位資訊保護隱私。",
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const remaining = Math.max(0, maxFiles - value.length);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (selected.length === 0) return;

    setErrorMsg(null);

    if (selected.length > remaining) {
      setErrorMsg(`最多只能上傳 ${maxFiles} 張照片，目前還可再選 ${remaining} 張。`);
      return;
    }

    const nextPhotos = [...value];
    setUploadingCount(selected.length);

    for (const rawFile of selected) {
      if (
        !ALLOWED_IMAGE_MIME_TYPES.includes(
          rawFile.type as (typeof ALLOWED_IMAGE_MIME_TYPES)[number]
        )
      ) {
        setErrorMsg("僅支援 JPG、PNG 或 WebP 格式的圖片檔案。");
        setUploadingCount((c) => Math.max(0, c - 1));
        continue;
      }

      const processed = await compressImageIfNeeded(rawFile);
      if (processed.size > MAX_IMAGE_SIZE_BYTES) {
        setErrorMsg("單張圖片超過 5MB 上限，請換一張較小的照片。");
        setUploadingCount((c) => Math.max(0, c - 1));
        continue;
      }

      const formData = new FormData();
      formData.append("file", processed);
      formData.append("ownerType", ownerType);
      formData.append("villageId", villageId);

      const res = await apiFetch<{
        id?: string;
        mediaId?: string;
        url: string;
      }>("/api/media/upload", {
        method: "POST",
        body: formData,
      });

      if (res.ok && res.data) {
        const mediaId = res.data.mediaId ?? res.data.id ?? "";
        if (mediaId) {
          nextPhotos.push({
            mediaId,
            url: res.data.url ?? `/api/media/${mediaId}`,
          });
          onChange([...nextPhotos]);
        }
      } else {
        setErrorMsg(res.error?.message ?? "圖片上傳失敗，請稍後再試。");
      }

      setUploadingCount((c) => Math.max(0, c - 1));
    }
  };

  const handleRemove = (mediaId: string) => {
    onChange(value.filter((p) => p.mediaId !== mediaId));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="block font-bold text-[#1F2937]">{label}</label>
        <span className="text-sm font-semibold text-[#4B5563]">
          已上傳 {value.length} / {maxFiles} 張
        </span>
      </div>

      {/* 不強制 capture，避免 Android LINE WebView 無法從相簿挑圖 */}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={handleFileChange}
        className="hidden"
        disabled={remaining === 0 || uploadingCount > 0}
      />

      {remaining > 0 && (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploadingCount > 0}
          className="flex min-h-[84px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-[#C8BCA6] bg-[#FAF8F5] px-4 py-4 text-center font-bold text-[#1E6B52] transition-colors hover:border-[#1E6B52] hover:bg-[#E6F4EE]/60 disabled:opacity-60 cursor-pointer"
        >
          {uploadingCount > 0 ? (
            <>
              <Loader2 className="h-6 w-6 animate-spin" />
              <span>正在上傳照片（剩餘 {uploadingCount} 張）…</span>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <Camera className="h-5 w-5" />
                <UploadCloud className="h-5 w-5" />
              </div>
              <span>點此拍照或從相簿選擇照片</span>
              <span className="text-xs font-normal text-[#4B5563]">
                {helperText}
              </span>
            </>
          )}
        </button>
      )}

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3 py-2 text-sm font-semibold text-[#991B1B]"
        >
          {errorMsg}
        </p>
      )}

      {value.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {value.map((photo, idx) => (
            <div
              key={photo.mediaId}
              className="group relative overflow-hidden rounded-xl border border-[#E2D9C8] bg-[#F3EFE8]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.url}
                alt={`已上傳照片 ${idx + 1}`}
                className="h-32 w-full object-cover"
              />
              <button
                type="button"
                onClick={() => handleRemove(photo.mediaId)}
                aria-label={`刪除照片 ${idx + 1}`}
                className="absolute right-1.5 top-1.5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white hover:bg-[#B91C1C] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
