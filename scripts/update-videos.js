// Reads the latest uploads from the Brilliant Gaming channel and writes data/videos.json.
// Runs on GitHub (see .github/workflows/update-videos.yml). Needs the secret YOUTUBE_API_KEY.
const fs = require('fs');
const CHANNEL_ID = 'UCJpj_rYkIxmM336BGwJX6Dg';
const KEY = process.env.YOUTUBE_API_KEY;
const MAX_SCAN = 300;   // how far back to look
const PER_GAME = 10;    // newest videos kept for each game
const ALL_LIMIT = 10;   // newest videos shown under All

function readList(file, name) {
  const txt = fs.readFileSync(file, 'utf8');
  const m = txt.match(new RegExp('window\\.' + name + '\\s*=\\s*(\\[[\\s\\S]*?\\]|\\{[\\s\\S]*?\\})\\s*;'));
  if (!m) return null;
  try { return JSON.parse(m[1].replace(/,\s*([\]}])/g, '$1')); } catch (e) { return null; }
}

async function api(path, params) {
  const url = 'https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({ ...params, key: KEY });
  const r = await fetch(url);
  if (!r.ok) throw new Error('YouTube API ' + r.status + ': ' + (await r.text()).slice(0, 300));
  return r.json();
}

function secs(d) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || '') || [];
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

// A Short opens at /shorts/ID. A normal video redirects to /watch. Short clips only are checked.
async function isShort(v) {
  if (v.seconds > 180) return false;
  try {
    const r = await fetch('https://www.youtube.com/shorts/' + v.id, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0' } });
    if (r.status === 200) return true;
    if (r.status >= 300 && r.status < 400) return false;
  } catch (e) { /* fall through */ }
  return v.seconds <= 60;
}

function detectGame(v, games, aliases) {
  const hay = (v.title + ' ' + (v.tags || []).join(' ')).toLowerCase();
  for (const g of games) {
    const names = [g].concat(aliases[g] || []).map(s => s.toLowerCase());
    if (names.some(n => hay.includes(n))) return g;
  }
  return '';
}

(async () => {
  if (!KEY) throw new Error('YOUTUBE_API_KEY is missing. Add it under Settings > Secrets and variables > Actions.');
  const games = readList('games.js', 'GAMES') || [];
  const aliases = readList('games.js', 'GAME_ALIASES') || {};
  const uploads = 'UU' + CHANNEL_ID.slice(2);
  // Walk back through the uploads playlist (newest first), up to MAX_SCAN videos.
  let ids = [], token = '';
  do {
    const pl = await api('playlistItems', Object.assign({ part: 'contentDetails', playlistId: uploads, maxResults: 50 }, token ? { pageToken: token } : {}));
    ids = ids.concat(pl.items.map(i => i.contentDetails.videoId));
    token = pl.nextPageToken || '';
  } while (token && ids.length < MAX_SCAN);
  ids = ids.slice(0, MAX_SCAN);
  if (!ids.length) throw new Error('No videos found.');
  const byId = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const vd = await api('videos', { part: 'snippet,contentDetails', id: ids.slice(i, i + 50).join(',') });
    vd.items.forEach(it => byId.set(it.id, it));
  }
  const now = Date.now();
  const all = ids.map(id => byId.get(id)).filter(Boolean).map(i => {
    const s = i.snippet;
    const th = (s.thumbnails.maxres || s.thumbnails.high || s.thumbnails.medium || s.thumbnails.default || {}).url || '';
    const v = {
      id: i.id,
      title: s.title,
      tags: (s.tags || []).slice(0, 5).map(t => t.replace(/^#/, '').slice(0, 24)),
      thumb: th,
      url: 'https://www.youtube.com/watch?v=' + i.id,
      published: s.publishedAt,
      seconds: secs(i.contentDetails && i.contentDetails.duration),
      isNew: now - Date.parse(s.publishedAt) < 7 * 86400000
    };
    v.game = detectGame(v, games, aliases);
    return v;
  }).sort((x, y) => Date.parse(y.published) - Date.parse(x.published));
  // Keep the newest PER_GAME videos of every game, plus the newest ALL_LIMIT overall.
  const keep = new Set(all.slice(0, ALL_LIMIT).map(v => v.id));
  games.forEach(g => all.filter(v => v.game === g).slice(0, PER_GAME).forEach(v => keep.add(v.id)));
  const videos = all.filter(v => keep.has(v.id));
  for (const v of videos) {
    v.isShort = await isShort(v);
    if (v.isShort) v.url = 'https://www.youtube.com/shorts/' + v.id;
    delete v.seconds;
    delete v.tags;
  }
  const out = { updated: new Date().toISOString(), videos };
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/videos.json', JSON.stringify(out, null, 2) + '\n');
  console.log('Wrote ' + videos.length + ' videos.');
})().catch(e => { console.error(e.message); process.exit(1); });
