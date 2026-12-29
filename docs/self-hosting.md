# Self-Hosting Takewon

Takewon is a finished shell around the NCA Toolkit, the free and open-source media engine. The toolkit does the work (FFmpeg, transcription, captions, clips); Takewon is where a team builds, runs and reviews the automations that drive it, with an agent that sets them up. n8n is not needed: automations run inside Takewon. The toolkit can still be used from n8n or any HTTP client next to it.

This guide is for whoever runs a copy. It covers what to run, what machine to run it on, every setting, and how to update it. AI agents doing the same job should read the checklist in [AGENTS.md](../AGENTS.md) as well.

## What You Run

| Piece        | What it is                                                                                                                                                                                                                 | How it ships                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Toolkit      | [The NCA Toolkit fork](https://github.com/hamchowderr/no-code-architects-toolkit), with Redis for its job queue. Takewon needs this fork; the original toolkit lacks the storage, health and look endpoints Takewon calls. | `ghcr.io/hamchowderr/no-code-architects-toolkit` |
| Bucket       | Where every file lives: Cloudflare R2, AWS S3, DigitalOcean Spaces, Backblaze B2 or MinIO. Only the toolkit holds its keys.                                                                                                | Your storage account                             |
| Convex       | The backend: database, sign-in, the automation runner, webhooks, the MCP server. Self-host it, or use a Convex Cloud project.                                                                                              | `ghcr.io/convex/convex-backend`                  |
| Agent server | The Mastra server behind the agent, in the dashboard and in Slack, Discord, Telegram and Microsoft Teams.                                                                                                                  | `ghcr.io/hamchowderr/takewon-agent`              |
| Web app      | The Next.js dashboard people sign in to.                                                                                                                                                                                   | `ghcr.io/hamchowderr/takewon-web`, or Vercel     |

Every image is built by GitHub Actions and pulled ready-made, for both kinds of processor (see The Machine). Nothing is compiled on the machine that runs it, which matters: the toolkit's image compiles FFmpeg from source and takes 20 to 40 minutes to build.

## The Machine

Takewon runs on a rented server, or on a machine of your own that stays on around the clock, such as a Mac Mini. Automations run while nobody is signed in, so a laptop that is closed at night is not a good home for it. A server is required either way: something has to be on for the automations to run.

What the pieces use, measured on the published images:

|                              | Idle                               | Busy                                                                                                               |
| ---------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Toolkit                      | about 450 MB of memory             | about 0.5 GB per transcription at once with the default model, and every CPU core it is given while FFmpeg encodes |
| Convex                       | about 500 MB                       | grows with the data                                                                                                |
| Agent server                 | about 270 MB                       | more while it chats                                                                                                |
| Web app (when not on Vercel) | about 150 MB                       |                                                                                                                    |
| Images on disk               | about 9 GB (the toolkit's is 6 GB) |                                                                                                                    |

What to start with:

|        | Smallest                                          | Comfortable for a team |
| ------ | ------------------------------------------------- | ---------------------- |
| CPU    | 4 cores                                           | 8 cores                |
| Memory | 8 GB                                              | 16 GB or more          |
| Disk   | 60 GB SSD free (images, work files, the database) | 100 GB SSD or more     |

Video work is limited by CPU. More cores mean more jobs at once and faster encodes. Finished files go to the bucket, so the disk only holds work in progress.

**Any machine that runs Docker.** Every image is published for both kinds of processor, and Docker picks the right one by itself:

- Intel and AMD: most rented servers, Windows PCs, Intel Macs and Linux boxes.
- ARM: Apple-chip Macs (a Mac Mini with M1 or later), Ampere and AWS Graviton servers.

Each kind is built and tested on its own kind of machine, so nothing runs through slow emulation. On every change, GitHub Actions starts the images on both and signs up through the dashboard.

| Machine                   | What to install                         | Keep in mind                                                                                                                                                                                                            |
| ------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux server or PC        | Docker Engine with the Compose plugin   | Nothing else.                                                                                                                                                                                                           |
| Mac (Apple chip or Intel) | Docker Desktop                          | Give Docker enough memory in Docker Desktop, Settings, Resources (8 GB or more). Turn on "Start Docker Desktop when you sign in", and stop the Mac from sleeping (System Settings, Energy, Prevent automatic sleeping). |
| Windows 10 or 11          | Docker Desktop with WSL 2 (its default) | Run the commands in this guide in a WSL terminal (Ubuntu), which has `openssl` and `curl`. Docker's memory comes from WSL's limit, set in `.wslconfig` in your user folder. Set the PC never to sleep.                  |

The minimums above apply to each. A Windows PC or Mac also needs the memory for whatever else it runs.

## Before You Start

- A domain where you can add DNS records. Each public piece gets its own address, for example `toolkit.example.com`, `api.example.com`, `site.example.com`, `agent.example.com` and `app.example.com`.
- A bucket and an access key for it. For R2: create the bucket, then an R2 API token with Object Read & Write on it. If the token has an IP filter, it must allow the toolkit's machine.
- A key for the agent's model: an AI gateway's, such as OpenRouter or Vercel AI Gateway, or a provider's own. See [Model provider](#model-provider).
- Docker with Compose, and HTTPS in front of it: Coolify, Caddy, Traefik or nginx.
- This repository's `deploy/` folder at the version you are running (a clone, or the files downloaded). Node is only needed to push the backend from a clone instead of the setup image (step 3).

## Step By Step

### 1. Start the services

[`deploy/compose.yml`](../deploy/compose.yml) runs the toolkit with Redis, the Convex backend with its admin page, the agent server and the web app.

```bash
cp deploy/.env.example deploy/.env      # fill it in; make each secret with: openssl rand -hex 32
docker compose -f deploy/compose.yml --env-file deploy/.env up -d
```

Every service listens on `127.0.0.1` only. Point your reverse proxy at them:

| Address                                        | Port |
| ---------------------------------------------- | ---- |
| Dashboard, e.g. `https://app.example.com`      | 3000 |
| Toolkit, e.g. `https://toolkit.example.com`    | 8080 |
| Convex API, `CONVEX_URL`                       | 3210 |
| Convex HTTP actions, `CONVEX_SITE_URL`         | 3211 |
| Agent server, e.g. `https://agent.example.com` | 4111 |
| Convex admin page (optional; keep it private)  | 6791 |

Check each one:

```bash
curl https://api.example.com/version                                    # Convex answers with its version
curl https://agent.example.com/health                                   # {"success":true}
curl -H "x-api-key: $TOOLKIT_API_KEY" https://toolkit.example.com/v1/toolkit/test   # "message":"success"
```

The toolkit's test writes `success.txt` to the bucket, so a success there also proves the bucket keys work.

No reverse proxy? A [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/) works instead, with no ports opened on the router; it is what the [desktop app](desktop-app.md) sets up for a copy on a computer at home. Make a remotely-managed tunnel, give it a route for each address to its piece by name on Docker's network (`http://web:3000`, `http://convex:3210`, `http://convex:3211`, `http://agent:4111`, `http://toolkit:8080`), then set `TUNNEL_TOKEN` to the tunnel's token and `COMPOSE_PROFILES=tunnel` in `deploy/.env` so the `tunnel` service starts with the rest. `TUNNEL_IMAGE` pins its image.

On **Coolify**, make each piece its own resource rather than one big stack, so one can restart without the others: the toolkit as a Docker Compose service (toolkit plus Redis), Convex as a Docker Compose service, and the agent server as an application from this repository using `packages/agent/Dockerfile.release` on the `agent-release` branch (it only pulls the image GitHub Actions already published for that commit). Give each its domain in Coolify. Set Convex's `CONVEX_CLOUD_ORIGIN` and `CONVEX_SITE_ORIGIN` as literal addresses: Coolify's own `SERVICE_URL_*` values can end up pointing both at the same host.

### 2. Make the Convex admin key

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env exec convex ./generate_admin_key.sh
```

Put the key in `CONVEX_ADMIN_KEY` in `deploy/.env`, and keep a copy somewhere safe, such as a secrets manager. It is the key to the whole database. The backend is pushed with it, and the admin page signs in with it.

On Convex Cloud instead, create a project at [convex.dev](https://www.convex.dev), and push from a clone (below) with a deploy key (`CONVEX_DEPLOY_KEY`) in place of the two `CONVEX_SELF_HOSTED_*` values. Its addresses end in `.convex.cloud` and `.convex.site`.

### 3. Push the backend and set its settings

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm setup
```

The setup image (`ghcr.io/hamchowderr/takewon-setup`) holds this version's backend. It gives Convex `SITE_URL`, `AGENT_URL` and `MASTRA_JWT_SECRET` from `deploy/.env`, makes `BETTER_AUTH_SECRET` and `CONNECTIONS_SECRET`, sets `SIGN_UPS` (`invite-only` unless `deploy/.env` says `open`), and pushes the functions. The machine needs nothing but Docker for it. Run it again after every update; it keeps the secrets and the sign-up choice Convex already has, and only writes the addresses again.

`CONNECTIONS_SECRET` encrypts every saved key (toolkit, Slack, Zoom and so on). The setup never replaces it: if it changed, every team would have to connect everything again.

`SIGN_UPS invite-only` keeps strangers out: the first account made (yours) is allowed, and after that only email addresses invited to a team can sign up. Set `SIGN_UPS=open` in `deploy/.env` before the first setup, or later with `npx convex env set SIGN_UPS open`, to let anyone who reaches the address make an account.

**From a clone instead** (also for Convex Cloud), with Node 22 and pnpm, and no `.env.local` in it (that file points the Convex command at a development deployment):

```bash
pnpm install
export CONVEX_SELF_HOSTED_URL=https://api.example.com
export CONVEX_SELF_HOSTED_ADMIN_KEY='takewon|...'

npx convex env set SITE_URL https://app.example.com
npx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
npx convex env set CONNECTIONS_SECRET "$(openssl rand -base64 32)"
npx convex env set MASTRA_JWT_SECRET "<the MASTRA_JWT_SECRET from deploy/.env>"
npx convex env set AGENT_URL https://agent.example.com
npx convex env set SIGN_UPS invite-only       # only you, then the people you invite

pnpm deploy:backend
```

`pnpm deploy:backend` writes the release date (the commit's time) and the current licence refund list into the functions, then runs `npx convex deploy -y`. A licence key's updates cover versions released up to its last day; a later version keeps all its data but leaves the key's paid features off. Before pushing, it warns when your key's updates don't cover the new version, and so does the setup image. Plan & Usage shows when your updates end from 30 days before. Functions pushed with a bare `npx convex deploy` carry no date and are never locked.

### 4. The web app

The web app is already running from step 1, on port 3000. It reads `CONVEX_URL`, `CONVEX_SITE_URL` and `MASTRA_JWT_SECRET` from `deploy/.env`, and reaches the agent server inside Docker. Check it: `https://app.example.com/sign-up` loads.

The web app can live elsewhere instead. Either way, set these:

| Variable                      | Value                                                         |
| ----------------------------- | ------------------------------------------------------------- |
| `NEXT_PUBLIC_CONVEX_URL`      | `CONVEX_URL`                                                  |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | `CONVEX_SITE_URL`                                             |
| `NEXT_PUBLIC_SITE_URL`        | the dashboard's own address, the same as `SITE_URL` in Convex |
| `MASTRA_SERVER_URL`           | the agent server's address                                    |
| `MASTRA_JWT_SECRET`           | the same value as everywhere else                             |

- **Vercel**: import this repository, set the variables above and deploy. Build command `pnpm build`. Stop the `web` service in compose (`docker compose ... stop web`) or leave its port unpublished.
- **From the code**: `pnpm install`, `pnpm build` (the `NEXT_PUBLIC_` values are built in, so build again when they change), then `pnpm start` on port 3000 under a process manager such as systemd or pm2.

The image needs no rebuild when an address changes: it writes the addresses in each time it starts, so a restart is enough.

Neither Vercel nor the web image pushes Convex functions. Each time you update, push the functions too (step 3), or the dashboard and backend drift apart and pages fail with "Could not find public function".

### 5. Sign up and connect the toolkit

Open the dashboard, create an account and name your team. When asked "Do you have a toolkit?", choose Yes and enter the toolkit's public address and its `TOOLKIT_API_KEY`. The dashboard tests the key, reads the bucket's details from the toolkit, and stores the key encrypted.

Test it end to end: under Builder, Steps, open Video Thumbnail, give it a link to a short video and press Run step. Jobs shows it Done within seconds once the toolkit has posted the result back to `CONVEX_SITE_URL/toolkit/webhook`. The Toolkit page shows the toolkit's CPU, memory, disk and queue.

With `SIGN_UPS invite-only` (step 3), the account you make here is the only one until you invite people from Settings, Team; an invitation's link lets that address sign up. Without it, anyone who can open the dashboard's address can create an account. Each account only sees the teams it belongs to.

### 6. Let browsers reach the bucket

Uploads go straight from the browser to the bucket on signed links the toolkit makes, so the bucket needs a CORS rule for the dashboard's address:

```json
[
  {
    "AllowedOrigins": ["https://app.example.com"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"]
  }
]
```

`ETag` must be exposed: uploads of 100 MiB or more go up in parts and need it. The upload page the agent sends in chat apps is on the dashboard's address too, so the same rule covers it; Slack's side panel may send from a sandboxed frame whose origin is `null`, so add `"null"` to `AllowedOrigins` if files sent from that panel fail (the links are still signed one by one). Add every address the dashboard is opened from, including preview deployments you sign in to. Those previews also need their origin in Convex: `npx convex env set TRUSTED_ORIGINS "https://your-app-*-team.vercel.app"` (comma-separated, `*` allowed), or sign-in says "Invalid origin".

### 7. Optional pieces

Each integration below is off until its settings are present, and shows up in Settings once they are. The full setup steps for each are in the [README](../README.md).

| To turn on                                                                          | Set on Convex                                                                                                                                                                                                                                             | Set on the agent server                                                                              | Register this address with the service                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Email (alerts, password resets, invitations) via [toSend](https://tosend.com)       | `TOSEND_API_KEY`, `EMAIL_FROM`, optional `EMAIL_FROM_NAME`, `REQUIRE_EMAIL_VERIFICATION`. Or set it in Settings, Email                                                                                                                                    |                                                                                                      |                                                                                                                                                                                                                                                                                                        |
| Sign in with Google                                                                 | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (a Google Cloud OAuth client, type Web application)                                                                                                                                                            |                                                                                                      | `SITE_URL/api/auth/callback/google`                                                                                                                                                                                                                                                                    |
| Slack                                                                               | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET` from one Slack app of yours with public distribution on, so teams press Add to Slack and paste nothing. Without them, each team makes its own Slack app in Settings and pastes its token | nothing                                                                                              | events and interactivity: `https://app.example.com/api/slack/events`; OAuth redirect: `CONVEX_SITE_URL/slack/callback`                                                                                                                                                                                 |
| Discord                                                                             | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`                                                                                                                                                                                         | `DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_PUBLIC_KEY`                                  | `CONVEX_SITE_URL/discord/callback`                                                                                                                                                                                                                                                                     |
| Telegram                                                                            | `DISCORD_ACTIVITY_STORAGE_HOST`                                                                                                                                                                                                                           | no                                                                                                   | The bucket host mapped as `/storage` in the Discord application's Activity URL mappings (such as `files.example.com`, no `https://`). With it, the upload page opens inside Discord for teams whose files go to that bucket; see the README, Files from the chat apps. Without it Discord gets a link. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`                                       | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`                                                                                                                                                                                                             | none                                                                                                 |
| Microsoft 365 (Teams meeting recordings) and OneDrive (files)                       | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`                                                                                                                                                                                                          |                                                                                                      | `CONVEX_SITE_URL/microsoft/callback`                                                                                                                                                                                                                                                                   |
| Microsoft Teams (the agent and alerts in Teams)                                     | `TEAMS_APP_ID`, `TEAMS_APP_PASSWORD`, `TEAMS_APP_TENANT_ID`, optional `TEAMS_APP_NAME`                                                                                                                                                                    | the same four                                                                                        | `https://agent.example.com/api/agent-controllers/chat-agent-controller/channels/teams/webhook`                                                                                                                                                                                                         |
| Zoom                                                                                | `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_WEBHOOK_SECRET`; for whole accounts also `ZOOM_ACCOUNT_CLIENT_ID`, `ZOOM_ACCOUNT_CLIENT_SECRET`, `ZOOM_ACCOUNT_WEBHOOK_SECRET`                                                                              |                                                                                                      | `CONVEX_SITE_URL/zoom/callback`, `/zoom/events`, `/zoom/account-events`                                                                                                                                                                                                                                |
| Google Meet                                                                         | `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`                                                                                                                                                                                                      |                                                                                                      | `CONVEX_SITE_URL/google-meet/callback`                                                                                                                                                                                                                                                                 |
| Google Drive (watched folders, clips sent back)                                     | The same `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`, with the Google Drive API switched on and the scopes `drive.readonly` and `drive.file` added                                                                                               |                                                                                                      | `CONVEX_SITE_URL/google-meet/callback`                                                                                                                                                                                                                                                                 |
| Dropbox                                                                             | `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`                                                                                                                                                                                                                   |                                                                                                      | `CONVEX_SITE_URL/dropbox/callback`, webhook `CONVEX_SITE_URL/dropbox/events`                                                                                                                                                                                                                           |
| Free stock footage for B-Roll                                                       | `PIXABAY_API_KEY` (free at pixabay.com/api/docs), or `PEXELS_API_KEY`                                                                                                                                                                                     |                                                                                                      |                                                                                                                                                                                                                                                                                                        |
| Page recordings on a storyboard (the agent records a web page, with saved sign-ins) | nothing                                                                                                                                                                                                                                                   | `FIRECRAWL_API_KEY` (a [Firecrawl](https://firecrawl.dev) key; recordings run in its hosted browser) | none                                                                                                                                                                                                                                                                                                   |

The MCP server needs nothing set. AI apps that speak MCP (ChatGPT, Claude, Cursor, VS Code, n8n and others) connect to `CONVEX_SITE_URL/mcp` (or `MCP_ORIGIN/mcp`, below); every app signs in with OAuth (Better Auth, at `SITE_URL/api/auth`), n8n included. There are no API keys.

#### A Beta Tester role in your Discord server

A Discord server can give a role to people whose dashboard account is a beta tester who joined (Discord Linked Roles), with no bot in that server. It uses the same Discord application as above (`DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN` on Convex).

1. In the Discord Developer Portal, under OAuth2, add the redirect `CONVEX_SITE_URL/discord/role-callback`.
2. Under General Information, set Linked Roles Verification URL to `SITE_URL/discord/linked-role`.
3. Run `npx convex run integrations/discordLinkedRole:registerMetadata` once. It answers `registered`.
4. In the server, open Server Settings, Roles, the role, Links, and add a requirement on the application with "Beta tester".

Members then pick the role under Linked Roles, sign in to the dashboard if asked, and approve the Discord sign-in.

#### Model provider

The agent needs one model key: an AI gateway's, which reaches Claude, GPT and the rest with one key, or a provider's own. The desktop app asks which gateway when it sets a copy up. On a server, set one of these in the agent's settings and restart it:

| Gateway                                                                   | Setting                               |
| ------------------------------------------------------------------------- | ------------------------------------- |
| [OpenRouter](https://openrouter.ai/keys)                                  | `OPENROUTER_API_KEY`                  |
| [Vercel AI Gateway](https://vercel.com/ai-gateway)                        | `AI_GATEWAY_API_KEY`                  |
| [Mastra Gateway](https://projects.mastra.ai)                              | `MASTRA_GATEWAY_API_KEY`              |
| [Requesty](https://requesty.ai)                                           | `REQUESTY_API_KEY`                    |
| [Merge Gateway](https://docs.merge.dev/merge-gateway)                     | `MERGE_GATEWAY_API_KEY`               |
| [Netlify AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/) | `NETLIFY_TOKEN` and `NETLIFY_SITE_ID` |
| [Neon AI Gateway](https://neon.com/docs)                                  | `NEON_AI_GATEWAY_TOKEN`               |

These are the gateways Mastra has built in ([mastra.ai/models/gateways](https://mastra.ai/models/gateways)).

- With a gateway's key and no Anthropic or OpenAI key, the default model and the models a team picks in Settings, Agent (Claude Sonnet, Opus and Haiku) run through that gateway, billed to that account. Neon serves Claude models only.
- With several gateway keys, the first one in the table is used.
- A provider's own key instead: `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` with `CHAT_MODEL=openai/<model>`, or any provider at [mastra.ai/models](https://mastra.ai/models) with its key and `CHAT_MODEL=<provider>/<model>`. A provider's own key is used for its models before any gateway.
- `CHAT_MODEL` can also name any model a gateway serves, such as `openrouter/moonshotai/kimi-k3`.
- Simple turns, chat titles and memory notes use a smaller model from the same provider (Claude Haiku 5.5 for Claude models); for other providers they use `CHAT_MODEL` itself. `SIMPLE_CHAT_MODEL` picks another.
- Best moments sent as a batch need an Anthropic key; without one, each video is sent on its own.
- A team's ChatGPT plan ([below](#your-chatgpt-plan)) and a team's own Anthropic key (Settings, Agent) work with any gateway.

#### Your ChatGPT plan

On a self-hosted copy, an owner or admin can sign in with ChatGPT in Settings, Agent, Your ChatGPT Plan, and then pick one of the plan's models under Setup. The agent then runs on that ChatGPT plan instead of an API key, using OpenAI's [ChatGPT plan usage](https://developers.openai.com/siwc/quickstart) for apps people run themselves. Go, Plus, Pro and Business plans work, and what the agent does counts toward the plan's usage limits. Nothing needs setting.

- OpenAI sends people back only to an address on `127.0.0.1` after they sign in. On a copy that runs on a server, that page won't load: copy the whole address from the browser's address bar and paste it into Settings to finish.
- The tokens are kept encrypted, like saved keys, and only the agent server gets an access token, which Convex refreshes before it runs out. Signing out revokes the sign-in with OpenAI.
- The hosted edition (`TAKEWON_EDITION=hosted`) never offers it: the tab is hidden, the sign-in is refused, and the agent server is never handed a token.
- A plan model runs the chat agent. Steps that need a model of their own, such as Best moments and Chapters, keep using the API key.

Settings on Convex take effect at once; settings on the agent server need a restart of that container.

## Every Setting

### Convex (`npx convex env set NAME value`)

| Name                                                                                  | Needed               | What it does                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`                                                                            | yes                  | The dashboard's address. Sign-in, email links and OAuth redirects are built from it.                                                                                                                                                                                                                                                                       |
| `BETTER_AUTH_SECRET`                                                                  | yes                  | Signs sessions. Changing it signs everyone out.                                                                                                                                                                                                                                                                                                            |
| `CONNECTIONS_SECRET`                                                                  | yes                  | Encrypts saved keys. Changing it means reconnecting everything.                                                                                                                                                                                                                                                                                            |
| `MASTRA_JWT_SECRET`                                                                   | for the agent        | Shared with the agent server and the web app; signs the requests between them.                                                                                                                                                                                                                                                                             |
| `AGENT_CONVEX_SECRET`                                                                 | no                   | A second secret, held only by Convex and the agent server, for the agent's calls to Convex. Set the same value on both (at least 32 characters) and the web app's secret can no longer open those routes. Without it, `MASTRA_JWT_SECRET` is used.                                                                                                         |
| `AGENT_URL`                                                                           | for the agent        | The agent server's address, for @Agent in review rooms and scheduled agent turns. Checked every 5 minutes: Platform Admin, Servers shows whether it answers, and `OPERATOR_EMAILS` get an email after 2 failed checks in a row.                                                                                                                            |
| `SKILL_CHECK_URL`                                                                     | no                   | The skill-check service (`packages/skill-check`, image `ghcr.io/<owner>/takewon-skill-check`), which runs NVIDIA SkillSpector on every skill added from the library or changed, and again on publish. Without it only Takewon's own check runs.                                                                                                            |
| `SKILL_CHECK_TOKEN`                                                                   | with the above       | The token the skill-check service was started with (its own `SKILL_CHECK_TOKEN`, at least 16 characters). Sent as `Authorization: Bearer`.                                                                                                                                                                                                                 |
| `SKILLS_API_URL`                                                                      | no                   | Where Add From Library searches and reads skills.sh skills. Mastra's own skills.sh API by default.                                                                                                                                                                                                                                                         |
| `TRUSTED_ORIGINS`                                                                     | no                   | Extra addresses allowed to sign in, comma-separated, `*` allowed.                                                                                                                                                                                                                                                                                          |
| `SIGN_UPS`                                                                            | recommended          | `invite-only`: the first account, then only invited addresses. `open` (the default): anyone who reaches the address.                                                                                                                                                                                                                                       |
| `TAKEWON_EDITION`                                                                     | no                   | `self-hosted` (the default) or `hosted`. Only the hosted edition has trials and sign-up limits.                                                                                                                                                                                                                                                            |
| `LICENSE_GATES`                                                                       | no                   | `on` makes the copy run as what its licence key says, or as the free Community edition without a valid key, so the paid features (see [Paid Code](paid-code.md)) are refused. Unset (the default during the beta): every feature is on.                                                                                                                    |
| `TAKEWON_LICENSE_KEY`                                                                 | no                   | Your takewon licence key, the whole line starting with `TKW1.`. It is checked on this machine with no network, and a new key works on the next request. Used when `LICENSE_GATES=on`. A key pasted in the app wins over it.                                                                                                                                |
| `TAKEWON_LICENSE_SERVICE_URL`                                                         | no                   | Where this copy asks for its free licence key (the Get Extra Features for Free window and the Unlock line on Plan & Usage) and reads the refund list. Default `https://mcp.takewon.com`. The key is emailed with a button that opens this copy at `SITE_URL`.                                                                                              |
| `TAKEWON_LICENSE_ONLINE_CHECKS`                                                       | no                   | `off` stops the once-a-day request for the refund list, the ids of licence keys whose payment was refunded or disputed (a key on it runs as Community). Unset: a copy that uses a licence key with `LICENSE_GATES=on` reads it from `TAKEWON_LICENSE_SERVICE_URL`. A failed request changes nothing.                                                       |
| `TAKEWON_LICENSE_SIGNING_KEY`                                                         | no                   | Only on takewon's own backend, which issues keys: the private half of the signing key, as hex. Copies that only check keys leave it unset, and then refuse to issue any.                                                                                                                                                                                   |
| `TAKEWON_LICENSE_SIGNING_KID`                                                         | no                   | The id of that signing key, as in the keys it signs. Defaults to `k1`.                                                                                                                                                                                                                                                                                     |
| `STRIPE_LICENCE_WEBHOOK_SECRET`                                                       | no                   | Only on takewon's own backend: the signing secret (`whsec_…`) of the Stripe webhook that sends paid invoices to `/stripe/licence-invoice`. Unset: that address answers 404.                                                                                                                                                                                |
| `TAKEWON_STRIPE_BUSINESS_PRODUCTS`                                                    | no                   | Only on takewon's own backend: Stripe product ids, comma-separated. A paid invoice with a line on one of them emails one Business key to the invoice's address; other paid invoices are ignored.                                                                                                                                                           |
| `HOSTED_TOOLKIT_URL`, `HOSTED_TOOLKIT_API_KEY`                                        | no                   | A toolkit you lend to teams. Every new team is put on it by itself, so setting up never asks about a toolkit; a team can point at its own in Settings, under Toolkit, and go back. Teams on it do not see the Toolkit page.                                                                                                                                |
| `OUTBOUND_PRIVATE`                                                                    | no                   | `block` refuses addresses on a private network (`http://n8n:5678`, `10.0.0.5`) for toolkits, Send to a URL and callbacks; `allow` permits them. Blocked by default on the hosted edition and when `HOSTED_TOOLKIT_URL` is set.                                                                                                                             |
| `HOSTED_TOOLKIT_JOBS_AT_ONCE`                                                         | no                   | Overrides the most jobs all teams on that toolkit may have there at once. Unset: the number of workers the toolkit reports. Waiting teams take turns.                                                                                                                                                                                                      |
| `TRIAL_DAYS`, `TRIALS_PER_NETWORK`, `BUY_URL`, `BLOCKED_EMAIL_DOMAINS`                | hosted edition       | Free trial length in days: trials are off unless it is set (use 3 when they come back); trials per network in 30 days (2), where "Buy" goes, extra email domains refused at sign-up.                                                                                                                                                                       |
| `TOSEND_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `REQUIRE_EMAIL_VERIFICATION`       | no                   | Email, as above.                                                                                                                                                                                                                                                                                                                                           |
| `EMAIL_REPLY_TO`                                                                      | no                   | The inbox a person answers at, such as `support@example.com`. Every email is sent with it as the reply-to, and its footer says "Questions? Reply to this email or write to …". Unset: replies go to `EMAIL_FROM` and there is no help line.                                                                                                                |
| `OPERATOR_EMAILS`                                                                     | no                   | The addresses of whoever runs this copy, comma-separated. Signed in with one of them (confirmed), a person sees the Platform Admin pages in the side menu: Send An Email, Sent Emails, Subscribers, Beta Testers, Support. Unset: nobody does.                                                                                                             |
| `BETA_SIGNUP_SECRET`                                                                  | no                   | A long random secret shared with your website. Its "Join the beta" form posts each sign-up to `<your Convex HTTP address>/beta/apply` with `Authorization: Bearer <secret>`, and they appear on the Admin page Beta Testers, where you invite them. Unset: nothing is accepted there.                                                                      |
| `SUPPORT_EMAIL`                                                                       | no                   | An address people can also write to, shown on Get Help beside the in-app questions. Questions asked in the app are answered from Support under Admin (the `OPERATOR_EMAILS` people), and each new one is emailed to them. Unset: Get Help shows no address.                                                                                                |
| `FACTORY_INTAKE_TOKEN`                                                                | no                   | A long random token shared with a coding Factory. With it, the Factory reads the support requests a platform admin sent it and reports them fixed: see [Sending Support Requests To The Factory](factory.md). Unset: those endpoints answer 403.                                                                                                           |
| `NEWS_SIGNUP_ORIGINS`                                                                 | no                   | Websites whose newsletter box may post to `<your Convex HTTP address>/email/news/subscribe` from the browser, comma-separated, such as `https://takewon.com`. A plain HTML form posting there works without it. Each sign-up gets an email to confirm before it gets product news.                                                                         |
| `EMAIL_POSTAL_ADDRESS`                                                                | for product news     | The postal address printed at the foot of product news and notices sent from the Platform Admin pages, which US law (CAN-SPAM) asks for. Only for copies with their own `EMAIL_FROM_NAME`; Takewon's emails already carry Otaku Solutions' address.                                                                                                        |
| `TOSEND_WEBHOOK_SECRET`                                                               | no                   | The secret of a toSend webhook (events `bounced` and `complaint`) pointed at `<your Convex HTTP address>/email/events`. With it, Settings, Notifications tells a person when emails to their address bounce or were marked as spam.                                                                                                                        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                            | Sign in with Google  |                                                                                                                                                                                                                                                                                                                                                            |
| `PIXABAY_API_KEY`, `PEXELS_API_KEY`                                                   | no                   | Stock footage for B-Roll.                                                                                                                                                                                                                                                                                                                                  |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET`                      | no                   | The dashboard's own Slack app: teams add it with Add to Slack, and someone whose Slack email differs connects with Sign in with Slack. Its scopes are in `convex/lib/slackApp.ts`. Workspaces on Slack's free plan can't add it, as Slack asks of apps that run automations. `SLACK_OAUTH_URL` points Slack's sign-in pages at a stand-in, for tests only. |
| `VERCEL_PREVIEW_BYPASS_SECRET`                                                        | no                   | Only for a preview build on Vercel behind Vercel's sign-in: upload page links carry this pass so they open inside Telegram's own window. Never set it on a copy people use.                                                                                                                                                                                |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`                     | Discord              |                                                                                                                                                                                                                                                                                                                                                            |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`                                         | Telegram             |                                                                                                                                                                                                                                                                                                                                                            |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`                                      | Microsoft 365        |                                                                                                                                                                                                                                                                                                                                                            |
| `TEAMS_APP_ID`, `TEAMS_APP_PASSWORD`, `TEAMS_APP_TENANT_ID`, `TEAMS_APP_NAME`         | Microsoft Teams      |                                                                                                                                                                                                                                                                                                                                                            |
| `PRODUCT_SITE_URL`                                                                    | no                   | The public site with your privacy, terms and support pages. The Teams app links to `/privacy` and `/terms` there. Defaults to `https://takewon.com`.                                                                                                                                                                                                       |
| `TEAMS_SERVICE_URL`                                                                   | no                   | Only for a Microsoft government cloud: the Teams address used to open a member's own chat with the bot before they have written to it. Defaults to `https://smba.trafficmanager.net/teams/`.                                                                                                                                                               |
| `TEAMS_STORE_URL`                                                                     | no                   | Only for the hosted edition: the app's Teams Store page, which Settings opens from Add to Teams. A self-hosted copy offers its app file to upload instead and ignores this.                                                                                                                                                                                |
| `ZOOM_CLIENT_ID`, `ZOOM_CLIENT_SECRET`, `ZOOM_WEBHOOK_SECRET`                         | Zoom                 |                                                                                                                                                                                                                                                                                                                                                            |
| `ZOOM_ACCOUNT_CLIENT_ID`, `ZOOM_ACCOUNT_CLIENT_SECRET`, `ZOOM_ACCOUNT_WEBHOOK_SECRET` | Zoom, whole accounts |                                                                                                                                                                                                                                                                                                                                                            |
| `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`                                  | Google Meet          |                                                                                                                                                                                                                                                                                                                                                            |
| `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`                                               | Dropbox              |                                                                                                                                                                                                                                                                                                                                                            |
| `MCP_ORIGIN`                                                                          | no                   | A domain of its own for the MCP server, such as `https://mcp.example.com`, pointed at the same place as `CONVEX_SITE_URL`. Apps then connect to `MCP_ORIGIN/mcp`, and access tokens are made for that address, so apps connected before the change connect again. Set `NEXT_PUBLIC_MCP_ORIGIN` on the web app to the same value.                           |
| `OPENAI_APPS_CHALLENGE`                                                               | no                   | The token ChatGPT's app directory gives you to prove the MCP address is yours, served as plain text at `CONVEX_SITE_URL/.well-known/openai-apps-challenge`. Only for listing your own copy there.                                                                                                                                                          |
| `CHATGPT_AUTH_URL`, `CHATGPT_API_URL`                                                 | no                   | Where signing in with ChatGPT and the plan's model list go: `https://auth.openai.com` and `https://api.openai.com/v1` unless set. Change them only to point at a stand-in for tests.                                                                                                                                                                       |

`CONVEX_SITE_URL` is provided by Convex itself (from `CONVEX_SITE_ORIGIN` when self-hosted); do not set it.

### Web app

In `deploy/compose.yml` the web app takes these from `deploy/.env` (`CONVEX_URL`, `CONVEX_SITE_URL`, `MASTRA_JWT_SECRET`) and needs nothing more. Elsewhere:

| Name                                                            | Needed        | What it does                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_CONVEX_URL`                                        | yes           | The Convex API address. Built into the pages.                                                                                                                                                                                                                                                                                                                      |
| `NEXT_PUBLIC_CONVEX_SITE_URL`                                   | yes           | The Convex HTTP actions address. Built into the pages.                                                                                                                                                                                                                                                                                                             |
| `NEXT_PUBLIC_SITE_URL`                                          | yes           | The dashboard's own address.                                                                                                                                                                                                                                                                                                                                       |
| `NEXT_PUBLIC_MCP_ORIGIN`                                        | no            | The MCP server's own domain, when Convex has `MCP_ORIGIN`. Settings, MCP shows apps this address. Built into the pages.                                                                                                                                                                                                                                            |
| `NEXT_PUBLIC_WATCH_URL`                                         | no            | Where the "Watch how" videos play from. Unset, they come from `https://takewon.com/watch`. Built into the pages.                                                                                                                                                                                                                                                   |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `NEXT_PUBLIC_POSTHOG_HOST` | no            | A PostHog project token (`phc_…`) and its address (`https://us.i.posthog.com`, or the EU cloud or your own). With both set, the pages send page views, product events, errors and session replays (typed text masked) to PostHog, tied to the account id only (no email or name), and the web server sends its logs. Unset, nothing is sent. Built into the pages. |
| `MASTRA_SERVER_URL`                                             | for the agent | The agent server's address. The web app talks to it from the server side.                                                                                                                                                                                                                                                                                          |
| `MASTRA_JWT_SECRET`                                             | for the agent | The shared secret. Without it the agent chat stays signed out.                                                                                                                                                                                                                                                                                                     |

### Agent server

| Name                                                                                                                                                                           | Needed           | What it does                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_SECRET`                                                                                                                                                                   | yes              | At least 32 characters. The server will not start without it.                                                                                                                                                                      |
| `MASTRA_JWT_SECRET`                                                                                                                                                            | yes              | The shared secret.                                                                                                                                                                                                                 |
| `AGENT_CONVEX_SECRET`                                                                                                                                                          | no               | Signs this server's calls to Convex instead of `MASTRA_JWT_SECRET`; the same value as in Convex.                                                                                                                                   |
| `CONVEX_URL`                                                                                                                                                                   | yes              | The Convex API address. The agent calls it as the signed-in person; it has no key of its own.                                                                                                                                      |
| `CONVEX_SITE_URL`                                                                                                                                                              | when self-hosted | The Convex HTTP actions address. Worked out from `CONVEX_URL` only for Convex Cloud and local development.                                                                                                                         |
| `CHAT_MODEL`                                                                                                                                                                   | no               | `provider/model`; `anthropic/claude-sonnet-5-5` in `deploy/compose.yml`.                                                                                                                                                           |
| `SIMPLE_CHAT_MODEL`                                                                                                                                                            | no               | The cheaper model for simple turns and for translating subtitles. Unset: a small model from `CHAT_MODEL`'s provider (`anthropic/claude-haiku-5-5` for Anthropic). Empty: every turn on `CHAT_MODEL`.                               |
| `LOOK_MODEL`                                                                                                                                                                   | no               | A model that watches video, for Copy its look, such as `vercel/google/gemini-3.8-flash`. It watches a small copy of the sample instead of six frames. Unset: `CHAT_MODEL` reads the frames.                                        |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`                                                                                                          | one of them      | The key for the provider `CHAT_MODEL` names.                                                                                                                                                                                       |
| `OPENROUTER_API_KEY`, `AI_GATEWAY_API_KEY`, `MASTRA_GATEWAY_API_KEY`, `REQUESTY_API_KEY`, `MERGE_GATEWAY_API_KEY`, `NETLIFY_TOKEN`, `NETLIFY_SITE_ID`, `NEON_AI_GATEWAY_TOKEN` | one of them      | An AI gateway's key ([Model provider](#model-provider)). With no Anthropic or OpenAI key, `anthropic/…` and `openai/…` models run through it. `AI_GATEWAY_API_KEY` (Vercel) also serves a `LOOK_MODEL` that starts with `vercel/`. |
| `CHATGPT_API_URL`                                                                                                                                                              | no               | Where a model on a team's ChatGPT plan is called: `https://api.openai.com/v1` unless set. Change it only to point at a stand-in for tests.                                                                                         |
| `DISCORD_BOT_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_PUBLIC_KEY`                                                                                                            | Discord          |                                                                                                                                                                                                                                    |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`                                                                                                                                  | Telegram         |                                                                                                                                                                                                                                    |
| `TEAMS_APP_ID`, `TEAMS_APP_PASSWORD`, `TEAMS_APP_TENANT_ID`, `TEAMS_APP_NAME`                                                                                                  | Microsoft Teams  |                                                                                                                                                                                                                                    |
| `PRODUCT_SITE_URL`                                                                                                                                                             | no               | The public site the agent points people to in Teams (help, sign-up and its support page). Defaults to `https://takewon.com`.                                                                                                       |
| `TURSO_DATABASE_URL`                                                                                                                                                           | no               | Where the agent keeps its memory. The image uses `file:/data/mastra.db`, so keep `/data` on a volume.                                                                                                                              |
| `OBSERVABILITY_DB_PATH`                                                                                                                                                        | no               | Where the agent keeps its traces and logs (what Studio shows). The image uses `/data/observability.duckdb`, on the same volume.                                                                                                    |
| `TRACE_RETENTION`                                                                                                                                                              | no               | How long traces and logs stay, such as `14d` (the default), `72h` or `4w`. Older ones are trimmed every hour.                                                                                                                      |
| `OBSERVABILITY_LOG_LEVEL`                                                                                                                                                      | no               | The lowest server log level kept with the traces: `info` (the default), `debug`, `warn` or `error`.                                                                                                                                |
| `POSTHOG_API_KEY`, `POSTHOG_HOST`                                                                                                                                              | no               | A PostHog project token (`phc_…`) to also send each agent run to PostHog's AI view. `POSTHOG_HOST` only for the EU cloud (`https://eu.i.posthog.com`) or your own PostHog.                                                         |
| `TOOL_KNOWLEDGE`                                                                                                                                                               | no               | On by default. The agent's Knowledge (the Takewon guide and each team's own pages), which chat and page recordings read; `false` turns it off.                                                                                     |
| `AGENT_STUDIO`                                                                                                                                                                 | no               | Off by default. `true` serves Mastra Studio at `/studio` on the agent server. Owners and admins open it signed in with Open In Studio on the Agent page.                                                                           |
| `WORKSPACE_SANDBOX`                                                                                                                                                            | no               | Lets the agent run shell commands on its own server. Off, and keep it off when more than one team uses it.                                                                                                                         |
| `FIRECRAWL_API_KEY`                                                                                                                                                            | page recordings  | Firecrawl's hosted browser, for the agent's browsing, page recordings on storyboards and the sign-ins they use. One recording is made at a time.                                                                                   |

The agent server takes many more optional settings from the chat kit it is built on; they are listed with their defaults in [`packages/agent/.env.example`](../packages/agent/.env.example).

### Toolkit

`API_KEY` and the `S3_*` settings are required. Queue, transcription and performance settings are in the toolkit's [README](https://github.com/hamchowderr/no-code-architects-toolkit#readme).

## Updating

1. Pull the new images. On a server you rely on, pin the Takewon images to a `sha-<commit>` tag in `deploy/.env` (`TOOLKIT_IMAGE`, `AGENT_IMAGE`, `WEB_IMAGE`, and `SETUP_IMAGE` on the same commit as `WEB_IMAGE`) and move the tags on purpose. A commit's image appears once its GitHub Actions run has finished.
2. `docker compose -f deploy/compose.yml --env-file deploy/.env pull`, then `... up -d`, which restarts only what changed.
3. Push the backend from the same commit: `docker compose -f deploy/compose.yml --env-file deploy/.env run --rm setup` (or `pnpm deploy:backend` from a clone at that commit). If the web app is on Vercel instead, deploy it from that commit too.

Never set a service to build its image on the machine that serves people. The toolkit's build takes 20 to 40 minutes of full CPU; if a restart falls back to building, the toolkit stays down that long.

To see how long videos take on your machine, before and after an update or a change of hardware, run the [speed test](speed-test.md).

## Backups

- **Convex** holds everything except files. `npx convex export --path backup.zip` (with the two `CONVEX_SELF_HOSTED_*` values set) saves it; `npx convex import` brings one back. Or back up the `convex-data` volume while Convex is stopped.
- **Bucket**: use your storage provider's versioning or replication.
- **Agent server**: the `agent-data` volume holds its conversation memory.
- **On a computer run by the desktop app**, backups are made for you: see [the desktop app](desktop-app.md). The app brings one back with **Bring back a backup**. By hand: start the stack, run `npx convex import --replace-all -y database.zip` and `npx convex env set --force < convex-settings.env` (with the two `CONVEX_SELF_HOSTED_*` values set), stop `agent` and unpack `agent-memory.tgz` into the `agent-data` volume, then start it and run `setup` again. `settings.env` is the app's settings file from then, for a computer that has none.
- **Secrets**: keep `CONNECTIONS_SECRET`, `BETTER_AUTH_SECRET`, the Convex instance secret and admin key, and `MASTRA_JWT_SECRET` in a secrets manager. Without `CONNECTIONS_SECRET` a restored database cannot read its saved keys.

## Deleting Teams And Accounts

- **A team** is deleted by one of its owners, at the foot of Settings > Members, after typing its name. Its people lose it at once. Then, in the background: everything in its folder in the bucket (`teams/<id>/`) and the results the toolkit wrote for its jobs, then every row it has in Convex. If the bucket can't be reached after five tries over about a quarter of an hour, the rows go anyway and the deletion's record says what was left.
- **An account** is deleted by its owner in Settings > Account > Password And Devices, with their password (or, for an account without one, a sign-in from the last day). A team nobody else is on goes with it. The only owner of a team other people are on must make someone else an owner, or delete the team, first. Any other team they simply leave.
- **What stays**: a keyed hash of the owner's mailbox and network in the trial record, so deleting and making a team again doesn't start a new free trial, and the record of each deletion (`teamDeletions`).
- **How a deletion went**: `npx convex run team/teamDeletion:status '{"organizationId":"<team id>"}'`.
- **Teams deleted before this existed** left their data behind. `npx convex run team/teamDeletion:findLeftovers` lists them, and `npx convex run team/teamDeletion:cleanUpLeftovers '{"organizationId":"<team id>"}'` takes each one's data away.

## Logs And Traces

Each run of the agent is kept as a trace, with the server's log lines beside it, for `TRACE_RETENTION` (14 days by default). Open them in Mastra Studio, under Traces and Logs: set `AGENT_STUDIO=true` on the agent server, then use Open In Studio on the Agent page, which signs you in. They live on the agent's `/data` volume, so they survive restarts and updates. Studio's Editor also changes the agent's instructions and tools, as a draft you can try before you publish it, for every team on the copy.

Convex and the toolkit print their logs to the container output, which Docker drops when a container is replaced. To keep them, send the container output somewhere that stores it. Coolify has this built in (Server, Log Drains). Convex can also stream every function call, with its console lines and errors, to PostHog, Axiom, Datadog, Sentry or a webhook of your own.

## When Something Is Wrong

| What you see                                  | Why, and what to do                                                                                                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-up hangs on a spinner                    | Convex's `CONVEX_CLOUD_ORIGIN` or `CONVEX_SITE_ORIGIN` is wrong or not a literal address. Fix it, restart Convex, push the functions again.                                                                                                        |
| "Invalid origin" at sign-in                   | The page's address is not `SITE_URL` or in `TRUSTED_ORIGINS`.                                                                                                                                                                                      |
| "Could not find public function"              | The web app is newer than the backend. Run the setup again (step 3) with `SETUP_IMAGE` on the same commit as `WEB_IMAGE`.                                                                                                                          |
| Pages time out on a busy machine              | Each call loads its code first, and a slow or busy CPU can pass Convex's 1 second limit. `deploy/compose.yml` already raises it to 5 seconds (`DATABASE_UDF_USER_TIMEOUT_SECONDS`); give the machine more CPU or cap the toolkit (`TOOLKIT_CPUS`). |
| Pushing functions times out while "analyzing" | Raise `ISOLATE_ANALYZE_USER_TIMEOUT_SECONDS` on Convex (compose sets 30).                                                                                                                                                                          |
| Uploads fail with a CORS error                | The dashboard's address is missing from the bucket's CORS rule, or `ETag` is not exposed.                                                                                                                                                          |
| "Connect" refuses the toolkit                 | It is the original toolkit, not the fork, or the key is wrong. The fork answers `/v1/storage/info`.                                                                                                                                                |
| Jobs stay "Running"                           | The toolkit cannot reach `CONVEX_SITE_URL/toolkit/webhook`. From the toolkit's machine, `curl` that address.                                                                                                                                       |
| The agent says it is not connected            | `CONVEX_URL`, `CONVEX_SITE_URL` or `MASTRA_JWT_SECRET` is missing or different on one of the three places it must match.                                                                                                                           |

## Licence

The licence and what it asks of anyone running a copy are in the Licence section of the [README](../README.md#licence) and in [LICENSE](../LICENSE). The NCA Toolkit has its own licence, GPL-2.0.
