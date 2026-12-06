import type { AppState, Result } from './types';
import { validateAppState } from './validation';

export const STORAGE_KEY = 'ai-coord-hub:v1';
const STORAGE_LOCK_NAME = 'ai-coord-hub:v1:storage-lock';

async function withStorageLock<T>(work: () => Result<T>): Promise<Result<T>> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    try {
      return await locks.request(STORAGE_LOCK_NAME, { mode: 'exclusive' }, async () => work());
    } catch (err) {
      return {
        ok: false,
        error: `Không thể lấy khóa lưu trữ trình duyệt (Web Locks): ${
          err instanceof Error ? err.message : 'lỗi không xác định'
        }`,
      };
    }
  }
  return work();
}

export function readRawStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function loadAppState(): Result<AppState | null> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ok: true, data: null };
    }
    const parsed: unknown = JSON.parse(raw);
    const validated = validateAppState(parsed);
    if (!validated.ok) {
      return {
        ok: false,
        error: `Dữ liệu lưu trong trình duyệt bị lỗi cấu trúc: ${validated.error}`,
      };
    }
    return { ok: true, data: validated.data };
  } catch (err) {
    return {
      ok: false,
      error: `Không thể đọc trạng thái từ localStorage: ${
        err instanceof Error ? err.message : 'lỗi không xác định'
      }`,
    };
  }
}

export async function saveAppState(
  state: AppState,
  expectedRevision?: number,
  expectedRaw?: string | null,
): Promise<Result<string>> {
  return withStorageLock(() => {
    try {
      const existingRaw = window.localStorage.getItem(STORAGE_KEY);
      if (expectedRevision !== undefined) {
        if (expectedRaw !== undefined && expectedRaw !== null && existingRaw === null) {
          return {
            ok: false,
            error:
              'Phát hiện dữ liệu localStorage đã bị xóa hoặc đặt lại từ tab khác. Hãy tải lại trạng thái trước khi tiếp tục.',
          };
        }
        if (existingRaw) {
          let existingParsed: unknown;
          try {
            existingParsed = JSON.parse(existingRaw);
          } catch {
            return {
              ok: false,
              error:
                'Phát hiện dữ liệu localStorage hiện có bị hỏng; đã chặn ghi đè tự động để tránh mất dữ liệu.',
            };
          }
          const validated = validateAppState(existingParsed);
          if (!validated.ok) {
            return {
              ok: false,
              error: 'Phát hiện dữ liệu localStorage không hợp lệ; đã chặn ghi đè tự động.',
            };
          }
          if (validated.data.revision > expectedRevision) {
            return {
              ok: false,
              error: `Phát hiện tab khác đã cập nhật trạng thái (revision ${validated.data.revision} > ${expectedRevision}). Hãy tải lại trạng thái mới nhất trước khi tiếp tục.`,
            };
          }
          if (expectedRaw !== undefined && existingRaw !== expectedRaw) {
            return {
              ok: false,
              error: `Phát hiện tab khác đã ghi đồng thời cùng revision (${validated.data.revision}). Hãy tải lại trạng thái mới nhất trước khi tiếp tục.`,
            };
          }
        }
      }

      const serialized = JSON.stringify(state);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      if (window.localStorage.getItem(STORAGE_KEY) !== serialized) {
        return {
          ok: false,
          error:
            'Phát hiện ghi đè đồng thời ngay khi lưu vào localStorage. Hãy tải lại trạng thái mới nhất.',
        };
      }
      return { ok: true, data: serialized };
    } catch (err) {
      return {
        ok: false,
        error: `Không thể lưu trạng thái vào localStorage: ${
          err instanceof Error ? err.message : 'lỗi không xác định'
        }`,
      };
    }
  });
}

export async function forceOverwriteStorage(
  state: AppState,
  expectedCorruptRaw?: string | null,
): Promise<Result<string>> {
  return withStorageLock(() => {
    try {
      const existingRaw = window.localStorage.getItem(STORAGE_KEY);
      if (expectedCorruptRaw !== undefined && existingRaw !== expectedCorruptRaw) {
        return {
          ok: false,
          error:
            'Dữ liệu localStorage đã thay đổi hoặc được khôi phục từ tab khác. Hãy tải lại trạng thái mới nhất thay vì ghi đè.',
        };
      }
      if (existingRaw !== null) {
        try {
          const parsed: unknown = JSON.parse(existingRaw);
          if (validateAppState(parsed).ok) {
            return {
              ok: false,
              error:
                'Dữ liệu hiện tại trong localStorage đang hợp lệ; đã chặn xóa ghi đè bằng khung mẫu để tránh mất dữ liệu.',
            };
          }
        } catch {
          // Existing payload is malformed JSON as expected during corrupt recovery.
        }
      }
      const serialized = JSON.stringify(state);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      if (window.localStorage.getItem(STORAGE_KEY) !== serialized) {
        return {
          ok: false,
          error:
            'Phát hiện ghi đè đồng thời ngay khi lưu vào localStorage. Hãy tải lại trạng thái mới nhất.',
        };
      }
      return { ok: true, data: serialized };
    } catch (err) {
      return {
        ok: false,
        error: `Không thể ghi đè localStorage: ${
          err instanceof Error ? err.message : 'lỗi không xác định'
        }`,
      };
    }
  });
}
