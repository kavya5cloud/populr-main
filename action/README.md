# Populr SEO check

Reads each pull request's version of your site the way Google and AI assistants do, compares it with the live one, and comments when a change would hurt its SEO.

**Free, with no account or key.** It runs in your own GitHub Actions and sends nothing to Populr.

A comment looks like this:

> ### SEO check: this change adds 1 problem and fixes 1
>
> - **No title**: `/`. The title is the blue line people click in Google, and the strongest hint about what the page is.
>   - `/`: `The page has no title` in `app/page.tsx`
>
> **Fixed**
> - **No description**: `/cakes`

There's one comment for each pull request, kept up to date as it changes. [See one on a sample pull request](https://github.com/kavya5cloud/populr-seo/pull/1).

## Set it up

The quickest way is the [Populr SEO extension](https://www.trypopulr.in/developers) for VS Code and Cursor: run **Populr: Check every pull request** and it writes the file for you.

By hand, add `.github/workflows/populr-seo.yml`.

**On Vercel**, it reads the preview:

```yaml
name: SEO check
on: deployment_status
permissions:
  contents: read
  pull-requests: write
  deployments: read
jobs:
  seo:
    if: github.event.deployment_status.state == 'success' && !startsWith(github.event.deployment.environment, 'Production')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          ref: ${{ github.event.deployment.sha }}
          persist-credentials: false
      - uses: kavya5cloud/populr-seo@v1
```

**On Netlify**, the same, with these three lines changed:

```yaml
on: status
    if: github.event.state == 'success' && contains(github.event.context, 'netlify') && contains(github.event.target_url, 'deploy-preview-')
          ref: ${{ github.event.sha }}
```

GitHub only runs these two once the file is on your main branch.

**Anywhere else**, build and start the site:

```yaml
name: SEO check
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  seo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run build
      - uses: kavya5cloud/populr-seo@v1
        with:
          start: npm run start
          url: http://localhost:3000
```

**For plain HTML files**, use `folder: .` in place of `start` and `url`, and leave out the Node steps.

## Options

| Name | What it does | Unless you set it |
| --- | --- | --- |
| `url` | The address to read | The preview's, on Vercel and Netlify |
| `live` | The live site to compare with, or `none` | Found from your pages' canonical addresses |
| `start` | A command that starts the built site | |
| `folder` | The folder your HTML files are in | |
| `max-pages` | The most pages to read | `30` |
| `ignore` | Checks to leave out, like `llms-missing, h1-many` | |
| `fail-on` | `error`, `warning` or `never`: which new problems fail the check | `never` |
| `comment` | `false` for no comment. The result is still in the run's summary | `true` |
| `vercel-bypass` | Vercel's Protection Bypass for Automation secret, if previews ask for a password | |

It also sets `added`, `fixed`, `passed` and `run` as outputs.

## What it checks

Titles and descriptions, main headings, canonical addresses, broken links and pages, the sitemap and robots.txt, structured data, share pictures, image descriptions, and pages that are empty without JavaScript. The full list is in the [guide](https://www.trypopulr.in/developers/docs#pull-requests).

## Good to know

- A pull request from a fork can't be given permission to comment. The result is in that run's summary instead.
- It only reads the files that were checked out. It runs nothing from them unless you set `start`.

[Report a problem](mailto:team@trypopulr.in) · MIT license
