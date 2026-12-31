import { describe, expect, it } from 'vitest';

import { contactFieldRules, maskContactFields } from '../fieldRules.js';
import { ROLE_KEYS, rolesPort } from '../index.js';

const caller = (roleKey: string) => ({
  principal: { roleKey },
  permissions: new Set<string>(rolesPort.permissionsFor(roleKey)),
});

const fields = { email: 'jane@example.test', phone: '+639171234567', birthDate: '1990-02-03' };

describe('contact PII presentation helper', () => {
  it('masks PII without mutating the supplied projection', () => {
    const before = { ...fields };
    expect(maskContactFields(caller('VIEWER'), fields)).toEqual({
      email: 'j•••@example.test',
      phone: '+63•••••4567',
      birthDate: null,
      masked: true,
    });
    expect(fields).toEqual(before);
    expect(maskContactFields(caller('SALES_REP'), fields)).toEqual({ ...fields, masked: false });
  });
  it('fails closed for missing permission, principal or unknown role', () => {
    for (const actor of [
      { ...caller('SUPER_ADMIN'), permissions: new Set<string>() },
      { principal: null, permissions: new Set(['contacts:read']) },
      { principal: { roleKey: 'UNKNOWN' }, permissions: new Set(['contacts:read']) },
    ]) {
      expect(maskContactFields(actor, fields).birthDate).toBeNull();
      expect(maskContactFields(actor, fields).masked).toBe(true);
    }
  });
  it('preserves nulls and does not reveal short or malformed values', () => {
    expect(maskContactFields(caller('SUPPORT_ADMIN'), {})).toEqual({
      email: null,
      phone: null,
      birthDate: null,
      masked: true,
    });
    expect(maskContactFields(caller('VIEWER'), { email: 'x', phone: '+123' })).toMatchObject({
      email: '•••',
      phone: '•••',
    });
  });
});

describe('DECISIONS 13 contact field rules', () => {
  it('masks exactly Support Admin and Viewer contact PII', () => {
    for (const roleKey of ROLE_KEYS) {
      const masked = roleKey === 'SUPPORT_ADMIN' || roleKey === 'VIEWER';
      expect(contactFieldRules(caller(roleKey)), roleKey).toEqual({
        email: masked ? 'MASK' : 'READ',
        phone: masked ? 'MASK' : 'READ',
        birthDate: masked ? 'HIDE' : 'READ',
      });
    }
  });
});
