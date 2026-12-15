# Ari CLI Reference

Live sources when anything looks stale: `ari --help`, `ari <command> --help`,
https://github.com/crystalwizard/ari-agent/tree/main/website/docs/reference/cli-commands

### Global Flags

```
ari [flags] [command]        (no subcommand = interactive chat)

  --version, -V             Show version
  -z, --oneshot PROMPT      One-shot: print ONLY the final response (for scripts/pipes)
  -m MODEL  --provider P    Model/provider override for this invocation
  -t, --toolsets LIST       Comma-separated toolsets for this invocation
  --resume, -r SESSION      Resume session by ID or title
  --continue, -c [NAME]     Resume by name, or most recent session
  --worktree, -w            Isolated git worktree mode (parallel agents)
  --skills, -s SKILL        Preload skills (comma-separate or repeat)
  --profile, -p NAME        Use a named profile
  --yolo                    Skip dangerous command approval
  --tui / --cli             Force the Ink TUI / classic REPL
  --ignore-rules            Skip AGENTS.md/SOUL.md/memory/skill injection
  --safe-mode               Disable ALL customizations (troubleshooting)
  --pass-session-id         Include session ID in system prompt
```

### Chat

```
ari chat [flags]
  -q, --query TEXT          Single query, non-interactive
  --image PATH              Attach a local image to a single query
  -Q, --quiet               Suppress banner, spinner, tool previews
  --checkpoints             Enable filesystem checkpoints (/rollback)
  --max-turns N             Cap tool-calling iterations
  --source TAG              Session source tag (default: cli)
```
(plus the global flags above)

### Configuration

```
ari setup [section]      Wizard (model|tts|terminal|gateway|tools|agent)
ari model                Interactive model/provider picker
ari fallback [add|remove|list]  Fallback provider chain
ari config [show|edit|get|set|unset|path|env-path|check|migrate]
ari login / logout       OAuth sign-in / clear stored auth
ari doctor [--fix]       Check dependencies and config
ari status [--all]       Component status
```

### Tools & Skills

```
ari tools [list|enable NAME|disable NAME]   Per-platform toolsets (curses UI with no args)

ari skills list|browse|search QUERY|inspect ID
ari skills install ID    Hub identifier OR a direct https://…/SKILL.md URL
ari skills config        Enable/disable skills per platform
ari skills check|update|uninstall|publish PATH
ari skills tap add REPO  Add a GitHub repo as a skill source
ari bundles              Skill bundles (one /<name> alias loads several skills)
```

### MCP Servers

```
ari mcp add NAME (--url or --command) | remove | list | test NAME
ari mcp catalog | install NAME     Curated catalog install
ari mcp configure NAME             Toggle tool selection
ari mcp serve                      Run Ari as an MCP server
```
Details (transport, tool discovery, catalog): `references/native-mcp.md`.

### Gateway (Messaging Platforms)

```
ari gateway run|install|start|stop|restart|status|setup
```

20+ platforms: Telegram, Discord, Slack, WhatsApp (Baileys + Business Cloud API), iMessage (Photon — `ari photon setup`), Signal, Email, SMS, Matrix, Mattermost, Teams, LINE, SimpleX, ntfy, Google Chat, Home Assistant, DingTalk, Feishu, WeCom, Weixin, API Server, Webhooks. Open WebUI connects via the API Server adapter. Most adapters ship under `plugins/platforms/`.
Docs: https://github.com/crystalwizard/ari-agent/tree/main/website/docs/user-guide/messaging

### Sessions

```
ari sessions list|browse|rename ID TITLE|delete ID|export OUT|prune|stats
```

### Cron / Webhooks

```
ari cron list|create SCHED|edit ID|pause|resume|run ID|remove|status
    Schedules: '30m', 'every 2h', '0 9 * * *', ISO timestamp
ari webhook subscribe NAME|list|remove NAME|test NAME
```
Webhook payloads/routes: `references/webhooks.md`.

### Profiles

```
ari profile list|create NAME (--clone|--clone-all|--clone-from)|use|show|delete
ari profile rename A B | alias NAME | export NAME | import FILE
ari profile migrate-identity A B   Retry a completed rename's session/routing identity migration
```

### Credentials & Pools

```
ari auth                 Interactive credential manager
ari auth add [PROVIDER]  Add OAuth or API-key credential (nous, openai-codex, qwen-oauth, …)
ari auth list|remove P IDX|reset PROVIDER|status
```
Multiple credentials per provider form a pool that rotates automatically and skips exhausted keys.

### Other

```
ari desktop / gui        Native desktop app
ari dashboard            Web admin panel + embedded chat (--stop / --status)
ari proxy                OpenAI-compatible local proxy backed by an OAuth provider
ari portal               Quick setup / sign in via Nous Portal
ari kanban <verb>        Multi-agent work-queue board
ari project              Named multi-folder workspaces
ari skin list|use|set    Switch/tweak skins (see references/themes.md)
ari pets <verb>          Pet mascots (see references/petdex.md)
ari memory setup|status|off|reset   Memory provider
ari secrets bitwarden|onepassword   External secret stores
ari moa                  Mixture-of-Agents slots
ari hooks / security / backup / import / checkpoints / console
ari logs [-f] [errors]   View agent/error logs
ari send                 One-off message through a gateway platform
ari pairing / plugins / insights / journey / computer-use
ari acp                  ACP server (IDE integration)
ari completion bash|zsh|fish
ari update / uninstall / claw migrate
```

Plugin- and provider-supplied subcommands (e.g. `ari photon setup`) only appear once their plugin is installed/active.

### Where to Find Things

| Looking for... | Location |
|---|---|
| Config options | `ari config edit` · [Configuration docs](https://github.com/crystalwizard/ari-agent/tree/main/website/docs/user-guide/configuration) |
| Tools / toolsets | `ari tools list` · [Tools reference](https://github.com/crystalwizard/ari-agent/tree/main/website/docs/reference/tools-reference) |
| Skills catalog | `ari skills browse` · [Skills catalog](https://github.com/crystalwizard/ari-agent/tree/main/website/docs/reference/skills-catalog) |
| Provider setup | `ari model` · [Providers guide](https://github.com/crystalwizard/ari-agent/tree/main/website/docs/integrations/providers) |
| Env variables | `ari config env-path` · [Env vars reference](https://github.com/crystalwizard/ari-agent/tree/main/website/docs/reference/environment-variables) |
| Gateway logs | `~/.ari/logs/gateway.log` (or `ari logs`) |
| Sessions | `ari sessions browse` (reads state.db) |
