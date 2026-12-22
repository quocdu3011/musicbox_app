import React, { useState } from 'react';
import type { AuditLog } from '../../types';
import { Card, Empty, ErrorBox, H, LoadMore, Row, SkeletonCards, T, usePaged } from '../../ui';
import { fmtDateTime } from '../../format';
import { auditDetail, auditTitle } from './auditText';
import { Filter, between, grow } from '../../forms';

const GROUPS = [
  { key: '', label: 'Mọi thao tác' }, { key: 'stay', label: 'Phiên hát' }, { key: 'booking', label: 'Đơn đặt' }, { key: 'payment', label: 'Tiền' }, { key: 'menu', label: 'Thực đơn' },
  { key: 'shift', label: 'Ca làm' }, { key: 'expense', label: 'Chi phí' }, { key: 'promo', label: 'Khuyến mãi' }, { key: 'user', label: 'Tài khoản' }, { key: 'auth', label: 'Đăng nhập' }, { key: 'report', label: 'Xem báo cáo' },
];

export function AuditTab() {
  const [group, setGroup] = useState('');
  const { items, loading, loadingMore, error, reload, more, hasMore } = usePaged<AuditLog>(`/audit${group ? `?group=${group}` : '?exclude=report'}`, 'logs', 50);
  return (
    <>
      <Filter options={GROUPS} value={group} onChange={setGroup} />
      <H>Nhật ký thao tác (mới nhất trước)</H>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {loading && items.length === 0 ? <SkeletonCards /> : null}
      {!loading && !error && items.length === 0 ? <Empty icon="scroll-text" text="Chưa có thao tác nào" /> : null}
      {items.map(l => {
        const detail = auditDetail(l.detail);
        return (
          <Card key={l.id}>
            <Row style={between}>
              <T bold style={grow}>{auditTitle(l.action)}</T>
              <T muted variant="caption">{fmtDateTime(l.created_at)}</T>
            </Row>
            <T muted variant="caption">{l.full_name ?? 'Hệ thống/khách'}{l.ip ? ` · ${l.ip}` : ''}</T>
            {detail ? <T variant="caption">{detail}</T> : null}
          </Card>
        );
      })}
      <LoadMore hasMore={hasMore} loading={loadingMore} onPress={more} />
    </>
  );
}
