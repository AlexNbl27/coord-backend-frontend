import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { createPinia, setActivePinia } from 'pinia';
import { apiClient } from '@/services/apiClient';

const { push, currentRoute } = vi.hoisted(() => ({
  push: vi.fn(),
  currentRoute: { value: { name: 'checkin', fullPath: '/checkin' } as { name: string; fullPath: string } },
}));

vi.mock('@/router', () => ({ default: { push, currentRoute } }));

function respondWith(status: number) {
  apiClient.defaults.adapter = (config: InternalAxiosRequestConfig) =>
    Promise.reject(
      new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, null, {
        status,
        statusText: '',
        data: { type: '/errors/session', title: 'Reconnectez-vous', status },
        headers: new AxiosHeaders(),
        config,
      }),
    );
}

describe('session expirée', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    push.mockReset();
    currentRoute.value = { name: 'checkin', fullPath: '/checkin' };
  });

  it('un 401 renvoie vers la connexion en gardant la page demandée', async () => {
    respondWith(401);
    await expect(apiClient.get('/api/checkin/me', { skipRetry: true })).rejects.toBeInstanceOf(AxiosError);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'login', query: { redirect: '/checkin' } }));
  });

  it("pas de redirection pour les routes de session elles-mêmes", async () => {
    respondWith(401);
    await expect(apiClient.post('/api/session/login', {})).rejects.toBeInstanceOf(AxiosError);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(push).not.toHaveBeenCalled();
  });

  it('pas de redirection en boucle depuis la page de connexion', async () => {
    currentRoute.value = { name: 'login', fullPath: '/login' };
    respondWith(401);
    await expect(apiClient.get('/api/checkin/me', { skipRetry: true })).rejects.toBeInstanceOf(AxiosError);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(push).not.toHaveBeenCalled();
  });
});
