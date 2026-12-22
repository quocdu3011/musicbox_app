/* eslint-disable react-native/no-inline-styles -- primitives tính style từ token theo chủ đề lúc render; màn hình dùng primitives, không viết style tay */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { API_URL } from './config';
import { Icon, IconName } from './icons';
import { TOUCH, Variant, radius, space, statusColorOf, type as typeScale, useTheme, withAlpha } from './theme';

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
/** Vùng an toàn (thanh điều hướng hệ thống/tai thỏ); 0 nếu chưa có SafeAreaProvider (vd. trong test). */
export const useInsets = () => useContext(SafeAreaInsetsContext) ?? ZERO_INSETS;

/**
 * Người dùng bật "giảm chuyển động" thì tắt hiệu ứng động không cần thiết.
 * Trả null cho đến khi hệ thống trả lời: chưa biết thì coi như chưa nên chuyển động (tránh nháy một nhịp rồi tắt).
 */
export function useReduceMotion(): boolean | null {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const q = AccessibilityInfo.isReduceMotionEnabled?.();
    if (q) {
      q.then(v => alive && setReduce(!!v)).catch(() => alive && setReduce(false));
    } else {
      setReduce(false);
    }
    return () => {
      alive = false;
    };
  }, []);
  return reduce;
}

/**
 * Bàn phím mở thì cuộn để ô đang nhập (và khoảng 1-2 dòng ngay dưới nó) nằm trên bàn phím.
 * KeyboardAvoidingView chỉ thu nhỏ vùng cuộn, không tự cuộn tới ô nhập.
 * Bọc nội dung bằng `FieldOwner value={owns}`: Field báo cho đúng vùng cuộn chứa nó, vì các tab ẩn cũng nghe sự kiện bàn phím.
 */
const FieldOwnerCtx = createContext<{ current: boolean } | null>(null);
export const FieldOwner = FieldOwnerCtx.Provider;
export function useKeyboardScroll() {
  const ref = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const owns = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sub = Keyboard.addListener('keyboardDidShow', e => {
      if (!owns.current) {
        return;
      }
      // Chờ vùng cuộn thu nhỏ xong rồi mới đo
      timer = setTimeout(() => {
        TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, y, _w, h) => {
          const hidden = y + h + 80 - e.endCoordinates.screenY;
          if (hidden > 0) {
            ref.current?.scrollTo({ y: offset.current + hidden, animated: true });
          }
        });
      }, 100);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);
  const scrollProps = {
    ref,
    scrollEventThrottle: 32,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = e.nativeEvent.contentOffset.y;
    },
  };
  return { owns, scrollProps };
}

// ---- Bố cục -------------------------------------------------------------------------------------------------------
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
  const { c } = useTheme();
  const insets = useInsets();
  const keyboard = useKeyboardScroll();
  return (
    // padding: khi bàn phím mở, đẩy ô nhập lên; nếu cửa sổ đã tự co lại thì phần đẩy thêm bằng 0
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior="padding">
      <ScrollView
        {...keyboard.scrollProps}
        style={{ flex: 1 }}
        contentContainerStyle={pad ? { padding: space.lg, paddingBottom: space.xxl + insets.bottom } : undefined}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={c.primaryText} colors={[c.primary]} progressBackgroundColor={c.surface} />
          ) : undefined
        }>
        <FieldOwner value={keyboard.owns}>{children}</FieldOwner>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { c, scheme } = useTheme();
  const base: ViewStyle = {
    backgroundColor: c.surface,
    borderRadius: radius.lg,
    padding: space.lg,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: c.border,
    ...(scheme === 'light' ? { elevation: 1, shadowColor: '#2A1A5E', shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } } : null),
  };
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        android_ripple={{ color: withAlpha(c.primary, 0.18) }}
        style={({ pressed }) => [base, style, pressed && { opacity: 0.88 }]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[base, style]}>{children}</View>;
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}

export function Divider() {
  const { c } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginVertical: space.sm }} />;
}

