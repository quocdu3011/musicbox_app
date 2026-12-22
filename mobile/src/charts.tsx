/* eslint-disable react-native/no-inline-styles -- như components.tsx: style tính từ token theo chủ đề lúc render */
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { ProgressBar, Row, T } from './components';
import { compactMoney, dowLabel, money, percent } from './format';
import { space, useTheme, withAlpha } from './theme';

/** Vạch chia trục tròn số (1/2/5 × 10^n) phủ hết dữ liệu và luôn có mốc 0. */
export function niceTicks(values: number[], count = 3): number[] {
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  if (lo === hi) {
    return [0];
  }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw)!;
  const first = Math.floor(lo / step);
  return Array.from({ length: Math.ceil(hi / step) - first + 1 }, (_, i) => (first + i) * step);
}

export interface Point { key: string; label: string; value: number }

const PLOT_H = 150;
const GUTTER = 46;
const TOP = 10;
const AXIS_H = 20;

/**
 * Cột hoặc đường theo thời gian, một chuỗi, một trục. Chạm vào biểu đồ để xem số của từng mốc.
 * Trình đọc màn hình: vuốt lên/xuống để đổi mốc (vai trò "adjustable").
 */
export function TimeChart({ points, kind, title }: { points: Point[]; kind: 'bar' | 'line'; title: string }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(320);
  const [picked, setPicked] = useState<string | null>(null);
  const ticks = niceTicks(points.map(p => p.value));
  const lo = ticks[0];
  const hi = ticks.length > 1 ? ticks[ticks.length - 1] : 1;
  const plotW = width - GUTTER;
  const band = plotW / Math.max(points.length, 1);
  const x = (i: number) => GUTTER + band * (i + 0.5);
  const y = (v: number) => TOP + PLOT_H * (1 - (v - lo) / (hi - lo));
  const sel = points.findIndex(p => p.key === picked);
  const total = points.reduce((a, p) => a + p.value, 0);
  const caption = sel >= 0 ? `${points[sel].label}: ${money(points[sel].value)}` : `Tổng ${money(total)}`;
  const every = Math.ceil(points.length / Math.max(1, Math.floor(plotW / 44)));
  const move = (d: number) => setPicked(points[Math.max(0, Math.min(points.length - 1, sel < 0 ? (d > 0 ? 0 : points.length - 1) : sel + d))]?.key ?? null);

  const bar = (p: Point, i: number) => {
    if (p.value === 0) {
      return null;
    }
    const w = Math.min(24, Math.max(2, band - 2));
    const left = x(i) - w / 2;
    const end = y(p.value);
    const base = y(0);
    const r = Math.min(4, w / 2, Math.abs(end - base));
    const s = p.value > 0 ? 1 : -1; // đầu dữ liệu bo tròn, chân cột vuông tại mốc 0
    const d = `M${left},${base} V${end + s * r} Q${left},${end} ${left + r},${end} H${left + w - r} Q${left + w},${end} ${left + w},${end + s * r} V${base} Z`;
    return <Path key={p.key} d={d} fill={c.primaryText} opacity={sel >= 0 && sel !== i ? 0.4 : 1} />;
  };

  return (
    <View onLayout={e => setWidth(Math.max(200, e.nativeEvent.layout.width))}>
      <T variant="label">{caption}</T>
      <T muted variant="caption">{sel >= 0 ? 'Chạm lại mốc này để xem tổng' : 'Chạm vào biểu đồ để xem từng mốc'}</T>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={`Biểu đồ ${title}`}
        accessibilityValue={{ text: caption }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => move(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onPress={e => {
          const i = Math.floor((e.nativeEvent.locationX - GUTTER) / band);
          const key = points[Math.max(0, Math.min(points.length - 1, i))]?.key;
          setPicked(key === picked ? null : key ?? null);
        }}>
        <View pointerEvents="none">
          <Svg width={width} height={TOP + PLOT_H + AXIS_H}>
            {ticks.map(t => (
              <G key={t}>
                <Line x1={GUTTER} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? c.muted : c.border} strokeWidth={1} />
                <SvgText x={GUTTER - 6} y={y(t) + 4} fontSize={11} fill={c.muted} textAnchor="end">{compactMoney(t)}</SvgText>
              </G>
            ))}
            {kind === 'bar' ? points.map(bar) : (
              <Path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ')} stroke={c.primaryText} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" fill="none" />
            )}
            {kind === 'line' && points.length ? (() => {
              const i = sel >= 0 ? sel : points.length - 1;
              return <Circle cx={x(i)} cy={y(points[i].value)} r={5} fill={c.primaryText} stroke={c.surface} strokeWidth={2} />;
            })() : null}
            {points.map((p, i) => (i % every === 0 ? (
              <SvgText key={p.key} x={x(i)} y={TOP + PLOT_H + 15} fontSize={11} fill={c.muted} textAnchor="middle">{p.label}</SvgText>
            ) : null))}
          </Svg>
        </View>
      </Pressable>
    </View>
  );
}

export interface Slice { key: string; label: string; value: number; color: string }

/** Vành khuyên cơ cấu kèm chú giải ghi đủ tên, số tiền và tỷ lệ. Phần âm hoặc bằng 0 không vẽ được nên chỉ ghi ở chú giải. */
export function Donut({ slices, title }: { slices: Slice[]; title: string }) {
  const { c } = useTheme();
  const shown = slices.filter(s => s.value > 0);
  const total = shown.reduce((a, s) => a + s.value, 0);
  const R = 46;
  const LEN = 2 * Math.PI * R;
  const gap = shown.length > 1 ? 2 : 0;
  let start = 0;
  return (
    <Row>
      <View accessible accessibilityRole="image" accessibilityLabel={`${title}: ${slices.map(s => `${s.label} ${money(s.value)}`).join(', ')}`}>
        <Svg width={116} height={116}>
          <Circle cx={58} cy={58} r={R} stroke={c.raised} strokeWidth={16} fill="none" />
          <G rotation={-90} origin="58, 58">
            {shown.map(s => {
              const len = (s.value / total) * LEN;
              const at = start;
              start += len;
              return <Circle key={s.key} cx={58} cy={58} r={R} stroke={s.color} strokeWidth={16} fill="none" strokeDasharray={[Math.max(len - gap, 0.5), LEN]} strokeDashoffset={-at} />;
            })}
          </G>
          <SvgText x={58} y={62} fontSize={14} fontWeight="700" fill={c.text} textAnchor="middle">{compactMoney(total)}</SvgText>
        </Svg>
      </View>
      <View style={{ flex: 1, marginLeft: space.lg }}>
        {slices.map(s => (
          <Row key={s.key} style={{ marginVertical: space.xs }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: s.color, marginRight: space.sm }} />
            <View style={{ flex: 1 }}>
              <T variant="caption" muted>{s.label}</T>
              <T variant="label">{money(s.value)}{s.value > 0 ? ` · ${percent(s.value / total)}` : ''}</T>
            </View>
          </Row>
        ))}
      </View>
    </Row>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6, 0]; // thứ Hai trước, Chủ nhật cuối

/** Lưới nhiệt số lượt nhận phòng theo thứ và giờ: một màu, càng đậm càng đông. */
export function BusyGrid({ cells }: { cells: { dow: number; hour: number; n: number }[] }) {
  const { c } = useTheme();
  const [width, setWidth] = useState(320);
  const [picked, setPicked] = useState<{ dow: number; hour: number } | null>(null);
  const first = Math.min(8, ...cells.map(x => x.hour));
  const hours = Array.from({ length: 24 - first }, (_, i) => first + i);
  const max = Math.max(1, ...cells.map(x => x.n));
  const at = (dow: number, hour: number) => cells.find(x => x.dow === dow && x.hour === hour)?.n ?? 0;
  const peak = cells.reduce<(typeof cells)[number] | null>((a, x) => (!a || x.n > a.n ? x : a), null);
  const G_LEFT = 26;
  const cw = (width - G_LEFT) / hours.length;
  const ch = 22;
  const say = (dow: number, hour: number) => `${dowLabel(dow)} ${hour}h–${hour + 1}h: ${at(dow, hour)} lượt`;
  const caption = picked ? say(picked.dow, picked.hour) : peak ? `Đông nhất ${say(peak.dow, peak.hour)}` : '';
  return (
    <View onLayout={e => setWidth(Math.max(200, e.nativeEvent.layout.width))}>
      <T variant="label">{caption}</T>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`Lưới giờ đông khách. ${caption}`}
        onPress={e => {
          const hour = hours[Math.max(0, Math.min(hours.length - 1, Math.floor((e.nativeEvent.locationX - G_LEFT) / cw)))];
          const dow = WEEK[Math.max(0, Math.min(6, Math.floor(e.nativeEvent.locationY / ch)))];
          setPicked(picked?.dow === dow && picked.hour === hour ? null : { dow, hour });
        }}
        style={{ marginTop: space.sm }}>
        <View pointerEvents="none">
          <Svg width={width} height={ch * 7 + AXIS_H}>
            {WEEK.map((dow, row) => (
              <G key={dow}>
                <SvgText x={0} y={row * ch + 15} fontSize={11} fill={c.muted}>{dowLabel(dow)}</SvgText>
                {hours.map((hour, col) => {
                  const n = at(dow, hour);
                  const on = picked?.dow === dow && picked.hour === hour;
                  return (
                    <Rect key={hour} x={G_LEFT + col * cw + 1} y={row * ch + 1} width={cw - 2} height={ch - 2} rx={3}
                      fill={n ? withAlpha(c.primaryText, 0.2 + 0.8 * (n / max)) : withAlpha(c.muted, 0.1)} stroke={on ? c.text : undefined} strokeWidth={on ? 1.5 : 0} />
                  );
                })}
              </G>
            ))}
            {hours.map((h, i) => (h % 4 === 0 ? <SvgText key={h} x={G_LEFT + (i + 0.5) * cw} y={ch * 7 + 14} fontSize={11} fill={c.muted} textAnchor="middle">{`${h}h`}</SvgText> : null))}
          </Svg>
        </View>
      </Pressable>
      <Row style={{ justifyContent: 'flex-end' }}>
        <T muted variant="caption">Ít </T>
        {[0.2, 0.47, 0.73, 1].map(a => <View key={a} style={{ width: 14, height: 10, borderRadius: 2, marginHorizontal: 1, backgroundColor: withAlpha(c.primaryText, a) }} />)}
        <T muted variant="caption"> Nhiều ({max} lượt)</T>
      </Row>
    </View>
  );
}

/** Xếp hạng: tên, số chính, dòng phụ và thanh tỷ lệ so với mục cao nhất. */
export function RankList({ rows }: { rows: { key: string; title: string; value: number; detail?: string }[] }) {
  const max = Math.max(0, ...rows.map(r => r.value));
  return (
    <>
      {rows.map(r => (
        <View key={r.key} style={{ marginBottom: space.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T style={{ flex: 1, marginRight: space.sm }}>{r.title}</T>
            <T bold tabular>{money(r.value)}</T>
          </Row>
          {r.detail ? <T muted variant="caption">{r.detail}</T> : null}
          <View style={{ marginTop: space.xs }}>
            <ProgressBar value={max > 0 && r.value > 0 ? Math.max(0.02, r.value / max) : 0} label={r.title} />
          </View>
        </View>
      ))}
    </>
  );
}
