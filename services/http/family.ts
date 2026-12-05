import { Hono } from 'hono';
import { z } from 'zod';
import {
  approveFamilyRequest, cancelFamilyRequest, createFamily, familyState, inviteFamilyMember, joinFamily, leaveFamily,
  previewFamilyInvite, removeFamilyMember, revokeFamilyInvite, setFamilySharing,
} from '../family.ts';
import type { HttpBindings } from './environment.ts';
import { readJson, rejectRequest } from './request.ts';
import { workspaceIdentity } from './workspace-state.ts';

const token = z.string({ error: 'Gib den Einmalcode der Einladung ein.' });
const inviteId = z.string({ error: 'Wähle die Einladung in deiner Familiengruppe aus.' });
const familyAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create') }),
  z.object({ action: z.literal('invite') }),
  z.object({ action: z.literal('preview'), token }),
  z.object({ action: z.literal('join'), token, shareSummary: z.boolean({ error: 'Wähle, ob du deinen Schutzstatus teilen möchtest.' }).optional() }),
  z.object({ action: z.literal('approve'), inviteId }),
  z.object({ action: z.literal('cancel-request') }),
  z.object({ action: z.literal('share'), enabled: z.boolean({ error: 'Wähle, ob du deinen Schutzstatus teilen möchtest.' }) }),
  z.object({ action: z.literal('remove'), memberId: z.string({ error: 'Wähle ein Mitglied deiner Familiengruppe aus.' }) }),
  z.object({ action: z.literal('revoke'), inviteId }),
  z.object({ action: z.literal('leave') }),
], { error: 'Unbekannte Aktion.' });

export const familyRoutes = new Hono<HttpBindings>();

familyRoutes.all('/', async (c) => {
  const { account } = workspaceIdentity(c);
  if (c.req.method === 'GET') return c.json(familyState(account));
  if (c.req.method !== 'POST') rejectRequest('Methode nicht verfügbar.', 405);
  const raw = await readJson(c, 2048);
  if (!account?.emailVerified) rejectRequest('Melde dich mit bestätigter Konto-E-Mail an.', 401);
  const parsed = familyAction.safeParse(raw);
  if (!parsed.success) rejectRequest(parsed.error.issues[0]?.message ?? 'Prüfe deine Eingaben.');
  const input = parsed.data;
  switch (input.action) {
    case 'create': return c.json(createFamily(account));
    case 'invite': return c.json(inviteFamilyMember(account));
    case 'preview': return c.json(previewFamilyInvite(account, input));
    case 'join': return c.json(joinFamily(account, input));
    case 'approve': return c.json(approveFamilyRequest(account, input));
    case 'cancel-request': return c.json(cancelFamilyRequest(account));
    case 'share': return c.json(setFamilySharing(account, input));
    case 'remove': return c.json(removeFamilyMember(account, input));
    case 'revoke': return c.json(revokeFamilyInvite(account, input));
    case 'leave': return c.json(leaveFamily(account));
  }
});
