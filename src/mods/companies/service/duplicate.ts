import type { ClientSession } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { isDuplicateKey } from '../../../core/db/transaction.js';
import { CompanyModel, companyNameNorm } from '../db/company.model.js';

const taken = (archived: boolean) => {
  const message = archived
    ? 'An archived company already has this name.'
    : 'Another company already has this name.';
  return new AppError('COMPANY_NAME_TAKEN', message, {
    fields: [{ path: 'input.name', rule: 'taken', message }],
  });
};

/** COMPANY_NAME_TAKEN when another company (archived included) has the same normalised name. */
export async function assertNameFree(
  name: string,
  exceptId: string | null,
  session: ClientSession,
) {
  const clash = await CompanyModel.findOne({
    nameNorm: companyNameNorm(name),
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .select('archived')
    .session(session)
    .lean();
  if (clash) throw taken(clash.archived);
}

/** A unique-index race the pre-check missed becomes the same COMPANY_NAME_TAKEN. */
export function nameTakenOr(error: unknown): unknown {
  return isDuplicateKey(error, 'nameNorm') ? taken(false) : error;
}
