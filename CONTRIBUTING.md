# Publishing an announcement

The rules live in [`README.md`](README.md#requirements-this-repository-enforces).
This page is the checklist a reviewer works through, and the short version for
whoever is writing the entry.

## Writing one

1. Add the entry at the top of `news-feed.json`, newest first.
2. Give it a `slug` you are willing to keep forever — it is the URL.
3. Write the `title` as the thing that changed, not the release that carried it.
   *"Pin the projects you work on every day"*, not *"Projects update in 1.20"*.
4. Write `summary` for someone deciding whether to read on. One sentence, plain
   text. It is what a chat client shows.
5. Write `html` with `h2` and below. No `h1`, no classes, no inline styles.
6. Run `npm run check`.

If the entry is not ready to be public, set `"draft": true` and merge it anyway.
Nothing will publish it.

## Reviewing one

Read the entry, not the diff. The diff of a JSON file tells you what the
characters say; a reviewer's job is what a reader will see.

- [ ] **Title** works out of context. It appears in a browser tab, in a card and
      in the feed — never with a heading above it to explain it.
- [ ] **Summary** is a sentence a person wrote, not a truncated first paragraph
      and not a restatement of the title.
- [ ] **Slug** will still make sense after the next release. Avoid a version
      number in it.
- [ ] **Date** is the publication date, `YYYY-MM-DD`.
- [ ] **`release`** is the version it first shipped in. Blank is legal — an
      announcement is not always tied to a release.
- [ ] **Body** reads as written for a reader, in `h2`/`p`/`ul`. If it is a bare
      list of ticket titles, send it back.
- [ ] **No user is identified** by name, e-mail or account. This page is public.
- [ ] **No screenshot contains personal data.** Project names, sample names and
      user names are all real data in a real screenshot.
- [ ] **Every image** loads without the application's login.
- [ ] **Links** point where they claim. A link to the app is fine; a link into a
      project is not, because a public reader cannot follow it.

Then let CI answer the mechanical questions.

## What CI will refuse

- a missing, non-ISO or ambiguous `date`
- a blank `title`, `summary` or `html`
- a slug that is not lower-case letters, digits and hyphens, or that repeats
- an `h1`, a `class`, an inline `style`, an `on…` handler, `script`/`iframe`
- a `javascript:` link
- an image that is not absolute `https`, or that has no `alt`
- any internal link that does not resolve once published
- a page whose canonical address is not under `site.json`'s `baseUrl`

## Retracting one

Set `"draft": true` and merge. The page, its card, its sitemap entry and its row
in the application's feed all disappear on the next build.

**Do not delete the entry and do not rename its slug.** A deleted entry leaves
whatever has cached the card — a chat client, a search result — pointing at a
page that now 404s, and a renamed slug breaks the one address that was shared.
Drafting keeps the text in the repository so the correction can refer to it.

If the retraction is because the entry was wrong or revealed something it should
not have, say so in the pull request. The card may already be cached somewhere,
and that is worth knowing before it is fixed.
