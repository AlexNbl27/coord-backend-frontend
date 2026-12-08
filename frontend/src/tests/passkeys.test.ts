import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { apiClient } from '../services/apiClient';
import {
  cancelPendingPasskey,
  createPasskey,
  loginWithPasskey,
  isReauthRequired,
  passkeyErrorMessage,
} from '../services/passkeys';
import PasskeyManager from '../components/PasskeyManager.vue';

const creationOptions = {
  rp: { id: 'cineslot.localhost', name: 'CinéSlot' },
  user: { id: 'AQID', name: 'patient@cineslot.test', displayName: 'Patiente' },
  challenge: 'q7lC',
  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  excludeCredentials: [],
};
const requestOptions = { challenge: 'AQID', rpId: 'cineslot.localhost', allowCredentials: [] };

function fakeCredential(kind: 'create' | 'get') {
  const buf = (n: number) => new Uint8Array([n]).buffer;
  return {
    id: 'cred-1',
    rawId: buf(1),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    getClientExtensionResults: () => ({}),
    response: kind === 'create'
      ? { clientDataJSON: buf(2), attestationObject: buf(3), getTransports: () => ['internal'] }
      : { clientDataJSON: buf(2), authenticatorData: buf(3), signature: buf(4), userHandle: buf(5) },
  };
}

function stubWebAuthn(credentials: Record<string, unknown>) {
  vi.stubGlobal('navigator', { ...navigator, credentials });
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
}

describe('passkeys service', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });
  afterEach(() => {
    cancelPendingPasskey();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('creates a passkey: back options, create(), then registration with a trimmed name', async () => {
    const post = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string) => (
      url.endsWith('/register/options') ? { data: creationOptions } : { data: { success: true } }
    ) as any);
    const create = vi.fn().mockResolvedValue(fakeCredential('create'));
    stubWebAuthn({ create });

    await createPasskey('  Téléphone  ');

    expect(post.mock.calls[0][0]).toBe('/api/session/passkeys/register/options');
    const publicKey = create.mock.calls[0][0].publicKey;
    expect(publicKey.challenge).toBeInstanceOf(ArrayBuffer);
    expect(publicKey.user.id).toBeInstanceOf(ArrayBuffer);
    const [url, body, config] = post.mock.calls[1];
    expect(url).toBe('/api/session/passkeys/register');
    expect(body).toMatchObject({ label: 'Téléphone', credential: { id: 'cred-1', response: { attestationObject: 'Aw' } } });
    expect(config).toMatchObject({ withCredentials: true });
  });

  it('a cancelled creation (null) never reaches the back', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: creationOptions } as any);
    stubWebAuthn({ create: vi.fn().mockResolvedValue(null) });
    await expect(createPasskey('x')).rejects.toThrow('Création annulée.');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('logs in: request options, get() with a signal, then the signed assertion', async () => {
    const user = { id: 'u1', name: 'Patiente', email: 'patient@cineslot.test' };
    const post = vi.spyOn(apiClient, 'post').mockImplementation(async (url: string) => (
      url.endsWith('/authenticate/options') ? { data: requestOptions } : { data: { authenticated: true, user } }
    ) as any);
    const get = vi.fn().mockResolvedValue(fakeCredential('get'));
    stubWebAuthn({ get });

    await expect(loginWithPasskey()).resolves.toEqual(user);
    const options = get.mock.calls[0][0];
    expect(options.mediation).toBe('optional');
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.publicKey.challenge).toBeInstanceOf(ArrayBuffer);
    expect(post.mock.calls[1][0]).toBe('/api/session/passkeys/login');
    expect(post.mock.calls[1][1]).toMatchObject({ credential: { response: { signature: 'BA', userHandle: 'BQ' } } });
  });

  it('a conditional request replaced by the button posts nothing', async () => {
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: requestOptions } as any);
    let resolveGet: (value: unknown) => void = () => {};
    stubWebAuthn({ get: vi.fn(() => new Promise((resolve) => { resolveGet = resolve; })) });

    const conditional = loginWithPasskey(true);
    await flushPromises();
    cancelPendingPasskey();
    resolveGet(fakeCredential('get'));

    const error = await conditional.catch((err) => err);
    expect(error.name).toBe('AbortError');
    expect(passkeyErrorMessage(error)).toBe('');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('recognises the recent-login requirement of the back', () => {
    expect(isReauthRequired({ response: { status: 403, data: { code: 'REAUTH_REQUIRED' } } })).toBe(true);
    expect(isReauthRequired({ response: { status: 403, data: {} } })).toBe(false);
    expect(isReauthRequired(new DOMException('x', 'NotAllowedError'))).toBe(false);
  });

  it('maps browser and back errors to readable messages', () => {
    expect(passkeyErrorMessage(new DOMException('x', 'NotAllowedError'))).toBe('Opération annulée ou délai dépassé.');
    expect(passkeyErrorMessage(new DOMException('x', 'SecurityError'))).toContain('ne peut pas utiliser de passkey');
    expect(passkeyErrorMessage(new DOMException('x', 'NotAllowedError'), { conditional: true })).toBe('');
    expect(passkeyErrorMessage({ response: { status: 401, data: { detail: 'Connexion par passkey refusée.' } } }, { conditional: true }))
      .toBe('Connexion par passkey refusée.');
    expect(passkeyErrorMessage({ response: { status: 401, data: { detail: 'Connexion par passkey refusée.' } } }))
      .toBe('Connexion par passkey refusée.');
  });
});

describe('PasskeyManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('lists passkeys and deletes one after confirmation', async () => {
    stubWebAuthn({});
    const get = vi.spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [{ id: 'k1', label: 'Téléphone', created: '2026-11-17T08:52:10Z', lastUsed: null, transports: ['internal'], synced: true }] } as any)
      .mockResolvedValueOnce({ data: [] } as any);
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({ data: null } as any);

    const wrapper = mount(PasskeyManager);
    await flushPromises();
    expect(get).toHaveBeenCalledWith('/api/session/passkeys', expect.objectContaining({ withCredentials: true }));
    expect(wrapper.text()).toContain('Téléphone');
    expect(wrapper.text()).toContain('synchronisée');
    expect(wrapper.text()).toContain('deuxième passkey');

    await wrapper.get('button[aria-label="Supprimer la passkey Téléphone"]').trigger('click');
    expect(del).not.toHaveBeenCalled();
    const confirm = wrapper.findAll('button').find((b) => b.text() === 'Confirmer la suppression')!;
    await confirm.trigger('click');
    await flushPromises();

    expect(del).toHaveBeenCalledWith('/api/session/passkeys/k1', expect.anything());
    expect(wrapper.text()).toContain('Aucune passkey');
    expect(wrapper.find('[role="status"]').text()).toContain('supprimée');
  });
});
