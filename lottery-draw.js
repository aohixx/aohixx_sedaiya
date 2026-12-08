// 世代抽選会の抽選ロジック（ページと検算の両方で使う）
// 乱数は drand（世界中の団体が共同で出している公開乱数）の「締切後に出る回」を使うので、
// 店主も応募者も、締切の時点では誰が当たるか分からない。
export const DRAND = {
  chain: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971', // quicknet
  genesis: 1692803367, // 秒
  period: 3,           // 秒ごとに1回
  hosts: ['https://api.drand.sh', 'https://api2.drand.sh', 'https://api3.drand.sh', 'https://drand.cloudflare.com'],
};

// 名前の表記ゆれ（全角半角・大文字小文字・空白）をそろえたもの。1人1口の判定に使う
export const nameKey = n => String(n ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export const validKey = k => k.length > 0 && [...k].length <= 40 && !k.includes('/') && k !== '.' && k !== '..' && !/^__.*__$/.test(k);

export const roundAt = ms => Math.floor((ms / 1000 - DRAND.genesis) / DRAND.period) + 1; // その時刻より後に出る最初の回
export const roundTime = r => (DRAND.genesis + (r - 1) * DRAND.period) * 1000;           // その回が出る時刻(ms)

export const bonusOf = (love, min) => [...String(love ?? '').trim()].length >= min;

export async function fetchBeacon(round) {
  let last;
  for (const h of DRAND.hosts) {
    try {
      const r = await fetch(`${h}/${DRAND.chain}/public/${round}`, { cache: 'no-store' });
      if (!r.ok) { last = new Error('HTTP ' + r.status); continue; }
      const j = await r.json();
      if (j.round === round && /^[0-9a-f]{64}$/.test(j.randomness)) return j;
      last = new Error('形式が違います');
    } catch (e) { last = e; }
  }
  throw last || new Error('乱数を取得できませんでした');
}

async function sha256hex(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// 景品を世代の多い順に並べ、人数分の「当選枠」に展開する
export function prizeSlots(prizes) {
  const ps = (prizes || [])
    .map((p, i) => ({ name: String(p.name || ''), gens: Math.floor(+p.gens || 0), count: Math.floor(+p.count || 0), i }))
    .filter(p => p.gens > 0 && p.count > 0)
    .sort((a, b) => b.gens - a.gens || a.i - b.i);
  const slots = [];
  for (const p of ps) for (let k = 0; k < p.count; k++) slots.push({ name: p.name, gens: p.gens });
  return slots;
}

// entries: [{name, key, bonus}]  key は重複なし
// 各応募者に「乱数＋名前」から点数を出し、点数の小さい順に当選。
// 好きなところボーナスのある人は点数が bonusWeight で割られる（＝当たりやすい）。
// 応募の順番には左右されない。
export async function draw({ randomness, entries, prizes, bonusWeight }) {
  const w = +bonusWeight > 0 ? +bonusWeight : 1;
  const scored = [];
  for (const e of entries) {
    const h = await sha256hex(randomness + ':' + e.key);
    const u = (parseInt(h.slice(0, 13), 16) + 0.5) / 2 ** 52; // 0〜1
    scored.push({ ...e, score: -Math.log(u) / (e.bonus ? w : 1) });
  }
  scored.sort((a, b) => a.score - b.score || (a.key < b.key ? -1 : 1));
  const slots = prizeSlots(prizes);
  return slots.slice(0, scored.length).map((p, i) => ({
    rank: i + 1, name: scored[i].name, key: scored[i].key, bonus: !!scored[i].bonus, prize: p.name, gens: p.gens,
  }));
}
