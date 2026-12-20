export { default } from './worker.js';

// Minimal Staging-only Durable Object class export retained solely to satisfy
// existing Staging `trial-v1` migration without Cloudflare Error 10064.
// Runtime trial & Plus entitlements use D1 (`plus_entitlements`) exclusively.
// Production (`wrangler.toml` default) uses `src/worker.js` with zero DO bindings.
export class TrialLedger {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch() {
    return Response.json({ ok: false, error: 'deprecated_use_d1' }, { status: 410 });
  }
}
