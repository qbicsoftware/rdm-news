/**
 * Builds the site using the address recorded in site.json.
 *
 * A thin wrapper on purpose: build-site.js is the renderer and takes the published
 * address as an argument, so it has no opinion about where it is deployed. This
 * repository does have one, and keeps it in site.json so that the canonical tags,
 * og:url, sitemap and the feed the application fetches are all derived from a
 * single line instead of agreeing by luck.
 *
 *   node tools/build.js [--out dist]
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const siteFile = path.join(root, 'site.json');

let site;
try {
  site = JSON.parse(fs.readFileSync(siteFile, 'utf8'));
} catch (e) {
  console.error('build: cannot read site.json: ' + e.message);
  process.exit(1);
}

if (!site.baseUrl || !/^https:\/\//.test(site.baseUrl)) {
  console.error('build: site.json needs an absolute https "baseUrl" -- it becomes every');
  console.error('       canonical, og:url and sitemap entry, and is not recoverable once a');
  console.error('       crawler has cached a card pointing at the wrong one.');
  process.exit(1);
}

let out = 'dist';
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--out') out = process.argv[++i];
}

const args = [
  path.join(__dirname, 'build-site.js'),
  '--feed', path.join(root, site.feed || 'news-feed.json'),
  '--out', path.resolve(root, out),
  '--base-url', site.baseUrl.replace(/\/+$/, ''),
  '--strict',
];

// APP_URL is how the static header offers "Open the app". Read from the same file
// so the pair cannot drift.
const result = spawnSync(process.execPath, args, {
  stdio: 'inherit',
  env: Object.assign({}, process.env, site.appUrl ? { APP_URL: site.appUrl } : {}),
});

process.exit(result.status === null ? 1 : result.status);
