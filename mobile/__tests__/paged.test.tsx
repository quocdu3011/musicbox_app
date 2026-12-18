import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { usePaged } from '../src/ui';
import * as api from '../src/api';

// useFocusEffect chạy ngay khi mount/khi callback đổi (giống lúc màn hình được focus)
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]),
}));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(20000);

type Item = { id: string };
let view: ReturnType<typeof usePaged<Item>>;
function Host({ path }: { path: string }) {
  view = usePaged<Item>(path, 'rows', 2);
  return null;
}

const page = (ids: string[], next: string | null) => ({ rows: ids.map(id => ({ id })), next_cursor: next });
const calls = () => (api.get as jest.Mock).mock.calls.map(c => c[0] as string);
const flush = () => act(async () => {});

let root: ReactTestRenderer.ReactTestRenderer;
const mount = async (path = '/things') => {
  await act(async () => {
    root = ReactTestRenderer.create(<Host path={path} />);
  });
};
const rerender = (path: string) => act(async () => root.update(<Host path={path} />));

beforeEach(() => {
  jest.spyOn(api, 'get');
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.restoreAllMocks();
});

test('tải trang đầu với limit, có hasMore khi còn con trỏ', async () => {
  (api.get as jest.Mock).mockResolvedValueOnce(page(['a', 'b'], 'C1'));
  await mount();
  expect(calls()).toEqual(['/things?limit=2']);
  expect(view.items.map(x => x.id)).toEqual(['a', 'b']);
  expect(view.hasMore).toBe(true);
  expect(view.loading).toBe(false);
});

test('more() nối trang kế bằng con trỏ, bỏ bản ghi trùng, hết thì hasMore=false', async () => {
  (api.get as jest.Mock)
    .mockResolvedValueOnce(page(['a', 'b'], 'C 1/+'))
    .mockResolvedValueOnce(page(['b', 'c'], 'C2')) // b trùng do dữ liệu dịch chuyển giữa hai lần tải
    .mockResolvedValueOnce(page(['d'], null));
  await mount('/things?x=1');
  await act(async () => view.more());
  expect(calls()[1]).toBe('/things?x=1&limit=2&before=C%201%2F%2B'); // dùng & vì path đã có ?, con trỏ được mã hóa
  expect(view.items.map(x => x.id)).toEqual(['a', 'b', 'c']);
  await act(async () => view.more());
  expect(view.items.map(x => x.id)).toEqual(['a', 'b', 'c', 'd']);
  expect(view.hasMore).toBe(false);
  await act(async () => view.more()); // hết rồi thì không gọi nữa
  expect(api.get).toHaveBeenCalledTimes(3);
});

test('gọi more() hai lần liên tiếp chỉ gửi một yêu cầu', async () => {
  let release!: (v: unknown) => void;
  (api.get as jest.Mock)
    .mockResolvedValueOnce(page(['a', 'b'], 'C1'))
    .mockReturnValueOnce(new Promise(r => (release = r)));
  await mount();
  await act(async () => {
    view.more();
    view.more();
  });
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(view.loadingMore).toBe(true);
  await act(async () => release(page(['c'], null)));
  expect(view.items).toHaveLength(3);
  expect(view.loadingMore).toBe(false);
});

test('đổi bộ lọc: tải lại từ đầu và bỏ phản hồi cũ đến muộn', async () => {
  let slowOld!: (v: unknown) => void;
  (api.get as jest.Mock)
    .mockReturnValueOnce(new Promise(r => (slowOld = r))) // yêu cầu cho bộ lọc cũ, chậm
    .mockResolvedValueOnce(page(['new1'], null)); // yêu cầu cho bộ lọc mới, nhanh
  await mount('/things?status=old');
  await rerender('/things?status=new');
  expect(view.items.map(x => x.id)).toEqual(['new1']);
  await act(async () => slowOld(page(['old1', 'old2'], 'CX'))); // đến sau cùng nhưng đã lỗi thời
  expect(view.items.map(x => x.id)).toEqual(['new1']);
  expect(view.hasMore).toBe(false);
});

test('lỗi khi tải thêm giữ nguyên danh sách, báo lỗi và cho thử lại', async () => {
  (api.get as jest.Mock)
    .mockResolvedValueOnce(page(['a', 'b'], 'C1'))
    .mockRejectedValueOnce(new Error('Mất mạng'))
    .mockResolvedValueOnce(page(['c'], null));
  await mount();
  await act(async () => view.more());
  expect(view.error).toBe('Mất mạng');
  expect(view.items).toHaveLength(2);
  expect(view.hasMore).toBe(true);
  await act(async () => view.more());
  expect(view.items.map(x => x.id)).toEqual(['a', 'b', 'c']);
});

test('lỗi trang đầu: có error, danh sách rỗng, thoát trạng thái loading; reload() tải lại', async () => {
  (api.get as jest.Mock).mockRejectedValueOnce(new Error('Máy chủ lỗi')).mockResolvedValueOnce(page(['z'], null));
  await mount();
  await flush();
  expect(view.error).toBe('Máy chủ lỗi');
  expect(view.items).toEqual([]);
  expect(view.loading).toBe(false);
  await act(async () => view.reload());
  expect(view.error).toBeNull();
  expect(view.items.map(x => x.id)).toEqual(['z']);
});
