<template>
  <div class="min-h-screen py-8 px-4 sm:px-6 lg:px-8">
    <div class="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 class="font-display text-3xl font-bold text-white tracking-tight">Mon profil</h1>
        <p v-if="currentUser" class="text-cinema-textMuted text-sm mt-1">
          {{ currentUser.name }} · {{ currentUser.email }}
        </p>
      </div>
      <PasskeyManager />
    </div>
  </div>
</template>

<script setup lang="ts">
import PasskeyManager from '../components/PasskeyManager.vue';
import { useSession } from '../composables/useSession';

const { currentUser } = useSession();
</script>
