export const meta = {
  id: 'hanjutv',
  name: '韩剧TV',
  version: '1.0.7',
  protocol: 1,
  description: '韩剧TV官网（hanjutvtv.com）：直连高速访问，涵盖韩剧、日剧、美剧、泰剧、短剧与电影，支持多线路自动切换与搜索。',
  author: 'community',
  kind: 'source',
  mature: false,
  linkDomains: ['www.hanjutvtv.com', 'hanjutvtv.com', 'www.hanjutvz.com', 'hanjutvz.com'],
  defaultHeaders: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const SITE = 'https://www.hanjutvtv.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CATEGORIES = [
  { id: '2', label: '韩剧' },
  { id: '13', label: '泰剧' },
  { id: '14', label: '日剧' },
  { id: '15', label: '美剧' },
  { id: '16', label: '国剧' },
  { id: '5', label: '短剧' },
  { id: '3', label: '动漫' },
  { id: '4', label: '综艺' },
  { id: '1', label: '电影' },
];

export default function (hg) {
  const totalCache = new Map();
  function headers(referer) {
    const h = { 'User-Agent': UA };
    if (referer) h.Referer = referer;
    return h;
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx, referer) {
    const attempt = async (targetUrl, ref) => hg.http.fetch({
      url: targetUrl,
      headers: headers(ref || SITE + '/'),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
    });
    let res = await attempt(url, referer);
    if (!res.ok && (res.status === 520 || res.status === 502 || res.status === 503 || res.status === 504)) {
      await new Promise((r) => setTimeout(r, 350));
      res = await attempt(url, referer);
      if (!res.ok && /^https:\/\/www\.hanjutvtv\.com\//i.test(url)) {
        const altUrl = url.replace(/^https:\/\/www\.hanjutvtv\.com/i, 'https://www.hanjutvz.com');
        const altRef = (referer || SITE + '/').replace(/^https:\/\/www\.hanjutvtv\.com/i, 'https://www.hanjutvz.com');
        const res2 = await attempt(altUrl, altRef);
        if (res2.ok) return res2.data;
      }
    }
    if (!res.ok) fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function absUrl(href, base) {
    if (!href) return '';
    const s = String(href).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    const origin = (base && base.match(/^https?:\/\/[^/]+/i) && base.match(/^https?:\/\/[^/]+/i)[0]) || SITE;
    if (s.startsWith('//')) return 'https:' + s;
    return s.startsWith('/') ? origin + s : origin + '/' + s;
  }

  function coverOf(raw) {
    let url = absUrl(raw);
    if (!url) return undefined;
    const php = url.match(/\/img\.php\?url=(https?:\/\/.+)$/i);
    if (php) url = decodeURIComponent(php[1]);
    const uku = url.match(/^https?:\/\/img\.ukuapi(?:88)?\.com\/+(https?:\/\/.+)$/i);
    if (uku) url = uku[1];
    if (/doubanio\.com/i.test(url)) {
      return { url, headers: { Referer: 'https://movie.douban.com/', 'User-Agent': UA } };
    }
    if (/hdslb\.com/i.test(url)) {
      return { url, headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': UA } };
    }
    if (/iqiyipic\.com/i.test(url)) {
      return { url, headers: { Referer: 'https://www.iqiyi.com/', 'User-Agent': UA } };
    }
    if (!/hanjutvtv\.com/i.test(url)) {
      return { url, headers: { 'User-Agent': UA } };
    }
    return url;
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parseCards(doc) {
    const items = [];
    const seen = new Set();
    const links = doc.select('a.video-item[href*="/ju/"]');
    for (let i = 0; i < links.length; i++) {
      const a = links[i];
      const href = a.attr('href');
      const m = href && href.match(/\/ju\/(\d+)\.html/);
      if (!m) continue;
      const id = SITE + '/ju/' + m[1] + '.html';
      if (seen.has(id)) continue;
      const img = a.first('img');
      const cover = img && (img.attr('data-src') || img.attr('data-original') || img.attr('src'));
      let title = (img && (img.attr('alt') || img.attr('title'))) || '';
      if (!title) {
        const divs = a.select('div');
        if (divs.length) title = divs[divs.length - 1].text();
      }
      title = String(title).trim();
      if (!title) continue;
      seen.add(id);
      const item = { id, title, type: 'series' };
      const parsedCover = coverOf(cover);
      if (parsedCover) item.cover = parsedCover;
      items.push(item);
    }
    return items;
  }

  async function resolveShareUrl(playerUrl, ctx) {
    if (/\.(?:m3u8|mp4)(\?|$)/i.test(playerUrl)) return playerUrl;
    const html = await fetchHtml(playerUrl, ctx, playerUrl);
    const absMatch = html.match(/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?/i);
    if (absMatch) return absMatch[0].trim();
    const relMatch = html.match(/["'](\/[^"'\s<>\\]+\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?)["']/i);
    if (relMatch) return absUrl(relMatch[1], playerUrl);
    return '';
  }

  return {
    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(SITE + '/tvtype/2.html', ctx);
        const doc = hg.html.parse(html);
        const items = parseCards(doc);
        if (!items.length) fail('UPSTREAM_CHANGED', '首页暂无可解析内容');
        return {
          items: [{ id: 'kr-latest', title: '最新韩剧', layout: 'grid', items: items.slice(0, 40) }],
          next: null,
        };
      },
    },

    catalog: {
      async getCategories() {
        return CATEGORIES;
      },

      async list(params, ctx) {
        const catId = (params && params.categoryId) || '2';
        const page = pageOf(params && params.cursor);
        const url = page > 1 ? SITE + '/tvtype/' + catId + '-' + page + '.html' : SITE + '/tvtype/' + catId + '.html';
        const html = await fetchHtml(url, ctx);
        const doc = hg.html.parse(html);
        const items = parseCards(doc);
        const hasNext = html.indexOf('/tvtype/' + catId + '-' + (page + 1) + '.html') >= 0;
        let total = !hasNext ? (page - 1) * 24 + items.length : undefined;
        if (page === 1 && hasNext && items.length) {
          const cached = totalCache.get(catId);
          if (cached && Date.now() - cached.ts < 600000) {
            total = cached.total;
          } else {
            try {
              const t0 = Date.now();
              const probeLen = async (p) => {
                const res = await hg.http.fetch({
                  url: SITE + '/tvtype/' + catId + '-' + p + '.html',
                  headers: headers(SITE + '/'),
                  responseType: 'text',
                  timeoutMs: 5000,
                  retry: 0,
                  maxBytes: 2 * 1024 * 1024,
                  signal: ctx && ctx.signal,
                });
                if (!res.ok) return 0;
                return hg.html.parse(String(res.data || '')).select('a.video-item[href*="/ju/"]').length;
              };
              const anchors = [32, 128];
              const lens = await Promise.all(anchors.map((p) => probeLen(p).catch(() => 0)));
              let lo = 1;
              let lastItemsLen = items.length;
              let r = 15;
              for (let i = 0; i < anchors.length; i++) {
                if (lens[i] > 0) {
                  lo = anchors[i];
                  lastItemsLen = lens[i];
                  r = i + 1 < anchors.length ? anchors[i + 1] - 1 : 512;
                } else {
                  r = anchors[i] - 1;
                  break;
                }
              }
              while (lo < r && Date.now() - t0 < 4000) {
                const mid = Math.floor((lo + r + 1) / 2);
                const len = await probeLen(mid);
                if (len > 0) {
                  lo = mid;
                  lastItemsLen = len;
                } else {
                  r = mid - 1;
                }
              }
              total = (lo - 1) * items.length + lastItemsLen;
              totalCache.set(catId, { total, ts: Date.now() });
            } catch (_) {}
          }
        }
        return total ? { items, next: hasNext ? String(page + 1) : null, total } : { items, next: hasNext ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const path = '/index.php/ajax/suggest?mid=1&wd=' + encodeURIComponent(q);
        const hosts = [SITE, BACKUP_SITE];
        let res = null;
        let usedBase = SITE;
        for (let h = 0; h < hosts.length; h++) {
          usedBase = hosts[h];
          res = await hg.http.fetch({
            url: usedBase + path,
            headers: headers(usedBase + '/'),
            responseType: 'json',
            timeoutMs: 15000,
            retry: 1,
            maxBytes: 2 * 1024 * 1024,
            signal: ctx && ctx.signal,
          });
          if (res.ok || !/^(520|502|503|504)$/.test(String(res.status))) break;
        }
        if (!res.ok) {
          if (res.status === 520) fail('UPSTREAM_ERROR', '韩剧TV 搜索接口暂不可用（源站返回 HTTP 520），可切换其他片源或在分类内筛选');
          fail('UPSTREAM_ERROR', '搜索暂时不可用（HTTP ' + res.status + '）');
        }
        const list = (res.data && Array.isArray(res.data.list)) ? res.data.list : [];
        const items = [];
        for (let i = 0; i < list.length; i++) {
          const row = list[i];
          if (!row || !row.id || !row.name) continue;
          const item = {
            id: usedBase + '/ju/' + row.id + '.html',
            title: String(row.name).trim(),
            type: 'series',
          };
          if (row.pic) item.cover = absUrl(row.pic);
          items.push(item);
        }
        return { items, next: null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const pageUrl = absUrl(id);
        const html = await fetchHtml(pageUrl, ctx);
        const doc = hg.html.parse(html);

        const titleEl = doc.first('h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const og = doc.first('meta[property="og:image"]');
        const posterImg = doc.first('img.el-image__inner');
        let ldImage = '';
        const ldMatch = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
        if (ldMatch) {
          try {
            const parsed = JSON.parse(ldMatch[1]);
            if (parsed && typeof parsed.image === 'string') ldImage = parsed.image;
          } catch (_) {}
        }
        const cover = (og && og.attr('content')) || ldImage || (posterImg && (posterImg.attr('data-src') || posterImg.attr('src'))) || '';
        const descEl = doc.first('meta[name="description"]');
        const description = descEl ? descEl.attr('content') : '';

        const playlists = [];
        const lists = doc.select('div.video_play_channel_list');
        for (let i = 0; i < lists.length; i++) {
          const box = lists[i];
          const srcId = box.attr('data-source') || String(i + 1);
          const links = box.select('a[href*="/tv/"]');
          const episodes = [];
          const seenEp = new Set();
          for (let j = 0; j < links.length; j++) {
            const href = links[j].attr('href');
            if (!href) continue;
            const full = absUrl(href);
            if (seenEp.has(full)) continue;
            seenEp.add(full);
            const epLabel = (links[j].attr('data-episode-name') || links[j].text() || '').trim() || ('第 ' + (episodes.length + 1) + ' 集');
            episodes.push({
              id: full,
              index: episodes.length + 1,
              episodeNumber: episodes.length + 1,
              label: epLabel,
            });
          }
          if (episodes.length) {
            playlists.push({ id: 'line_' + srcId, label: '线路 ' + srcId, episodes });
          }
        }

        if (!playlists.length) fail('UPSTREAM_CHANGED', '未找到可播放分集');

        const detail = {
          id: pageUrl,
          title,
          type: 'series',
          playlists,
        };
        if (cover) detail.cover = absUrl(cover);
        if (description) detail.description = description.slice(0, 1000);
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const primaryUrl = absUrl(String(episodeId));
        const candidates = [{ label: '当前线路', url: primaryUrl }];
        const seenEp = new Set([primaryUrl]);

        const epMatch = primaryUrl.match(/\/tv\/(\d+)-(\d+)-(\d+)\.html/);
        if (epMatch) {
          const [, vodId, , nid] = epMatch;
          try {
            const detHtml = await fetchHtml(SITE + '/ju/' + vodId + '.html', ctx);
            const detDoc = hg.html.parse(detHtml);
            const lists = detDoc.select('div.video_play_channel_list');
            const suffix = '-' + nid + '.html';
            for (let i = 0; i < lists.length; i++) {
              const srcId = lists[i].attr('data-source') || String(i + 1);
              const links = lists[i].select('a[href*="/tv/' + vodId + '-"]');
              for (let j = 0; j < links.length; j++) {
                const href = links[j].attr('href');
                if (!href || !href.endsWith(suffix)) continue;
                const full = absUrl(href);
                if (!seenEp.has(full)) {
                  seenEp.add(full);
                  candidates.push({ label: '线路 ' + srcId, url: full });
                }
                break;
              }
            }
          } catch (_) {}
        }

        const streams = [];
        const seen = new Set();
        let lastErr = null;
        for (let i = 0; i < candidates.length; i++) {
          const item = candidates[i];
          try {
            const html = await fetchHtml(item.url, ctx);
            const m = html.match(/var\s+player_aaaa\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/i);
            if (!m) continue;
            const data = JSON.parse(m[1]);
            const rawUrl = data && typeof data.url === 'string' ? data.url.trim() : '';
            if (!/^https?:\/\//i.test(rawUrl)) continue;
            const streamUrl = await resolveShareUrl(rawUrl, ctx);
            if (!/^https?:\/\//i.test(streamUrl) || seen.has(streamUrl)) continue;
            seen.add(streamUrl);
            const format = /\.m3u8(\?|$)/i.test(streamUrl) ? 'hls' : 'progressive';
            streams.push({
              url: streamUrl,
              kind: 'media',
              format,
              label: item.label || ('线路 ' + (streams.length + 1)),
              headers: { 'User-Agent': UA },
            });
          } catch (e) {
            lastErr = e;
          }
        }

        if (!streams.length) {
          if (lastErr) throw lastErr;
          fail('UPSTREAM_CHANGED', '未解析到有效播放地址');
        }
        return { streams };
      },
    },
  };
}
