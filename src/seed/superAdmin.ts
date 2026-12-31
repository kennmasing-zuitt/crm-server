import { connectDb, disconnectDb } from '../core/db/connect.js';
import { usersPort } from '../mods/users/index.js';

// npm run account:super-admin -- <email> "<Given names>" "<Family name>"
// Creates a Super Admin with a temporary password, printed once to this terminal only. The owner
// signs in, sets a new password and enrols an authenticator on the site.
const [email, given, family] = process.argv.slice(2);
let failed = false;
try {
  if (!email || !given || !family) {
    throw new Error(
      'Usage: npm run account:super-admin -- <email> "<Given names>" "<Family name>"',
    );
  }
  await connectDb();
  const temp = await usersPort.createSuperAdmin(email, { given, family });
  console.log(`Super Admin created: ${email}`);
  console.log(`Temporary password (shown once, valid until ${temp.expiresAt.toISOString()}):`);
  console.log(`  ${temp.value}`);
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally {
  await disconnectDb();
}
process.exitCode = failed ? 1 : 0;
