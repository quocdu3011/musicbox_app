/* eslint-disable react-native/no-inline-styles -- primitives tính style từ token theo chủ đề lúc render; màn hình dùng primitives, không viết style tay */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { Icon, IconName } from './icons';
import { useInsets, useReduceMotion } from './components';
import { radius, space, type as typeScale, useTheme } from './theme';

type Kind = 'success' | 'error' | 'info';
type Api = { success: (m: string) => void; error: (m: string) => void; info: (m: string) => void };

const noop = () => {};
const Ctx = createContext<Api>({ success: noop, error: noop, info: noop });
export const useToast = () => useContext(Ctx);

export const TOAST_MS: Record<Kind, number> = { success: 3000, info: 8000, error: 5000 }; // info: báo đơn mới, cần đủ lâu để đọc

/**
 * Phản hồi nhẹ, không chặn thao tác: thay cho hộp thoại hệ thống khi thành công/lỗi.
 * Một toast tại một thời điểm (toast mới thay toast cũ); lỗi hiện lâu hơn; chạm để đóng.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  const insets = useInsets();
  const reduce = useReduceMotion();
  const [t, setT] = useState<{ id: number; kind: Kind; msg: string } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const hide = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
    Animated.timing(anim, { toValue: 0, duration: reduce === true ? 0 : 150, useNativeDriver: true }).start(() => setT(null));
  }, [anim, reduce]);

  const show = useCallback(
    (kind: Kind, msg: string) => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
      seq.current += 1;
      setT({ id: seq.current, kind, msg });
      anim.setValue(0);
      Animated.timing(anim, { toValue: 1, duration: reduce === true ? 0 : 180, useNativeDriver: true }).start();
      timer.current = setTimeout(hide, TOAST_MS[kind]);
    },
    [anim, hide, reduce],
  );
  useEffect(() => () => {
    if (timer.current) {
      clearTimeout(timer.current);
    }
  }, []);

  const api = useMemo<Api>(() => ({ success: m => show('success', m), error: m => show('error', m), info: m => show('info', m) }), [show]);
  const tone: Record<Kind, { color: string; icon: IconName }> = {
    success: { color: c.success, icon: 'circle-check' },
    error: { color: c.danger, icon: 'circle-alert' },
    info: { color: c.info, icon: 'info' },
  };
  return (
    <Ctx.Provider value={api}>
      {children}
      {t ? (
        <Animated.View
          pointerEvents="box-none"
          style={{
            position: 'absolute', left: space.lg, right: space.lg, top: insets.top + space.sm, opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
          }}>
          <Pressable
            onPress={hide}
            accessibilityRole="alert"
            accessibilityLiveRegion={t.kind === 'error' ? 'assertive' : 'polite'}
            accessibilityLabel={t.msg}
            style={{
              flexDirection: 'row', alignItems: 'center', backgroundColor: c.raised, borderRadius: radius.md, padding: space.md,
              borderWidth: 1, borderColor: c.border, borderLeftWidth: 4, borderLeftColor: tone[t.kind].color, elevation: 6,
              shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 },
            }}>
            <View style={{ marginRight: space.md }}><Icon name={tone[t.kind].icon} size={20} color={tone[t.kind].color} /></View>
            <Text numberOfLines={4} style={[typeScale.body, { color: c.text, flex: 1 }]}>{t.msg}</Text>
          </Pressable>
        </Animated.View>
      ) : null}
    </Ctx.Provider>
  );
}
