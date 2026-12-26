# Populr SEO: find and fix your site's SEO in the editor

See your site the way Google and AI assistants see it, and fix what's wrong without leaving your code.

![The report on a sample bakery's site: how its home page looks on Google, and what to fix, each with the file and line](https://www.trypopulr.in/extension/report.png)

**Free, with no account.** The check runs on your computer and only contacts the site you're checking. None of it is sent to Populr.

## How it works

1. Open your website's project and start it as you usually do.
2. Click the Populr icon in the side bar, then **Check this site**.
3. Click **Fix with AI**. Your editor's own agent gets the exact pages, files and lines to change.

Problems clear by themselves as the files are saved.

## From fixed to merged

When something's fixed, **Open a pull request** appears at the top of the list. Pick the files, and Populr puts them on a new branch and opens the pull request, with a summary of what was fixed and each title and description before and after. Other work you haven't finished stays out of it. You can look it over in the browser before it's created.

It works with GitHub and GitLab, and uses the Git sign-in your editor already has.

**Check every pull request** adds a free check to your GitHub project. It reads each pull request's version of the site, compares it with the live one, and comments when a change would hurt your SEO, naming the file. It runs in your own GitHub Actions and needs no account or key.

## Why it's different

Most SEO linters read one source file and guess. A title built from a layout, a template or a CMS isn't in the source, so they miss real problems and flag pages that are fine.

Populr reads the pages your own server sends, across the whole site, and then works out which file each problem comes from. That's how it can find two pages with the same title, a broken link in your header, or a page that's blank until its JavaScript runs.

![A problem marked on its line, with the list of what to fix beside it](https://www.trypopulr.in/extension/problems.png)

## What it checks

- **On Google:** missing, cut-off and repeated titles and descriptions, main headings, canonical addresses, pages hidden by mistake
- **For AI assistants:** pages that are empty without JavaScript, structured data that's missing or broken, AI search crawlers blocked in robots.txt, llms.txt
- **When it's shared:** the picture, title and text WhatsApp, LinkedIn and X show
- **Across the site:** broken links and pages, the sitemap, robots.txt
- **For people:** images with no description, language, phone layout

Every result is something read off your pages, with what was found, why it matters and what to do. The number at the top is a count of checks that pass, not a made-up score.

## Works with

Next.js, Astro, Nuxt, SvelteKit, Remix, React Router, Gatsby, Vite, and plain HTML, which doesn't even need a server. It can check any live website too, in any framework.

It runs in VS Code, Cursor and other editors based on VS Code. **Fix with AI** uses the agent you already have. For Claude Code, Codex and others, use **Copy fix instructions**.

## Commands

| Command | What it does |
| --- | --- |
| **Populr: Check this site** | Reads the open project's site and lists what to fix |
| **Populr: Check a live website** | The same for any public address |
| **Populr: Check one page** | One page, with how it looks on Google and when it's shared |
| **Populr: Open the report** | The last check, page by page |
| **Populr: Fix with AI** | Hands the problems to your editor's agent |
| **Populr: Copy fix instructions** | The same instructions, for any other agent |
| **Populr: Open a pull request** | The fixes on a branch, with a summary of what changed |
| **Populr: Check every pull request** | Adds the check to your GitHub project |
| **Populr: Create llms.txt** | A map of your site for AI assistants, in your pages' own words |

Settings: `populr.maxPages` (40), `populr.recheckOnSave` (on), and `populr.ignore` for checks you don't want.

## Keep it fixed after you deploy (optional)

New pages bring new problems. With a [Populr](https://www.trypopulr.in) account, **Populr: Turn on** sets your site up so Populr fixes weak titles and descriptions on the live site too, new pages included. Every automatic fix is listed with an undo. The first 14 days are free.

It also connects Populr's tools to your agent. There's no key to copy and no `mcp.json` to write:

- **VS Code** asks you to sign in the first time the agent uses Populr. It needs version 1.101 or later. On 1.100, connect with a key.
- **Cursor** lists Populr under **Cursor Settings → MCP**. Click **Login** next to it.

**Populr: Connect** takes you to the sign-in, or lets you paste an [access key](https://www.trypopulr.in/app/keys). **Populr: Show SEO status** shows what's approved, **Populr: Insert structured data** adds your business details at the cursor, and **Populr: Disconnect** forgets the key.

## Privacy and security

- The check makes no requests to Populr and sends no usage data.
- Nothing is committed or pushed until you've picked the files and chosen how to open the pull request. Files that usually hold secrets, like `.env`, are never offered.
- If you choose **Create it now**, your editor asks you to sign in to GitHub. That sign-in is only ever sent to GitHub.
- A terminal command runs only if you choose **Start it**, and never in a folder you haven't trusted.
- A key is kept in the editor's secret storage and sent only to Populr, over HTTPS. A project's settings can't change where it goes.
- Signing in uses standard MCP authorization (OAuth 2.1 with PKCE). End it any time on [the keys page](https://www.trypopulr.in/app/keys).

Needs VS Code 1.82 or later. [Full guide](https://www.trypopulr.in/developers/docs#vscode) · [Report a problem](mailto:team@trypopulr.in)

MIT license. This covers the extension. Populr itself is a hosted service with its own terms.
