import React from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { AppNotification } from '../types';
import { post } from '../api';
import { Button, Card, Empty, ErrorBox, Screen, T, refreshUnread, useAction, useGet } from '../ui';
import { fmtDateTime } from '../format';
import { colors } from '../theme';

export function NotificationsScreen() {
  const nav = useNavigation<any>();
  const { busy, run } = useAction();
  const { data, loading, error, reload } = useGet<{ notifications: AppNotification[]; unread: number }>('/notifications');

  const markRead = async (ids: string[] | 'all') => {
    await post('/notifications/read', ids === 'all' ? { all: true } : { ids });
    refreshUnread();
    await reload();
  };

  return (
    <Screen onRefresh={reload} refreshing={loading}>
      {error ? <ErrorBox message={error} onRetry={reload} /> : null}
      {data && data.unread > 0 ? <Button title={`Đánh dấu đã đọc tất cả (${data.unread})`} variant="secondary" loading={busy} onPress={() => run(() => markRead('all'))} /> : null}
      {data && data.notifications.length === 0 ? <Empty text="Chưa có thông báo nào." /> : null}
      {data?.notifications.map(n => (
        <Card
          key={n.id}
          style={n.read_at ? undefined : { borderColor: colors.primary, borderWidth: 2 }}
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
            <T muted size={12}>{fmtDateTime(n.created_at)}</T>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
