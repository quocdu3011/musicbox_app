import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation';
import type { Booking, Room } from '../types';
import { errorMessage, get, post } from '../api';
import { Button, Card, Field, KV, Row, SkeletonCards, Stepper, T, useToast } from '../ui';
import { FormSheet } from '../forms';
import { dowLabel, isoDateVn, money, vnToIso } from '../format';
import { Palette, useTheme, withAlpha } from '../theme';

// Lưới giờ: mỗi ô 30 phút, từ 08:00 đến 24:00. Giờ đặt tối thiểu 1 tiếng (2 ô).
const OPEN_H = 8;
const CLOSE_H = 24;
const SLOT_MIN = 30;
const SLOTS = ((CLOSE_H - OPEN_H) * 60) / SLOT_MIN;
const MIN_SLOTS = 2;
const CELL_W = 44;
const ROW_H = 44;
const LABEL_W = 64;
const DAYS_AHEAD = 14;

interface ScheduleRoom extends Room {
  busy: { start_at: string; end_at: string }[];
}
interface Sel {
  roomId: string;
  from: number;
  to: number; // chỉ số ô cuối, tính cả ô này
}

const hhmm = (slot: number) => {
  const m = OPEN_H * 60 + slot * SLOT_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

export function BookRoomScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'BookRoom'>) {
  const forGuest = !!route.params?.forGuest;
  const days = useMemo(
    () =>
      Array.from({ length: DAYS_AHEAD }, (_, i) => {
        const iso = isoDateVn(i);
        const [y, mo, d] = iso.split('-').map(Number);
        return { y, mo, d, dow: dowLabel(new Date(`${iso}T00:00:00Z`).getUTCDay()) };
      }),
    [],
  );
  const [dayIdx, setDayIdx] = useState(0);
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState<ScheduleRoom[] | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [price, setPrice] = useState<{ total: number; deposit: number } | null>(null);
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [version, setVersion] = useState(0);
  const stale = useRef(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const toast = useToast();
  const { c } = useTheme();
  const s = useMemo(() => makeStyles(c), [c]);
  const BOOKED = c.accent;
  const LOCKED = withAlpha(c.muted, 0.35);

  const day = days[dayIdx];
  const slotStart = (slot: number) => {
    const m = OPEN_H * 60 + slot * SLOT_MIN;
    return Date.parse(vnToIso(day.y, day.mo, day.d, Math.floor(m / 60), m % 60));
  };

  // Tải lịch của ngày đang chọn
  useEffect(() => {
    let alive = true;
    setRooms(null);
    setSel(null);
    const start = new Date(slotStart(0)).toISOString();
    const end = new Date(slotStart(SLOTS)).toISOString();
    get<{ rooms: ScheduleRoom[] }>(`/rooms/schedule?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`)
      .then(r => alive && setRooms(r.rooms))
      .catch(e => alive && toast.error(errorMessage(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayIdx, version]);

  const now = Date.now();
  const cellState = (r: ScheduleRoom, slot: number): 'free' | 'booked' | 'locked' => {
    const s = slotStart(slot);
    const e = s + SLOT_MIN * 60000;
    if (r.status === 'maintenance' || r.capacity < guests || s < now) {
      return 'locked';
    }
    return r.busy.some(b => Date.parse(b.start_at) < e && Date.parse(b.end_at) > s) ? 'booked' : 'free';
  };

  const allFree = (r: ScheduleRoom, from: number, to: number) => {
    for (let i = from; i <= to; i++) {
      if (cellState(r, i) !== 'free') {
        return false;
      }
    }
    return true;
  };

  const tap = (r: ScheduleRoom, i: number) => {
    if (cellState(r, i) !== 'free') {
      return;
    }
    if (sel && sel.roomId === r.id) {
      if (i === sel.from) {
        setSel(null);
        return;
      }
      if (i > sel.from && allFree(r, sel.from, i)) {
        setSel({ ...sel, to: i });
        return;
      }
    }
    setSel({ roomId: r.id, from: i, to: i + 1 < SLOTS && cellState(r, i + 1) === 'free' ? i + 1 : i });
  };

  const selRoom = rooms?.find(r => r.id === sel?.roomId) ?? null;
  const slots = sel ? sel.to - sel.from + 1 : 0;
  const valid = !!sel && slots >= MIN_SLOTS;
  const minutes = slots * SLOT_MIN;
  const rangeIso = () => {
    const start = new Date(slotStart(sel!.from)).toISOString();
    const end = new Date(slotStart(sel!.to + 1)).toISOString();
    return { start, end };
  };

  // Giá ước tính do máy chủ tính cho khoảng đã chọn
  useEffect(() => {
    setPrice(null);
    if (!sel || !valid) {
      return;
    }
    let alive = true;
    const { start, end } = rangeIso();
    get<{ rooms: Room[] }>(`/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&guests=${guests}`)
      .then(r => {
        const x = r.rooms.find(y => y.id === sel.roomId);
        if (alive && x?.price_estimate !== undefined) {
          setPrice({ total: x.price_estimate, deposit: x.deposit_estimate ?? 0 });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.roomId, sel?.from, sel?.to, guests]);

  const book = async () => {
    const { start, end } = rangeIso();
    try {
      const r = await post<{ booking: Booking }>('/bookings', {
        room_id: sel!.roomId,
        start_at: start,
        end_at: end,
        guests,
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(forGuest ? { guest_name: guestName.trim(), ...(guestPhone.trim() ? { guest_phone: guestPhone.trim() } : {}) } : {}),
      });
      navigation.replace('BookingDetail', { id: r.booking.id });
    } catch (e) {
      stale.current = true; // có thể vừa có người đặt mất: đóng bảng thì tải lại lịch
      throw e;
    }
  };
  const closeSheet = () => {
    setConfirming(false);
    if (stale.current) {
      stale.current = false;
      setVersion(v => v + 1);
    }
  };

  const firstFree = useMemo(() => {
    if (dayIdx !== 0) {
      return 0;
    }
    for (let i = 0; i < SLOTS; i++) {
      if (slotStart(i) + SLOT_MIN * 60000 > Date.now()) {
        return i;
      }
    }
    return 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayIdx]);

  return (
    <View style={s.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
        <View style={s.pad}>
          <Card>
            <T variant="heading">Tháng {day.mo}, {day.y}</T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.days} contentContainerStyle={s.daysInner}>
              {days.map((d, i) => {
                const active = i === dayIdx;
                return (
                  <Pressable
                    key={i}
                    onPress={() => setDayIdx(i)}
                    accessibilityRole="button"
                    accessibilityLabel={`${i === 0 ? 'Hôm nay' : d.dow} ngày ${d.d} tháng ${d.mo}`}
                    accessibilityState={{ selected: active }}
                    hitSlop={{ top: 4, bottom: 4 }}
                    style={[s.day, active && s.dayActive]}>
                    <T variant="caption" color={active ? c.onPrimary : c.muted}>{i === 0 ? 'Nay' : d.dow}</T>
                    <T bold variant="label" color={active ? c.onPrimary : c.text}>{d.d}/{d.mo}</T>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Card>

          <Row style={{ flexWrap: 'wrap', marginTop: 4, marginBottom: 8 }}>
            <Legend color={c.surface} label="Trống" border />
            <Legend color={BOOKED} label="Đã đặt" />
            <Legend color={LOCKED} label="Khoá" />
            <Legend color={c.primary} label="Đang chọn" />
          </Row>
        </View>

        {/* Lưới phòng × giờ */}
        {rooms === null ? (
          <View style={s.pad}><SkeletonCards count={3} /></View>
        ) : (
          <View style={s.gridWrap}>
            <View>
              <View style={[s.headCell, { width: LABEL_W, height: 32 }]} />
              {rooms.map(r => (
                <View key={r.id} style={[s.labelCell, { width: LABEL_W, height: ROW_H }]}>
                  <T bold variant="label">{r.code}</T>
                  <T muted variant="caption">{r.capacity} người</T>
                </View>
              ))}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentOffset={{ x: Math.max(0, (firstFree - 1) * CELL_W), y: 0 }}>
              <View>
                <Row>
                  {Array.from({ length: SLOTS / 2 }, (_, h) => (
                    <View key={h} style={[s.headCell, { width: CELL_W * 2, height: 32 }]}>
                      <T variant="caption" muted>{hhmm(h * 2)}</T>
                    </View>
                  ))}
                </Row>
                {rooms.map(r => (
                  <Row key={r.id}>
                    {Array.from({ length: SLOTS }, (_, i) => {
                      const st = cellState(r, i);
                      const picked = sel?.roomId === r.id && i >= sel.from && i <= sel.to;
                      const bg = picked ? c.primary : st === 'booked' ? BOOKED : st === 'locked' ? LOCKED : c.surface;
                      const stateText = picked ? 'đang chọn' : st === 'free' ? 'trống' : st === 'booked' ? 'đã đặt' : 'không đặt được';
                      return (
                        <Pressable
                          key={i}
                          onPress={() => tap(r, i)}
                          accessibilityRole="button"
                          accessibilityLabel={`Phòng ${r.code}, ${hhmm(i)}, ${stateText}`}
                          accessibilityState={{ selected: picked, disabled: st !== 'free' && !picked }}
                          style={[s.cell, { width: CELL_W, height: ROW_H, backgroundColor: bg }, i % 2 === 1 && s.cellHour]}
                        />
                      );
                    })}
                  </Row>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
        <T muted variant="caption" style={{ marginHorizontal: 16, marginTop: 8 }}>
          Chạm ô bắt đầu rồi chạm ô kết thúc (tối thiểu 1 giờ). Ô xám là quá giờ, đang bảo trì hoặc phòng không đủ chỗ.
        </T>
      </ScrollView>

      {/* Thanh tổng kết cố định phía dưới */}
      <View style={s.bar}>
        <Stepper label="Số người" value={guests} min={1} max={30} onChange={v => { setGuests(v); setSel(null); }} />
        <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
          <T bold>
            {sel && selRoom ? `${selRoom.code} · ${hhmm(sel.from)}–${hhmm(sel.to + 1)}` : 'Chưa chọn giờ'}
          </T>
          {selRoom?.price_per_hour ? <T muted variant="caption">{selRoom.room_type} · từ {money(selRoom.price_per_hour)}/giờ</T> : null}
        </Row>
        <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <T bold>Tổng giờ: {valid ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}` : '—'}</T>
          <T bold color={c.primaryText} tabular>Tổng tiền: {valid ? money(price?.total) : '—'}</T>
        </Row>
        <Button title="Tiếp theo" icon="chevron-right" disabled={!valid} onPress={() => setConfirming(true)} />
      </View>

      <FormSheet
        visible={confirming && !!sel} title="Xác nhận đặt phòng" submit="Đặt phòng" okMsg="Đã giữ chỗ. Đặt cọc trong 15 phút để xác nhận."
        disabled={forGuest && !guestName.trim()} onSubmit={book} onClose={closeSheet}>
        {sel && selRoom ? (
          <>
            <KV k="Phòng" v={`${selRoom.code} · ${selRoom.room_type}`} bold />
            <KV k="Thời gian" v={`${day.dow} ${day.d}/${day.mo}, ${hhmm(sel.from)}–${hhmm(sel.to + 1)}`} />
            <KV k="Số người" v={String(guests)} />
            <KV k="Tiền giờ dự kiến" v={money(price?.total)} />
            <KV k="Đặt cọc (30%)" v={money(price?.deposit)} bold />
            <T muted variant="caption" style={s.policy}>Hủy trước giờ hát ít nhất 2 giờ được hoàn cọc. Tiền giờ cuối cùng tính theo thời gian thực tế, chưa gồm đồ ăn uống.</T>
          </>
        ) : null}
        {forGuest ? (
          <>
            <Field label="Tên khách" value={guestName} onChangeText={setGuestName} autoCapitalize="words" maxLength={100} />
            <Field label="Số điện thoại (không bắt buộc)" value={guestPhone} onChangeText={setGuestPhone} keyboardType="phone-pad" maxLength={20} />
          </>
        ) : null}
        <Field label="Ghi chú cho quán (không bắt buộc)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={300} placeholder="Ví dụ: trang trí sinh nhật" />
      </FormSheet>
    </View>
  );
}

function Legend({ color, label, border }: { color: string; label: string; border?: boolean }) {
  const { c } = useTheme();
  return (
    <Row style={{ marginRight: 14, marginBottom: 4 }}>
      <View style={[{ width: 16, height: 16, borderRadius: 4, marginRight: 6 }, { backgroundColor: color }, border && { borderWidth: 1, borderColor: c.border }]} />
      <T variant="caption">{label}</T>
    </Row>
  );
}

const makeStyles = (c: Palette) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    pad: { padding: 16, paddingBottom: 0 },
    days: { marginTop: 10, marginHorizontal: -16 },
    daysInner: { paddingHorizontal: 16, gap: 8 },
    policy: { marginBottom: 12 },
    day: { alignItems: 'center', paddingVertical: 6, width: 52, minHeight: 48, justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised },
    dayActive: { backgroundColor: c.primary, borderColor: c.primary },
    gridWrap: { flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border },
    headCell: { justifyContent: 'center', alignItems: 'flex-start', paddingLeft: 4, backgroundColor: c.bg, borderBottomWidth: 1, borderColor: c.border },
    labelCell: { justifyContent: 'center', paddingLeft: 8, borderBottomWidth: 1, borderRightWidth: 1, borderColor: c.border, backgroundColor: c.bg },
    cell: { borderBottomWidth: 1, borderRightWidth: StyleSheet.hairlineWidth, borderColor: c.border },
    cellHour: { borderRightWidth: 1 },
    bar: { backgroundColor: c.surface, padding: 16, borderTopWidth: 1, borderColor: c.border },
  });
