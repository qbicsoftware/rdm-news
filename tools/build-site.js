#!/usr/bin/env node
/**
 * Renders the news content repository into a static site.
 *
 * WHY THIS EXISTS
 *   A Vaadin route serves no HTML: the document the server returns is a bootstrap
 *   shell and the DOM is built in the browser. So a permalink to an announcement
 *   cannot unfurl -- no title, no description, no card -- no matter how the view
 *   is written. Crawlers do not run the app.
 *
 *   The fix is to let the layer that OWNS the content publish it. A news post
 *   already exists as an entry in a feed outside this application's release cycle;
 *   this turns that same source into pages on a static host, where every crawler
 *   reads them as ordinary HTML. The app keeps rendering the feed for people; the
 *   static host serves the address that gets shared.
 *
 *   The canonical location of a post is therefore NOT the application. That is the
 *   point: a link in a chat, an issue or a mail points at something that needs no
 *   session, no release and no running JVM.
 *
 * WHAT IT IS
 *   - dist/index.json          the feed the application fetches (urls rewritten)
 *   - dist/<slug>/index.html   one page per entry, with Open Graph + Twitter tags
 *   - dist/og/<slug>.svg|.png  1200x630 preview images
 *   - dist/index.html          the list, for a reader who lands on the domain
 *   - dist/sitemap.xml, robots.txt
 *
 * WHAT IT IS NOT
 *   Not a CMS and not a security boundary. The stripper below removes the obvious
 *   script vectors so a mistake in a post cannot execute on the org's domain; the
 *   real allow-list is NewsHtmlSanitizer in the application, which cleans the same
 *   body when it is ingested.
 *
 * USAGE
 *   node build-site.js --feed <feed.json> --out <dir> [--base-url <url>] [--strict]
 *
 *   --base-url  absolute address the site is published at. Every canonical,
 *               og:url and feed url is built from it, so it must be the address a
 *               person actually shares. Defaults to a placeholder that --strict
 *               refuses, because a card pointing at a placeholder is cached by the
 *               crawler and cannot be taken back.
 *   --strict    fail on duplicate slugs, unrenderable entries, or a missing summary
 *               that would make a card a bare title.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PLACEHOLDER_BASE = 'https://example.invalid/rdm-news';

/**
 * The path part of the published address, with a trailing slash: '/', or '/rdm-news/'.
 * <p>
 * Every internal link is built from this, never written as a root-absolute '/slug/'. A GitHub
 * Pages *project* site is served from https://<org>.github.io/<repo>/, so a link or stylesheet
 * written as '/assets/news.css' asks the host root for a file that lives one directory down. The
 * pages loaded while the stylesheet and, worse, every og:image did not: the cards a chat and a
 * search result show were linked as /og/<slug>.png and 404'd, which is the one failure this whole
 * static site exists to prevent. A user site (<org>.github.io) has prefix '/', so the same build
 * still works there.
 */
function pathPrefix(site) {
  const url = new URL(site);
  const path = url.pathname.replace(/\/+$/, '');
  return path + '/';
}

function parseArgs(argv) {
  const out = { strict: false };
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--strict') { out.strict = true; continue; }
    const key = arg.replace(/^--/, '');
    if (key === 'feed' || key === 'out' || key === 'base-url') {
      out[key] = argv[++i];
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  if (!out.feed || !out.out) {
    throw new Error('usage: build-site.js --feed <feed.json> --out <dir> [--base-url <url>] [--strict]');
  }
  return out;
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ESCAPES[c]);

/** Truncates for a meta description, on a word boundary, so a card does not end mid-word. */
function clamp(text, max) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[,.;:]$/, '') + '\u2026';
}

/**
 * Removes script vectors from author markup. Honestly labelled: this is noise
 * reduction, not a security boundary. A regex cannot parse HTML, and anything that
 * matters is decided by NewsHtmlSanitizer in the application.
 */
function stripScriptVectors(html) {
  return String(html || '')
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
      .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '')
      .replace(/<object\b[\s\S]*?<\/object\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*("javascript:[^"]*"|'javascript:[^']*')/gi, '$1="#"');
}

/**
 * Greedy line breaking for SVG, which has no automatic wrapping. Measured in
 * characters rather than pixels on purpose: the font is not embedded, so the only
 * thing that can be promised across renderers is that a line is short enough to fit.
 */
