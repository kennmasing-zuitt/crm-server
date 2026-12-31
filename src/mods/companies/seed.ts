import type { SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { DAY_MS } from '../../shared/time/manila.js';
import { seedId } from '../../shared/seed/seedId.js';
import { DEMO_ACCOUNTS, demoEmail } from '../../shared/seed/demo.js';
import { CompanyModel, companyNameNorm } from './db/company.model.js';
import { SEED_COMPANIES } from './seed/companies.js';
import { companyTokens } from './service/form.js';

/** The demo account behind a local part, as a timeline actor and an owner id. */
export function seedOwner(local: string) {
  const account = DEMO_ACCOUNTS.find((a) => a.local === local);
  if (!account) throw new Error(`No demo account ${local}.`);
  const id = seedId(`users:${demoEmail(account)}`);
  return { id, actor: { id: String(id), name: `${account.given} ${account.family}` } };
}

/**
 * 40 demo companies, idempotent: _id = seedId('companies:<n>'), inserted only when missing (an
 * existing row is left as it is). A new row gets its COMPANY_CREATED entry in the same
 * transaction, written as the owner through ctx.timelineAs, dated at the row's createdAt.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  let created = 0;
  for (const company of SEED_COMPANIES) {
    const _id = seedId(`companies:${company.n}`);
    const owner = seedOwner(company.owner);
    const nameNorm = companyNameNorm(company.name);
    if (await CompanyModel.exists({ nameNorm, _id: { $ne: _id } })) {
      ctx.log(`  company ${company.name} (name used by another company, skipped)`);
      continue;
    }
    const at = new Date(ctx.now.getTime() - (240 - company.n * 3) * DAY_MS);
    await withTransaction(async (session) => {
      const result = await CompanyModel.updateOne(
        { _id },
        {
          $setOnInsert: {
            name: company.name,
            nameNorm,
            domain: company.domain,
            industry: company.industry,
            size: company.size,
            city: company.city,
            province: company.province,
            phone: company.phone,
            ownerId: owner.id,
            searchTokens: companyTokens(company.name, company.domain),
            archived: false,
            version: 1,
            createdAt: at,
            updatedAt: at,
          },
        },
        { upsert: true, session, timestamps: false },
      );
      if (result.upsertedCount !== 1) return;
      created += 1;
      const subject = { type: 'COMPANY' as const, id: String(_id), title: company.name };
      await ctx
        .timelineAs(owner.actor)
        .add(
          { kind: 'COMPANY_CREATED', subject, refs: [], summary: 'Company created', at },
          { session },
        );
    });
  }
  ctx.log(`  companies: ${created} created, ${SEED_COMPANIES.length - created} unchanged`);
}
