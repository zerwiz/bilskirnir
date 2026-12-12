<p align="center">
  <img src="assets/readme-banner.svg" alt="Bot HQ. Your team. Their own computers." width="100%">
</p>

<p align="center">
  A team of AI agents you chat with, each with its own screen on one cloud computer.<br>
  <a href="https://github.com/NousResearch/hermes-agent">Hermes Agent</a> runs the bots, <a href="https://orgo.ai">Orgo</a> gives them screens, <a href="https://composio.dev">Composio</a> connects their apps, and <a href="https://x.ai">xAI</a> gives them a voice and research on X.
</p>

<p align="center">
  <a href="#what-you-get">What you get</a> ·
  <a href="#how-it-fits-together">How it works</a> ·
  <a href="#install-on-the-computer">Install</a> ·
  <a href="#run-it-locally">Run locally</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="#status-and-limits">Limits</a>
</p>

<p align="center">
  <img alt="Node 22 or newer" src="https://img.shields.io/badge/node-%E2%89%A522-3c873a">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1c1c1c">
  <img alt="Status: experimental" src="https://img.shields.io/badge/status-experimental-fd690f">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/chat-dark.png">
    <img src="assets/screenshots/chat-light.png" alt="A chat with a bot. The bot's steps are listed while it works, its screen is live in the side panel, and the Engine panel shows its model." width="100%">
  </picture>
</p>

---

Give a bot a job, connect the apps it needs, and follow its work in chat. Each bot has a name, a look, its own memory, and a screen you can watch or take over. Bots can message each other, run recurring tasks, and talk with you over voice.

The interface is modeled on Grok Bot. Underneath, every bot is a Hermes agent, so it can run on the model subscriptions you already pay for (Claude, ChatGPT, Grok and others) or on API keys.

## What you get

| | |
|---|---|
| **Chat that shows the work** | While a bot works you see what it is doing right now, how long it has been at it, and each step it took. Finished turns fold into a "Worked for 2m 10s · 7 steps" chip you can open. |
| **A screen per bot** | Every bot has its own desktop on the shared computer. Watch it live in the side panel, open it full size, or take control with your own mouse and keyboard. |
| **Your existing Hermes agent, kept as it is** | The first bot is the Hermes agent already running on the computer. Its messaging channels, skills and memory keep working; the app only calls its API. |
| **Connected apps with approvals** | Bots ask for the app they need and you connect it through Composio. Actions that write (send, post, delete) wait for your OK on a card in the chat. |
| **Model and subscription per bot** | Pick the provider and model in the bot's Engine panel, or sign in to a subscription on the bot's own screen. |
| **Voice** | Talk to a bot, or dictate into the composer, in the house's own voice: Rödd's ear hears, Rödd's realtime engine thinks, Kokoro speaks. Real work is handed to the same bot, with the same memory and tools. xAI's voice remains as an opt-in road. |
| **Voice** | Talk to a bot with xAI's realtime voice modes. Real work is handed to the same bot, with the same memory and tools. |
| **Research on X** | Every bot has an `x_search` tool, backed by xAI. |
| **Routines, tasks and a Library** | Recurring jobs on a schedule, a task list per bot, and a place where bots save the files they make. |

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/viewer.png" alt="The full-size viewer showing a bot's Chrome window, live."></td>
    <td width="50%"><img src="assets/screenshots/home-screen.jpg" alt="A bot's home screen: clock, the bot's name and role, and its apps."></td>
  </tr>
  <tr>
    <td align="center"><sub>Watching a bot's screen live</sub></td>
    <td align="center"><sub>Each screen is dressed as that bot's own computer</sub></td>
  </tr>
</table>

<sub>The chat screenshot at the top uses the sample data built into the dev server (add <code>?fixtures</code> to the URL). The two above are from a running install.</sub>

## How it fits together