function wrap(text, perLine, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  let consumed = 0;
  for (const word of words) {
    const candidate = line ? line + ' ' + word : word;
    if (candidate.length <= perLine) { line = candidate; consumed++; continue; }
    if (line) lines.push(line);
    line = word;
    consumed++;
    if (lines.length === maxLines - 1) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  // Every word used, or the reader is told that something was left out. Without
  // this the card ends mid-sentence and reads as a fault rather than a summary.
  if (consumed < words.length && lines.length) {
    lines[lines.length - 1] = lines[lines.length - 1].replace(/[,.;:]$/, '') + '\u2026';
  }
  return lines;
}

const CARD = { width: 1200, height: 630 };
// Same ink as the application, and the measured muted tone (#5a6572 clears 5.93:1
// on white) rather than the theme's 2.96:1 --tertiary-text-color.
const INK = '#192838';
const INK_MUTED = '#9fb0c2';
const ACCENT = '#1676f3';
const SANS = 'Helvetica,Arial,sans-serif';

function ogSvg(post) {
  const titleLines = wrap(post.title, 26, 3);
  const titleSize = titleLines.length > 2 ? 64 : 76;
  const summaryLines = wrap(post.summary, 68, 2);
  const titleTop = 250 - (titleLines.length - 1) * (titleSize * 0.55);
  const summaryTop = titleTop + titleLines.length * titleSize * 1.12 + 24;

  const title = titleLines.map((line, i) =>
    '<text x="80" y="' + Math.round(titleTop + i * titleSize * 1.12) + '" font-family="' + SANS + '"' +
    ' font-size="' + titleSize + '" font-weight="600" fill="#ffffff" letter-spacing="-1">' +
    esc(line) + '</text>').join('');

  const summary = summaryLines.map((line, i) =>
    '<text x="80" y="' + Math.round(summaryTop + i * 40) + '" font-family="' + SANS + '"' +
    ' font-size="30" fill="' + INK_MUTED + '">' + esc(line) + '</text>').join('');

  const release = post.release ? ' \u00b7 Release ' + post.release : '';
  const day = prettyDate(post.date);

  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + CARD.width + '" height="' + CARD.height +
    '" viewBox="0 0 ' + CARD.width + ' ' + CARD.height + '" role="img" aria-label="' + esc(post.title) + '">' +
    '<rect width="' + CARD.width + '" height="' + CARD.height + '" fill="' + INK + '"/>' +
    '<rect x="0" y="0" width="12" height="' + CARD.height + '" fill="' + ACCENT + '"/>' +
    '<text x="80" y="118" font-family="' + SANS + '" font-size="26" font-weight="700"' +
    ' fill="' + INK_MUTED + '" letter-spacing="4">DATA MANAGER</text>' +
    title + summary +
    '<text x="80" y="' + (CARD.height - 58) + '" font-family="' + SANS + '" font-size="25"' +
    ' fill="' + INK_MUTED + '">' + esc(day + release) + '</text>' +
    '<text x="' + (CARD.width - 80) + '" y="' + (CARD.height - 58) + '" text-anchor="end"' +
    ' font-family="' + SANS + '" font-size="25" fill="' + INK_MUTED + '">' +
    'University of T\u00fcbingen Life Science Data Management</text>' +
    '</svg>';
}

const CSS = [
  ":root {",
  "  --ink: #192838;",
  "  /* Muted and link tones are the measured ones: #5a6572 clears 5.93:1 on white,",
  "     #0b62d6 clears 5.63:1. The theme's own tertiary token reaches only 2.96:1. */",
  "  --ink-muted: #5a6572;",
  "  --link: #0b62d6;",
  "  --rule: #dbe1e8;",
  "  --shade: #f6f8fa;",
  "}",
  "* { box-sizing: border-box; }",
  "body {",
  "  margin: 0;",
  "  /* System fonts only: served from a static host, this page must not wait on a",
  "     font request to become readable. */",
  "  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;",
  "  color: var(--ink);",
  "  line-height: 1.6;",
  "  -webkit-font-smoothing: antialiased;",
  "}",
  ".wrap { max-width: 42rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }",
  "header.site { border-bottom: 1px solid var(--rule); }",
  "header.site .wrap { padding-block: 1rem; display: flex; justify-content: space-between; gap: 1rem; align-items: baseline; }",
  "header.site a { color: var(--ink); text-decoration: none; font-weight: 600; }",
  "header.site nav { display: flex; gap: 1.25rem; }",
  "header.site nav a { font-weight: 400; color: var(--link); font-size: 0.95rem; }",
  ".meta { display: flex; gap: 0.75rem; font-size: 0.875rem; color: var(--ink-muted); }",
  ".meta > * + *::before { content: ''; display: inline-block; width: 1px; height: 0.9em; margin-right: 0.75rem; background: var(--rule); vertical-align: -0.1em; }",
  "h1 { font-size: clamp(1.75rem, 4vw, 2.4rem); line-height: 1.15; letter-spacing: -0.02em; margin: 0.5rem 0 0.75rem; }",
  ".summary { font-size: 1.15rem; color: var(--ink-muted); margin: 0 0 2rem; }",
  "article :is(p, ul, ol, blockquote, figure, table) { margin-block: 0 1rem; }",
  "article :is(h2, h3, h4) { margin-block: 1.75rem 0.5rem; font-size: 1.05rem; }",
  "article ul, article ol { padding-left: 1.25rem; }",
  "article blockquote { margin-inline: 0; padding-left: 1rem; border-left: 2px solid var(--rule); color: var(--ink-muted); }",
  "article code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--shade); padding: 0.1em 0.3em; border-radius: 3px; }",
  "article pre { overflow-x: auto; padding: 0.75rem 1rem; background: var(--shade); border-radius: 6px; }",
  "article img { max-width: 100%; height: auto; }",
  "article a, a { color: var(--link); }",
  ".card { display: block; padding: 1.25rem 0; border-top: 1px solid var(--rule); text-decoration: none; color: inherit; }",
  ".card:first-of-type { border-top: 0; }",
  ".card h2 { margin: 0.25rem 0 0.4rem; font-size: 1.15rem; line-height: 1.3; }",
  ".card p { margin: 0; color: var(--ink-muted); }",
  ".card:hover h2 { text-decoration: underline; text-underline-offset: 0.15em; }",
  "footer.site { border-top: 1px solid var(--rule); margin-top: 3rem; padding-top: 1.25rem; font-size: 0.875rem; color: var(--ink-muted); }",
  "nav.pager { display: flex; justify-content: space-between; gap: 1rem; margin-top: 2.5rem; padding-top: 1.25rem; border-top: 1px solid var(--rule); font-size: 0.95rem; }",
].join('\n');

function shell(title, canonical, description, bodyHtml, extraHead, base) {
  return '<!doctype html>\n<html lang="en">\n<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + esc(title) + '</title>\n' +
    '<meta name="description" content="' + esc(description) + '">\n' +
    (canonical ? '<link rel="canonical" href="' + esc(canonical) + '">\n' : '') +
    (extraHead || '') +
    '<link rel="stylesheet" href="' + base + 'assets/news.css">\n' +
    '</head>\n<body>\n' +
    '<header class="site"><div class="wrap"><a href="' + base + '">Data Manager</a>' +
    '<nav><a href="' + base + '">What&rsquo;s new</a>' +
    (process.env.APP_URL ? '<a href="' + esc(process.env.APP_URL) + '">Open the app</a>' : '') +
    '</nav></div></header>\n' +
    '<main class="wrap">\n' + bodyHtml + '\n</main>\n' +
    '<footer class="site"><div class="wrap">University of T\u00fcbingen Life Science Data Management' +
    ' &middot; Quantitative Biology Center</div></footer>\n' +
    '</body>\n</html>\n';
}

function metaLine(post) {
  return '<div class="meta"><span>' + esc(prettyDate(post.date)) + '</span>' +
    (post.release ? '<span>Release ' + esc(post.release) + '</span>' : '') + '</div>';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

function prettyDate(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return String(iso || '');
  return Number(match[3]) + ' ' + MONTHS[Number(match[2]) - 1] + ' ' + match[1];
}

function postPage(post, site, neighbours) {
  const base = pathPrefix(site);
  const url = site + '/' + post.slug + '/';
  const image = site + '/og/' + post.slug + '.png';
  const description = clamp(post.summary || post.title, 200);

  const head =
    '<meta property="og:type" content="article">\n' +
    '<meta property="og:site_name" content="Data Manager">\n' +
    '<meta property="og:title" content="' + esc(post.title) + '">\n' +
    '<meta property="og:description" content="' + esc(description) + '">\n' +
    '<meta property="og:url" content="' + esc(url) + '">\n' +
    '<meta property="og:image" content="' + esc(image) + '">\n' +
    '<meta property="og:image:width" content="' + CARD.width + '">\n' +
    '<meta property="og:image:height" content="' + CARD.height + '">\n' +
    '<meta property="og:image:alt" content="' + esc(post.title) + '">\n' +
    (post.date ? '<meta property="article:published_time" content="' + esc(post.date) + '">\n' : '') +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    // JSON-LD so an entry is a dated article to a search engine, not an anonymous
    // page: this is what makes a date appear in a result.
    '<script type="application/ld+json">' + JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: post.title,
      description: description,
      datePublished: post.date || undefined,
      url: url,
      image: image,
      publisher: { '@type': 'Organization', name: 'University of T\u00fcbingen Life Science Data Management' },
    }) + '</script>\n';

  const newer = neighbours.newer
    ? '<a href="' + base + esc(neighbours.newer.slug) + '/">&larr; ' + esc(clamp(neighbours.newer.title, 46)) + '</a>'
    : '';
  const older = neighbours.older
    ? '<a href="' + base + esc(neighbours.older.slug) + '/">' + esc(clamp(neighbours.older.title, 46)) + ' &rarr;</a>'
    : '';
  /*
   * An empty <span> used to hold the free slot, and space-between pushed the single link to the
   * right edge. The application's own article page had the same fault and was fixed the same way:
   * when there is one neighbour, it sits where the article text starts. See
   * .dm-news-post-page-nav in landing.css. The CSS here is justify-content: space-between, so
   * leaving the slot out is what left-aligns a lone link.
   */
  const pager = (neighbours.newer || neighbours.older)
    ? '<nav class="pager">' + newer + older + '</nav>' : '';

  const html =
    '<p><a href="' + base + '">All news</a></p>\n' +
    metaLine(post) + '\n' +
    '<h1>' + esc(post.title) + '</h1>\n' +
    (post.summary ? '<p class="summary">' + esc(post.summary) + '</p>\n' : '') +
    '<article>' + stripScriptVectors(post.html) + '</article>\n' +
    pager;

  return shell(post.title + ' \u2014 Data Manager', url, description, html, head, base);
}

