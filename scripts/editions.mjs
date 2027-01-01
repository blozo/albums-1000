// Reads the MopsNews RSS feed and writes editions.json (edition titles, dates and links only).
import { writeFile } from 'node:fs/promises';
const r = await fetch(process.argv[2] || 'https://mopsnews.me/rss.xml', { signal: AbortSignal.timeout(30000) });
if (!r.ok) throw new Error(`Feed returned ${r.status}`);
const xml = await r.text();
const ents = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) =>
  d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ents[n] ?? m);
const field = (item, tag) => {
  const v = (item.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`)) || [])[1]?.trim() || '';
  const cdata = v.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  return cdata ? cdata[1].trim() : decode(v);
};
const editions = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map(([item]) => {
  const date = new Date(field(item, 'pubDate'));
  return { title: field(item, 'title'), url: field(item, 'link'), date: isNaN(date) ? '' : date.toISOString().slice(0, 10) };
}).filter((e) => e.title && e.url.startsWith('https://')).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
if (!editions.length) throw new Error('No editions found in the feed');
await writeFile(new URL('../editions.json', import.meta.url), JSON.stringify({ editions }, null, 1) + '\n');
console.log(`${editions.length} editions, newest: ${editions[0].title}`);