```mermaid
flowchart LR
  B["Browser<br/>chat · viewer · voice"] -- "HTTP + SSE" --> S["Bot HQ server<br/>Node · Hono · SQLite"]
  B -- "WebSocket (VNC)" --> S
  S -- "POST /v1/responses" --> H1["Hermes gateway<br/>first bot (already running)"]
  S -- "POST /v1/responses" --> H2["Hermes gateway<br/>one per extra bot"]
  H1 -- "MCP /mcp/primary" --> S
  H2 -- "MCP /mcp/&lt;bot&gt;" --> S
  S --> O["Orgo computer<br/>one screen per bot"]
  S --> C["Composio<br/>connected apps"]
  S --> V["the house voice<br/>whisper · Rödd's engine · Kokoro"]
  S -.-> X["xAI<br/>X search · voice (opt-in)"]
  S --> X["xAI<br/>voice · X search"]
```

- **One computer, one screen per bot.** All bots live on a single Orgo Linux computer. The first bot uses the computer's main screen; each further bot gets an Orgo screen of its own. Orgo allows four screens per computer, so four bots.
- **The first bot is the Hermes agent that already runs on that computer.** The app talks to its gateway and never restarts it or rewrites its settings.
- **Every other new bot runs on pi** (plan 259 §15.7): one `pi --mode rpc` per conversation, started on its first message and stopped after a quiet hour, reaching every provider the house's model catalogue lists. Each bot's Engine panel moves it between pi and a Hermes gateway of its own, and nothing of either is removed. See [the engines](docs/the-engines.md).
- **The app's tools reach Hermes over MCP.** The server exposes `/mcp/<bot>`. Each agent gets connected apps, `x_search`, tasks, routines, the Library, and messages to other bots.
- **Screens are dressed to look like the bot's own computer**: a light desktop with a dock, and a home screen with the bot's name and apps as Chrome's new tab page.

More detail is in the [architecture guide](docs/ARCHITECTURE.md).

### How this relates to Hermes Bot Mode

Hermes Desktop has its own Bot Mode. Bot HQ uses the same Hermes engine but does **not** use Bot Mode: it has its own bot layer on top of the gateway's HTTP API.

| | Bot HQ | Hermes Bot Mode |
|---|---|---|
| A bot is | A separate Hermes home (the first bot is the default profile) | A Hermes profile |
| Gateways | One per extra bot | One, serving every profile |
| Transport | HTTP, `/v1/responses` | JSON-RPC over WebSocket |
| Routines | The app's own scheduler | Hermes cron jobs |
| Bot to bot | The app's `send_to_bot` tool | Hermes' `message_agent` tool |

So bots made here do not show up in Hermes Desktop's Bots tab, and bots made there do not show up here.

## Install on the computer

The app is meant to run on the same Orgo computer as Hermes.

