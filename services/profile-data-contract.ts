import { z } from 'zod';

const addProfileValue = z.discriminatedUnion('kind', [
  z.object({
    action: z.literal('add'),
    kind: z.literal('address'),
    value: z.string({ error: 'Gib eine vollständige Anschrift ein.' }),
  }),
  z.object({
    action: z.literal('add'),
    kind: z.literal('phone'),
    value: z.string({ error: 'Gib eine vollständige Telefonnummer ein.' }),
    country: z.string({ error: 'Wähle das Land der Telefonnummer.' }).max(5).optional(),
  }),
  z.object({
    action: z.literal('add'),
    kind: z.literal('advertisingId'),
    value: z.object({
      value: z.string({ error: 'Gib die vollständige Werbe-ID deines Geräts mit Bindestrichen ein.' }),
      platform: z.enum(['ios', 'android'], { error: 'Wähle iPhone oder iPad beziehungsweise Android für diese Werbe-ID.' }),
    }, { error: 'Gib die Werbe-ID zusammen mit dem zugehörigen Gerät ein.' }),
  }),
], { error: 'Diese Angabe kann nicht ergänzt werden.' });

export const profileDataAction = z.discriminatedUnion('action', [
  addProfileValue,
  z.object({
    action: z.literal('remove'),
    id: z.string({ error: 'Gib an, welche Angabe entfernt werden soll.' }),
  }),
  z.object({
    action: z.literal('start'),
    email: z.string({ error: 'Gib eine gültige E-Mail-Adresse ein.' }),
    professional: z.boolean({ error: 'Gib mit Ja oder Nein an, ob du die E-Mail-Adresse beruflich nutzt.' }).nullish(),
  }),
  z.object({
    action: z.literal('verify'),
    code: z.string({ error: 'Gib den Bestätigungscode aus deiner E-Mail ein.' }),
  }),
  z.object({ action: z.literal('resend') }),
], { error: 'Unbekannte Aktion.' });
