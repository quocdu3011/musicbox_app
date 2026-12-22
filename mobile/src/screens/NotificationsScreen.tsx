import React from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { AppNotification } from '../types';
import { post } from '../api';
import { Button, Card, Empty, ErrorBox, LoadMore, Screen, SkeletonCards, T, refreshUnread, useAction, usePaged, useUnread } from '../ui';
import { fmtDateTime } from '../format';
import { space, useTheme } from '../theme';

export function NotificationsScreen() {
  const nav = useNavigation<any>();
  const { busy, run } = useAction();
  const { c } = useTheme();
  const { items, loading, loadingMore, error, reload, more, hasMore } = usePaged<AppNotification>('/notifications', 'notifications');
  const unread = useUnread();

  const markRead = async (ids: string[] | 'all') => {
    await post('/notifications/read', ids === 'all' ? { all: true } : { ids });
    refreshUnread();
    await reload();
  };

  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {unread > 0 ? <Button title={`Đánh dấu đã đọc tất cả (${unread})`} variant="secondary" loading={busy} onPress={() => run(() => markRead('all'))} /> : null}
      {loading && items.length === 0 ? <SkeletonCards count={3} /> : null}
      {!loading && !error && items.length === 0 ? <Empty icon="bell" text="Chưa có thông báo nào." /> : null}
      {items.map(n => (
        <Card
          key={n.id}
          accessibilityLabel={`${n.read_at ? '' : 'Chưa đọc. '}${n.title}. ${n.body}`}
          style={n.read_at ? undefined : { borderLeftWidth: 4, borderLeftColor: c.accent }}
          onPress={() =>
            run(async () => {
              if (!n.read_at) {
                await markRead([n.id]);
              }
              if (n.entity === 'booking' && n.entity_id) {
                nav.navigate('BookingDetail', { id: n.entity_id });
              }
            })
          }>
          <View>
            <T bold>{n.title}</T>
            <T>{n.body}</T>
            <T muted variant="caption" style={{ marginTop: space.xs }}>{fmtDateTime(n.created_at)}</T>
          </View>
        </Card>
      ))}
      <LoadMore hasMore={hasMore} loading={loadingMore} onPress={more} />
    </Screen>
  );
}
