import { api, ApiError, errorMessage, getSession, setSession, setSessionLostHandler } from '../src/api';
import { clearSession, saveSession } from '../src/storage';
import type { Session } from '../src/types';

jest.mock('../src/storage', () => ({
  saveSession: jest.fn(async () => {}),
  clearSession: jest.fn(async () => {}),
  loadSession: jest.fn(async () => null),
}));

type Reply = { status: number; body?: unknown };
type Call = { path: string; method: string; auth?: string; body?: any };

const reply = ({ status, body }: Reply) =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (body === undefined) {
        throw new Error('no body');
      }
      return body;
    },
  }) as unknown as Response;

const session = (over: Partial<Session> = {}): Session =>
  ({
    user: { id: 'u1', full_name: 'A', email: 'a@x.test', phone: null, role: 'customer' },
    access_token: 'acc-old',
    refresh_token: 'ref-old',
    ...over,
  }) as Session;

// Mong đợi yêu cầu bị từ chối và trả về ApiError; nếu thành công thì test fail.
const fail = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error('expected request to fail');
    },
    (e: ApiError) => e,
  );

let calls: Call[];
let handler: (c: Call) => Reply | Promise<Reply>;

beforeEach(() => {
  calls = [];
  handler = () => ({ status: 200, body: {} });
  (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
    const call: Call = {
      path: url.replace(/^https?:\/\/[^/]+/, ''),
      method: init.method,
      auth: init.headers.Authorization,
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return reply(await handler(call));
  });
  setSession(session());
  setSessionLostHandler(null);
  (saveSession as jest.Mock).mockClear();
  (clearSession as jest.Mock).mockClear();
});

describe('api: yêu cầu thường', () => {
  test('gắn Bearer token và trả JSON', async () => {
    handler = () => ({ status: 200, body: { ok: 1 } });
    expect(await api('GET', '/rooms')).toEqual({ ok: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0].auth).toBe('Bearer acc-old');
  });

  test('không gắn Authorization khi chưa đăng nhập', async () => {
    setSession(null);
    await api('POST', '/auth/login', { email: 'a' });
    expect(calls[0].auth).toBeUndefined();
    expect(calls[0].body).toEqual({ email: 'a' });
  });

  test('lỗi 4xx thành ApiError mang status, message và details', async () => {
    handler = () => ({ status: 400, body: { error: 'Dữ liệu không hợp lệ', details: [{ path: 'x', message: 'sai' }] } });
    const err = await fail(api('POST', '/bookings', {}));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(errorMessage(err)).toBe('Dữ liệu không hợp lệ: sai');
    expect(calls).toHaveLength(1); // 400 không kích hoạt refresh
  });

  test('lỗi mạng thành ApiError status 0', async () => {
    (globalThis as any).fetch = jest.fn(async () => {
      throw new TypeError('network');
    });
    const err = await fail(api('GET', '/rooms'));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/kết nối/);
  });

  test('lỗi không có body dùng thông báo mặc định', async () => {
    handler = () => ({ status: 500 });
    const err = await fail(api('GET', '/rooms'));
    expect(err.message).toBe('Lỗi 500');
  });
});

