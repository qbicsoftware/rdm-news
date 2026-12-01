/**
 * Validates news-feed.json against the rules published in README.md.
 *
 * Every rule in that README is a check here, so "the requirements" are enforced
 * rather than aspirational. Run by CI on a pull request, and by `npm run check`
 * locally. Exits non-zero on any error; warnings do not fail.
 *
 *   node tools/check-feed.js [--feed news-feed.json]
 */
const fs = require('fs');
const path = require('path');

/*
 * The same allow-list the application applies when it ingests the feed
 * (NewsHtmlSanitizer in the app repository). Kept as a literal copy on purpose:
 * this repository must be able to reject a body on its own, without the
 * application's build. The two are compared by `npm run check:allowlist` in the
 * app repository, so a change on either side is noticed.
 */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'hr', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
  'a', 'em', 'strong', 'b', 'i', 'u', 's', 'sub', 'sup',
  'figure', 'figcaption', 'img',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
]);

/* h1 is deliberately absent above: the entry title is the page's only h1. */
const ALLOWED_ATTRS = {
  a: new Set(['href', 'title']),
  img: new Set(['src', 'alt', 'title', 'width', 'height']),
  th: new Set(['colspan', 'rowspan']),
  td: new Set(['colspan', 'rowspan']),
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9-]+$/;

/* Card artwork is 1200x630 and the app clamps to these; past them a card is a
 * wall of text. A warning, not an error -- a deliberate long title is allowed. */
const TITLE_SOFT_MAX = 60;
const SUMMARY_SOFT_MAX = 200;

function parseArgs(argv) {
  const out = { feed: 'news-feed.json' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--feed') out.feed = argv[++i];
  }
  return out;
}

function checkBody(post, errors, warnings) {
  const html = String(post.html || '');
  const where = post.slug || '(no slug)';

  // Tags present in the body.
  for (const m of html.matchAll(/<\s*\/?\s*([a-zA-Z][a-zA-Z0-9-]*)/g)) {
    const tag = m[1].toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      errors.push(where + ': <' + tag + '> is not in the allow-list'
          + (tag === 'h1' ? ' (the entry title is the page h1; start sections at h2)' : ''));
    }
  }

  // Attributes present in the body.
  for (const m of html.matchAll(/<\s*([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g)) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    for (const a of attrs.matchAll(/\s([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=/g)) {
      const name = a[1].toLowerCase();
      if (/^on/.test(name)) {
        errors.push(where + ': <' + tag + ' ' + name +
            '> is an event handler and is stripped before publishing');
        continue;
      }
      if (name === 'style') {
        errors.push(where + ': inline style on <' + tag +
            '> is stripped; colour, spacing and type are fixed by the build');
        continue;
      }
      if (name === 'class') {
        errors.push(where + ': class on <' + tag +
            '> is stripped; a body cannot depend on a stylesheet this repository does not own');
        continue;
      }
      const allowed = ALLOWED_ATTRS[tag];
      if (allowed && !allowed.has(name)) {
        errors.push(where + ': ' + name + ' is not allowed on <' + tag + '>');
      }
      if (!allowed && (name === 'href' || name === 'src')) {
        errors.push(where + ': ' + name + ' is not allowed on <' + tag + '>');
      }
    }
  }

  // Link and image protocols.
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const href = (m[2] !== undefined ? m[2] : m[3]) || '';
    if (/^\s*(javascript|data|vbscript):/i.test(href)) {
      errors.push(where + ': link "' + href + '" uses a refused protocol');
    }
  }
  for (const m of html.matchAll(/<img\b[^>]*src\s*=\s*("([^"]*)"|'([^']*)')/gi)) {
    const src = (m[2] !== undefined ? m[2] : m[3]) || '';
    if (!/^https:\/\//i.test(src)) {
      // A reader and a crawler are not logged in, so a non-https image is either
      // mixed-content-blocked or unreachable exactly when a card is built.
      errors.push(where + ': image "' + src + '" must be an absolute https URL');
    }
    if (!/<img\b[^>]*\balt\s*=/i.test(m[0])) {
      errors.push(where + ': <img> without alt text');
    }
  }
}

function main() {
  const args = parseArgs(process.argv);
  const file = path.resolve(args.feed);
  const errors = [];
  const warnings = [];

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error('check-feed: cannot read ' + file + ': ' + e.message);
    process.exit(1);
  }

  const posts = Array.isArray(parsed) ? parsed : parsed.posts;
  if (!Array.isArray(posts)) {
    console.error('check-feed: feed has no "posts" array: ' + file);
    process.exit(1);
  }

  const seen = new Set();
  for (const post of posts) {
    const where = post.slug || '(no slug)';

    if (!post.slug || !SLUG.test(post.slug)) {
      errors.push(where + ': slug must be lower-case letters, digits and hyphens only -- '
          + 'it is the URL and is permanent once published');
    } else if (seen.has(post.slug)) {
      errors.push(where + ': duplicate slug');
    } else {
      seen.add(post.slug);
    }

    if (!post.date || !DATE.test(post.date)) {
      errors.push(where + ': date must be an ISO-8601 date, YYYY-MM-DD');
    }

    if (!post.title || !String(post.title).trim()) {
      errors.push(where + ': title is required (it is the page title and the card title)');
    } else if (String(post.title).length > TITLE_SOFT_MAX) {
      warnings.push(where + ': title is ' + String(post.title).length + ' characters; '
          + 'the card truncates past about ' + TITLE_SOFT_MAX);
    }

    if (!post.summary || !String(post.summary).trim()) {
      errors.push(where + ': summary is required -- without it a card unfurls as a bare title');
    } else if (String(post.summary).length > SUMMARY_SOFT_MAX) {
      warnings.push(where + ': summary is ' + String(post.summary).length + ' characters; '
          + 'the card truncates past about ' + SUMMARY_SOFT_MAX);
    }

    if (!post.html || !String(post.html).trim()) {
      errors.push(where + ': html body is required');
    } else {
      checkBody(post, errors, warnings);
    }

    if (post.draft !== undefined && typeof post.draft !== 'boolean') {
      errors.push(where + ': draft must be true or false, not "' + post.draft + '"');
    }

    // A draft is invisible everywhere, so it need not satisfy the publish rules
    // above -- but a typo in slug or date would then surface only on the day it
    // is published. Checks still run; only "no summary" is downgraded.
    if (post.draft === true && !post.summary) {
      const i = errors.findIndex(e => e.startsWith(where + ': summary is required'));
      if (i >= 0) {
        errors.splice(i, 1);
        warnings.push(where + ': draft has no summary yet; a card would be a bare title');
      }
    }
  }

  for (const w of warnings) console.warn('check-feed: warning: ' + w);
  if (errors.length) {
    // Opening and closing tags are scanned separately, so the same complaint
    // arrives twice ("<script>" from <script> and from </script>). One line per
    // distinct problem: a duplicated message reads like two separate faults.
    const unique = [...new Set(errors)];
    console.error('check-feed: ' + unique.length + ' problem(s)');
    for (const e of unique) console.error('  - ' + e);
    process.exit(1);
  }

  const live = posts.filter(p => p.draft !== true).length;
  console.log('check-feed: ' + posts.length + ' entries (' + live + ' published, '
      + (posts.length - live) + ' draft) -- ok');
}

main();