// ---- Chữ ----------------------------------------------------------------------------------------------------------
export function T({
  children,
  muted,
  bold,
  size,
  color,
  style,
  variant,
  tabular,
  numberOfLines,
}: {
  children: React.ReactNode;
  muted?: boolean;
  bold?: boolean;
  size?: number;
  color?: string;
  style?: object;
  variant?: Variant;
  tabular?: boolean;
  numberOfLines?: number;
}) {
  const { c } = useTheme();
  // `size` (cũ) vẫn dùng được; ưu tiên `variant`. Dòng cao tối thiểu 1.4× để dấu tiếng Việt không bị cắt.
  const base = variant ? typeScale[variant] : size ? { fontSize: size, lineHeight: Math.round(size * 1.4), fontWeight: '400' as const } : typeScale.body;
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[
        base,
        { color: color ?? (muted ? c.muted : c.text) },
        bold && { fontWeight: '700' },
        tabular && { fontVariant: ['tabular-nums'] },
        style,
      ]}>
      {children}
    </Text>
  );
}

export function H({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <Text accessibilityRole="header" style={[typeScale.heading, { color: c.text, marginTop: space.md, marginBottom: space.sm }]}>
      {children}
    </Text>
  );
}

export function KV({ k, v, bold }: { k: string; v: React.ReactNode; bold?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginVertical: space.xs }}>
      <T muted style={{ flexShrink: 1, marginRight: space.md }}>{k}</T>
      <T bold={bold} tabular>{v}</T>
    </Row>
  );
}

// ---- Nút & điều khiển ---------------------------------------------------------------------------------------------
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
  style,
  icon,
  size = 'md',
  accessibilityHint,
}: {
  title: string;
  onPress: () => unknown;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  icon?: IconName;
  size?: 'md' | 'sm';
  accessibilityHint?: string;
}) {
  const { c } = useTheme();
  const bg = variant === 'primary' ? c.primary : variant === 'danger' ? c.dangerFill : variant === 'secondary' ? c.raised : 'transparent';
  const fg = variant === 'primary' || variant === 'danger' ? c.onPrimary : c.primaryText;
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      hitSlop={size === 'sm' ? { top: 4, bottom: 4 } : undefined}
      android_ripple={{ color: withAlpha(fg, 0.2) }}
      onPress={() => {
        onPress();
      }}
      style={({ pressed }) => [
        {
          minHeight: size === 'sm' ? 40 : TOUCH,
          paddingHorizontal: size === 'sm' ? space.md : space.lg,
          borderRadius: radius.md,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          marginVertical: space.xs,
          backgroundColor: bg,
          borderWidth: variant === 'secondary' ? 1 : 0,
          borderColor: c.border,
        },
        off && { opacity: 0.45 },
        pressed && { opacity: 0.85 },
        style,
      ]}>
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <View style={{ marginRight: space.sm }}><Icon name={icon} size={18} color={fg} /></View> : null}
          <Text style={[typeScale.label, { color: fg }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label, tone }: { icon: IconName; onPress: () => unknown; label: string; tone?: 'danger' }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        onPress();
      }}
      android_ripple={{ color: withAlpha(c.primary, 0.2), radius: 24 }}
      style={({ pressed }) => ({ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} size={22} color={tone === 'danger' ? c.danger : c.primaryText} />
    </Pressable>
  );
}