describe('api: làm mới token khi gặp 401', () => {
  test('refresh thành công: lưu cả access và refresh token mới rồi gọi lại yêu cầu', async () => {
    handler = c => {
      if (c.path === '/auth/refresh') {
        expect(c.body).toEqual({ refresh_token: 'ref-old' });
        return { status: 200, body: { access_token: 'acc-new', refresh_token: 'ref-new' } };
      }
      return c.auth === 'Bearer acc-new' ? { status: 200, body: { rooms: [] } } : { status: 401, body: { error: 'hết hạn' } };
    };
    expect(await api('GET', '/rooms')).toEqual({ rooms: [] });
    expect(calls.map(c => c.path)).toEqual(['/rooms', '/auth/refresh', '/rooms']);
    expect(getSession()).toMatchObject({ access_token: 'acc-new', refresh_token: 'ref-new' });
    expect(saveSession).toHaveBeenCalledWith(expect.objectContaining({ refresh_token: 'ref-new' }));
  });

  test('nhiều yêu cầu 401 cùng lúc chỉ gọi refresh một lần (token xoay vòng dùng một lần)', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = () => r()));
    handler = async c => {
      if (c.path === '/auth/refresh') {
        await gate; // giữ refresh lại để cả ba yêu cầu đều đã nhận 401
        return { status: 200, body: { access_token: 'acc-new', refresh_token: 'ref-new' } };
      }
      return c.auth === 'Bearer acc-new' ? { status: 200, body: { path: c.path } } : { status: 401, body: {} };
    };
    const all = Promise.all([api('GET', '/a'), api('GET', '/b'), api('GET', '/c')]);
    await new Promise<void>(r => setTimeout(r, 20));
    release();
    expect(await all).toEqual([{ path: '/a' }, { path: '/b' }, { path: '/c' }]);
    expect(calls.filter(c => c.path === '/auth/refresh')).toHaveLength(1);
    expect(saveSession).toHaveBeenCalledTimes(1);
  });

  test('sau khi refresh xong, lần 401 kế tiếp lại refresh được (cờ refresh được nhả)', async () => {
    let round = 0;
    handler = c => {
      if (c.path === '/auth/refresh') {
        round += 1;
        return { status: 200, body: { access_token: `acc-${round}`, refresh_token: `ref-${round}` } };
      }
      return c.auth === `Bearer acc-${round}` && round > 0 ? { status: 200, body: {} } : { status: 401, body: {} };
    };
    await api('GET', '/a');
    await api('GET', '/b'); // acc-1 vẫn đúng nên không refresh thêm
    expect(round).toBe(1);
    setSession({ ...getSession()!, access_token: 'het-han' });
    await api('GET', '/c');
    expect(round).toBe(2);
    expect(calls.filter(c => c.path === '/auth/refresh').map(c => c.body.refresh_token)).toEqual(['ref-old', 'ref-1']);
  });

  test('refresh bị từ chối: xóa phiên, gọi onSessionLost và ném lỗi 401', async () => {
    const lost = jest.fn();
    setSessionLostHandler(lost);
    handler = c => (c.path === '/auth/refresh' ? { status: 401, body: { error: 'x' } } : { status: 401, body: { error: 'Token hết hạn' } });
    const err = await fail(api('GET', '/rooms'));
    expect(err.status).toBe(401);
    expect(getSession()).toBeNull();
    expect(clearSession).toHaveBeenCalledTimes(1);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  test('refresh gặp lỗi mạng cũng được coi là mất phiên', async () => {
    const lost = jest.fn();
    setSessionLostHandler(lost);
    let first = true;
    (globalThis as any).fetch = jest.fn(async () => {
      if (first) {
        first = false;
        return reply({ status: 401, body: {} });
      }
      throw new TypeError('network');
    });
    await api('GET', '/rooms').catch(() => {});
    expect(getSession()).toBeNull();
    expect(lost).toHaveBeenCalledTimes(1);
  });

  test('401 ở đường /auth/* (vd. đăng nhập sai) không kích hoạt refresh', async () => {
    handler = () => ({ status: 401, body: { error: 'Sai mật khẩu. Còn 4 lần thử.' } });
    const err = await fail(api('POST', '/auth/login', { email: 'a', password: 'b' }));
    expect(err.message).toBe('Sai mật khẩu. Còn 4 lần thử.');
    expect(calls).toHaveLength(1);
    expect(getSession()).not.toBeNull();
  });

  test('401 khi chưa có phiên thì không refresh', async () => {
    setSession(null);
    handler = () => ({ status: 401, body: { error: 'Thiếu token' } });
    await api('GET', '/rooms').catch(() => {});
    expect(calls.map(c => c.path)).toEqual(['/rooms']);
  });

  test('yêu cầu gọi lại vẫn 401 thì ném lỗi, không refresh vòng lặp', async () => {
    handler = c =>
      c.path === '/auth/refresh'
        ? { status: 200, body: { access_token: 'acc-new', refresh_token: 'ref-new' } }
        : { status: 401, body: { error: 'vẫn từ chối' } };
    const err = await fail(api('GET', '/rooms'));
    expect(err.status).toBe(401);
    expect(calls.map(c => c.path)).toEqual(['/rooms', '/auth/refresh', '/rooms']);
  });
});

describe('errorMessage', () => {
  test('các dạng lỗi', () => {
    expect(errorMessage(new ApiError(409, 'Trùng'))).toBe('Trùng');
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage(undefined)).toBe('Có lỗi xảy ra');
  });
});
