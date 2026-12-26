# Changelog

## 1.3.0

- **Open a pull request** with your fixes. Pick the files, and Populr makes the branch and writes the summary: what was fixed, what's new, and every title and description before and after. Works with GitHub and GitLab. Unfinished work and files with secrets stay out of it.
- **Check every pull request** adds a free check to your GitHub project. It compares each pull request with the live site and comments when a change would hurt your SEO.
- The side bar and the report show how much has been fixed since the first check.

## 1.2.0

- **Check your whole site from the side bar, with no account.** Populr reads the pages your own server sends, the way Google and AI assistants do, and shows what to fix, most serious first. It checks any live website too, and plain HTML sites without a server.
- **Fix with AI** hands the problems to your editor's own agent, with the exact pages, files and lines. **Copy fix instructions** does the same for Claude Code, Codex and others.
- A report for each page: how it looks on Google, how it looks when it's shared, and what an AI assistant reads.
- Problems are marked on their line, and clear by themselves when the file is saved, whoever saved it.
- **Create llms.txt** and **Check one page** (was “Audit a page”) no longer need an account.
- “Stop checking this” for anything you don't mind, kept in the project's settings.

## 1.1.0

- **Populr: Turn on** — one step to fix a site's SEO and keep it fixed. Your editor's agent writes today's fixes into the code once and adds Populr's snippet; Populr then fixes broken titles and descriptions itself, new pages too. Offered once when you open a website project. In VS Code agent chat starts by itself; in Cursor the prompt opens in chat (Cursor's documented prompt link) for you to send.
- No key needed: sign in with Populr instead. In VS Code 1.101+, the agent asks you to sign in the first time it uses Populr; in Cursor, Populr is listed under Cursor Settings → MCP with a Login button. Access keys keep working everywhere.
- **Populr: Connect** offers "Sign in with Populr" or "Use an access key". In VS Code, the commands work through the sign-in too.
- The extension starts with the editor, so Populr is in Cursor's MCP servers in every window, not just after you run a command.
- A Cursor sign-in survives restarts: the extension no longer unregisters Populr when it shuts down.
- Fixed: a waiting Cursor sign-in could hold up connecting with a key.

## 1.0.2

- Installs on VS Code 1.82 and later (was 1.101). The commands work everywhere.
- VS Code 1.100: Populr is added to VS Code's MCP settings, with the key as a VS Code input — VS Code asks for it once and keeps it in its secret storage, never in settings.json.
- Fixed: on VS Code 1.100 the extension failed to activate, because the MCP provider API is only a proposal there.

## 1.0.1

- Works with Cursor's agent: Populr is registered as an MCP server in Cursor through a local relay that adds your key, and stops when you disconnect.
- Messages name the editor you're using.

## 1.0.0

- Populr's MCP server registered with VS Code's agent mode.
- Commands: Connect, Show SEO status, Audit a page, Insert structured data, Create llms.txt, Disconnect.
