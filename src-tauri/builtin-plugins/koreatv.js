export const meta = {
  id: 'koreatv',
  name: '韩剧达达',
  version: '1.0.7',
  protocol: 1,
  description: '韩剧达达（hanjudada.com）：按年份分类浏览韩剧、多线路选集与自动切换播放。',
  author: 'community',
  kind: 'source',
  mature: false,
  linkDomains: ['www.hanjudada.com', 'm.hanjudada.com', 'hanjudada.com'],
  defaultHeaders: {
    Referer: 'https://www.hanjudada.com/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const SITE = 'https://www.hanjudada.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default function (hg) {
  function headers() {
    return { 'User-Agent': UA, Referer: SITE + '/' };
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx) {
    const res = await hg.http.fetch({
      url,
      headers: headers(),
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
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    return href.startsWith('/') ? SITE + href : SITE + '/' + href;
  }

  function coverOf(raw) {
    let url = absUrl(raw);
    if (!url) return undefined;
    const php = url.match(/\/img\.php\?url=(https?:\/\/.+)$/i);
    if (php) url = decodeURIComponent(php[1]);
    if (/doubanio\.com/i.test(url)) {
      return { url, headers: { Referer: 'https://movie.douban.com/', 'User-Agent': UA } };
    }
    if (!/hanjudada\.com/i.test(url)) {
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

    function push(href, title, cover, badge) {
      if (!href || !title || href.indexOf('/hanju/') < 0) return;
      const id = absUrl(href);
      if (seen.has(id)) return;
      seen.add(id);
      const item = { id, title, type: 'series' };
      const parsedCover = coverOf(cover);
      if (parsedCover) item.cover = parsedCover;
      if (badge) item.badge = badge.slice(0, 8);
      items.push(item);
    }

    const listLinks = doc.select('ul.img-list li a');
    for (let i = 0; i < listLinks.length; i++) {
      const a = listLinks[i];
      const href = a.attr('href');
      const h2 = a.first('h2');
      const title = (h2 && h2.text().trim()) || (a.attr('title') || '').trim();
      const img = a.first('img');
      const cover = img && (img.attr('data-original') || img.attr('src'));
      const badgeEl = a.first('i');
      const badge = badgeEl ? badgeEl.text().trim() : '';
      push(href, title, cover, badge);
    }

    const sliders = doc.select('.channel-silder-panel');
    for (let i = 0; i < sliders.length; i++) {
      const panel = sliders[i];
      const link = panel.first('a.channel-silder-img') || panel.first('h2 a');
      const href = link && link.attr('href');
      const h2a = panel.first('h2 a');
      const img = panel.first('img');
      const title = (h2a && h2a.text().trim()) || (img && (img.attr('title') || '').trim()) || '';
      const cover = img && (img.attr('data-original') || img.attr('src'));
      push(href, title, cover, '');
    }

    return items;
  }

  function decodeMacCmsUrl(str) {
    const withUnicode = str.replace(/%u([0-9a-fA-F]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    try {
      return decodeURIComponent(withUnicode);
    } catch (_) {
      return withUnicode.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    }
  }

  function decodePlayerUrl(data) {
    let raw = data && typeof data.url === 'string' ? data.url : '';
    if (!raw) return '';
    const enc = Number(data.encrypt || 0);
    if (enc === 1) {
      raw = decodeMacCmsUrl(raw);
    } else if (enc === 2) {
      try {
        const bytes = hg.codec.base64Decode(raw);
        raw = decodeMacCmsUrl(hg.codec.utf8Decode(bytes));
      } catch (_) {}
    }
    return raw.trim().replace(/[^\x20-\x7E]+/g, m => encodeURIComponent(m));
  }

  return {
    home: {
      async getSections(params, ctx) {
        let html = await fetchHtml(SITE + '/', ctx);
        let items = parseCards(hg.html.parse(html));
        if (!items.length) {
          html = await fetchHtml(SITE + '/vodtype/122.html', ctx);
          items = parseCards(hg.html.parse(html));
        }
        if (!items.length) fail('UPSTREAM_CHANGED', '首页暂无可解析内容');
        return {
          items: [{ id: 'featured', title: '热门韩剧', layout: 'grid', items: items.slice(0, 40) }],
          next: null,
        };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        const html = await fetchHtml(SITE + '/vodtype/122.html', ctx);
        const doc = hg.html.parse(html);
        const links = doc.select('a[href*="/vodtype/"]');
        const cats = [];
        const seen = new Set();
        for (let i = 0; i < links.length; i++) {
          const href = links[i].attr('href');
          const label = links[i].text().trim();
          const m = href && href.match(/\/vodtype\/(\d+)\.html/);
          if (!m || !label || seen.has(m[1])) continue;
          seen.add(m[1]);
          cats.push({ id: m[1], label });
        }
        return cats.length ? cats : [
          { id: '122', label: '2026年韩剧' },
          { id: '121', label: '2025年韩剧' },
          { id: '120', label: '2024年韩剧' },
          { id: '119', label: '2023年韩剧' },
          { id: '118', label: '2022年韩剧' },
          { id: '117', label: '2021年韩剧' },
          { id: '116', label: '2020年韩剧' },
          { id: '96', label: '2019年韩剧' },
          { id: '97', label: '2018年韩剧' },
          { id: '98', label: '2017年韩剧' },
        ];
      },

      async list(params, ctx) {
        const catId = (params && params.categoryId) || '122';
        const page = pageOf(params && params.cursor);
        const url = SITE + '/vodtype/' + catId + '-' + page + '.html';
        let html = await fetchHtml(url, ctx);
        let doc = hg.html.parse(html);
        let items = parseCards(doc);
        if (!items.length && page === 1) {
          html = await fetchHtml(SITE + '/vodtype/' + catId + '.html', ctx);
          doc = hg.html.parse(html);
          items = parseCards(doc);
        }
        const hasNext = html.indexOf('/vodtype/' + catId + '-' + (page + 1) + '.html') >= 0;
        return { items, next: hasNext ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const res = await hg.http.fetch({
          url: SITE + '/index.php/ajax/suggest?mid=1&wd=' + encodeURIComponent(q),
          headers: headers(),
          responseType: 'json',
          timeoutMs: 15000,
          retry: 1,
          maxBytes: 2 * 1024 * 1024,
          signal: ctx && ctx.signal,
        });
        if (!res.ok) fail('UPSTREAM_ERROR', '搜索暂时不可用（HTTP ' + res.status + '）');
        const list = (res.data && Array.isArray(res.data.list)) ? res.data.list : [];
        const items = [];
        for (let i = 0; i < list.length; i++) {
          const row = list[i];
          if (!row || !row.id || !row.name) continue;
          const item = {
            id: SITE + '/hanju/' + row.id + '.html',
            title: String(row.name).trim(),
            type: 'series',
          };
          if (row.pic) item.cover = absUrl(String(row.pic));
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

        const titleEl = doc.first('.detail-title h1') || doc.first('h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const img = doc.first('.detail-pic img');
        const cover = img && (img.attr('data-original') || img.attr('src'));

        const infoParts = [];
        const dls = doc.select('.info dl');
        for (let i = 0; i < dls.length; i++) {
          const dt = dls[i].first('dt');
          const dd = dls[i].first('dd');
          const k = dt ? dt.text().trim() : '';
          const v = dd ? dd.text().trim() : '';
          if (k && v && v !== '0') infoParts.push(k + v);
        }

        const playlists = [];
        const plBoxes = doc.select('div[id^="playlist_"]');
        for (let i = 0; i < plBoxes.length; i++) {
          const box = plBoxes[i];
          const plId = box.attr('id') || 'pl_' + (i + 1);
          const labelEl = box.first('.down-title span') || box.first('.down-title h2');
          const rawLabel = labelEl ? labelEl.text().trim() : '';
          const label = rawLabel || '线路 ' + (i + 1);
          const links = box.select('.video_list a[href*="/player/"]');
          const episodes = [];
          for (let j = 0; j < links.length; j++) {
            const epHref = links[j].attr('href');
            const epLabel = links[j].text().trim() || String(j + 1);
            if (!epHref) continue;
            episodes.push({
              id: absUrl(epHref),
              index: j + 1,
              episodeNumber: j + 1,
              label: epLabel,
            });
          }
          if (episodes.length) {
            playlists.push({ id: plId, label, episodes });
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
        if (infoParts.length) detail.description = infoParts.join(' · ');
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');

        const primaryUrl = absUrl(String(episodeId));
        const candidates = [{ label: '当前线路', url: primaryUrl }];
        const seenEp = new Set([primaryUrl]);

        const epMatch = primaryUrl.match(/\/player\/(\d+)-(\d+)-(\d+)\.html/);
        if (epMatch) {
          const [, vodId, , nid] = epMatch;
          try {
            const detHtml = await fetchHtml(SITE + '/hanju/' + vodId + '.html', ctx);
            const detDoc = hg.html.parse(detHtml);
            const plBoxes = detDoc.select('div[id^="playlist_"]');
            const suffix = '-' + nid + '.html';
            for (let i = 0; i < plBoxes.length; i++) {
              const box = plBoxes[i];
              const labelEl = box.first('.down-title span') || box.first('.down-title h2');
              const rawLabel = labelEl ? labelEl.text().trim() : '';
              const label = rawLabel || ('线路 ' + (i + 1));
              const links = box.select('.video_list a[href*="/player/' + vodId + '-"]');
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
            const m = html.match(/var\s+player_aaaa\s*=\s*(\{[\s\S]*?\})\s*;?\s*<\/script>/i);
            if (!m) continue;
            const data = JSON.parse(m[1]);
            const url = decodePlayerUrl(data);
            if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
            seen.add(url);
            const format = /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'progressive';
            streams.push({
              url,
              kind: 'media',
              format,
              label: item.label || ('线路 ' + (streams.length + 1)),
              headers: { 'User-Agent': UA },
              _deadScore: /(?:^https?:\/\/vodcnd|3rut\.com|uvjtih\.cn|ky32e\.com)/i.test(url) ? 1 : 0,
            });
          } catch (e) {
            lastErr = e;
          }
        }

        if (!streams.length) {
          if (lastErr) throw lastErr;
          fail('UPSTREAM_CHANGED', '未解析到有效播放地址');
        }

        streams.sort((a, b) => a._deadScore - b._deadScore);
        for (let i = 0; i < streams.length; i++) delete streams[i]._deadScore;

        return { streams };
      },
    },
  };
}
