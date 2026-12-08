import { apiClient } from './apiClient';
import type { UserRole } from '../composables/useSession';
import {
  assertionJson,
  registrationJson,
  toCreationOptions,
  toRequestOptions,
  type CreationOptionsJson,
  type RequestOptionsJson,
} from './webauthn';

export interface PasskeyView {
  id: string;
  label: string;
  created: string | null;
  lastUsed: string | null;
  transports: string[];
  synced: boolean;
}

export interface PasskeyUser {
  id: string;
  name: string;
  email: string;
  role?: UserRole;
}

const BASE = '/api/session/passkeys';
const REQUEST_OPTIONS = { withCredentials: true, skipOfflineTrigger: true, skipRetry: true };

let pending: AbortController | null = null;

export function cancelPendingPasskey(): void {
  pending?.abort();
  pending = null;
}

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined'
    && typeof window.PublicKeyCredential === 'function'
    && typeof navigator !== 'undefined'
    && Boolean(navigator.credentials);
}

export async function conditionalLoginAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  try {
    const check = (window.PublicKeyCredential as unknown as { isConditionalMediationAvailable?: () => Promise<boolean> })
      .isConditionalMediationAvailable;
    return typeof check === 'function' ? await check.call(window.PublicKeyCredential) : false;
  } catch {
    return false;
  }
}

export async function createPasskey(label: string): Promise<void> {
  const { data: json } = await apiClient.post<CreationOptionsJson>(`${BASE}/register/options`, {}, REQUEST_OPTIONS);
  const credential = (await navigator.credentials.create({ publicKey: toCreationOptions(json) })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Création annulée.');
  await apiClient.post(`${BASE}/register`, registrationJson(credential, label.trim()), REQUEST_OPTIONS);
}

export async function loginWithPasskey(conditional = false): Promise<PasskeyUser> {
  cancelPendingPasskey();
  const controller = new AbortController();
  pending = controller;
  try {
    const { data: json } = await apiClient.post<RequestOptionsJson>(`${BASE}/authenticate/options`, {}, REQUEST_OPTIONS);
    const credential = (await navigator.credentials.get({
      publicKey: toRequestOptions(json),
      mediation: conditional ? 'conditional' : 'optional',
      signal: controller.signal,
    } as CredentialRequestOptions)) as PublicKeyCredential | null;
    if (controller.signal.aborted) throw new DOMException('Remplacée', 'AbortError');
    if (!credential) throw new Error('Connexion annulée.');
    const { data } = await apiClient.post<{ authenticated: boolean; user: PasskeyUser }>(
      `${BASE}/login`,
      assertionJson(credential),
      REQUEST_OPTIONS,
    );
    if (!data?.authenticated) throw new Error('Connexion par passkey refusée.');
    return data.user;
  } finally {
    if (pending === controller) pending = null;
  }
}

export async function listPasskeys(): Promise<PasskeyView[]> {
  const { data } = await apiClient.get<PasskeyView[]>(BASE, REQUEST_OPTIONS);
  return data;
}

export async function deletePasskey(id: string): Promise<void> {
  await apiClient.delete(`${BASE}/${encodeURIComponent(id)}`, REQUEST_OPTIONS);
}

// Le back exige une connexion récente pour ajouter une passkey (un cookie de session volé ne suffit pas).
export function isReauthRequired(err: unknown): boolean {
  const response = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
  return response?.status === 403 && response.data?.code === 'REAUTH_REQUIRED';
}

export function passkeyErrorMessage(err: unknown, { conditional = false } = {}): string {
  const name = (err as { name?: string })?.name;
  if (name === 'AbortError' || name === 'CanceledError') return '';
  if (conditional && err instanceof DOMException) return '';
  if (name === 'NotAllowedError') return 'Opération annulée ou délai dépassé.';
  if (name === 'InvalidStateError') return 'Cet appareil a déjà une passkey pour ce compte.';
  if (name === 'SecurityError') return 'Ce site ne peut pas utiliser de passkey à cette adresse.';
  if (name === 'NotSupportedError') return 'Cet appareil ne prend pas en charge les passkeys.';
  const response = (err as { response?: { status?: number; data?: { detail?: string; message?: string } } })?.response;
  if (response?.status === 429) return 'Trop de tentatives. Réessayez dans quelques minutes.';
  if (response?.data?.detail || response?.data?.message) return String(response.data.detail || response.data.message);
  return (err as Error)?.message || 'La passkey n\'a pas pu être utilisée.';
}
