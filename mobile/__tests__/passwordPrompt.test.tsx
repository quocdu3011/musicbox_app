import React from 'react';
import { Modal, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { usePasswordPrompt } from '../src/ui';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));

jest.setTimeout(20000); // lần chạy đầu phải biên dịch React Native nên chậm

let ask!: (title: string) => Promise<string | null>;

function Host() {
  const p = usePasswordPrompt();
  ask = p.ask;
  return <>{p.node}</>;
}

let root: ReactTestRenderer.ReactTestRenderer;
beforeEach(async () => {
  await act(async () => {
    root = ReactTestRenderer.create(<Host />);
  });
});

const modal = () => root.root.findByType(Modal);
const press = (title: string) => {
  const btn = root.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.children?.includes?.(title)).length > 0)[0];
  return act(async () => {
    btn.props.onPress();
  });
};

test('ẩn khi chưa hỏi, hiện tiêu đề khi ask()', async () => {
  expect(modal().props.visible).toBe(false);
  let pending!: Promise<string | null>;
  await act(async () => {
    pending = ask('Xác nhận đổi vai trò');
  });
  expect(modal().props.visible).toBe(true);
  expect(JSON.stringify(root.toJSON())).toContain('Xác nhận đổi vai trò');
  await press('Hủy');
  await expect(pending).resolves.toBeNull();
});

test('nhập mật khẩu rồi Xác nhận thì trả đúng giá trị và đóng hộp thoại', async () => {
  let pending!: Promise<string | null>;
  await act(async () => {
    pending = ask('Xác nhận');
  });
  const input = root.root.findByType(TextInput);
  expect(input.props.secureTextEntry).toBe(true); // không hiện mật khẩu
  await act(async () => {
    input.props.onChangeText('Manager@123');
  });
  await press('Xác nhận');
  await expect(pending).resolves.toBe('Manager@123');
  expect(modal().props.visible).toBe(false);
});

test('không nhập gì thì nút Xác nhận bị khóa; hủy bằng nút Back trả null', async () => {
  let pending!: Promise<string | null>;
  await act(async () => {
    pending = ask('Xác nhận');
  });
  const confirmBtn = root.root.findAll(n => n.props.disabled !== undefined && n.findAll(c => c.children?.includes?.('Xác nhận')).length > 0)[0];
  expect(confirmBtn.props.disabled).toBe(true);
  await act(async () => {
    modal().props.onRequestClose();
  });
  await expect(pending).resolves.toBeNull();
});

test('lần hỏi sau không giữ lại mật khẩu của lần trước', async () => {
  await act(async () => {
    ask('Lần 1');
  });
  await act(async () => {
    root.root.findByType(TextInput).props.onChangeText('abc12345');
  });
  await press('Hủy');
  await act(async () => {
    ask('Lần 2');
  });
  expect(root.root.findByType(TextInput).props.value).toBe('');
});
