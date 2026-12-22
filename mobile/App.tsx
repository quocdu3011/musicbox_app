/* eslint-disable react-native/no-inline-styles -- primitives tính style từ token theo chủ đề lúc render; màn hình dùng primitives, không viết style tay */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DarkTheme, DefaultTheme, NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { AuthProvider, useAuth } from './src/AuthContext';
import type { RootStackParamList } from './src/navigation';
import { Mode, ThemeProvider, useTheme } from './src/theme';
import { Icon, IconName } from './src/icons';
import { ToastProvider, useToast } from './src/toast';
import { loadThemeMode, saveThemeMode } from './src/storage';
import { LoginScreen, RegisterScreen } from './src/screens/AuthScreens';
import { BookRoomScreen } from './src/screens/BookRoomScreen';
import { BookingDetailScreen, BookingsScreen, PaymentsScreen } from './src/screens/BookingScreens';
import { RoomBoardScreen, ShiftScreen, StayDetailScreen, WalkInScreen } from './src/screens/StaffScreens';
import { AdminScreen } from './src/screens/manager/AdminScreen';
import { DashboardScreen } from './src/screens/manager/DashboardScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { IconButton, useUnread } from './src/ui';
import { get } from './src/api';
import type { AppNotification } from './src/types';
import { radius, space } from './src/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator();

const tabIcon = (name: IconName) => ({ color, size }: { color: string; size: number }) => <Icon name={name} color={color} size={size} />;

/** Tiêu đề và thanh tab lấy màu từ bảng màu hiện tại: chrome lùi lại, nội dung là chính (Rams #5). */
function useChrome() {
  const { c } = useTheme();
  return {
    header: {
      headerStyle: { backgroundColor: c.surface },
      headerTintColor: c.text,
      headerTitleStyle: { fontWeight: '700' as const },
      headerShadowVisible: false,
    },
    tabs: {
      headerStyle: { backgroundColor: c.surface },
      headerTintColor: c.text,
      headerTitleStyle: { fontWeight: '700' as const },
      headerShadowVisible: false,
      tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
      tabBarActiveTintColor: c.primaryText,
      tabBarInactiveTintColor: c.muted,
      tabBarLabelStyle: { fontSize: 12, fontWeight: '600' as const },
      tabBarBadgeStyle: { backgroundColor: c.accent, color: '#0D0A17' },
    },
  };
}

function CustomerTabs() {
  const unread = useUnread();
  const { tabs } = useChrome();
  return (
    <Tab.Navigator screenOptions={tabs}>
      <Tab.Screen name="MyBookings" component={BookingsScreen} options={{ title: 'Đơn của tôi', tabBarIcon: tabIcon('calendar-days') }} />
      <Tab.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{ title: 'Thông báo', tabBarIcon: tabIcon('bell'), tabBarBadge: unread > 0 ? unread : undefined }}
      />
      <Tab.Screen name="Payments" component={PaymentsScreen} options={{ title: 'Giao dịch', tabBarIcon: tabIcon('credit-card') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: tabIcon('user') }} />
    </Tab.Navigator>
  );
}

/** Chuông thông báo trên thanh tiêu đề của nhân viên và quản lý; có đơn mới thì hiện toast ngay ở màn hình đang mở. */
function useTeamInbox() {
  const { c } = useTheme();
  const nav = useNavigation<any>();
  const toast = useToast();
  const unread = useUnread(30000, async added => {
    try {
      const [n] = (await get<{ notifications: AppNotification[] }>('/notifications?limit=1')).notifications;
      toast.info(added > 1 ? `Có ${added} thông báo mới. ${n.title}: ${n.body}` : `${n.title}: ${n.body}`);
    } catch {
      // không tải được nội dung thì số trên chuông vẫn báo
    }
  });
  const headerRight = () => (
    <View style={{ marginRight: space.sm }}>
      <IconButton icon="bell" label={unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'} onPress={() => nav.navigate('Inbox')} />
      {unread ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: radius.pill, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: c.dangerFill }}>
          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </View>
  );
  return { headerRight };
}

