import m from './mlbb.mjs';

// Usage: node test.mjs "1522298835 (16372)"
// Catatan: test ini memanggil server MLBB sungguhan (butuh internet & Node 22.15+).
const target = process.argv[2] || '1522298835 (16372)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

const step = async (name, fn) => {
  await sleep(2000); // beri jeda supaya tidak kena rate-limit login server
  const t = Date.now();
  try {
    const r = await fn();
    console.log('OK  ', name.padEnd(12), `${Date.now() - t}ms`, JSON.stringify(r).slice(0, 200));
  } catch (e) {
    failed += 1;
    console.log('FAIL', name.padEnd(12), `${Date.now() - t}ms`, `${e.name}: ${e.message}`);
  }
};

await step('rankOf', () => m.rankOf(147));

await step('guestLogin', async () => {
  const s = await m.guestLogin({ timeout: 8000 });
  try {
    return { account: s.auth.account, zoneId: s.auth.zoneId, server: `${s.auth.host}:${s.auth.port}`, version: s.auth.version };
  } finally {
    m.closeSession(s);
  }
});

await step('gameProfile', async () => {
  const s = await m.guestLogin({ timeout: 8000 });
  try {
    const p = await m.gameProfile(s, target);
    return { name: p.name, level: p.level, rank: p.rank, roleId: p.roleId, zoneId: p.zoneId };
  } finally {
    m.closeSession(s);
  }
});

await step('gameStats', async () => {
  const s = await m.guestLogin({ timeout: 8000 });
  try {
    const st = await m.gameStats(s, target);
    return { name: st.name, totalMatches: st.totalMatches, wins: st.wins, winRate: st.winRate, heroes: st.heroes.length, matches: st.matches.length, byType: Object.keys(st.byType).length };
  } finally {
    m.closeSession(s);
  }
});

await step('gameHistory', async () => {
  const s = await m.guestLogin({ timeout: 8000 });
  try {
    const h = await m.gameHistory(s, target);
    return { count: h.length, first: h[0] };
  } finally {
    m.closeSession(s);
  }
});

await step('playerStats', async () => {
  const st = await m.playerStats(target, undefined, { timeout: 8000 });
  return { name: st.name, totalMatches: st.totalMatches, winRate: st.winRate };
});

await step('fullStats', async () => {
  const r = await m.fullStats(target, undefined, { timeout: 8000 });
  return { profile: r.profile.name, stats: r.stats.totalMatches, history: r.history.length };
});

await step('stalk', async () => {
  const r = await m.stalk(target, { timeout: 8000 });
  return { profile: r.profile?.name, stats: r.stats?.totalMatches, history: r.history?.length, errors: r.errors };
});

process.exit(failed ? 1 : 0);
