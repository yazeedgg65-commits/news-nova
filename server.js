const express = require('express');
const Parser = require('rss-parser');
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

// روابط RSS لأهم التصنيفات الإخبارية باللغة العربية
const FEEDS = {
  top: [
    'https://news.google.com/rss?hl=ar&gl=SA&ceid=SA:ar',
    'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9'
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

// دالة لاستخراج صورة من الخبر إن وجدت
function extractImage(item) {
  if (item.enclosure && item.enclosure.url) return item.enclosure.url;
  if (item.mediaContent && item.mediaContent.$ && item.mediaContent.$.url) return item.mediaContent.$.url;
  if (item.mediaThumbnail && item.mediaThumbnail.$ && item.mediaThumbnail.$.url) return item.mediaThumbnail.$.url;
  
  const content = item.content || item['content:encoded'] || '';
  const imgMatch = content.match(/<img[^>]+src="([^">]+)"/);
  if (imgMatch && imgMatch[1]) return imgMatch[1];
  
  return null;
}

// نقطة نهاية جلب الأخبار حسب التصنيف أو البحث
app.get('/api/news', async (req, res) => {
  const category = req.query.category || 'top';
  const query = req.query.q || '';

  try {
    let urls = [];
    if (query.trim() !== '') {
      urls = [`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ar&gl=SA&ceid=SA:ar`];
    } else {
      urls = FEEDS[category] || FEEDS.top;
    }

    const feedPromises = urls.map(url => parser.parseURL(url).catch(() => ({ items: [] })));
    const results = await Promise.all(feedPromises);

    let articles = [];
    results.forEach(feed => {
      if (feed && feed.items) {
        feed.items.forEach(item => {
          // تنظيف اسم المصدر من عنوان الخبر في أخبار قوقل
          let title = item.title || '';
          let source = feed.title || 'مصدر إخباري';
          const parts = title.split(' - ');
          if (parts.length > 1) {
            source = parts.pop();
            title = parts.join(' - ');
          }

          articles.push({
            title: title,
            link: item.link,
            pubDate: item.pubDate,
            source: source,
            snippet: item.contentSnippet ? item.contentSnippet.slice(0, 160) + '...' : '',
            image: extractImage(item)
          });
        });
      }
    });

    // ترتيب الأخبار من الأحدث للأقدم
    articles.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

    // إزالة التكرار بناءً على العنوان
    const uniqueArticles = Array.from(new Map(articles.map(item => [item.title, item])).values());

    res.json({
      status: 'ok',
      total: uniqueArticles.length,
      articles: uniqueArticles.slice(0, 40)
    });
  } catch (error) {
    console.error('Error fetching news:', error);
    res.status(500).json({ status: 'error', message: 'فشل في جلب الأخبار' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