function listPage(posts, site) {
  const base = pathPrefix(site);
  const cards = posts.map(post =>
    '<a class="card" href="' + base + esc(post.slug) + '/">' + metaLine(post) +
    '<h2>' + esc(post.title) + '</h2>' +
    (post.summary ? '<p>' + esc(post.summary) + '</p>' : '') +
    '</a>').join('\n');

  const html = '<h1>What&rsquo;s new in the Data Manager</h1>\n' +
    '<p class="summary">Short notes on what shipped, with the release each one landed in.</p>\n' +
    cards + '\n' +
    '<p style="margin-top:2rem"><a href="' + esc(site + '/index.json') + '">Feed (JSON)</a></p>';

  const description = clamp(posts.length
    ? 'What shipped recently in the Data Manager. Latest: ' + posts[0].title
    : 'What shipped recently in the Data Manager.', 200);

  return shell('What\u2019s new \u2014 Data Manager', site + '/', description, html,
    '<meta property="og:type" content="website">\n' +
    '<meta property="og:title" content="What\u2019s new \u2014 Data Manager">\n' +
    '<meta property="og:description" content="' + esc(description) + '">\n' +
    '<meta property="og:url" content="' + esc(site + '/') + '">\n' +
    (posts.length ? '<meta property="og:image" content="' + esc(site + '/og/' + posts[0].slug + '.png') + '">\n' : '') +
    '<meta name="twitter:card" content="summary_large_image">\n', base);
}