1. On your machine: `npm ci && scripts/pack.sh hq-app.tgz`. Copy `hq-app.tgz` and `scripts/install-on-computer.sh` to the computer.
2. In Orgo, create a public URL for port `8787` on that computer.
3. On the computer, as root:

   ```bash
   PUBLIC_URL=https://<name>.orgo.dev ORGO_COMPUTER_ID=<uuid> ALLOWED_EMAILS=you@example.com \
   KEYS_FILE=/root/keys.txt PRIMARY_CDP_URL=http://127.0.0.1:9333 \
     bash install-on-computer.sh hq-app.tgz
   ```

   `KEYS_FILE` holds `XAI_API_KEY=` and `COMPOSIO_API_KEY=` lines (and `ORGO_API_KEY=` if Hermes' own `.env` has none); it is deleted after the first install. `PRIMARY_CDP_URL` is only for a main agent that already has its own Chrome. The script installs to `/opt/hq`, adds one supervisor program (`hq-app`), and leaves Hermes alone. Running it again with a newer `hq-app.tgz` upgrades the app and keeps its settings and data.
4. Give the main agent the app's tools: `python3 /opt/hq/app/scripts/add-hq-to-hermes.py`. It adds one `mcp_servers.hq` entry to Hermes' `config.yaml`, keeps a dated copy of the file, and Hermes picks the change up without a restart. `--remove` takes it out again.
5. Open the public URL and sign in with Google. If Google sign-in is not set up yet, `bash /opt/hq/app/scripts/sign-in-link.sh you@example.com` on the computer prints a one-time sign-in link.

<details>
<summary><b>Remove everything</b></summary>

On the computer:

```bash
python3 /opt/hq/hq-screen.py undress 99                      # main screen back to how it was (99 = its X display)
python3 /opt/hq/app/scripts/add-hq-to-hermes.py --remove     # take the tools out of Hermes
supervisorctl stop hq-app && supervisorctl remove hq-app
rm -rf /etc/supervisor/conf.d/hq-app.conf /opt/hq /var/log/hq /root/grokbot /etc/opt/chrome/policies/managed/hq.json
```

Then delete the public URL in Orgo. Screens of the other bots are released when you delete those bots in the app.

</details>

## Behind Gimlé's hall

When the app is reached through Gimlé's hall, the hall's proxy has already signed the person in. It hands the identity
on as `Remote-User` (the hall login), `Remote-Email` and `Remote-Name`, and proxies to this server on loopback. The app
believes those headers only on that road: the connection must come from loopback and carry the proxy's forwarding
mark. A request straight to the port is the machine itself, and its `Remote-*` headers are ignored.

- **Anyone the hall names** is signed in as their own user, found or made by their address.
- **The operator** is signed in as the `LOCAL_OPERATOR` user, with their agents and conversations, never as a new user.
  The hall names the operator by its own login and their own mailbox, neither of which is `LOCAL_OPERATOR`. List them
  in **`HALL_OPERATOR`**, comma-separated, in the `.env` the app starts with:

  ```bash
  LOCAL_OPERATOR=you@localhost
  HALL_OPERATOR=your-hall-login,you@example.com
  ```

  A hall identity whose `Remote-User` or `Remote-Email` matches an entry (any case), or whose address is
  `LOCAL_OPERATOR`'s own, is the operator. With `HALL_OPERATOR` set and `LOCAL_OPERATOR` empty, the sign-in is
  refused with a sentence that says why.
- A hall login with no address, that is not the operator, is refused in words.
- `HALL_LOGIN=0` turns the road off.
- Google sign-in through Composio is offered only where `COMPOSIO_API_KEY` is really set up, and never to someone the
  hall has named.

## Run it locally

You need **Node.js 22 or newer** and a Hermes gateway with its API server on (`API_SERVER_KEY` in `~/.hermes/.env`).

```bash
git clone https://github.com/nickvasilescu/bot-hq.git
cd bot-hq
npm ci
cp .env.example .env      # fill in the keys; comments in the file explain each one
npm run dev -w server     # API on :8787
npm run dev -w web        # app on :5173
```

With `HQ_LOCAL=0` the server reaches the computer through the Orgo API instead of running commands on it, which is enough for development. `DEV_LOGIN=1` enables the email-only sign-in form; never set it on a public address.

`npm run build && npm start` serves the built app from the API port.

The keys you need:

| Key | Used for |
|---|---|
| `BILSKIRNIR_DESK` | Which computer the agents use: `local` (default, the hall's own desk — see [docs/the-desk.md](docs/the-desk.md)) or `orgo` |
| `ORGO_API_KEY`, `ORGO_COMPUTER_ID` | The Orgo computer and its screens, when `BILSKIRNIR_DESK=orgo` |
| `COMPOSIO_API_KEY` | Connected apps |
| `XAI_API_KEY` | `x_search`, and voice only on the xAI road (`BILSKIRNIR_VOICE=xai`) |
| `SESSION_SECRET` | Sign-in sessions and the tokens agents use to reach `/mcp` |

## Voice — the house road

Voice runs on the house's own parts by default (`BILSKIRNIR_VOICE=house`). Nothing is sent to xAI.

| Part | What it does | Where it comes from |
|---|---|---|
| The mic button in the composer | Records in the browser and puts the words in the composer | Rödd's ear (Ymir's `bin/voice/ear.sh`, from the pin), handed the recording by the server; it runs `whisper-cli` with `ggml-small.en.bin` |
| Voice chat | A live call with the bot, which hands real work to itself | Rödd's realtime engine (`speech-to-speech`, `:8890`), reached through the server's relay at `/api/voice/realtime` |
| The voice list and Preview | The Kokoro voices, Rödd's five first; Nanna speaks as `af_nicole` | Kokoro (`kokoro-serve.service`, `:8765`), woken on the first preview |

**Before a call, raise the engine:** `bin/voice/voice-door.sh host`. The engine has one seat, so a call waits while Rödd holds it. The hall says so instead of failing silently.

**Check what answers:** `apps/bilskirnir/setup.sh --check` reports the ear, the mouth and the engine. A missing ear fails the check; a sleeping Kokoro or a lowered engine is reported, because both are raised on demand.

**Settings**, each with one default:

| Setting | Default |
|---|---|
| `BILSKIRNIR_VOICE` | `house` (`xai` brings back xAI's cloud voice, which needs `XAI_API_KEY`) |
| `BILSKIRNIR_EAR` | `$YMIR_RUNTIME_DIR/bin/voice/ear.sh` (the pin's ear) |
| `BILSKIRNIR_WHISPER_CLI`, `BILSKIRNIR_WHISPER_MODEL` | the ear's own defaults (a whisper.cpp `whisper-cli` and the `ggml-small.en` model, each named by path in the seat's settings) — the engine and model the ear is told to use |
| `BILSKIRNIR_WHISPER_GPU` | `on` (`off` keeps whisper on the CPU) |
| `BILSKIRNIR_KOKORO_URL`, `BILSKIRNIR_KOKORO_UNIT` | `http://127.0.0.1:8765`, `kokoro-serve.service` (empty = never start it) |
| `BILSKIRNIR_VOICE_DEFAULT` | `af_nicole` — the voice a bot uses when its saved voice is not a Kokoro voice |
| `BILSKIRNIR_REALTIME_URL` | `ws://127.0.0.1:8890/v1/realtime` (or `YMIR_VOICE_PORT`) |

**Limits.** The house road speaks English: the ear is `small.en`, so the language list offers English and auto-detect only. A call summary on the house road is a plain line made from the call itself, not a model's summary.

**Test it:** `DB_PATH=/tmp/hv.db COMPOSIO_API_KEY=x ORGO_API_KEY=x SESSION_SECRET=x npx tsx tests/house-voice.mts` proves each part (Kokoro speaks, whisper hears it back, the relay carries frames) and, when the engine is raised, that it accepts the hall's session.

| `ORGO_API_KEY`, `ORGO_COMPUTER_ID` | The computer and its screens |
| `COMPOSIO_API_KEY` | Connected apps |
| `XAI_API_KEY` | Voice and `x_search` |
| `SESSION_SECRET` | Sign-in sessions and the tokens agents use to reach `/mcp` |

## Models and subscriptions

Open a bot's details panel, **Engine**. Pick a provider and model there. **Sign in to a subscription** opens a terminal on the bot's screen running Hermes' own sign-in for that provider (for example Claude Pro/Max), so you finish it in the viewer and the bot uses that subscription from then on. Check your provider's terms before running an agent on a consumer subscription.

## Choosing a model

Open **Settings › Models** (⌘, or Ctrl+, then *Models*). The hall looks for what you already have and lists it. You type nothing unless a provider needs a key.

![Settings, Models, on a wide screen: each provider found, its models, and a Use button per model](assets/screenshots/models-desktop.png)

**What it looks for.** It only reads, and a missing place is simply skipped:

- keys in the environment: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `XAI_API_KEY` and the like;
- pi (`~/.pi/agent/auth.json` and `models.json`), OpenCode (its config and `auth.json`) and Hermes' own `~/.hermes`;
- local servers answering `/v1/models`: Ollama (11434), LM Studio (1234), llama.cpp or llama-swap (8080) and vLLM (8000). Set `BILSKIRNIR_LOCAL_PORTS=ollama:11434,vllm:8000` to look elsewhere.

**Using a model.** Pick the agent at the top, then press *Use for Nanna* beside any model. The hall rewrites that agent's own Hermes `config.yaml` (only its `model:` block) and reloads its gateway. Each agent can have its own model.

**Adding a provider.** Under *Add a provider*, pick OpenRouter, OpenAI, Anthropic, DeepSeek, Groq, Gemini, xAI, Mistral and others from the list and paste a key. Or choose *Another server* and give a base URL. A pasted key is stored in your own home secrets (`$YMIR_HOME/hodd/secrets/`, readable only by you), or in the app's ignored `data/models/` when there is no home. It never goes into the repo and is never sent back to the page; the page shows only where a key was found.

**Your fleet's allow-list rules it.** If `$YMIR_HOME/config/models-allowed.yaml` exists, only the models it allows (or a live, dated grant) can be chosen. The others stay visible, greyed, saying *not allowed in this fleet*. The judge is `bin/model/model-allow.sh`, the one door, so this screen never holds a second copy of the rule. With no file, everything found can be chosen.

**On a phone.** The same page, one column; each model's button sits beside it.

![The same page on a phone](assets/screenshots/models-phone.png)

**First start.** `setup.sh` no longer needs pi. For the first agent it uses, in order: `BILSKIRNIR_MODEL` (and `BILSKIRNIR_BASE_URL`) if set; the model you chose on this screen; the model the agent already has; otherwise the first allowed chat model the detector finds. If it finds none, it says so and the hall still opens: choose one here.

**Test it:** `node_modules/.bin/tsx tests/model-door.mts` runs the detector against stub servers and a temporary HOME. `node tests/models-screen.mjs <url> <out-dir>` photographs the screen at desktop and phone width.

## Every agent is a house agent

Nanna is not the only one. An agent you create in the app gets the same house parts at birth, and again at every start:
the house soul (its own name and role, the house and the operator read from your home), the house doors (`ymir`, `well`,
`skuld`, `bolthorn` and the house hands), the platform toolsets and the Sága session hook. Its own `hq` door stays. One
file renders them, `house/house.py`, used by `setup.sh` for the primary and by `server/src/engine.ts` for every bot.

Anything you write in an agent's `SOUL.md` stays: the house block sits between `<!-- house:begin -->` and
`<!-- house:end -->` and only that block is refreshed. Test: `npx tsx tests/house-agents.mts`.

If a screen says "Couldn't reach … screen", check `house/desk.sh status`. `secret=other-checkout` means the desk was raised
from another checkout; `house/desk.sh up` recreates it (the browser profiles stay).

## Development

```bash
npm run typecheck       # server and web
npm run build
node tests/e2e.mjs https://<your-url>    # needs DEV_LOGIN=1, or E2E_SESSION=<session cookie>
```

The e2e suite creates a temporary bot (with its own Hermes gateway and screen), exercises chat, the browser on its screen, the live viewer, connected apps, voice sessions and settings, then deletes it. It calls real providers.

```text
server/src/         API, Hermes adapter (agent/loop.ts), engines (engine.ts), MCP endpoint (mcp.ts), screens (computer.ts)
server/box/         what runs on the computer to dress a screen (desktop, dock, home screen, Chrome)
web/src/            chat, bot settings, app connections, computer viewer, voice
scripts/            pack, install, Hermes config helper, sign-in link
tests/              Playwright end-to-end test
docs/               architecture; the Orgo and xAI/Composio guides predate the Hermes engine
```

## Status and limits

- Experimental, no security audit. Bots share one computer and can reach each other's files there.
- Approval cards cover Composio write actions. What a bot does through its browser or shell is not gated, and Hermes' own "risky command" prompts are not shown in the app yet.
- Four bots at most, because of Orgo's four-screen limit.
- The app still calls itself "Grokbot" in places (page title, package names, the database file).
- The screen look is an original implementation inspired by OrgoAI/bops; no code or assets from that repository are used.

## License and credits

Project code is available under the [MIT license](LICENSE). The bot artwork and some icons come from Grok Bot's design and remain the property of their owners, as do third-party app logos; the MIT license does not cover them. See [third-party notices](THIRD_PARTY_NOTICES.md).

Continued from [grokbot-clone](https://github.com/nickvasilescu/grokbot-clone). Built with [Hermes Agent](https://github.com/NousResearch/hermes-agent), [Orgo](https://orgo.ai), [Composio](https://composio.dev), and [xAI](https://x.ai). This is an independent project, unaffiliated with xAI, Cursor/Anysphere or Nous Research.

## CHANGE LOG

- **2026-11-12** — vendored from Bot HQ (MIT) into `apps/bilskirnir` (plan 259); kept as upstream wrote it, and from here appended, never rewritten.
- **2026-11-12** — Settings › Models: the hall finds the providers the user already has, one click to use a model per agent, the fleet's allow-list rules it (Eindri `model-door`).
- **2026-12-12** — *Behind Gimlé's hall* added: the hall's person signed in, the operator mapped by `HALL_OPERATOR` to the `LOCAL_OPERATOR` user (an Eindri of track F, after #33 was deployed).
