#!/usr/bin/env node
/**
 * Checks that the feed files agree with each other.
 *
 * WHY THIS EXISTS
 *   There are two feeds for the same content. The mock-up serves one from disk so a
 *   change can be watched live; the application bundles the other so a cold start with
 *   no network still renders something. Nothing forces them to agree, and they had
 *   already drifted: the mock-up carried an extra entry that the jar did not.
 *
 *   The failure is silent by construction. The bundled snapshot is visible only for the
 *   first refresh interval, or when the feed is unreachable -- exactly when nobody is
 *   looking. A wrong fallback is not a crash, it is a person seeing yesterday's news.
 *
 * WHAT IT CHECKS
 *   1. Both files parse and have a "posts" array.
 *   2. Slugs are unique and URL-safe in each.
 *   3. Every entry that is meant to be public is renderable by the application's own
 *      rules: a readable date, a title and a body. A draft is legal in the mock-up,
 *      where entries are authored, but not in the bundled snapshot, which ships.
 *   4. The two files carry the same published entries, so the fallback cannot silently
 *      lose or invent an announcement.
 *   5. No entry's url is a placeholder (example.invalid), because that url is what a
 *      reader clicks.
 *
 * USAGE
 *   node scripts/news/check-feeds.js [--fallback <path>] [--mockup <path>]
 *
 * Exits non-zero on a problem, so it can be a step in CI.
 */
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  fallback: 'datamanager-app/src/main/resources/news/news-fallback.json',
  mockup: 'scripts/mockup/news-feed.json',
};

function parseArgs(argv) {
  const out = { ...DEFAULTS };
  for (let i = 2; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in DEFAULTS)) throw new Error('unknown argument: ' + argv[i]);
    out[key] = argv[i + 1];
  }
  return out;
}

/** The application's own rule, restated: no draft, a readable date, a title, a body. */
function isRenderable(post) {
  if (post.draft === true) return false;
  if (!post.date || !/^\d{4}-\d{2}-\d{2}$/.test(post.date)) return false;
  if (!post.title || !post.title.trim()) return false;
  if (!post.html || !post.html.trim()) return false;
  return true;
}

function read(file, problems, { allowDrafts }) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    problems.push(file + ': cannot be read as JSON (' + error.message + ')');
    return [];
  }
  const posts = Array.isArray(parsed) ? parsed : parsed.posts;
  if (!Array.isArray(posts)) {
    problems.push(file + ': has no "posts" array');
    return [];
  }
  for (const post of posts) {
    if (!post.slug || !/^[a-z0-9-]+$/.test(post.slug)) {
      problems.push(file + ': slug is missing or not url-safe: ' + JSON.stringify(post.slug));
    }
    if (post.draft === true) {
      // Legal only where entries are written. Shipping a draft means the jar carries an
      // announcement that every other surface hides -- invisible until the feed is down.
      if (!allowDrafts) {
        problems.push(file + ': the bundled snapshot ships a draft, which nothing renders: '
            + (post.slug || '(unnamed)'));
      }
    } else if (!isRenderable(post)) {
      problems.push(file + ': entry is not renderable (missing date, title or body): '
          + (post.slug || post.title || '(unnamed)'));
    }
    if (post.url && /example\.invalid|localhost|127\.0\.0\.1/.test(post.url)) {
      problems.push(file + ': url points nowhere a reader can go: ' + post.slug + ' -> ' + post.url);
    }
  }
  const seen = new Set();
  for (const post of posts) {
    if (!post.slug) continue;
    if (seen.has(post.slug)) problems.push(file + ': duplicate slug: ' + post.slug);
    seen.add(post.slug);
  }
  return posts;
}

function main() {
  const args = parseArgs(process.argv);
  const problems = [];
  const fallback = read(args.fallback, problems, { allowDrafts: false });
  // Drafts are how an entry is written ahead of its release, so this file may hold them.
  const mockup = read(args.mockup, problems, { allowDrafts: true });

  const published = posts => new Set(posts.filter(isRenderable).map(post => post.slug));
  const inFallback = published(fallback);
  const inMockup = published(mockup);

  for (const slug of inMockup) {
    if (!inFallback.has(slug)) {
      problems.push('the mock-up publishes an entry the bundled snapshot does not: ' + slug
          + ' -- a cold start would show fewer announcements than a warm one');
    }
  }
  for (const slug of inFallback) {
    if (!inMockup.has(slug)) {
      problems.push('the bundled snapshot carries an entry the mock-up does not: ' + slug
          + ' -- either add it to scripts/mockup/news-feed.json or mark it draft');
    }
  }

  if (problems.length) {
    console.error('check-feeds: ' + problems.length + ' problem(s)');
    for (const problem of problems) console.error('  - ' + problem);
    process.exit(1);
  }
  console.log('check-feeds: ok -- ' + inFallback.size + ' published entries, both files agree');
}

main();
