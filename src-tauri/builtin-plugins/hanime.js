export const meta = {
  id: 'hanime',
  name: 'Hanime1',
  version: '1.0.10',
  protocol: 1,
  description: 'Hanime1 主线路（hanimeone.me）：分类、搜索、详情与多清晰度直链播放。',
  author: 'community',
  kind: 'source',
  mature: true,
  linkDomains: ['hanimeone.me', 'hanime1.me', 'hanime1.com'],
  defaultHeaders: {
    Referer: 'https://hanimeone.me/',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  },
  timeouts: { read: 20, playback: 30 },
};

const SITE = 'https://hanimeone.me';
const MIRROR_HOST_RE = /^https?:\/\/(?:www\.)?(?:hanime1\.me|hanime1\.com|hanimeone\.me|javchu\.com)(\/.*)?$/i;
const PRIMARY_CDN = 'vdownload.hembed.com';
const BACKUP_CDN = '1497203185.rsc.cdn77.org';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

export default function (hg) {
  function origin() {
    const cur = hg.endpoint && hg.endpoint.current;
    if (cur && typeof cur.url === 'string' && cur.url && !/hanime1\.(?:me|com)/i.test(cur.url)) {
      return cur.url.replace(/\/$/, '');
    }
    return SITE;
  }

  function headers() {
    return {
      'User-Agent': UA,
      Referer: origin() + '/',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7',
    };
  }

  function fail(code, message, extra) {
    throw new hg.PluginError(code, message, extra);
  }

  async function fetchHtml(url, ctx) {
    let targetUrl = String(url || '');
    if (/[^\x20-\x7E]|\s/.test(targetUrl)) {
      try { targetUrl = encodeURI(decodeURI(targetUrl)); } catch (_) { targetUrl = encodeURI(targetUrl); }
    }
    const res = await hg.http.fetch({
      url: targetUrl,
      headers: headers(),
      responseType: 'text',
      timeoutMs: 15000,
      retry: 1,
      maxBytes: 8 * 1024 * 1024,
      signal: ctx && ctx.signal,
    });
    if (!res.ok) {
      const body = String(res.data || '');
      if (res.status === 403 && /cloudflare|cf-ray|just a moment|attention required/i.test(body)) {
        fail('UPSTREAM_ERROR', 'Cloudflare 拦截了当前代理节点（HTTP 403），请切换代理节点后重试');
      }
      fail('UPSTREAM_ERROR', '页面暂时不可用（HTTP ' + res.status + '）');
    }
    return res.data;
  }

  function absUrl(href) {
    if (!href) return '';
    const m = String(href).match(MIRROR_HOST_RE);
    if (m) return origin() + (m[1] || '/');
    if (/^https?:\/\//i.test(href)) return href;
    if (href.startsWith('//')) return 'https:' + href;
    const o = origin();
    return href.startsWith('/') ? o + href : o + '/' + href;
  }

  function applyCdn(url, serverId) {
    if (!url) return '';
    const clean = String(url).replace(/&amp;/g, '&');
    if (serverId === 'cdn77') {
      return clean.replace(PRIMARY_CDN, BACKUP_CDN);
    }
    return clean;
  }

  function pageOf(cursor) {
    const n = parseInt(cursor || '1', 10);
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function parseCards(html) {
    const doc = hg.html.parse(html);
    const items = [];
    const seen = new Set();

    function pushCard(href, title, cover) {
      if (!href || !title || href.indexOf('/watch') < 0) return;
      const id = absUrl(href);
      if (seen.has(id)) return;
      seen.add(id);
      const item = { id, title, type: 'anime' };
      if (cover) item.cover = absUrl(cover);
      items.push(item);
    }

    const containers = doc.select('.video-item-container');
    for (let i = 0; i < containers.length; i++) {
      const el = containers[i];
      const link = el.first('a.video-link') || el.first('a');
      const href = link && link.attr('href');
      const titleEl = el.first('.title') || el.first('.home-rows-videos-title') || el.first('.card-mobile-title');
      const title = (titleEl && titleEl.text().trim()) || (el.attr('title') || '').trim();
      const img = el.first('img.main-thumb') || el.first('img');
      const cover = img && (img.attr('data-src') || img.attr('src'));
      pushCard(href, title, cover);
    }

    const anchors = doc.select('.home-rows-videos-wrapper a, a[href*="/watch?v="], .search-doujin-videos, .col-xs-6');
    for (let i = 0; i < anchors.length; i++) {
      const el = anchors[i];
      const overlay = el.first('.overlay') || el.first('a[href*="/watch?v="]');
      const href = el.attr('href') || (overlay && overlay.attr('href'));
      const titleEl = el.first('.home-rows-videos-title') || el.first('.card-mobile-title') || el.first('.title');
      const title = titleEl ? titleEl.text().trim() : '';
      if (!href || !title) continue;
      const imgs = el.select('img');
      let cover = imgs[0] && (imgs[0].attr('data-src') || imgs[0].attr('src'));
      if (cover && cover.indexOf('background') >= 0 && imgs[1]) {
        cover = imgs[1].attr('data-src') || imgs[1].attr('src');
      }
      pushCard(href, title, cover);
    }
    return items;
  }

  async function loadTabs(ctx) {
    const html = await fetchHtml(origin() + '/', ctx);
    const doc = hg.html.parse(html);
    const links = doc.select('#main-nav-home > a.nav-item');
    const items = [];
    const base = origin();
    for (let i = 0; i < links.length; i++) {
      const name = links[i].text().trim();
      const href = links[i].attr('href');
      if (!name || !href) continue;
      if (links[i].attr('target') === '_blank') continue;
      if (name.indexOf('新番預告') >= 0 || name.indexOf('H漫畫') >= 0 || name.indexOf('18禁遊') >= 0 || name.indexOf('無碼') >= 0) continue;
      const url = absUrl(href);
      if (!url.startsWith(base + '/')) continue;
      items.push({ id: url, label: name });
    }
    return items.length ? items : [{ id: base + '/', label: '首页' }];
  }

  function guessFormat(url) {
    if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
    return 'progressive';
  }

  return {
    endpoints: {
      list() {
        return [
          { id: 'hanimeone', label: 'HanimeOne 主线路', url: 'https://hanimeone.me' },
        ];
      },
    },

    home: {
      async getSections(params, ctx) {
        const html = await fetchHtml(origin() + '/', ctx);
        return { items: [{ id: 'latest', title: '最新上架', layout: 'grid', items: parseCards(html).slice(0, 40) }], next: null };
      },
    },

    catalog: {
      async getCategories(params, ctx) {
        return loadTabs(ctx);
      },
      async list(params, ctx) {
        const cat = (params && params.categoryId) || origin() + '/';
        const page = pageOf(params && params.cursor);
        let url = absUrl(cat);
        if (page > 1) url += (url.indexOf('?') >= 0 ? '&' : '?') + 'page=' + page;
        const html = await fetchHtml(url, ctx);
        const items = parseCards(html);
        let maxPage = page;
        const pageRe = /[?&]page=(\d+)/g;
        let pm;
        while ((pm = pageRe.exec(html)) !== null) {
          const n = parseInt(pm[1], 10);
          if (n > maxPage) maxPage = n;
        }
        const total = maxPage > page && items.length ? maxPage * items.length : (!items.length ? undefined : (maxPage === page ? (page - 1) * 24 + items.length : undefined));
        return total ? { items, next: items.length ? String(page + 1) : null, total } : { items, next: items.length ? String(page + 1) : null };
      },
    },

    search: {
      async search(params, ctx) {
        const q = params && params.query ? String(params.query).trim() : '';
        if (!q) return { items: [], next: null };
        const page = pageOf(params && params.cursor);
        const html = await fetchHtml(origin() + '/search?query=' + encodeURIComponent(q) + '&page=' + page, ctx);
        const items = parseCards(html);
        return { items, next: items.length ? String(page + 1) : null };
      },
    },

    media: {
      async getDetail(params, ctx) {
        const id = params && params.id;
        if (!id) fail('INVALID_ARGUMENT', '缺少作品 ID');
        const pageUrl = absUrl(id);
        const html = await fetchHtml(pageUrl, ctx);
        const doc = hg.html.parse(html);
        const titleEl = doc.first('#shareBtn-title') || doc.first('.video-details-wrapper h3') || doc.first('h3') || doc.first('h1');
        const title = titleEl ? titleEl.text().trim() : String(id);
        const descEl = doc.first('.video-caption-text');
        const description = descEl ? descEl.text().trim() : undefined;
        const img = doc.first('video#player') || doc.first('video') || doc.first('.video-player img');
        const cover = img && (img.attr('poster') || img.attr('src'));
        const detail = {
          id: pageUrl,
          title,
          type: 'anime',
          playlists: [{
            id: 'main',
            label: '默认',
            episodes: [{ id: pageUrl, index: 1, episodeNumber: 1, label: '正片' }],
          }],
        };
        if (description) detail.description = description;
        if (cover) detail.cover = absUrl(cover);
        return detail;
      },

      async resolvePlayback(params, ctx) {
        const episodeId = params && params.episodeId;
        if (!episodeId) fail('INVALID_ARGUMENT', '缺少分集 ID');
        const serverId = (params && params.serverId) || 'main';
        const html = await fetchHtml(absUrl(episodeId), ctx);
        const doc = hg.html.parse(html);
        const streams = [];
        const seen = new Set();

        const sources = doc.select('video#player source, video source, source[type^="video/"]');
        for (let i = 0; i < sources.length; i++) {
          const rawSrc = sources[i].attr('src');
          if (!rawSrc) continue;
          const url = applyCdn(rawSrc, serverId);
          if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
          seen.add(url);
          const size = parseInt(sources[i].attr('size') || '', 10);
          const stream = {
            url,
            kind: 'media',
            format: guessFormat(url),
            serverId,
            headers: headers(),
          };
          if (Number.isFinite(size) && size > 0) {
            stream.height = size;
            stream.label = size + 'P';
          }
          streams.push(stream);
        }

        streams.sort((a, b) => (b.height || 0) - (a.height || 0));

        if (!streams.length) {
          const videoEl = doc.first('video#player') || doc.first('video');
          const videoSrc = videoEl && videoEl.attr('src');
          if (videoSrc && /^https?:\/\//i.test(videoSrc)) {
            const url = applyCdn(videoSrc, serverId);
            streams.push({ url, kind: 'media', format: guessFormat(url), serverId, headers: headers() });
          }
        }

        if (!streams.length) {
          const m = html.match(/contentUrl"\s*:\s*"([^"]+)"/);
          if (m && m[1]) {
            const url = applyCdn(m[1].replace(/\\\//g, '/'), serverId);
            streams.push({ url, kind: 'media', format: guessFormat(url), serverId, headers: headers() });
          }
        }

        if (!streams.length) fail('UPSTREAM_CHANGED', '未解析到播放地址');

        return {
          servers: [
            { id: 'main', label: '默认线路' },
            { id: 'cdn77', label: '备用 CDN' },
          ],
          streams,
        };
      },
    },
  };
}
