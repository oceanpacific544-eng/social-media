import { apiRequest } from './api';
import type { MediaAttachment } from '../types';

const CHUNK_SIZE_BYTES = 256 * 1024; // 256 KB per chunk

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export async function uploadFileInChunks(params: {
  chatId: number;
  file: Blob;
  fileName: string;
  mimeType: string;
  durationSeconds?: number;
  waveform?: number[];
  onProgress?: (percent: number) => void;
}): Promise<MediaAttachment> {
  const totalSize = params.file.size;
  const chunkCount = Math.max(1, Math.ceil(totalSize / CHUNK_SIZE_BYTES));

  const initRes = await apiRequest<{ file: { id: string } }>('/api/media/init', {
    method: 'POST',
    body: JSON.stringify({
      chatId: params.chatId,
      fileName: params.fileName,
      mimeType: params.mimeType || 'application/octet-stream',
      totalSize,
      chunkCount,
      durationSeconds: params.durationSeconds || 0,
      waveform: params.waveform || [],
    }),
  });

  const fileId = initRes.file.id;

  for (let index = 0; index < chunkCount; index++) {
    const start = index * CHUNK_SIZE_BYTES;
    const end = Math.min(totalSize, start + CHUNK_SIZE_BYTES);
    const sliceBuffer = await params.file.slice(start, end).arrayBuffer();
    const dataBase64 = arrayBufferToBase64(sliceBuffer);

    await apiRequest(`/api/media/${encodeURIComponent(fileId)}/chunk/${index}`, {
      method: 'PUT',
      body: JSON.stringify({ dataBase64 }),
    });

    if (params.onProgress) {
      params.onProgress(Math.round(((index + 1) / chunkCount) * 100));
    }
  }

  const completed = await apiRequest<{ file: MediaAttachment }>(
    `/api/media/${encodeURIComponent(fileId)}/complete`,
    { method: 'POST' }
  );

  return completed.file;
}
