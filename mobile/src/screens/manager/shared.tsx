import React, { useEffect, useState } from 'react';
import { errorMessage } from '../../api';
import { PERIODS, PeriodKey } from '../../format';
import { BottomSheet, Button, Chip, ErrorBox, Field, Row, useToast } from '../../ui';

const wrap = { flexWrap: 'wrap' } as const;
export const between = { justifyContent: 'space-between' } as const;
export const grow = { flex: 1 } as const;

/** Hàng chip chọn một trong nhiều giá trị (bộ lọc, phân loại). */
export function Choice<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <Row style={wrap}>
      {options.map(o => <Chip key={o.key} label={o.label} active={value === o.key} onPress={() => onChange(o.key)} />)}
    </Row>
  );
}

export const PeriodPicker = ({ value, onChange }: { value: PeriodKey; onChange: (k: PeriodKey) => void }) => <Choice options={PERIODS} value={value} onChange={onChange} />;

export const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([key, label]) => ({ key, label }));

/**
 * Biểu mẫu trong bảng trượt. Lỗi server hiện ngay trong bảng (toast nằm dưới Modal nên không thấy được) và giữ nguyên
 * dữ liệu đã nhập; thành công thì đóng bảng và báo toast.
 */
export function FormSheet({ visible, title, submit, okMsg, disabled, danger, onSubmit, onClose, children }: {
  visible: boolean; title: string; submit: string; okMsg: string; disabled?: boolean; danger?: boolean;
  onSubmit: () => Promise<unknown>; onClose: () => void; children: React.ReactNode;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
  }, [visible]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
      toast.success(okMsg);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title}>
      {children}
      {error ? <ErrorBox message={error} /> : null}
      <Button title={submit} variant={danger ? 'danger' : 'primary'} loading={busy} disabled={disabled} onPress={send} />
      <Button title="Đóng" variant="ghost" onPress={onClose} />
    </BottomSheet>
  );
}

/** Ô tìm kiếm: chỉ báo giá trị ra ngoài sau khi ngừng gõ 300ms để không gọi server mỗi phím. */
export function SearchField({ label, onSearch }: { label: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState('');
  useEffect(() => {
    const t = setTimeout(() => onSearch(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, onSearch]);
  return <Field label={label} value={text} onChangeText={setText} returnKeyType="search" />;
}

/** Số nguyên không âm nhập tay; null nếu để trống, NaN nếu sai. */
export const intOf = (s: string): number | null => (s.trim() === '' ? null : /^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
