import { describe, expect, it } from 'vitest';

import { AppError } from '../../../core/errors/AppError.js';
import { assertPasswordAllowed } from '../service/passwordPolicy.js';

const EMAIL = 'abautista@crm.local';
const verdict = (password: string, email = EMAIL) => {
  try {
    assertPasswordAllowed(password, email);
    return 'ok';
  } catch (error) {
    return error instanceof AppError ? `${error.code}: ${error.message}` : String(error);
  }
};

describe('password policy (NIST SP 800-63B)', () => {
  it.each([
    ['tatlong bibe sa sapa', 'a passphrase with spaces'],
    ['kape\u00f1o-ng-umaga-7', 'non-ASCII letters'],
    ['aaaaaaaaaaab', 'no composition rules: all lower case, 12 characters'],
    ['x'.repeat(127) + 'y', '128 characters'],
    ['\ud83c\udf3a'.repeat(6) + 'halaman', 'characters outside the BMP count once each'],
  ])('accepts %j (%s)', (password) => {
    expect(verdict(password)).toBe('ok');
  });

  it.each([
    ['labing-isa!', /at least 12/],
    ['', /at least 12/],
    ['\ud83c\udf3a'.repeat(11), /at least 12/],
    ['x'.repeat(128) + 'y', /at most 128/],
    ['passwordpassword', /too common/],
    ['qwerty123456!', /too common/],
    ['123456123456', /too common/],
    ['aaaaaaaaaaaa', /too common/],
    ['Password1234', /too common/],
    ['mahal ko si abautista', /email name/],
    ['ABAUTISTA-2026-ok', /email name/],
    ['my crm password 2027', /name of this system/],
    ['CRM-ang-gamit-ko-2027', /name of this system/],
  ])('refuses %j', (password, reason) => {
    const result = verdict(password);
    expect(result).toMatch(/^WEAK_PASSWORD: /);
    expect(result).toMatch(reason);
  });

  it('compares after NFKC, so full-width letters do not slip past the list', () => {
    expect(verdict('\uff50\uff41\uff53\uff53\uff57\uff4f\uff52\uff44password')).toMatch(
      /too common/,
    );
  });

  it('ignores an email name shorter than three characters', () => {
    expect(verdict('ang bahay kubo kahit munti', 'ab@crm.local')).toBe('ok');
  });
});
