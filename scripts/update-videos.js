// Reads the latest uploads from the Brilliant Gaming channel and writes data/videos.json.
// Runs on GitHub (see .github/workflows/update-videos.yml). Needs the secret YOUTUBE_API_KEY.
const fs = require('fs');
const CHANNEL_ID = 'UCJpj_rYkIxmM336BGwJX6Dg';
const KEY = process.env.YOUTUBE_API_KEY;
const MAX = 24;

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
  const pl = await api('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 50 });
  const ids = pl.items.map(i => i.contentDetails.videoId).slice(0, MAX);
  if (!ids.length) throw new Error('No videos found.');
  const vd = await api('videos', { part: 'snippet', id: ids.join(',') });
  const byId = new Map(vd.items.map(i => [i.id, i]));
  const now = Date.now();
  const videos = ids.map(id => byId.get(id)).filter(Boolean).map(i => {
    const s = i.snippet;
    const th = (s.thumbnails.maxres || s.thumbnails.high || s.thumbnails.medium || s.thumbnails.default || {}).url || '';
    const v = {
      id: i.id,
      title: s.title,
      tags: (s.tags || []).slice(0, 5).map(t => t.replace(/^#/, '').slice(0, 24)),
      thumb: th,
      url: 'https://www.youtube.com/watch?v=' + i.id,
      published: s.publishedAt,
      isNew: now - Date.parse(s.publishedAt) < 7 * 86400000
    };
    v.game = detectGame(v, games, aliases);
    return v;
  });
  const out = { updated: new Date().toISOString(), videos };
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync('data/videos.json', JSON.stringify(out, null, 2) + '\n');
  console.log('Wrote ' + videos.length + ' videos.');
})().catch(e => { console.error(e.message); process.exit(1); });
