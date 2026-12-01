# rdm-news

The published home of the RDM Data Manager news feed: one static page per
announcement, the feed the application reads, and a link-preview card per entry.

Everything here is **generated**. Do not hand-edit the HTML: it is rebuilt from
`news-feed.json` on every push.

| | |
|---|---|
| Published address | https://qbicsoftware.github.io/rdm-news/ |
| Feed the app fetches | https://qbicsoftware.github.io/rdm-news/index.json |
| Preview cards | https://qbicsoftware.github.io/rdm-news/og/&lt;slug&gt;.png |
| Read by | the Data Manager application (`news.feed.url`) |

## The one thing to know

**Edit `news-feed.json` and open a pull request.** That is the whole workflow.
The build regenerates the pages, cards, sitemap and the app's feed from it, and
CI refuses the pull request if any rule below is broken.

A merge to `main` publishes. There is no release, no version to bump and no
deployment step to remember — deliberately, because publishing an announcement
must not wait on the application's release cycle. The application fetches
`index.json` at runtime and picks the change up on its next refresh.

## Requirements this repository enforces

Every rule below is a check in CI, not a convention. `npm run check` runs all of
them locally in about a second, without publishing.

### The entry

| Field | Required | Rule |
|---|---|---|
| `slug` | yes | lower-case letters, digits and hyphens; unique; it is the URL and is permanent once published |
| `date` | yes | `YYYY-MM-DD`, ISO-8601. Not a date-time, not `14.02.2026` |
| `title` | yes | non-blank. The page title, the card title and the browser tab |
| `summary` | yes | non-blank plain text. Without it a card unfurls as a bare title |
| `html` | yes | non-blank, and only the tags in the allow-list below |
| `release` | no | the version it first shipped in. Shown on the entry's own page only |
| `category` | no | the subject a reader cares about (`Projects`, `Collaboration`) — not a version |
| `draft` | no | `true` keeps the entry out of everything: no page, no card, no sitemap, absent from the feed |

`draft` is how a half-written entry lives in the repository. A `draft: true`
entry is invisible everywhere, so it is safe to merge one. Remove the flag — or
set it to `false` — to publish it.

The feed is sorted by `date` at build time, not by position in the file. Keep the
file newest-first anyway: a reviewer reads it that way.

### What a body may contain

The body is cleaned twice — once for these static pages, once when the
application ingests the feed — against the same allow-list:

```
p, br, div, hr, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, code,
a, em, strong, b, i, u, s, sub, sup, figure, figcaption, img,
table, thead, tbody, tr, th, td
```

Attributes: `a[href,title]`, `img[src,alt,title,width,height]`,
`th/td[colspan,rowspan]`.

- **No `h1`.** The entry's `title` is the page's only `h1`. Start sections at `h2`.
- **No inline `style`, no `class`.** Anything carrying appearance or behaviour is
  stripped, so a body cannot restyle the page or depend on a stylesheet this
  repository does not control.
- **No `script`, `iframe`, `object`, `form`**, and no `on…` attributes.
- **Links**: `https`, `http` or `mailto` only. `javascript:` is refused.
- **Images**: absolute `https` only, with `alt` text. A reader is not logged in
  and neither is a crawler building a card, so an image behind the application's
  login will be missing exactly when a card is generated.
- External links get `rel="noopener noreferrer"` automatically. Do not add it.

### The published shape

- Every entry lives at `/<slug>/` on the published address. This is a GitHub
  Pages **project** site, served from `/rdm-news/`, not from a domain root — so
  internal links carry that prefix. Never write a root-absolute `/foo` link; CI
  fails on one, because it resolves to the wrong place once published.
- Pages are plain HTML in system fonts, with **no JavaScript**. A published page
  is readable with scripting off, prints, and is read by a crawler that runs
  nothing. That is the entire reason this repository exists.
- **A published slug is permanent.** The link is in chat, in issues and in mail,
  and the preview card is cached by the crawler. To retract an entry set
  `draft: true` — the page disappears on the next build. Do not rename a slug. If
  an address must change, leave a page behind at the old one.

### Accessibility

Measured by CI, not promised. A body that fails cannot be published, and a body
cannot override the result because colour and class attributes are stripped.

- Body text and links: **4.5:1** against their background.
- Large text — 24px, or 18.66px bold — and card artwork: **3:1**.
- Nothing is conveyed by colour alone; every image needs `alt` text that means
  something. An `alt` of `image`, or the file name, fails review.

The palette is fixed by the build: `#192838` ink, `#5a6572` muted, `#0b62d6`
link on white. All three clear their threshold on white — measured 14.98:1,
5.93:1 and 5.63:1.

### Link previews

A card is 1200×630, generated from the entry's `title` and `summary`. A long
title is truncated on the artwork before it is truncated in a chat client, so
keep a title under about 60 characters and a summary under about 200. Past those
widths the build warns; it does not fail, because a long title can be deliberate.

Cards are published as `.png`. Every major crawler rejects an SVG `og:image`, so
the build needs an SVG renderer and fails without one rather than silently
publishing uncarded entries.

## What CI does

| Trigger | What happens |
|---|---|
| pull request | validate the feed, build, check every internal link. Publishes nothing |
| merge to `main` | the same, then push the built site to the `gh-pages` branch, which Pages serves |

One repository setting is needed, once: **Settings → Pages → Source = "Deploy
from a branch" → `gh-pages` → `/`**.

The `gh-pages` branch is **machine-owned and orphaned**. It shares no history with
`main`, and every publish replaces it with a single fresh commit. So:

- never edit it by hand — the next publish discards the edit;
- never merge `main` into it — the merge is discarded too;
- to change what is published, change `news-feed.json` on `main` and merge.

Rewriting the branch as one commit each time is deliberate: it keeps the
repository from growing by a whole copy of the site per announcement, and means
nothing stale can survive a publish.

The link check is not ceremony. This site was once built with root-absolute links
while served from a subdirectory: every page rendered, and the stylesheet and
every preview card 404'd. Generating the files looked like success. A build step
that only produces files cannot notice that, so the check resolves every link
from the address its page is actually served at.

## Local use

```sh
npm run check     # validate the feed, build, verify every internal link
npm run build     # generate dist/ without publishing
npm run serve     # build, then serve dist/ at http://localhost:8080/rdm-news/
```

`npm run serve` mounts the site at `/rdm-news/`, matching production, so a local
look cannot hide a prefix mistake.

The build needs an SVG renderer for the cards: `rsvg-convert` (Debian package
`librsvg2-bin`) or ImageMagick's `magick`.

There is nothing to install — the tools use only the Node standard library, so
`npm ci` has no dependencies to fetch and no lockfile to keep in step.

## Where the address is written down

`site.json`. Every canonical link, `og:url`, sitemap entry and the `url` in the
generated feed is derived from `baseUrl` there, so they cannot disagree. Moving
the site means changing that one line.

## Why this repository exists

The Data Manager is a Vaadin application: the document the server returns is a
bootstrap shell and the DOM is built in the browser. A crawler therefore sees no
title, no description and no image, so a link to an announcement inside the
application can never unfurl.

This static copy exists so the address people share is one a crawler can read.
The application keeps rendering the same feed for people already there. That is
why the canonical address of an entry is here, and why the rules above are
enforced in CI: this copy is the one anything can link to.

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the review checklist and
[`docs/feed-format.md`](docs/feed-format.md) for the format the application
reads.
