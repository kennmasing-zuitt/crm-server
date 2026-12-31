import type { Express } from 'express';
import { Types } from 'mongoose';

import { makeCompany, makeContact } from '../../../test/factories/people.js';
import type { RoleKey } from '../../roles/index.js';
import { signedInAs, type SignedIn } from '../../../test/session.js';
import { contactTokens } from '../service/tokens.js';

/** A cast of signed-in people: three NCR sales (manager, rep, rep2), one Cebu rep, other roles. */
export interface Cast {
  manager: SignedIn;
  rep: SignedIn;
  rep2: SignedIn;
  rep3: SignedIn;
  as: (role: RoleKey) => Promise<SignedIn>;
}

export async function makeCast(app: Express): Promise<Cast> {
  const ncr = { fields: { team: 'NCR' } };
  return {
    manager: await signedInAs(app, 'SALES_MANAGER', ncr),
    rep: await signedInAs(app, 'SALES_REP', ncr),
    rep2: await signedInAs(app, 'SALES_REP', ncr),
    rep3: await signedInAs(app, 'SALES_REP', { fields: { team: 'Cebu' } }),
    as: (role) => signedInAs(app, role),
  };
}

let counter = 0;

/** A contact owned by `ownerId`, with search tokens as the service writes them. */
export async function contactOf(ownerId: string, fields: Record<string, unknown> = {}) {
  counter += 1;
  const name = { given: 'Liza', family: `Soriano${counter}` };
  const email = `liza.soriano${counter}@habi.com.ph`;
  const phone = `+63918444${String(1000 + counter).slice(-4)}`;
  return makeContact({
    name,
    email,
    phone,
    birthDate: '1990-07-21',
    ownerId: new Types.ObjectId(ownerId),
    searchTokens: contactTokens({ name, email, phone }),
    ...fields,
  });
}

export const companyOf = (ownerId: string, fields: Record<string, unknown> = {}) =>
  makeCompany({ ownerId: new Types.ObjectId(ownerId), ...fields });
