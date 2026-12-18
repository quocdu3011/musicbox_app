import React from 'react';
import { Text, TextInput } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { LoginScreen, RegisterScreen } from '../src/screens/AuthScreens';
import { ApiError } from '../src/api';
import { ThemeProvider, dark } from '../src/theme';
import { ToastProvider } from '../src/ui';

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../src/storage', () => ({ saveSession: jest.fn(), clearSession: jest.fn(), loadSession: jest.fn() }));
jest.setTimeout(30000);

const mockLogin = jest.fn();
const mockRegister = jest.fn();
jest.mock('../src/AuthContext', () => ({ useAuth: () => ({ login: mockLogin, register: mockRegister }) }));

const nav = { navigate: jest.fn(), goBack: jest.fn() } as any;
let root: ReactTestRenderer.ReactTestRenderer;
const render = async (el: React.ReactElement) => {
  await act(async () => {
    root = ReactTestRenderer.create(<ThemeProvider systemScheme="dark"><ToastProvider>{el}</ToastProvider></ThemeProvider>);
  });
};
const input = (label: string) => root.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === label)!;
const type = (label: string, v: string) => act(async () => input(label).props.onChangeText(v));
const btn = (title: string) => root.root.findAll(n => n.props.accessibilityLabel === title && n.props.accessibilityRole === 'button')[0];
const texts = () => root.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
const borderOf = (label: string) => [input(label).props.style].flat(3).reduce((a: any, s: any) => ({ ...a, ...s }), {}).borderColor;

beforeEach(() => {
  jest.clearAllMocks();
  mockLogin.mockResolvedValue(undefined);
  mockRegister.mockResolvedValue(undefined);
});
afterEach(async () => act(async () => root.unmount()));

describe('LoginScreen', () => {
  test('hiện thương hiệu; nút đăng nhập bị khóa đến khi nhập đủ email và mật khẩu', async () => {
    await render(<LoginScreen navigation={nav} route={{} as any} />);
    expect(texts()).toContain('MusicBox');
    expect(btn('Đăng nhập').props.accessibilityState.disabled).toBe(true);
    await type('Email', 'a@b.vn');
    expect(btn('Đăng nhập').props.accessibilityState.disabled).toBe(true);
    await type('Mật khẩu', 'x');
    expect(btn('Đăng nhập').props.accessibilityState.disabled).toBe(false);
  });
  test('gửi đúng email/mật khẩu', async () => {
    await render(<LoginScreen navigation={nav} route={{} as any} />);
    await type('Email', 'khach@musicbox.test');
    await type('Mật khẩu', 'Khach@1234');
    await act(async () => btn('Đăng nhập').props.onPress());
    expect(mockLogin).toHaveBeenCalledWith('khach@musicbox.test', 'Khach@1234');
  });
  test('sai mật khẩu: lỗi hiện ngay dưới ô mật khẩu (viền đỏ), xóa khi người dùng sửa lại', async () => {
    mockLogin.mockRejectedValue(new ApiError(401, 'Sai mật khẩu. Còn 4 lần thử.'));
    await render(<LoginScreen navigation={nav} route={{} as any} />);
    await type('Email', 'a@b.vn');
    await type('Mật khẩu', 'sai');
    await act(async () => btn('Đăng nhập').props.onPress());
    expect(texts()).toContain('Sai mật khẩu. Còn 4 lần thử.');
    expect(borderOf('Mật khẩu')).toBe(dark.danger);
    await type('Mật khẩu', 'sai2');
    expect(texts()).not.toContain('Sai mật khẩu. Còn 4 lần thử.');
    expect(btn('Đăng nhập').props.accessibilityState.busy).toBe(false); // không kẹt ở trạng thái đang tải
  });
  test('mật khẩu bị che mặc định, nút mắt hiện/ẩn', async () => {
    await render(<LoginScreen navigation={nav} route={{} as any} />);
    expect(input('Mật khẩu').props.secureTextEntry).toBe(true);
    await act(async () => btn('Hiện mật khẩu').props.onPress());
    expect(input('Mật khẩu').props.secureTextEntry).toBe(false);
    expect(btn('Ẩn mật khẩu')).toBeTruthy();
    await act(async () => btn('Ẩn mật khẩu').props.onPress());
    expect(input('Mật khẩu').props.secureTextEntry).toBe(true);
  });
  test('chuyển sang đăng ký', async () => {
    await render(<LoginScreen navigation={nav} route={{} as any} />);
    act(() => btn('Chưa có tài khoản? Đăng ký').props.onPress());
    expect(nav.navigate).toHaveBeenCalledWith('Register');
  });
});

describe('RegisterScreen', () => {
  const fill = async (over: Record<string, string> = {}) => {
    const v = { 'Họ tên': 'Lê Văn A', Email: 'a@b.vn', 'Số điện thoại': '0900000009', 'Mật khẩu': 'Matkhau123', 'Nhập lại mật khẩu': 'Matkhau123', ...over };
    for (const [k, val] of Object.entries(v)) await type(k, val);
  };
  test('kiểm tra tại chỗ: mật khẩu ngắn và nhập lại không khớp', async () => {
    await render(<RegisterScreen navigation={nav} route={{} as any} />);
    await type('Mật khẩu', 'abc');
    expect(texts()).toContain('Mật khẩu cần tối thiểu 8 ký tự');
    await type('Mật khẩu', 'Matkhau123');
    await type('Nhập lại mật khẩu', 'khac');
    expect(texts()).toContain('Mật khẩu nhập lại không khớp');
    expect(btn('Tạo tài khoản').props.accessibilityState.disabled).toBe(true);
  });
  test('đủ thông tin thì gửi đúng thứ tự tham số', async () => {
    await render(<RegisterScreen navigation={nav} route={{} as any} />);
    await fill();
    expect(btn('Tạo tài khoản').props.accessibilityState.disabled).toBe(false);
    await act(async () => btn('Tạo tài khoản').props.onPress());
    expect(mockRegister).toHaveBeenCalledWith('Lê Văn A', 'a@b.vn', '0900000009', 'Matkhau123');
  });
  test('email đã dùng (409): lỗi hiện ngay ở ô email, không bật toast; sửa email thì lỗi biến mất', async () => {
    mockRegister.mockRejectedValue(new ApiError(409, 'Email đã được sử dụng'));
    await render(<RegisterScreen navigation={nav} route={{} as any} />);
    await fill();
    await act(async () => btn('Tạo tài khoản').props.onPress());
    expect(texts()).toContain('Email đã được sử dụng');
    expect(borderOf('Email')).toBe(dark.danger);
    expect(root.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'alert')).toHaveLength(0);
    await type('Email', 'khac@b.vn');
    expect(texts()).not.toContain('Email đã được sử dụng');
  });
  test('lỗi khác (vd. mạng) báo bằng toast', async () => {
    mockRegister.mockRejectedValue(new ApiError(0, 'Không kết nối được máy chủ'));
    await render(<RegisterScreen navigation={nav} route={{} as any} />);
    await fill();
    await act(async () => btn('Tạo tài khoản').props.onPress());
    expect(texts()).toContain('Không kết nối được máy chủ');
    expect(root.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'alert')).toHaveLength(1);
  });
});
