import type { AppModule, SeedContext } from '../core/module.js';

/**
 * Every module's seed in registry order, then every afterSeed hook in registry order, so figures
 * stored from other modules' data (segment counts) are taken once all data is in.
 */
export async function runSeeds(ctx: SeedContext, mods: readonly AppModule[]): Promise<void> {
  for (const mod of mods) {
    if (!mod.seed) continue;
    await mod.seed(ctx);
    ctx.log(`seeded: ${mod.name}`);
  }
  for (const mod of mods) {
    if (!mod.afterSeed) continue;
    await mod.afterSeed(ctx);
    ctx.log(`counted: ${mod.name}`);
  }
}
