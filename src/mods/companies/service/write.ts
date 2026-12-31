import type { RequestContext } from '../../../core/graphql/context.js';
import type { Company as CompanyDto } from '../../../generated/graphql.js';
import { withTransaction } from '../../../core/db/transaction.js';
import { AppError } from '../../../core/errors/AppError.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { CompanyModel } from '../db/company.model.js';
import { COMPANY_FIELDS, type CompanyRow, toCompanyDto } from '../dto/company.map.js';
import type { CompanyForm } from '../dto/company.zod.js';
import { loadCompany } from './access.js';
import { assertNameFree, nameTakenOr } from './duplicate.js';
import { companyChanges } from './form.js';
import { assertOwnerEligible, ownerRefs } from './owner.js';

const KEY = 'companies:write';
const ref = (row: Pick<CompanyRow, '_id' | 'name'>) => ({
  type: 'COMPANY' as const,
  id: String(row._id),
  title: row.name.slice(0, 120),
});

export async function companyDto(row: CompanyRow): Promise<CompanyDto> {
  return toCompanyDto(row, await ownerRefs([String(row.ownerId)]));
}

export function versionConflict(current: number) {
  return new AppError('VERSION_CONFLICT', 'This company was changed by someone else. Reload it.', {
    currentVersion: current,
  });
}

/** createCompany: owner defaults to the caller; COMPANY_CREATED in the same transaction. */
export async function createCompany(ctx: RequestContext, form: CompanyForm) {
  const ownerId = form.ownerId ?? requirePrincipal(ctx).id;
  await assertOwnerEligible(ctx, KEY, ownerId);
  const { set } = companyChanges(form, ownerId);
  try {
    const row = await withTransaction(async (session) => {
      await assertNameFree(form.name, null, session);
      const [doc] = await CompanyModel.create([set], { session });
      const created = doc!.toObject() as CompanyRow;
      const subject = ref(created);
      await ctx.timeline.add(
        { kind: 'COMPANY_CREATED', subject, refs: [], summary: 'Company created' },
        { session },
      );
      return created;
    });
    return companyDto(row);
  } catch (error) {
    throw nameTakenOr(error);
  }
}

/** updateCompany: full form, optimistic version, COMPANY_UPDATED with the changed field names. */
export async function updateCompany(
  ctx: RequestContext,
  id: string,
  expectedVersion: number,
  form: CompanyForm,
) {
  try {
    const row = await withTransaction(async (session) => {
      const current = await loadCompany(ctx, id, KEY, session);
      if (current.version !== expectedVersion) throw versionConflict(current.version);
      if (current.archived) throw new AppError('CONFLICT', 'This company is archived.');
      const ownerId = form.ownerId ?? String(current.ownerId);
      if (ownerId !== String(current.ownerId)) await assertOwnerEligible(ctx, KEY, ownerId);
      const { set, unset, changed } = companyChanges(form, ownerId, current);
      if (!changed.length) return current;
      if (changed.includes('name')) await assertNameFree(form.name, id, session);
      const updated = await CompanyModel.findOneAndUpdate(
        { _id: id, version: expectedVersion },
        { $set: set, $unset: unset, $inc: { version: 1 } },
        { session, returnDocument: 'after', runValidators: true },
      )
        .select(COMPANY_FIELDS)
        .lean<CompanyRow>();
      if (!updated) throw versionConflict(current.version + 1);
      await ctx.timeline.add(
        {
          kind: 'COMPANY_UPDATED',
          subject: ref(updated),
          refs: [],
          summary: `Company updated: ${changed.join(', ')}`.slice(0, 200),
          meta: { fields: changed },
        },
        { session },
      );
      return updated;
    });
    return companyDto(row);
  } catch (error) {
    throw nameTakenOr(error);
  }
}

/** archiveCompany: never a hard delete; already archived = unchanged (no second entry). */
export async function archiveCompany(ctx: RequestContext, id: string, expectedVersion: number) {
  const row = await withTransaction(async (session) => {
    const current = await loadCompany(ctx, id, KEY, session);
    if (current.version !== expectedVersion) throw versionConflict(current.version);
    if (current.archived) return current;
    const updated = await CompanyModel.findOneAndUpdate(
      { _id: id, version: expectedVersion },
      { $set: { archived: true }, $inc: { version: 1 } },
      { session, returnDocument: 'after' },
    )
      .select(COMPANY_FIELDS)
      .lean<CompanyRow>();
    if (!updated) throw versionConflict(current.version + 1);
    await ctx.timeline.add(
      { kind: 'COMPANY_ARCHIVED', subject: ref(updated), refs: [], summary: 'Company archived' },
      { session },
    );
    return updated;
  });
  return companyDto(row);
}
