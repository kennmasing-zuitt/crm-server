import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRef } from '../../../core/ports.js';
import { companiesPort } from '../../companies/index.js';

/** The company a contact links to must be readable by the caller (companiesPort.canRead). */
export async function assertCompanyReadable(
  ctx: PortCaller,
  companyId: string | undefined,
  path: string,
): Promise<void> {
  if (!companyId || (await companiesPort.canRead(ctx, companyId))) return;
  throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path, rule: 'not_found', message: 'Company not found.' }],
  });
}

/** Timeline refs for company ids the caller can read (titles snapshotted now). */
export async function companyRefs(ctx: PortCaller, ids: readonly (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!wanted.length) return [];
  const hits = await companiesPort.describe(ctx, wanted);
  return hits.map((hit): RecordRef => ({
    type: 'COMPANY',
    id: hit.id,
    title: hit.title.slice(0, 120),
  }));
}
