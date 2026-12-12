import { createApp } from "./app";
import { ensureSchema } from "./db";
import { env } from "./env";

async function main() {
  await ensureSchema();
  createApp().listen(env.PORT, () => console.log(`API on http://localhost:${env.PORT}`));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
