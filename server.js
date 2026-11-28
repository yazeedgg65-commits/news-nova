const express = require('express');
const Parser = require('rss-parser');
const cheerio = require('cheerio');
const cors = require('cors');
const path = require('path');

const app = express();
const parser = new Parser({
  customFields: {
    item: [
      ['media:content', 'mediaContent'],
      ['media:thumbnail', 'mediaThumbnail'],
      ['enclosure', 'enclosure']
    ]
  }
});

app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

const FEEDS = {
  top: [
    'https://news.google.com/rss?hl=ar&gl=SA&ceid=SA:ar',
    'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9'
  ],
  local: [
    'https://news.google.com/rss/headlines/section/geo/Jeddah?hl=ar&gl=SA&ceid=SA:ar',
    'https://news.google.com/rss/headlines/section/topic/NATION?hl=ar&gl=SA&ceid=SA:ar'
  ],
  tech: [
    'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=ar&gl=SA&ceid=SA:ar',
    'https://aitnews.com/feed/'
  ],
  sports: [
    'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=ar&gl=SA&ceid=SA:ar'
  ],
  business: [
    'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=ar&gl=SA&ceid=SA:ar'
  ],
  science: [
    'https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=ar&gl=SA&ceid=SA:ar'
  ]
};

// كاش لتسريع التحميل وعدم إرهاق السيرفر
const cache = new Map();
const CACHE_TTL = 10 * 60 * 1000; // 10 دقائق

// جلب صورة المقال الحقيقية من وسوم OpenGraph
async function fetchOgImage(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500); // حد أقصى 3.5 ثانية

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    clearTimeout(timeout);

    const html = await response.text();
    const $ = cheerio.load(html);
    const ogImg = $('meta[property="og:image"]').attr('content') ||
                  $('meta[name="twitter:image"]').attr('content');

    if (ogImg && ogImg.startsWith('http') && !ogImg.includes('lh3.googleusercontent.com/J6_coFbogxhRI9iM864NL_liGXvsQp2AupsKei7z0cNNfDvGUmWUy20nuUhkREQyrpY4bEeIBuc')) {
      return ogImg;
    }
    return null;
  } catch {
    return null;
  }
}

function extractRssImage(item) {
  if (item.enclosure && item.enclosure.url) return item.enclosure.url;
  if (item.mediaContent && item.mediaContent.$ && item.mediaContent.$.url) return item.mediaContent.$.url;
  if (item.mediaThumbnail && item.mediaThumbnail.$ && item.mediaThumbnail.$.url) return item.mediaThumbnail.$.url;
  const content = item.content || item['content:encoded'] || '';
  const imgMatch = content.match(/<img[^>]+src="([^">]+)"/);
  return imgMatch ? imgMatch[1] : null;
}

app.get('/api/news', async (req, res) => {
  const category = req.query.category || 'top';
  const query = req.query.q || '';
  const cacheKey = `${category}_${query}`;

  if (cache.has(cacheKey)) {
    const cached = cache.get(cacheKey);
    if (Date.now() - cached.timestamp < CACHE_TTL) {
      return res.json(cached.data);
    }
  }

  try {
    const urls = query.trim()
      ? [`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ar&gl=SA&ceid=SA:ar`]
      : (FEEDS[category] || FEEDS.top);

    const results = await Promise.all(
      urls.map(url => parser.parseURL(url).catch(() => ({ items: [] })))
    );

    let rawArticles = [];
    results.forEach(feed => {
      if (feed && feed.items) {
        feed.items.forEach(item => {
          let title = item.title || '';
          let source = feed.title || 'أخبار';
          const parts = title.split(' - ');
          if (parts.length > 1) {
            source = parts.pop();
            title = parts.join(' - ');
          }

          rawArticles.push({
            title,
            link: item.link,
            pubDate: item.pubDate,
            source,
            image: extractRssImage(item)
          });
        });
      }
    });

    rawArticles.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
    const uniqueArticles = Array.from(new Map(rawArticles.map(item => [item.title, item])).values()).slice(0, 24);

    // جلب الصور المفقودة لأول 16 خبر بالتوازي
    const enrichedArticles = await Promise.all(
      uniqueArticles.map(async (article, index) => {
        if (!article.image && index < 16) {
          article.image = await fetchOgImage(article.link);
        }
        return article;
      })
    );

    const responseData = {
      status: 'ok',
      articles: enrichedArticles
    };

    cache.set(cacheKey, { timestamp: Date.now(), data: responseData });
    res.json(responseData);
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ status: 'error', message: 'فشل في جلب الأخبار' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Google News Clone running at http://localhost:${PORT}`);
});
