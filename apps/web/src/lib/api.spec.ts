import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import { api, setAccessToken, getAccessToken, clearAccessToken } from './api';

// Header access differs across axios versions - read defensively
function readAuth(headers: unknown): string | undefined {
  const h = headers as (Record<string, unknown> & { get?: (k: string) => unknown }) | undefined;
  return (h?.Authorization ?? h?.get?.('Authorization')) as string | undefined;
}

describe('api client', () => {
  let apiMock: MockAdapter;
  let axiosMock: MockAdapter;

  beforeEach(() => {
    apiMock = new MockAdapter(api);
    axiosMock = new MockAdapter(axios);
    clearAccessToken();
  });

  afterEach(() => {
    apiMock.restore();
    axiosMock.restore();
    vi.unstubAllGlobals();
  });

  it('attaches the access token as a Bearer header', async () => {
    setAccessToken('my-token');
    let sent: string | undefined;
    apiMock.onGet('/things').reply((config) => {
      sent = readAuth(config.headers);
      return [200, []];
    });

    await api.get('/things');
    expect(sent).toBe('Bearer my-token');
  });

  it('refreshes on 401 then retries the original request', async () => {
    apiMock.onGet('/protected').replyOnce(401);
    apiMock.onGet('/protected').replyOnce(200, { ok: true });
    axiosMock.onPost(/\/auth\/refresh$/).reply(200, { accessToken: 'fresh' });

    const res = await api.get('/protected');

    expect(res.data).toEqual({ ok: true });
    expect(getAccessToken()).toBe('fresh'); // new token store for future calls
  });

  it('clears auth and redirects to /login when refresh fails', async () => {
    vi.stubGlobal('location', { href: '' });
    setAccessToken('stale');
    apiMock.onGet('/protected').reply(401);
    axiosMock.onPost(/\/auth\/refresh$/).reply(401);

    await expect(api.get('/protected')).rejects.toBeDefined();

    expect(getAccessToken()).toBeNull();
    expect(window.location.href).toBe('/login');
  });
});
