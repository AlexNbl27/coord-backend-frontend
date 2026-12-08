<template>
  <section aria-labelledby="passkeys-title" class="bg-cinema-card/70 p-6 rounded-2xl border border-cinema-border/50 space-y-5">
    <div>
      <h2 id="passkeys-title" class="text-lg font-semibold text-white">Sécurité · Passkeys</h2>
      <p class="text-sm text-cinema-textMuted mt-1">
        Une passkey vous connecte sans mot de passe, avec l'empreinte, le visage ou le code de votre appareil.
        Elle ne fonctionne que sur CinéSlot : un faux site ne peut rien en faire. Votre mot de passe reste votre moyen de secours.
      </p>
    </div>

    <p v-if="!supported" role="status" class="text-sm text-amber-300">
      Ce navigateur ne prend pas en charge les passkeys.
    </p>

    <form v-else class="flex flex-col sm:flex-row gap-3 sm:items-end" @submit.prevent="add">
      <div class="flex-1">
        <label for="passkey-label" class="block text-xs font-medium text-cinema-textMuted mb-1">Nom de l'appareil</label>
        <input
          id="passkey-label"
          v-model="label"
          type="text"
          maxlength="64"
          placeholder="Ex. : Téléphone, ordinateur du bureau"
          class="input"
        />
      </div>
      <button type="submit" class="btn btn-primary" :disabled="busy">
        {{ busy ? 'Patientez…' : 'Créer une passkey' }}
      </button>
    </form>

    <p v-if="message" role="status" class="success-message">{{ message }}</p>
    <p v-if="error" role="alert" class="error-message">{{ error }}</p>
    <div v-if="reauth" class="flex flex-col sm:flex-row sm:items-center gap-3">
      <p class="text-sm text-cinema-textMuted">
        Par sécurité, ajouter une passkey demande une connexion de moins de 10 minutes.
      </p>
      <button type="button" class="btn btn-outline shrink-0" @click="reconnect">Me reconnecter</button>
    </div>

    <div>
      <h3 class="text-sm font-semibold text-white mb-2">Vos passkeys</h3>
      <p v-if="loading" class="text-sm text-cinema-textMuted">Chargement…</p>
      <p v-else-if="passkeys.length === 0" class="text-sm text-cinema-textMuted">Aucune passkey pour le moment.</p>
      <ul v-else class="divide-y divide-cinema-border/40">
        <li v-for="passkey in passkeys" :key="passkey.id" class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="font-medium text-white flex items-center gap-2 flex-wrap">
              <span class="truncate">{{ passkey.label }}</span>
              <span
                v-if="passkey.synced"
                class="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300"
              >synchronisée</span>
            </p>
            <p class="text-xs text-cinema-textMuted mt-0.5">
              Créée le {{ formatDate(passkey.created) }} ·
              {{ passkey.lastUsed ? `dernière utilisation le ${formatDate(passkey.lastUsed)}` : 'jamais utilisée' }}
            </p>
          </div>
          <div class="flex gap-2 shrink-0">
            <template v-if="confirmId === passkey.id">
              <button
                type="button"
                class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-red-600 text-white disabled:opacity-50"
                :disabled="busy"
                @click="remove(passkey)"
              >
                Confirmer la suppression
              </button>
              <button type="button" class="px-3 py-1.5 rounded-xl text-xs border border-cinema-border text-cinema-text" @click="confirmId = null">
                Annuler
              </button>
            </template>
            <button
              v-else
              type="button"
              class="px-3 py-1.5 rounded-xl text-xs font-semibold border border-red-500/50 text-red-300 hover:bg-red-500/10"
              :aria-label="`Supprimer la passkey ${passkey.label}`"
              @click="confirmId = passkey.id"
            >
              Supprimer
            </button>
          </div>
        </li>
      </ul>
      <p v-if="passkeys.length === 1" class="text-xs text-cinema-textMuted mt-3">
        Conseil : créez une deuxième passkey sur un autre appareil, pour ne pas dépendre d'un seul téléphone.
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useSession } from '../composables/useSession';
import {
  createPasskey,
  deletePasskey,
  isReauthRequired,
  listPasskeys,
  passkeyErrorMessage,
  passkeysSupported,
  type PasskeyView,
} from '../services/passkeys';

const supported = passkeysSupported();
const passkeys = ref<PasskeyView[]>([]);
const label = ref('');
const loading = ref(false);
const busy = ref(false);
const message = ref('');
const error = ref('');
const confirmId = ref<string | null>(null);
const reauth = ref(false);
const router = useRouter();
const { logout } = useSession();

async function reconnect() {
  await logout();
  await router.push({ name: 'login', query: { redirect: '/profil' } });
}

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const formatDate = (value: string | null) => (value ? dateFormat.format(new Date(value)) : '—');

async function load() {
  loading.value = true;
  try {
    passkeys.value = await listPasskeys();
  } catch (err) {
    error.value = passkeyErrorMessage(err) || 'Impossible de charger vos passkeys.';
  } finally {
    loading.value = false;
  }
}

async function add() {
  busy.value = true;
  message.value = '';
  error.value = '';
  reauth.value = false;
  try {
    await createPasskey(label.value);
    message.value = 'Passkey créée.';
    label.value = '';
    await load();
  } catch (err) {
    reauth.value = isReauthRequired(err);
    error.value = passkeyErrorMessage(err) || 'Création annulée.';
  } finally {
    busy.value = false;
  }
}

async function remove(passkey: PasskeyView) {
  busy.value = true;
  message.value = '';
  error.value = '';
  try {
    await deletePasskey(passkey.id);
    message.value = `Passkey « ${passkey.label} » supprimée.`;
    confirmId.value = null;
    await load();
  } catch (err) {
    error.value = passkeyErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>