export function Field({ label, error, helper, style, onFocus, onBlur, ...props }: TextInputProps & { label: string; error?: string; helper?: string }) {
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const owner = useContext(FieldOwnerCtx);
  const [revealed, setRevealed] = useState(false);
  const isSecret = !!props.secureTextEntry; // ô mật khẩu có nút hiện/ẩn để nhập đúng trên điện thoại
  const borderColor = error ? c.danger : focused ? c.primaryText : c.border;
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[typeScale.label, { color: c.muted, marginBottom: space.xs }]}>{label}</Text>
      <View>
        <TextInput
          accessibilityLabel={props.accessibilityLabel ?? label}
          placeholderTextColor={c.muted}
          selectionColor={c.primaryText}
          cursorColor={c.primaryText}
          autoCapitalize="none"
          {...props}
          secureTextEntry={isSecret && !revealed}
          onFocus={e => {
            setFocused(true);
            if (owner) {
              owner.current = true;
            }
            onFocus?.(e);
          }}
          onBlur={e => {
            setFocused(false);
            if (owner) {
              owner.current = false;
            }
            onBlur?.(e);
          }}
          style={[
            {
              minHeight: TOUCH,
              backgroundColor: c.raised,
              borderWidth: 1.5,
              borderColor,
              borderRadius: radius.md,
              paddingHorizontal: space.md,
              paddingRight: isSecret ? TOUCH : space.md,
              paddingVertical: space.sm,
              color: c.text,
              fontSize: 15,
            },
            style,
          ]}
        />
        {isSecret ? (
          <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, justifyContent: 'center' }}>
            <IconButton icon={revealed ? 'eye-off' : 'eye'} label={revealed ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} onPress={() => setRevealed(v => !v)} />
          </View>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[typeScale.caption, { color: c.danger, marginTop: space.xs }]}>{error}</Text>
      ) : helper ? (
        <Text style={[typeScale.caption, { color: c.muted, marginTop: space.xs }]}>{helper}</Text>
      ) : null}
    </View>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 40,
        paddingHorizontal: space.lg,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: active ? c.primary : c.border,
        backgroundColor: active ? c.primary : c.raised,
        marginRight: space.sm,
        marginBottom: space.sm,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.85 : 1,
      })}>
      <Text style={[typeScale.label, { color: active ? c.onPrimary : c.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Stepper({
  label, value, onChange, min, max, step = 1, format,
}: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; format?: (n: number) => string }) {
  const { c } = useTheme();
  const shown = format ? format(value) : String(value);
  const btn = (name: 'minus' | 'plus', next: number, off: boolean, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={() => onChange(next)}
      style={({ pressed }) => ({
        width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border,
        alignItems: 'center', justifyContent: 'center', opacity: off ? 0.4 : pressed ? 0.8 : 1,
      })}>
      <Icon name={name} size={20} color={c.primaryText} />
    </Pressable>
  );
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
      <T muted style={{ flexShrink: 1 }}>{label}</T>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityValue={{ text: shown }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => onChange(e.nativeEvent.actionName === 'increment' ? Math.min(max, value + step) : Math.max(min, value - step))}
        style={{ flexDirection: 'row', alignItems: 'center' }}>
        {btn('minus', Math.max(min, value - step), value <= min, `Giảm ${label}`)}
        <Text style={[typeScale.label, { minWidth: 72, textAlign: 'center', color: c.text, fontVariant: ['tabular-nums'] }]}>{shown}</Text>
        {btn('plus', Math.min(max, value + step), value >= max, `Tăng ${label}`)}
      </View>
    </Row>
  );
}

// ---- Huy hiệu, trạng thái, hàng danh sách ------------------------------------------------------------------------
/** Độ đậm nền nhạt của huy hiệu; đã kiểm tương phản chữ/nền trong __tests__/tokens.test.ts. */
export const BADGE_ALPHA = { dark: 0.18, light: 0.1 } as const;

export function Badge({ text, status, color }: { text: string; status?: string; color?: string }) {
  const { c, scheme } = useTheme();
  const tone = color ?? statusColorOf(c, status);
  return (
    <View
      accessible
      accessibilityLabel={text}
      style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.pill, alignSelf: 'flex-start', backgroundColor: withAlpha(tone, BADGE_ALPHA[scheme]) }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: tone, marginRight: 6 }} />
      <Text style={[typeScale.caption, { color: tone, fontWeight: '700' }]}>{text}</Text>
    </View>
  );
}

/** Ảnh vuông bo góc; chưa có ảnh hoặc tải lỗi thì hiện icon. `path` là đường dẫn của server hoặc data URI. Ảnh chỉ trang trí, tên nằm cạnh. */
export function Thumb({ path, icon, size = 48 }: { path?: string | null; icon: IconName; size?: number }) {
  const { c } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <View style={{ width: size, height: size, borderRadius: radius.md, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginRight: space.md }}>
      {path && failed !== path ? (
        <Image source={{ uri: path.startsWith('/') ? API_URL + path : path }} onError={() => setFailed(path)} style={{ width: size, height: size }} accessible={false} />
      ) : (
        <Icon name={icon} size={Math.round(size * 0.45)} color={c.primaryText} />
      )}
    </View>
  );
}

