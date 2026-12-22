import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { AppState } from 'react-native';
import { refreshUnread, useUnread } from '../src/ui';
import * as api from '../src/api';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(20000);

let seen = -1;
function Host() {
  seen = useUnread(60000);
  return null;
}

let unread = 2;
const roots: ReactTestRenderer.ReactTestRenderer[] = [];
beforeEach(() => {
  jest.useFakeTimers();
  seen = -1;
  unread = 2;
  jest.spyOn(api, 'get').mockImplementation((async () => ({ unread })) as never);
  (AppState as { currentState: string }).currentState = 'active';
});
afterEach(async () => {
  await act(async () => {
    roots.splice(0).forEach(r => r.unmount()); // dọn listener module-level giữa các test
  });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const mount = async () => {
  let r!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    r = ReactTestRenderer.create(<Host />);
  });
  roots.push(r);
  return r;
};

test('tải số chưa đọc khi mở, rồi poll mỗi phút', async () => {
  await mount();
  expect(seen).toBe(2);
  unread = 5;
  await act(async () => {
    jest.advanceTimersByTime(60000);
  });
  expect(seen).toBe(5);
});

test('không poll khi app ở nền', async () => {
  await mount();
  (AppState as { currentState: string }).currentState = 'background';
  unread = 9;
  await act(async () => {
    jest.advanceTimersByTime(180000);
  });
  expect(seen).toBe(2);
});

test('refreshUnread() cập nhật ngay không đợi chu kỳ poll (sau khi đọc thông báo)', async () => {
  await mount();
  unread = 0;
  await act(async () => {
    refreshUnread();
  });
  expect(seen).toBe(0);
});

test('lỗi mạng giữ nguyên số cũ; gỡ mount thì ngừng poll', async () => {
  const r = await mount();
  (api.get as jest.Mock).mockRejectedValue(new Error('mạng'));
  await act(async () => {
    jest.advanceTimersByTime(60000);
  });
  expect(seen).toBe(2);
  (api.get as jest.Mock).mockClear();
  await act(async () => {
    r.unmount();
  });
  roots.splice(roots.indexOf(r), 1);
  jest.advanceTimersByTime(180000);
  expect(api.get).not.toHaveBeenCalled();
  refreshUnread(); // không còn listener nên không gọi API
  expect(api.get).not.toHaveBeenCalled();
});

test('onNew: chỉ báo phần tăng thêm, không báo ở lần tải đầu hay khi số giảm', async () => {
  const onNew = jest.fn();
  const Bell = () => {
    useUnread(30000, onNew);
    return null;
  };
  await act(async () => {
    roots.push(ReactTestRenderer.create(<Bell />));
  });
  const tick = () => act(async () => jest.advanceTimersByTime(30000));
  expect(onNew).not.toHaveBeenCalled(); // 2 thông báo cũ có sẵn
  unread = 4;
  await tick();
  expect(onNew.mock.calls).toEqual([[2]]);
  await tick();
  unread = 0;
  await tick();
  expect(onNew).toHaveBeenCalledTimes(1);
  unread = 1;
  await tick();
  expect(onNew).toHaveBeenLastCalledWith(1);
});
