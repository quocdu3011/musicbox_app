import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { errorMessage, get } from './api';
import { BottomSheet } from './sheet';
import { useToast } from './toast';
import { Button, Field, Row } from './components';

// Bề mặt giao diện duy nhất cho các màn hình: import từ '../ui'. Thành phần nằm ở components/sheet/toast.
export * from './components';
export * from './sheet';
export * from './toast';

/** Tải dữ liệu GET, tự tải lại mỗi khi màn hình được focus. Phản hồi của yêu cầu cũ đến muộn bị bỏ qua. */
export function useGet<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null }>({ path: null, data: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) {
      return;
    }
    const me = ++seq.current;
    setError(null);
    try {
      const data = await get<T>(path);
      if (me === seq.current) {
        setState({ path, data });
      }
    } catch (e) {
      if (me === seq.current) {
        setError(errorMessage(e));
      }
    } finally {
      if (me === seq.current) {
        setLoading(false);
      }
    }
  }, [path]);
  // Đổi bộ lọc (path khác) thì không hiện số liệu của bộ lọc cũ dưới nhãn mới; path null (bảng đang đóng) giữ dữ liệu.
  const data = !path || state.path === path ? state.data : null;
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  const pending = !!path && state.path !== path && !error;
  return { data, loading: loading || pending, error, reload: load };
}

/**
 * Danh sách phân trang theo con trỏ của server (`before` / `next_cursor`).
 * Đổi `path` (ví dụ đổi bộ lọc) thì tải lại từ đầu; phản hồi của yêu cầu cũ đến muộn bị bỏ qua.
 */
export function usePaged<T extends { id: string }>(path: string, key: string, pageSize = 30) {
  const [items, setItems] = useState<T[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const fetchingMore = useRef(false); // chốt đồng bộ: state loadingMore chưa kịp cập nhật khi bấm đúp
  const url = useCallback(
    (before?: string | null) => `${path}${path.includes('?') ? '&' : '?'}limit=${pageSize}${before ? `&before=${encodeURIComponent(before)}` : ''}`,
    [path, pageSize],
  );
  const load = useCallback(async () => {
    const me = ++seq.current;
    setError(null);
    try {
      const r = await get<Record<string, unknown>>(url());
      if (me === seq.current) {
        setItems(r[key] as T[]);
        setCursor((r.next_cursor as string | null) ?? null);
      }
    } catch (e) {
      if (me === seq.current) {
        setError(errorMessage(e));
      }
    } finally {
      if (me === seq.current) {
        setLoading(false);
      }
    }
  }, [url, key]);
  const more = useCallback(async () => {
    if (!cursor || fetchingMore.current) {
      return;
    }
    fetchingMore.current = true;
    const me = seq.current;
    setLoadingMore(true);
    try {
      const r = await get<Record<string, unknown>>(url(cursor));
      if (me === seq.current) {
        setItems(prev => {
          const seen = new Set(prev.map(x => x.id));
          return [...prev, ...(r[key] as T[]).filter(x => !seen.has(x.id))];
        });
        setCursor((r.next_cursor as string | null) ?? null);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      fetchingMore.current = false;
      setLoadingMore(false);
    }
  }, [cursor, url, key]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { items, loading, loadingMore, error, reload: load, more, hasMore: cursor !== null };
}

export function LoadMore({ hasMore, loading, onPress }: { hasMore: boolean; loading: boolean; onPress: () => unknown }) {
  return hasMore ? <Button title="Tải thêm" variant="secondary" loading={loading} onPress={onPress} /> : null;
}

/** Đồng hồ cho màn hình hiển thị thời gian còn lại: cập nhật mỗi `intervalMs`, chỉ khi app đang hiện. */
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => {
      if (AppState.currentState === 'active') {
        setNow(Date.now());
      }
    }, intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// Số thông báo chưa đọc: poll định kỳ khi app đang hiện; màn hình thông báo gọi refreshUnread() sau khi đọc để huy hiệu đổi ngay.
const unreadListeners = new Set<() => void>();
export const refreshUnread = () => unreadListeners.forEach(fn => fn());

/** `onNew(n)`: được gọi khi số chưa đọc tăng thêm n so với lần xem trước (không gọi ở lần tải đầu). */
export function useUnread(intervalMs = 60000, onNew?: (added: number) => void) {
  const [unread, setUnread] = useState(0);
  const last = useRef<number | null>(null);
  const notifyNew = useRef(onNew);
  notifyNew.current = onNew;
  const load = useCallback(async () => {
    try {
      const n = (await get<{ unread: number }>('/notifications/unread-count')).unread;
      if (last.current !== null && n > last.current) {
        notifyNew.current?.(n - last.current);
      }
      last.current = n;
      setUnread(n);
    } catch {
      // mất mạng thì giữ số cũ
    }
  }, []);
  useEffect(() => {
    load();
    unreadListeners.add(load);
    const t = setInterval(() => {
      if (AppState.currentState === 'active') {
        load();
      }
    }, intervalMs);
    return () => {
      clearInterval(t);
      unreadListeners.delete(load);
    };
  }, [load, intervalMs]);
  return unread;
}

/** Chạy một hành động async; thành công/lỗi báo bằng toast (không chặn thao tác như hộp thoại hệ thống). */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const run = useCallback(async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) {
        toast.success(okMsg);
      }
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return { busy, run };
}

export function confirm(title: string, message: string, onYes: () => void, danger = false) {
  Alert.alert(title, message, [
    { text: 'Không', style: 'cancel' },
    { text: 'Đồng ý', style: danger ? 'destructive' : 'default', onPress: onYes },
  ]);
}

/**
 * Hộp thoại nhập lại mật khẩu để xác nhận thao tác nhạy cảm (MASVS AUTH-3).
 * `ask(title)` trả về mật khẩu đã nhập, hoặc null nếu người dùng hủy. Phải render `node` trong màn hình.
 */
export function usePasswordPrompt() {
  const [req, setReq] = useState<{ title: string; resolve: (v: string | null) => void } | null>(null);
  const [value, setValue] = useState('');
  const ask = useCallback(
    (title: string) =>
      new Promise<string | null>(resolve => {
        setValue('');
        setReq({ title, resolve });
      }),
    [],
  );
  const close = (v: string | null) => {
    req?.resolve(v);
    setReq(null);
    setValue('');
  };
  const node = (
    <BottomSheet visible={!!req} onClose={() => close(null)} title={req?.title}>
      <Field label="Nhập mật khẩu của bạn để xác nhận" value={value} onChangeText={setValue} secureTextEntry autoFocus />
      <Row>
        <Button style={{ flex: 1, marginRight: 8 }} variant="secondary" title="Hủy" onPress={() => close(null)} />
        <Button style={{ flex: 1 }} title="Xác nhận" disabled={!value} onPress={() => close(value)} />
      </Row>
    </BottomSheet>
  );
  return { ask, node };
}
