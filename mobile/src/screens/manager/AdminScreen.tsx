import React, { useEffect, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { Button, Card, H, ListRow, Screen } from '../../ui';
import type { IconName } from '../../icons';
import { space } from '../../theme';
import { AuditTab } from './AuditTab';
import { CustomersTab } from './CustomersTab';
import { ExpensesTab } from './ExpensesTab';
import { MenuTab } from './MenuTab';
import { PaymentsTab } from './PaymentsTab';
import { PricesTab } from './PricesTab';
import { PromosTab } from './PromosTab';
import { RoomsTab } from './RoomsTab';
import { ShiftsTab } from './ShiftsTab';
import { UsersTab } from './UsersTab';

const TABS = {
  rooms: RoomsTab, prices: PricesTab, shifts: ShiftsTab, menu: MenuTab, customers: CustomersTab,
  payments: PaymentsTab, promos: PromosTab, expenses: ExpensesTab, users: UsersTab, audit: AuditTab,
};
type Tab = keyof typeof TABS;

const SECTIONS: { title: string; items: { tab: Tab; icon: IconName; title: string; subtitle: string }[] }[] = [
  {
    title: 'Vận hành',
    items: [
      { tab: 'rooms', icon: 'door-open', title: 'Phòng', subtitle: 'Trạng thái, doanh thu, công suất từng phòng' },
      { tab: 'prices', icon: 'tag', title: 'Giá phòng', subtitle: 'Đơn giá, giờ cao điểm, ngày lễ' },
      { tab: 'shifts', icon: 'clock', title: 'Ca làm', subtitle: 'Xếp ca và đối soát tiền mặt' },
      { tab: 'menu', icon: 'utensils', title: 'Thực đơn và kho', subtitle: 'Giá bán, giá vốn, nhập hàng' },
    ],
  },
  {
    title: 'Kinh doanh',
    items: [
      { tab: 'customers', icon: 'star', title: 'Khách hàng', subtitle: 'Chi tiêu, số lượt, điểm, lịch sử' },
      { tab: 'payments', icon: 'credit-card', title: 'Giao dịch', subtitle: 'Tra cứu, lọc và hoàn tiền' },
      { tab: 'promos', icon: 'badge-percent', title: 'Khuyến mãi', subtitle: 'Mã giảm giá' },
      { tab: 'expenses', icon: 'wallet', title: 'Chi phí', subtitle: 'Thuê mặt bằng, lương, điện nước...' },
    ],
  },
  {
    title: 'Hệ thống',
    items: [
      { tab: 'users', icon: 'users', title: 'Nhân sự', subtitle: 'Tài khoản và vai trò' },
      { tab: 'audit', icon: 'scroll-text', title: 'Nhật ký', subtitle: 'Mọi thao tác quan trọng' },
    ],
  },
];
const TAB_TITLE = Object.fromEntries(SECTIONS.flatMap(g => g.items.map(i => [i.tab, i.title]))) as Record<Tab, string>;

/**
 * Danh sách nhóm chức năng; chọn một mục thì vào mục đó, Back (phần cứng hoặc nút) quay lại danh sách.
 * Màn hình khác mở thẳng một mục bằng navigate('Admin', { tab }).
 */
export function AdminScreen({ route }: { route?: { params?: { tab?: Tab } } }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const params = route?.params;
  useEffect(() => {
    if (params?.tab) {
      setTab(params.tab);
    }
  }, [params]);
  useEffect(() => {
    if (!tab) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab(null);
      return true;
    });
    return () => sub.remove();
  }, [tab]);

  if (!tab) {
    return (
      <Screen>
        {SECTIONS.map(g => (
          <View key={g.title}>
            <H>{g.title}</H>
            <Card style={{ paddingVertical: space.xs }}>
              {g.items.map(i => (
                <ListRow key={i.tab} icon={i.icon} title={i.title} subtitle={i.subtitle} onPress={() => setTab(i.tab)} />
              ))}
            </Card>
          </View>
        ))}
      </Screen>
    );
  }
  const Content = TABS[tab];
  return (
    <Screen key={tab}>
      <Button title={`Quản trị · ${TAB_TITLE[tab]}`} icon="chevron-left" variant="ghost" onPress={() => setTab(null)} accessibilityHint="Quay lại danh sách chức năng" style={start} />
      <Content />
    </Screen>
  );
}
const start = { alignSelf: 'flex-start' } as const;
