export { default } from './worker.js';

// Private staging binding. One instance serializes per-account and global charges.
// No user payload, Google ID, financial records or images enter this store.
export class TrialLedger {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.env = env;
  }

  async fetch(request) {
    const { key, action, access, count, lease } = await request.json();
    const result = await this.storage.transaction(async tx => {
      const now = Date.now();
      const day = Math.floor((now + 7 * 3600000) / 86400000);
      const user = await tx.get(key) || { total: 0 };
      if (action === 'release') {
        if (user.lease === lease) {
          delete user.lease;
          delete user.until;
          await tx.put(key, user);
        }
        return { ok: true };
      }
      if (action === 'start' && !access && user.start == null) {
        user.start = now;
        await tx.put(key, user);
      }
      const end = user.start == null ? null : user.start + 168 * 3600000;
      const tier = access || (end == null ? 'free' : now < end ? 'active' : 'expired');
      const limit = Number(this.env.PLUS_TRIAL_IMAGES ?? 5);
      const cap = Number(this.env.PLUS_GLOBAL_IMAGES ?? 100);
      if (![limit, cap].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid limits');
      const used = user.day === day ? user.used : 0;
      if (action === 'charge') {
        if (!access && tier !== 'active') return { error: 'trial_expired' };
        if (user.until > now) return { error: 'scan_busy' };
        if (!Number.isSafeInteger(count) || count < 1) throw Error('Invalid batch');
        const global = await tx.get('global');
        const sum = (global?.day === day ? global.used : 0) + count;
        if (sum > cap) return { error: 'global_limit' };
        if (!access) {
          if (used + count > limit) return { error: 'trial_limit' };
          Object.assign(user, { day, used: used + count, total: user.total + count });
        }
        Object.assign(user, { lease, until: now + 120000 });
        await tx.put('global', { day, used: sum });
        await tx.put(key, user);
        return { ok: true };
      }
      return { tier, now, end, total: user.total, remaining: Math.max(0, limit - used) };
    });
    return Response.json(result);
  }
}
