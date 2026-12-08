import { expect, test } from '@playwright/test';

const APP = process.env.PASSKEY_BASE_URL || 'http://cineslot.localhost:3001';

test('passkey: create, sign in without password, revoke', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  const email = `passkey-${Date.now()}@cineslot.test`;
  await page.goto(`${APP}/login`);
  await page.getByRole('button', { name: /Créer un compte/ }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Nom').fill('Patiente Passkey');
  await page.getByLabel('Mot de passe').fill('mot-de-passe-de-test-123');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto(`${APP}/profil`);
  await page.getByLabel('Nom de l\'appareil').fill('Authentificateur virtuel');
  await page.getByRole('button', { name: 'Créer une passkey' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Passkey créée.' })).toBeVisible();
  await expect(page.getByText('Authentificateur virtuel')).toBeVisible();

  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  expect(credentials).toHaveLength(1);
  expect(credentials[0].isResidentCredential).toBe(true);
  expect(credentials[0].rpId).toBe('cineslot.localhost');

  await page.getByRole('button', { name: 'Se déconnecter' }).first().click();
  await page.goto(`${APP}/login`);
  await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 });
  const me = await page.request.get(`${APP}/api/session`);
  expect((await me.json()).user.email).toBe(email);
  const after = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  expect(after.credentials[0].signCount).toBeGreaterThan(0);

  await page.goto(`${APP}/profil`);
  await page.getByRole('button', { name: 'Supprimer la passkey Authentificateur virtuel' }).click();
  await page.getByRole('button', { name: 'Confirmer la suppression' }).click();
  await expect(page.getByText('Aucune passkey pour le moment.')).toBeVisible();

  await page.getByRole('button', { name: 'Se déconnecter' }).first().click();
  await page.goto(`${APP}/login`);
  await expect(page.getByRole('alert')).toContainText('refusée', { timeout: 10_000 });
  await expect(page).toHaveURL(/\/login/);
});
