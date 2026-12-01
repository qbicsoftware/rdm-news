# The feed format

`news-feed.json` is both the input to this repository's build and — once built —
the shape the Data Manager application parses. The two must not drift, so this
page describes the contract rather than one side of it.

## Shape

```json
{
  "posts": [
    {
      "slug": "pinned-projects",
      "date": "2026-02-14",
      "release": "1.20",
      "category": "Projects",
      "title": "Pin the projects you work on every day",
      "summary": "Six projects, one row, no search.",
      "html": "<p>The project list has grown long enough…</p>",
      "draft": false
    }
  ]
}
```

## Fields

| Field | Type | Required | Meaning |
|---|---|---|---|
| `slug` | string | yes | The URL segment. Lower-case letters, digits, hyphens. **Permanent.** |
| `date` | string | yes | `YYYY-MM-DD`. The publication date. Entries are sorted by it, newest first |
| `title` | string | yes | Page title, card title, feed title |
| `summary` | string | yes | One sentence of plain text, used by cards and lists |
| `html` | string | yes | The body. Sanitised against the allow-list on both sides |
| `release` | string | no | The application version it first shipped in. Provenance only |
| `category` | string | no | Reader-facing subject. Not a version |
| `draft` | boolean | no | `true` excludes the entry from every output |

`url` is **not** an input field here. The build writes it: it is the entry's
canonical address on the published site, derived from `site.json`'s `baseUrl`.
That is deliberate — one place to change when the site moves, and no way for an
entry to claim an address that does not serve it.

## How the application reads it

The application fetches the built `index.json` at start-up and then on
`news.refresh-interval`, falling back in this order:

1. the bundled snapshot in the jar, so a cold start without network still renders;
2. the remote feed;
3. whatever was fetched last, kept in memory, when a refresh fails.

A visitor never learns which of the three they are looking at: a feed outage is a
log line, not a banner and not an empty page. The consequence for this repository
is that a mistake here is visible only after the application's next refresh — which
is why the checks run before publishing rather than after.

## Rules both sides apply

- An entry missing `slug`, `date`, `title` or `html` is dropped, not shown
  half-empty.
- `draft: true` is invisible to every render path, including the static site.
- `date` must be readable. A date that does not parse is a dropped entry.
- The body is cleaned against the allow-list in
  [`README.md`](README.md#what-a-body-may-contain), and external links are forced
  to `rel="noopener noreferrer"`.

## Changing this format

Both sides change together, in this order:

1. add the field here, as optional, and let the build write it;
2. teach the application to read it, tolerating its absence;
3. only then make it required.

Making a field required first would drop entries from a feed that has not been
rebuilt yet — the application and the published feed are separate deployments and
will disagree for a while after any change to this contract.