export function ListRow({
  icon, image, title, subtitle, onPress, right, tone,
}: { icon?: IconName; /** Có truyền (kể cả null) thì hiện ô ảnh thay cho icon tròn. */ image?: string | null; title: string; subtitle?: string; onPress?: () => void; right?: React.ReactNode; tone?: 'danger' }) {
  const { c } = useTheme();
  const fg = tone === 'danger' ? c.danger : c.text;
  const body = (
    <>
      {icon && image !== undefined ? <Thumb path={image} icon={icon} /> : icon ? (
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', marginRight: space.md }}>
          <Icon name={icon} size={20} color={tone === 'danger' ? c.danger : c.primaryText} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[typeScale.label, { color: fg }]}>{title}</Text>
        {subtitle ? <Text style={[typeScale.caption, { color: c.muted }]}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-right" size={18} color={c.muted} /> : null)}
    </>
  );
  const style = { minHeight: 56, flexDirection: 'row' as const, alignItems: 'center' as const, paddingVertical: space.sm };
  if (!onPress) {
    return <View style={style}>{body}</View>;
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title} onPress={onPress}
      android_ripple={{ color: withAlpha(c.primary, 0.14) }} style={({ pressed }) => [style, pressed && { opacity: 0.8 }]}>
      {body}
    </Pressable>
  );
}

export function Empty({ text, icon = 'sparkles', action }: { text: string; icon?: IconName; action?: { label: string; onPress: () => void } }) {
  const { c } = useTheme();
  return (
    <View style={{ padding: space.xxl, alignItems: 'center' }}>
      <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', marginBottom: space.md }}>
        <Icon name={icon} size={26} color={c.muted} />
      </View>
      <T muted style={{ textAlign: 'center' }}>{text}</T>
      {action ? <Button title={action.label} variant="secondary" onPress={action.onPress} style={{ marginTop: space.md }} /> : null}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { c } = useTheme();
  return (
    <Card style={{ borderColor: withAlpha(c.danger, 0.6) }}>
      <View accessibilityRole="alert" style={{ flexDirection: 'row' }}>
        <View style={{ marginRight: space.md, marginTop: 2 }}><Icon name="circle-alert" size={20} color={c.danger} /></View>
        <View style={{ flex: 1 }}><T color={c.danger}>{message}</T></View>
      </View>
      {onRetry ? <Button title="Thử lại" variant="ghost" size="sm" onPress={onRetry} style={{ alignSelf: 'flex-start' }} /> : null}
    </Card>
  );
}

// ---- Tải & tiến độ ------------------------------------------------------------------------------------------------
export function Skeleton({ height = 16, width = '100%', radius: r = radius.sm, style }: { height?: number; width?: number | string; radius?: number; style?: ViewStyle }) {
  const { c } = useTheme();
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    if (reduce !== false) {
      v.setValue(0.6); // chưa biết hoặc đang giảm chuyển động: đứng yên
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 0.9, duration: 800, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0.5, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, v]);
  return <Animated.View style={[{ height, width: width as ViewStyle['width'], borderRadius: r, backgroundColor: c.raised, opacity: v }, style]} />;
}

/** Khung chờ dạng thẻ: thay cho chữ "Đang tải…" để bố cục không nhảy khi dữ liệu về. */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Đang tải">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i}>
          <Skeleton height={18} width="55%" />
          <Skeleton height={14} width="80%" style={{ marginTop: space.sm }} />
          <Skeleton height={14} width="40%" style={{ marginTop: space.sm }} />
        </Card>
      ))}
    </View>
  );
}

export function ProgressBar({ value, color, label }: { value: number; color?: string; label?: string }) {
  const { c } = useTheme();
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: c.raised, overflow: 'hidden' }}>
      <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: color ?? c.primaryText }} />
    </View>
  );
}
