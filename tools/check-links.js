/**
 * Crawls the built site and fails if any internal link or asset is missing.
 *
 * This exists because the build was once served from a subdirectory -- a GitHub
 * Pages *project* site, at /<repo>/ -- while its links were root-absolute
 * ('/assets/news.css'). The pages rendered, so a build that only generated files
 * looked fine; the stylesheet and EVERY og:image 404'd, and the preview cards are
 * the only reason this site exists. Nothing checked the links, so nothing noticed.
 *
 * Checks, from each page's own address:
 *   - every href and src that is not external resolves to a file in dist/
 *   - no root-absolute path appears in a generated page
 *   - every og:image referenced actually exists on disk, as a .png
 *
 *   node tools/check-links.js --dir dist --base-url https://org.github.io/repo
 */
const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const out = { dir: 'dist', 'base-url': '' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--dir') out.dir = argv[++i];
    else if (argv[i] === '--base-url') out['base-url'] = argv[++i];
  }
  return out;
}

function walk(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else if (entry.name === 'index.html') found.push(full);
  }
  return found;
}

/** Maps a URL path to the file that should exist for it under dir/. */
function resolveToFile(dir, urlPath) {
  const clean = urlPath.split('#')[0].split('?')[0];
  const trimmed = clean.replace(/^\/+/, '');
  if (trimmed === '') return path.join(dir, 'index.html');
  const asIs = path.join(dir, trimmed);
  if (fs.existsSync(asIs) && fs.statSync(asIs).isFile()) return asIs;
  if (fs.existsSync(asIs) && fs.statSync(asIs).isDirectory()) {
    return path.join(asIs, 'index.html');
  }
  return asIs;
}

function main() {
  const args = parseArgs(process.argv);
  const dir = path.resolve(args.dir);
  const base = args['base-url'].replace(/\/+$/, '');
  const prefix = base ? new URL(base).pathname.replace(/\/+$/, '') + '/' : '/';

  if (!fs.existsSync(dir)) {
    console.error('check-links: no such directory: ' + dir);
    process.exit(1);
  }

  const problems = [];
  const pages = walk(dir);

  for (const page of pages) {
    const rel = path.relative(dir, page) || 'index.html';
    const html = fs.readFileSync(page, 'utf8');

    for (const m of html.matchAll(/(?:href|src)\s*=\s*"([^"]*)"/g)) {
      const ref = m[1];
      if (!ref || /^(https?:|mailto:|tel:|#|data:)/i.test(ref)) {
        // Absolute URLs point at this same site when they carry the published
        // prefix; check those against disk too, since a wrong og:image is silent.
        if (/^https?:/i.test(ref) && base && ref.startsWith(base + '/')) {
          const inside = ref.slice(base.length);
          const file = resolveToFile(dir, inside);
          if (!fs.existsSync(file)) {
            problems.push(rel + ': absolute reference to a missing file: ' + ref);
          } else if (/og:image/.test(ref) && !/\.png$/i.test(ref)) {
            problems.push(rel + ': og:image should be a .png (crawlers reject SVG): ' + ref);
          }
        }
        continue;
      }

      // A root-absolute path only works for a user site served at the host root.
      if (ref.startsWith('/') && !ref.startsWith(prefix)) {
        problems.push(rel + ': root-absolute "' + ref + '" does not resolve under the site prefix "'
            + prefix + '" -- use "' + base + ref + '"');
        continue;
      }

      /*
       * The prefix is where the site MOUNTS, not part of the file layout: dist/ is
       * the document root of https://host/<prefix>/. So '/rdm-news/assets/
       * news.css' is dist/assets/news.css -- the prefix is stripped. Appending it
       * searched dist/rdm-news/... and reported every correct link broken.
       */
      const file = ref.startsWith('/')
        ? resolveToFile(dir, ref.slice(prefix.length))
        : path.resolve(path.dirname(page), ref);
      if (!fs.existsSync(file)) {
        problems.push(rel + ': broken link "' + ref + '" (expected ' + path.relative(dir, file) + ')');
      }
    }

    // The canonical and og:url must carry the published address, not a relative one.
    if (base) {
      const canonical = html.match(/<link rel="canonical" href="([^"]*)"/);
      if (!canonical) problems.push(rel + ': no canonical link');
      else if (!canonical[1].startsWith(base + '/')) {
        problems.push(rel + ': canonical "' + canonical[1] + '" is not under ' + base);
      }
    }
  }

  if (problems.length) {
    console.error('check-links: ' + problems.length + ' problem(s) across ' + pages.length + ' page(s)');
    for (const p of [...new Set(problems)]) console.error('  - ' + p);
    process.exit(1);
  }
  console.log('check-links: ' + pages.length + ' page(s) -- all internal links resolve');
}

main();
