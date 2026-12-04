---
name: "hyperframes-studio"
description: "Compatibility entry for the retired hyperframes-studio skill; routes to the current official hyperframes-cli skill."
version: "0.9.77"
---

## Antigravity plugin context

Apply this Antigravity section when loaded from the installed `agy-hyperframes` plugin bundle. In Antigravity, plugin deployment owns updates: do not run standalone `skills add/update` or `hyperframes skills` to overwrite this bundle. Treat the installed plugin directory as read-only, preserve existing user projects and lockfiles, and upgrade user projects only when requested.

For workbench-managed template videos use the `agy-hyperframes` MCP tools: `hyperframes_project` (`list`/`create`/`get`/`update`/`removeAsset`/`reorderImages`/`archive`/`restore`), `hyperframes_render` (`prepare`/`preview`/`render`/`job`/`cancel`), and `hyperframes_health`. Check readiness; explicitly run `prepare` on first use and poll `job` until `done` before preview/export. Use the saved project id and current revision; query or cancel with the job id. Never fabricate `ready.json` or manually edit the managed runtime. The workbench pins `hyperframes` 0.9.77; its local templates do not implement every advanced upstream workflow.

Preparation requires Node.js 22.19+ or 24+ with npm visible to Antigravity, plus FFmpeg and FFprobe in `PATH` (or `~/.local/bin`). A terminal `PATH` can differ from an already running Antigravity desktop app: restart Antigravity after changing system `PATH` and retry. `HYPERFRAMES_BROWSER_PATH` selects an explicitly validated rendering browser.

For advanced user-owned compositions outside the template workbench, run the HyperFrames CLI inside the user project directory (not the plugin directory) using the managed runtime or project CLI; do not copy secrets or full environment dumps into diagnostics.

## Compatibility entry

The current official release merged this workflow into the `hyperframes-cli` skill. Load `hyperframes-cli` from the installed `agy-hyperframes` plugin and follow its bundled instructions. Preserve existing projects and dependencies. This entry retains the previous compatibility skill name; do not recreate the retired workflow or download a standalone skill.