function sitemap(posts, site) {
  const urls = [site + '/'].concat(posts.map(post => site + '/' + post.slug + '/'));
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(url => '  <url><loc>' + esc(url) + '</loc></url>').join('\n') + '\n' +
    '</urlset>\n';
}
/** The first available SVG-to-PNG converter. PNG only: no major crawler accepts SVG. */
function whichRenderer() {
  for (const candidate of ['rsvg-convert', 'magick', 'convert']) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    if (probe.status === 0) return candidate;
  }
  return null;
}

function readFeed(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const posts = Array.isArray(parsed) ? parsed : parsed.posts;
  if (!Array.isArray(posts)) throw new Error('feed has no "posts" array: ' + file);
  return posts;
}

function main() {
  const args = parseArgs(process.argv);
  const site = (args['base-url'] || PLACEHOLDER_BASE).replace(/\/+$/, '');
  const strict = args.strict;
  const problems = [];

  if (strict && site === PLACEHOLDER_BASE) {
    problems.push('--base-url was not given. A card pointing at a placeholder is cached by the',
        'crawler and cannot be taken back, so --strict refuses to build one.');
  }

  const posts = readFeed(args.feed)
      .filter(post => {
        /*
         * A draft is dropped here, first, before any other check.
         *
         * This filter used to test only slug/title/html, so draft: true entries were built --
         * page, og:image, sitemap entry and all -- and the feed written for the application
         * carried them too, because index.json is generated from this same array. Measured: a
         * feed of 5 entries with one draft produced 5 directories, 5 preview cards, 5
         * <loc> elements and 5 posts in index.json. The application's own parser drops drafts
         * (NewsServiceImpl), so the app was honest and only the public site leaked -- exactly
         * backwards, since the site is the copy anything can link to, and since --strict did not
         * catch it either (a draft with a good summary raised no problem at all).
         *
         * Dropping rather than warning: an unpublished entry must not be reachable, and a
         * warning that still publishes is not a gate. check-feeds.js is where a draft is meant
         * to be caught, and it already refuses a draft in the bundled snapshot.
         */
        if (post.draft === true) {
          return false;
        }
        if (!post.slug || !post.title || !post.html) {
          problems.push('entry without slug, title or html: ' + (post.slug || post.title || '(none)'));
          return false;
        }
        if (!/^[a-z0-9-]+$/.test(post.slug)) {
          problems.push('slug is not url-safe (' + post.slug + '): use lower-case letters, digits and hyphens');
        }
        /*
         * A date is required, and it was not checked before.
         *
         * The feed format in news.md calls date required, and the application refuses an entry
         * without a readable date (NewsPost.renderable). The static build did not, so the two
         * copies of the same post could disagree about whether it exists: the site would publish
         * a page the application dropped. Sorting by an absent date also put it last rather than
         * failing, so the fault was silent.
         */
        if (!post.date || !/^\d{4}-\d{2}-\d{2}$/.test(post.date)) {
          problems.push('date is missing or not ISO-8601 (YYYY-MM-DD): ' + post.slug);
        }
        return true;
      })
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const seen = new Set();
  for (const post of posts) {
    if (seen.has(post.slug)) problems.push('duplicate slug: ' + post.slug);
    seen.add(post.slug);
    if (!post.summary) problems.push('no summary, so the card will be a bare title: ' + post.slug);
  }

  if (problems.length && strict) {
    console.error('build-site: ' + problems.length + ' problem(s)');
    for (const problem of problems) console.error('  - ' + problem);
    process.exit(1);
  }
  for (const problem of problems) console.warn('build-site: warning: ' + problem);

  const out = args.out;
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(out, 'og'), { recursive: true });
  fs.writeFileSync(path.join(out, 'assets/news.css'), CSS);
  // GitHub Pages runs Jekyll, which drops files and directories beginning with an
  // underscore. An empty .nojekyll turns that off.
  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  const renderPng = whichRenderer();
  posts.forEach((post, index) => {
    fs.mkdirSync(path.join(out, post.slug), { recursive: true });
    fs.writeFileSync(path.join(out, post.slug, 'index.html'), postPage(post, site, {
      newer: posts[index - 1],
      older: posts[index + 1],
    }));
    const svgPath = path.join(out, 'og', post.slug + '.svg');
    fs.writeFileSync(svgPath, ogSvg(post));
    if (renderPng) {
      const result = spawnSync(renderPng, ['-w', String(CARD.width), '-h', String(CARD.height),
        svgPath, '-o', path.join(out, 'og', post.slug + '.png')], { encoding: 'utf8' });
      if (result.status !== 0) {
        problems.push('could not render og/' + post.slug + '.png: ' + (result.stderr || '').trim());
      }
    }
  });

  if (!renderPng) {
    problems.push('no SVG renderer found, so og:image points at a .png that was never made.',
        'Install librsvg (rsvg-convert) or ImageMagick (magick). Every card will unfurl as a',
        'bare line of text until this is fixed.');
    for (const problem of problems.slice(-3)) console.warn('build-site: warning: ' + problem);
  }

  fs.writeFileSync(path.join(out, 'index.html'), listPage(posts, site));
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap(posts, site));
  fs.writeFileSync(path.join(out, 'robots.txt'),
      'User-agent: *\nAllow: /\nSitemap: ' + site + '/sitemap.xml\n');

  // The feed the application fetches. The url field is rewritten to this site, so
  // the 'Published at' line on an entry points at an address a crawler can read --
  // which is the entire reason for publishing here.
  const feed = {
    posts: posts.map(post => ({
      slug: post.slug,
      date: post.date,
      release: post.release || '',
      category: post.category || '',
      title: post.title,
      summary: post.summary || '',
      url: site + '/' + post.slug + '/',
      html: post.html,
    })),
  };
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(feed, null, 2) + '\n');

  console.log('build-site: ' + posts.length + ' entries -> ' + out + '  (base ' + site + ')');
  for (const post of posts) console.log('  ' + post.slug + '/  + og/' + post.slug + '.svg');
}

main();
