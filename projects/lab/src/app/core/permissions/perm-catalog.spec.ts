import { describe, expect, it } from 'vitest';

import { ALL_PERMISSION_CODES, PERMISSION_CATALOG } from './perm-catalog';
import { PERM } from './perm-keys';

/**
 * The role editor draws this catalogue as-is, one checkbox per entry, labelled
 * from `name`. A code the catalogue does not list can never be ticked — the
 * editor keeps it on a loaded role but offers no way to grant it — so a new
 * module's permissions reach nobody until they are here.
 */
describe('the permission catalogue', () => {
  it('labels every checkbox in both languages', () => {
    const unlabelled = PERMISSION_CATALOG.flatMap((group) =>
      group.modules.flatMap((module) =>
        module.permissions
          .filter((permission) => !permission.name?.ar?.trim() || !permission.name?.en?.trim())
          .map((permission) => permission.code),
      ),
    );
    expect(unlabelled).toEqual([]);
  });

  it('lists every code once', () => {
    expect(new Set(ALL_PERMISSION_CODES).size).toBe(ALL_PERMISSION_CODES.length);
  });

  it('offers the four WhatsApp permissions under Integrations, as the backend groups them', () => {
    const group = PERMISSION_CATALOG.find((g) => g.key === 'integrations');
    expect(group?.name).toEqual({ ar: 'التكاملات', en: 'Integrations' });

    const whatsapp = group?.modules.find((m) => m.key === 'whatsapp');
    expect(whatsapp?.permissions.map((p) => p.code)).toEqual([
      PERM.whatsappView,
      PERM.whatsappCreate,
      PERM.whatsappUpdate,
      PERM.whatsappCommand,
    ]);
    expect(whatsapp?.permissions.map((p) => p.action)).toEqual(['view', 'create', 'update', 'command']);
  });

  it('names what each WhatsApp permission lets a person do, not the bare verb', () => {
    const whatsapp = PERMISSION_CATALOG.flatMap((g) => g.modules).find((m) => m.key === 'whatsapp');
    const byAction = Object.fromEntries(whatsapp!.permissions.map((p) => [p.action, p.name.en]));
    expect(byAction['view']).toBe('View');
    expect(byAction['command']).toBe('Link / unlink the number');
    expect(byAction['create']).toBe('Send messages');
  });
});
