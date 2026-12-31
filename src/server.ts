import { createApp } from './app.js';
import { env } from './core/config/env.js';
import { connectDb } from './core/db/connect.js';

// Database first: a server that cannot reach MongoDB must not start listening.
await connectDb();
const app = await createApp();
app.listen(env.PORT, env.HOST, () => {
  console.log(`CRM API on http://${env.HOST}:${env.PORT}/graphql`);
});
