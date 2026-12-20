export const meta = {
  id: 'hanxiaoquan',
  name: '韩小圈',
  version: '1.0.2',
  protocol: 1,
  description: '韩小圈（jennyhow.com）：最新韩剧、韩国电影、综艺与动漫，支持多线路自动切换与站内搜索。',
  author: 'community',
  kind: 'source',
  mature: false,
  linkDomains: ['www.jennyhow.com', 'jennyhow.com'],
  defaultHeaders: {
    Referer: 'https://www.jennyhow.com/',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const SITE = 'https://www.jennyhow.com';
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CATEGORIES = [
  { id: '1', label: '最新韩剧' },
  { id: '2', label: '韩国电影' },
  { id: '3', label: '韩国综艺' },
  { id: '4', label: '韩国动漫' },
];

export default function (hg) {
  function headers(extra) {
    return Object.assign({ 'User-Agent': UA, Referer: SITE + '/' }, extra || {});
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx, extraHeaders) {
    const res = await hg.http.fetch({
      url,
      headers: headers(extraHeaders),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
    });
    if (!res.ok) fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    return res.data;
  }

  function absUrl(href) {
    if (!href) return '';
    const s = String(href).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith('//')) return 'https:' + s;
    return s.startsWith('/') ? SITE + s : SITE + '/' + s;
  }

  function coverOf(raw) {
    const url = absUrl(raw);
    if (!url) return undefined;
    if (/doubanio\.com/i.test(url)) {
      return { url, headers: { Referer: 'https://movie.douban.com/', 'User-Agent': DESKTOP_UA } };
    }
    if (!/jennyhow\.com/i.test(url)) {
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
    const links = doc.select('a.module-item-pic[href*="/hanxiaoquan/"]');
    for (let i = 0; i < links.length; i++) {
      const a = links[i];
      const href = a.attr('href');
      const m = href && href.match(/\/hanxiaoquan\/(\d+)\.html/);
      if (!m) continue;
      const id = SITE + '/hanxiaoquan/' + m[1] + '.html';
      if (seen.has(id)) continue;
      const img = a.first('img');
      const cover = img && (img.attr('data-src') || img.attr('data-original') || img.attr('src'));
      let title = (a.attr('title') || '').trim();
      const parent = a.parent();
      if (!title && parent) {
        const tEl = parent.first('a.module-item-title');
        if (tEl) title = tEl.text().trim();
      }
      if (!title) continue;
      let badge = '';
      if (parent) {
        const noteEl = parent.first('.module-item-text');
        if (noteEl) badge = noteEl.text().trim().slice(0, 12);
      }
      seen.add(id);
      const item = { id, title, type: 'series' };
      const parsedCover = coverOf(cover);
      if (parsedCover) item.cover = parsedCover;
      if (badge) item.badge = badge;
      items.push(item);
    }
    return items;
  }

  function extractMediaUrl(html) {
    const nowMatch = html.match(/var\s+now\s*=\s*["']([^"']+)["']/i);
    if (nowMatch && /^https?:\/\/.+\.(?:m3u8|mp4)/i.test(nowMatch[1])) {
      return nowMatch[1].trim();
    }
    const mediaMatch = html.match(/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?/i);
    return mediaMatch ? mediaMatch[0].trim() : '';
  }

  return {
    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(SITE + '/hxq/1.html', ctx);
        const doc = hg.html.parse(html);
        const items = parseCards(doc);
        if (!items.length) fail('UPSTREAM_CHANGED', '首页暂无可解析内容');
        return {
          items: [{ id: 'latest', title: '最新韩剧', layout: 'grid', items: items.slice(0, 40) }],
          next: null,
        };
      },
    },

    catalog: {
      async getCategories() {
        return CATEGORIES;
      },

      async list(params, ctx) {
        const catId = (params && params.categoryId) || '1';
        const page = pageOf(params && params.cursor);
        const url = page > 1 ? SITE + '/hxq/' + catId + '-' + page + '.html' : SITE + '/hxq/' + catId + '.html';
        const html = await fetchHtml(url, ctx);
        const doc = hg.html.parse(html);
        const items = parseCards(doc);
        const hasNext = html.indexOf('/hxq/' + catId + '-' + (page + 1) + '.html') >= 0;
        let maxPage = page;
        const pageRe = new RegExp('/hxq/' + catId + '-(\\d+)\\.html', 'g');
        let pm;
        while ((pm = pageRe.exec(html)) !== null) {
          const n = parseInt(pm[1], 10);
          if (n > maxPage) maxPage = n;
        }
        const total = maxPage > page && items.length ? maxPage * items.length : (!hasNext ? (page - 1) * 36 + items.length : undefined);
        return total ? { items, next: hasNext ? String(page + 1) : null, total } : { items, next: hasNext ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const url = SITE + '/search.php?searchword=' + encodeURIComponent(q).replace(/%20/g, '+');
        let html = await fetchHtml(url, ctx);
        const check = html.match(/document\.cookie="(idc_search_browser=[0-9a-f]+)/);
        if (check) {
          const pass = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          html = await fetchHtml(url + '&_idc_pass=' + pass, ctx, { Referer: url, Cookie: check[1] });
        }
        const doc = hg.html.parse(html);
        return { items: parseCards(doc), next: null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const pageUrl = absUrl(id);
        const html = await fetchHtml(pageUrl, ctx);
        const doc = hg.html.parse(html);

        const titleEl = doc.first('h1.page-title') || doc.first('h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('.video-cover img');
        const og = doc.first('meta[property="og:image"]');
        const cover = (og && og.attr('content')) || (img && (img.attr('data-src') || img.attr('src'))) || '';

        const infoParts = [];
        const infoItems = doc.select('.video-info-items');
        for (let i = 0; i < infoItems.length; i++) {
          const t = infoItems[i].text().replace(/\s+/g, ' ').trim();
          if (t) infoParts.push(t);
        }

        const tabLabels = {};
        const tabs = doc.select('a[href^="#playlist"]');
        for (let i = 0; i < tabs.length; i++) {
          const href = tabs[i].attr('href') || '';
          const m = href.match(/#playlist(\d+)/);
          if (m) tabLabels['playlist' + m[1]] = tabs[i].text().trim();
        }

        const playlists = [];
        const boxes = doc.select('div[id^="playlist"]');
        for (let i = 0; i < boxes.length; i++) {
          const box = boxes[i];
          const plId = box.attr('id') || 'playlist' + i;
          const label = tabLabels[plId] || '线路 ' + (i + 1);
          const links = box.select('a[href*="/play/"]');
          const episodes = [];
          const seenEp = new Set();
          for (let j = 0; j < links.length; j++) {
            const epHref = links[j].attr('href');
            if (!epHref || epHref.indexOf('/play/') < 0) continue;
            const full = absUrl(epHref);
            if (seenEp.has(full)) continue;
            seenEp.add(full);
            const epLabel = links[j].text().trim() || '第 ' + (episodes.length + 1) + ' 集';
            episodes.push({
              id: full,
              index: episodes.length + 1,
              episodeNumber: episodes.length + 1,
              label: epLabel,
            });
          }
          if (episodes.length) playlists.push({ id: plId, label, episodes });
        }

        if (!playlists.length) fail('UPSTREAM_CHANGED', '未找到可播放分集');

        const detail = {
          id: pageUrl,
          title,
          type: 'series',
          playlists,
        };
        const parsedCover = coverOf(cover);
        if (parsedCover) detail.cover = parsedCover;
        if (infoParts.length) detail.description = infoParts.slice(0, 6).join(' · ').slice(0, 1000);
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const primaryUrl = absUrl(String(episodeId));
        const candidates = [{ label: '当前线路', url: primaryUrl }];
        const seenEp = new Set([primaryUrl]);

        const epMatch = primaryUrl.match(/\/play\/(\d+)-(\d+)-(\d+)\.html/);
        if (epMatch) {
          const [, vodId, , nid] = epMatch;
          try {
            const detHtml = await fetchHtml(SITE + '/hanxiaoquan/' + vodId + '.html', ctx);
            const detDoc = hg.html.parse(detHtml);
            const tabLabels = {};
            const tabs = detDoc.select('a[href^="#playlist"]');
            for (let i = 0; i < tabs.length; i++) {
              const href = tabs[i].attr('href') || '';
              const m = href.match(/#playlist(\d+)/);
              if (m) tabLabels['playlist' + m[1]] = tabs[i].text().trim();
            }
            const boxes = detDoc.select('div[id^="playlist"]');
            const suffix = '-' + nid + '.html';
            for (let i = 0; i < boxes.length; i++) {
              const plId = boxes[i].attr('id') || 'playlist' + i;
              const label = tabLabels[plId] || '线路 ' + (i + 1);
              const links = boxes[i].select('a[href*="/play/' + vodId + '-"]');
              for (let j = 0; j < links.length; j++) {
                const href = links[j].attr('href');
                if (!href || !href.endsWith(suffix)) continue;
                const full = absUrl(href);
                if (!seenEp.has(full)) {
                  seenEp.add(full);
                  candidates.push({ label, url: full });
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
            const url = extractMediaUrl(html);
            if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
            seen.add(url);
            const format = /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'progressive';
            streams.push({
              url,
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
