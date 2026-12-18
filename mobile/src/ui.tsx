import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { colors, statusColor } from './theme';
import { errorMessage, get } from './api';

export function Screen({
  children,
  onRefresh,
  refreshing,
  pad = true,
}: {
  children: React.ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  pad?: boolean;
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={pad ? styles.screenPad : undefined}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
      }>
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && { opacity: 0.85 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function H({ children }: { children: React.ReactNode }) {
  return <Text style={styles.h}>{children}</Text>;
}

export function T({ children, muted, bold, size, color, style }: { children: React.ReactNode; muted?: boolean; bold?: boolean; size?: number; color?: string; style?: object }) {
  return (
    <Text
      style={[
        { color: muted ? colors.muted : colors.text, fontSize: size ?? 14 },
        bold && { fontWeight: '700' },
        color ? { color } : null,
        style,
      ]}>
      {children}
    </Text>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function KV({ k, v, bold }: { k: string; v: React.ReactNode; bold?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginVertical: 3 }}>
      <T muted>{k}</T>
      <T bold={bold}>{v}</T>
    </Row>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => unknown;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const bg = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : variant === 'secondary' ? '#EDE9FE' : 'transparent';
  const fg = variant === 'secondary' ? colors.primaryDark : variant === 'ghost' ? colors.primary : '#fff';
  return (
    <Pressable
      disabled={disabled || loading}
      onPress={() => {
        onPress();
      }}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: '700' }}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} autoCapitalize="none" {...props} />
    </View>
  );
}

export function Badge({ text, status, color }: { text: string; status?: string; color?: string }) {
  const c = color ?? (status ? statusColor[status] : colors.muted) ?? colors.muted;
  return (
    <View style={[styles.badge, { backgroundColor: c + '22', borderColor: c }]}>
      <Text style={{ color: c, fontSize: 12, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
      <Text style={{ color: active ? '#fff' : colors.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Stepper({ label, value, onChange, min, max, step = 1, format }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; format?: (n: number) => string }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
      <T muted>{label}</T>
      <Row>
        <Pressable style={styles.step} onPress={() => onChange(Math.max(min, value - step))}>
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <Text style={{ minWidth: 70, textAlign: 'center', fontWeight: '700', color: colors.text }}>{format ? format(value) : String(value)}</Text>
        <Pressable style={styles.step} onPress={() => onChange(Math.min(max, value + step))}>
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </Row>
    </Row>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <T muted>{text}</T>
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ borderColor: colors.danger }}>
      <T color={colors.danger}>{message}</T>
      {onRetry ? <Button title="Thử lại" variant="ghost" onPress={onRetry} /> : null}
    </Card>
  );
}

/** Tải dữ liệu GET, tự tải lại mỗi khi màn hình được focus. */
export function useGet<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!path) {
      return;
    }
    setError(null);
    try {
      setData(await get<T>(path));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { data, loading, error, reload: load };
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

// Số thông báo chưa đọc: poll định kỳ khi app đang hiện; màn hình thông báo gọi refreshUnread() sau khi đọc để huy hiệu đổi ngay.
const unreadListeners = new Set<() => void>();
export const refreshUnread = () => unreadListeners.forEach(fn => fn());

export function useUnread(intervalMs = 60000) {
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    try {
      setUnread((await get<{ unread: number }>('/notifications/unread-count')).unread);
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

/** Chạy một hành động async, hiển thị lỗi bằng Alert. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) {
        Alert.alert('Thành công', okMsg);
      }
      return true;
    } catch (e) {
      Alert.alert('Lỗi', errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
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
    <Modal transparent animationType="fade" visible={!!req} onRequestClose={() => close(null)}>
      <View style={styles.modalBack}>
        <View style={styles.modalCard}>
          <Text style={styles.h}>{req?.title}</Text>
          <Field label="Nhập mật khẩu của bạn để xác nhận" value={value} onChangeText={setValue} secureTextEntry autoFocus />
          <View style={styles.modalRow}>
            <Button style={styles.modalBtn} variant="secondary" title="Hủy" onPress={() => close(null)} />
            <Button style={styles.modalBtn} title="Xác nhận" disabled={!value} onPress={() => close(value)} />
          </View>
        </View>
      </View>
    </Modal>
  );
  return { ask, node };
}

const styles = StyleSheet.create({
  modalBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: colors.card, borderRadius: 14, padding: 16 },
  modalRow: { flexDirection: 'row', gap: 8 },
  modalBtn: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.bg },
  screenPad: { padding: 16, paddingBottom: 40 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  h: { fontSize: 18, fontWeight: '800', color: colors.primaryDark, marginBottom: 10, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center' },
  btn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginVertical: 4, minHeight: 44 },
  label: { color: colors.muted, fontSize: 13, marginBottom: 4 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontSize: 15 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, alignSelf: 'flex-start' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff', marginRight: 8, marginBottom: 8 },
  step: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EDE9FE', alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 20, fontWeight: '800', color: colors.primaryDark },
});