function StaffTabs() {
  const { tabs } = useChrome();
  const inbox = useTeamInbox();
  return (
    <Tab.Navigator screenOptions={{ ...tabs, ...inbox }}>
      <Tab.Screen name="Board" component={RoomBoardScreen} options={{ title: 'Phòng', tabBarIcon: tabIcon('mic') }} />
      <Tab.Screen name="Bookings" component={BookingsScreen} options={{ title: 'Đơn đặt', tabBarIcon: tabIcon('calendar-days') }} />
      <Tab.Screen name="Shift" component={ShiftScreen} options={{ title: 'Ca làm', tabBarIcon: tabIcon('clock') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: tabIcon('user') }} />
    </Tab.Navigator>
  );
}

function ManagerTabs() {
  const { tabs } = useChrome();
  const inbox = useTeamInbox();
  return (
    <Tab.Navigator screenOptions={{ ...tabs, ...inbox }}>
      <Tab.Screen name="Dashboard" component={DashboardScreen} options={{ title: 'Tổng quan', tabBarIcon: tabIcon('dashboard') }} />
      <Tab.Screen name="Board" component={RoomBoardScreen} options={{ title: 'Phòng', tabBarIcon: tabIcon('mic') }} />
      <Tab.Screen name="Bookings" component={BookingsScreen} options={{ title: 'Đơn đặt', tabBarIcon: tabIcon('calendar-days') }} />
      <Tab.Screen name="Admin" component={AdminScreen} options={{ title: 'Quản trị', tabBarIcon: tabIcon('settings') }} />
      <Tab.Screen name="Profile" component={ProfileScreen} options={{ title: 'Tài khoản', tabBarIcon: tabIcon('user') }} />
    </Tab.Navigator>
  );
}

function Root() {
  const { user, loading } = useAuth();
  const { c } = useTheme();
  const { header } = useChrome();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}>
        <ActivityIndicator size="large" color={c.primaryText} accessibilityLabel="Đang tải" />
      </View>
    );
  }
  return (
    <Stack.Navigator screenOptions={{ ...header, contentStyle: { backgroundColor: c.bg } }}>
      {!user ? (
        <>
          <Stack.Screen name="Login" component={LoginScreen} options={{ title: 'Đăng nhập', headerShown: false }} />
          <Stack.Screen name="Register" component={RegisterScreen} options={{ title: 'Đăng ký' }} />
        </>
      ) : (
        <>
          <Stack.Screen
            name="Tabs"
            component={user.role === 'manager' ? ManagerTabs : user.role === 'staff' ? StaffTabs : CustomerTabs}
            options={{ headerShown: false }}
          />
          <Stack.Screen name="BookRoom" component={BookRoomScreen} options={{ title: 'Đặt phòng' }} />
          <Stack.Screen name="BookingDetail" component={BookingDetailScreen} options={{ title: 'Chi tiết đơn' }} />
          <Stack.Screen name="StayDetail" component={StayDetailScreen} options={{ title: 'Phiên hát' }} />
          <Stack.Screen name="Inbox" component={NotificationsScreen} options={{ title: 'Thông báo' }} />
          <Stack.Screen name="WalkIn" component={WalkInScreen} options={{ title: 'Khách vãng lai' }} />
        </>
      )}
    </Stack.Navigator>
  );
}

/** Chủ đề điều hướng + thanh trạng thái theo bảng màu hiện tại. */
function Shell() {
  const { c, scheme } = useTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, primary: c.primaryText, background: c.bg, card: c.surface, text: c.text, border: c.border, notification: c.accent },
  };
  return (
    <>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'}/>
      <ToastProvider>
        <AuthProvider>
          <NavigationContainer theme={navTheme}>
            <Root />
          </NavigationContainer>
        </AuthProvider>
      </ToastProvider>
    </>
  );
}

export default function App() {
  // Đọc tùy chọn giao diện đã lưu trước khi dựng, để không nháy sai màu lúc mở app.
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => {
    loadThemeMode().then(setMode, () => setMode('system'));
  }, []);
  if (!mode) {
    return null;
  }
  return (
    <SafeAreaProvider>
      <ThemeProvider initialMode={mode} onModeChange={m => saveThemeMode(m).catch(() => {})}>
        <Shell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
