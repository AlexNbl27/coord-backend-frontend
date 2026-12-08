import { describe, expect, it } from 'vitest';
import { assertionJson, fromBase64Url, registrationJson, toBase64Url, toCreationOptions, toRequestOptions } from '../services/webauthn';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe('webauthn conversions', () => {
  it('encodes without + / nor = and gives back the same bytes', () => {
    const text = toBase64Url(bytes(0xfb, 0xff, 0x00, 0x10));
    expect(text).toBe('-_8AEA');
    expect(text).not.toMatch(/[+/=]/);
    expect(Array.from(new Uint8Array(fromBase64Url(text)))).toEqual([0xfb, 0xff, 0x00, 0x10]);
  });

  it('round-trips every padding length', () => {
    for (let length = 0; length < 40; length++) {
      const data = new Uint8Array(length).map((_, i) => (i * 37 + length) % 256);
      expect(Array.from(new Uint8Array(fromBase64Url(toBase64Url(data))))).toEqual(Array.from(data));
    }
  });

  it('turns creation and request options into ArrayBuffers for the browser', () => {
    const creation = toCreationOptions({
      rp: { id: 'cineslot.localhost', name: 'CinéSlot' },
      user: { id: 'AQID', name: 'a@b.c', displayName: 'A' },
      challenge: '-_8AEA',
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: [{ id: 'BAUG', type: 'public-key', transports: ['internal'] }],
    });
    expect(creation.challenge).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(creation.user.id as ArrayBuffer))).toEqual([1, 2, 3]);
    expect(Array.from(new Uint8Array(creation.excludeCredentials![0].id as ArrayBuffer))).toEqual([4, 5, 6]);

    const request = toRequestOptions({ challenge: 'AQID', rpId: 'cineslot.localhost' });
    expect(request.challenge).toBeInstanceOf(ArrayBuffer);
    expect(request.allowCredentials).toEqual([]);
  });

  it('serializes the authenticator answers in base64url', () => {
    const attestation = {
      id: 'cred', rawId: bytes(1), type: 'public-key', authenticatorAttachment: 'platform',
      getClientExtensionResults: () => ({}),
      response: { clientDataJSON: bytes(2), attestationObject: bytes(3), getTransports: () => ['internal'] },
    } as unknown as PublicKeyCredential;
    expect(registrationJson(attestation, 'Téléphone')).toMatchObject({
      label: 'Téléphone',
      credential: { id: 'cred', rawId: 'AQ', response: { clientDataJSON: 'Ag', attestationObject: 'Aw', transports: ['internal'] } },
    });

    const assertion = {
      id: 'cred', rawId: bytes(1), type: 'public-key', authenticatorAttachment: null,
      getClientExtensionResults: () => ({}),
      response: { clientDataJSON: bytes(2), authenticatorData: bytes(3), signature: bytes(4), userHandle: null },
    } as unknown as PublicKeyCredential;
    expect(assertionJson(assertion).credential.response).toEqual({
      clientDataJSON: 'Ag', authenticatorData: 'Aw', signature: 'BA', userHandle: null,
    });
  });
});
