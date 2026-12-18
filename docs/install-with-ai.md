# Installing Takewon With An AI Agent

Takewon can run in two places:

- **On your own computer (the default).** A Mac, Windows PC or Linux computer that meets the minimums below runs the whole stack (toolkit, backend, agent server and dashboard) in Docker. Automations run while that computer is on and awake.
- **On a cloud server you own.** Any Linux server you rent (a VPS) runs the same stack, so automations keep running while your own computer is off.

Each way has a prompt to paste into an AI coding agent (Claude Code, Codex, Cursor or any agent that can run terminal commands) and the steps that agent follows.

The engine behind Takewon is the free, open-source NCA Toolkit. It runs on your own computer or on a server you own, and we help you set it up either way.

Every buyer gets help by email with setting up Takewon and making sure everything runs. The address is in your purchase email.

Every step comes from this repository's own docs ([self-hosting](self-hosting.md), [desktop app](desktop-app.md)) and the files in `deploy/`. A step marked **(vendor docs)** comes from the named vendor's own instructions and is not checked by this repository's tests.

## Prompt 1: On Your Own Computer

Run the agent on the computer Takewon will run on, and paste:

```text
Install Takewon on this computer. Follow "Path 1: Your Own Computer" in
docs/install-with-ai.md of the GitHub repository hamchowderr/takewon, in order, and
check each step before the next.

Read the guide first. If you cannot open
https://github.com/hamchowderr/takewon/blob/main/docs/install-with-ai.md, install the
GitHub CLI (step 1.3), ask me to sign in to it (step 1.4), then read it with:
  gh api repos/hamchowderr/takewon/contents/docs/install-with-ai.md -H "Accept: application/vnd.github.raw"

Rules:
- Never print, echo, log or repeat a secret: keys, tokens, passwords, the admin key.
  Check that a secret is set by its name and length only.
- When a step needs a key only I have, ask me to type it into the app or the file
  myself. Never ask me to paste a secret into this chat.
- Stop and tell me plainly if the computer is below the minimum, or if a step fails.
  Do not guess a fix that is not in the guide.
- Tell me before you run anything with sudo or as administrator.
```

## Prompt 2: On A Cloud Server

Run the agent on your own computer, with the server's address and an SSH sign-in for it, and paste:

```text
Install Takewon on my Linux server <user>@<server address>. Follow "Path 2: A Cloud
Server" in docs/install-with-ai.md of the GitHub repository hamchowderr/takewon, in
order, and check each step before the next. Run the server's commands over SSH.

Read the guide first. If you cannot open
https://github.com/hamchowderr/takewon/blob/main/docs/install-with-ai.md, install the
GitHub CLI on this computer, ask me to sign in to it, then read it with:
  gh api repos/hamchowderr/takewon/contents/docs/install-with-ai.md -H "Accept: application/vnd.github.raw"

Rules:
- Never print, echo, log or repeat a secret: keys, tokens, passwords, the admin key.
  Check that a secret is set by its name and length only.
- When a step needs a key only I have, ask me to type it into the file on the server
  myself (over SSH). Never ask me to paste a secret into this chat.
- Stop and tell me plainly if the server is below the minimum, or if a step fails.
  Do not guess a fix that is not in the guide.
- Tell me before you run anything with sudo, and before you change the firewall.
```

## What You Need

Have these ready. The agent asks for each one when it is needed.

- **A machine that meets the minimum:** 4 processor cores, 8 GB of memory and 60 GB of free SSD disk. 8 cores and 16 GB or more are comfortable for a team. Video work is limited by the processor: more cores mean more jobs at once.
  - Own computer: a Mac with an Apple chip or Intel, Windows 10 or 11 (Intel or AMD), or Linux. It also needs memory for whatever else it runs.
  - Cloud server: any Linux server, Intel/AMD or ARM, with SSH access and sudo.
- **Access to the code**, when Takewon was shared with you as an invitation to its GitHub repository: the GitHub account the invitation went to.
- **A storage bucket and an access key for it:** Cloudflare R2, AWS S3, DigitalOcean Spaces, Backblaze B2 or MinIO. For R2: create the bucket, then an R2 API token with Object Read & Write on it. Write down the endpoint (for R2, `https://<account id>.r2.cloudflarestorage.com`), the bucket name, the access key and the secret key.
- **A key for the agent's model:** an Anthropic API key.
- **A domain**, so teammates, webhooks and the toolkit can reach each piece at an `https://` address. The toolkit sends each finished job back to the backend's web address, and browsers send uploads straight to the bucket. Either:
  - a domain on Cloudflare, for a free Cloudflare Tunnel (nothing opened on a router or firewall); the desktop app makes it with a Cloudflare token (Zone: Read, DNS: Edit and Cloudflare Tunnel: Edit, made at dash.cloudflare.com); or
  - a domain where you can add DNS records, with a reverse proxy with HTTPS (Coolify, Caddy, Traefik or nginx) on the server.

Each piece gets its own address, for example `app.example.com` (the dashboard), `api.example.com`, `site.example.com`, `agent.example.com` and `toolkit.example.com`.

## Path 1: Your Own Computer

### 1.1 Check the computer

Run the check for the system and stop with the message below if a line says `STOP`. The numbers are the minimums in [The Machine](self-hosting.md#the-machine); memory passes at 7.6 GB because an 8 GB computer reports a little under 8, as the desktop app's own check allows.

macOS and Linux:

```sh
os=$(uname -s); arch=$(uname -m)
if [ "$os" = Darwin ]; then
  cores=$(sysctl -n hw.ncpu); mem_kb=$(( $(sysctl -n hw.memsize) / 1024 )); disk_dir=$HOME
else
  cores=$(nproc); mem_kb=$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)
  disk_dir=/var/lib; [ -d "$disk_dir" ] || disk_dir=/
fi
free_kb=$(df -Pk "$disk_dir" | awk 'NR==2 {print $4}')
echo "System: $os $arch"
awk -v c="$cores" -v m="$mem_kb" -v d="$free_kb" 'BEGIN {
  printf "%s %d processor cores (4 needed)\n", (c >= 4 ? "OK  " : "STOP"), c
  printf "%s %.1f GB of memory (8 GB needed)\n", (m >= 7979008 ? "OK  " : "STOP"), m / 1048576
  printf "%s %.0f GB free on the disk (60 GB needed)\n", (d * 1024 >= 60e9 ? "OK  " : "STOP"), d * 1024 / 1e9
}'
```

Windows (PowerShell):

```powershell
$cores = [Environment]::ProcessorCount
$mem = (Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
$free = (Get-PSDrive C).Free
"System: Windows $env:PROCESSOR_ARCHITECTURE"
"{0} {1} processor cores (4 needed)" -f $(if ($cores -ge 4) { 'OK  ' } else { 'STOP' }), $cores
"{0} {1:N1} GB of memory (8 GB needed)" -f $(if ($mem -ge 7.6 * 1GB) { 'OK  ' } else { 'STOP' }), ($mem / 1GB)
"{0} {1:N0} GB free on C: (60 GB needed)" -f $(if ($free -ge 60e9) { 'OK  ' } else { 'STOP' }), ($free / 1e9)
```

What to tell the buyer:

- **Memory or disk says STOP:** "This computer has less than Takewon needs (8 GB of memory and 60 GB of free disk), so it can't run takewon. Use a computer that meets these, or a cloud server (Path 2)." Then stop.
- **Cores say STOP:** "This computer has fewer than 4 processor cores. Takewon runs, but videos take a long time." Continue only if the buyer says so; the desktop app treats this as a warning, not a stop.
- **Windows on ARM (`ARM64`):** the desktop installers and the docs cover Windows on Intel and AMD only. Stop and say so.
- **Linux on ARM (`aarch64`):** there is no desktop app build for it; use 1.5B.

### 1.2 Choose how to run it

- **1.5A, the desktop app (the default).** The app checks the computer, takes the bucket, the Anthropic key and the addresses in its own screens, makes the secrets, starts the stack, makes a Cloudflare Tunnel if asked and opens the dashboard. The buyer types every key into the app, so no secret passes through the agent.
- **1.5B, Docker Compose from the command line.** For Linux on ARM, a computer without a screen, or a buyer who prefers the command line. On Windows, every 1.5B command runs in a WSL terminal (Ubuntu).

Recommend 1.5A unless a 1.5B case applies, and say which one you chose.

### 1.3 Install what it needs

Takewon needs Docker with Compose, and the GitHub CLI (`gh`) to download it. Node and pnpm are not needed: every image is pulled ready-made, and the setup image pushes the backend.

**macOS**

1. Docker Desktop: `brew install --cask docker-desktop` with Homebrew **(vendor docs: Homebrew cask `docker-desktop`)**, or the installer from docker.com/products/docker-desktop. Open it once and wait until it says it is running.
2. In Docker Desktop, Settings, Resources: memory 8 GB or more, then Apply. Turn on "Start Docker Desktop when you sign in".
3. Stop the Mac from sleeping: System Settings, Energy, Prevent automatic sleeping.
4. GitHub CLI: `brew install gh` **(vendor docs: cli.github.com)**.

**Windows 10 or 11**

1. WSL 2: in PowerShell as administrator, `wsl --install`, then restart the PC **(vendor docs: Microsoft, learn.microsoft.com/windows/wsl/install)**. Ask before running it.
2. Docker Desktop: `winget install --id Docker.DockerDesktop -e` **(vendor docs: Docker)**. Open it and keep WSL 2, its default.
3. Docker's memory comes from WSL's limit: in `.wslconfig` in the user folder (`%UserProfile%\.wslconfig`), set `memory=8GB` or more under `[wsl2]`, then restart Docker Desktop.
4. Set the PC never to sleep (Settings, System, Power).
5. GitHub CLI: `winget install --id GitHub.cli -e` **(vendor docs: cli.github.com)**.
6. For 1.5B only: in Docker Desktop, Settings, Resources, WSL integration, turn on Ubuntu **(vendor docs: docs.docker.com/desktop/features/wsl)**. Then, in the Ubuntu terminal, install `git`, `curl`, `openssl` and the GitHub CLI as on Linux below.

**Linux**

Install Docker Engine with the Compose plugin, `git`, `curl`, `openssl` and the GitHub CLI as in [2.3](#23-install-docker-engine) of the server path.

**Check, on every system:**

```sh
docker version
docker compose version
docker info --format '{{.MemTotal}}'   # bytes Docker may use; 8 GB or more (8160437862 passes)
gh --version
```

If `docker info` fails, Docker is not running: open Docker Desktop, or `sudo systemctl start docker` on Linux.

### 1.4 Sign in to GitHub and get the code

`gh auth login` asks questions and opens a browser, so the buyer runs it in their own terminal (in Claude Code, type `! gh auth login`):

```sh
gh auth login --hostname github.com --git-protocol https --web
```

If Takewon was shared as an invitation, accept it (or the buyer accepts it on github.com):

```sh
gh api user/repository_invitations --jq '.[] | select(.repository.full_name == "hamchowderr/takewon") | .id'
gh api -X PATCH user/repository_invitations/<the id printed above>
```

Check access: `gh repo view hamchowderr/takewon --json name` prints the name. If it says the repository can't be found, the invitation is not accepted yet or went to another GitHub account.

For 1.5B, clone it (on Windows, in the Ubuntu terminal, in the home folder rather than under `/mnt/c`):

```sh
cd ~ && gh repo clone hamchowderr/takewon && cd takewon
```

1.5A needs no clone: the installer comes from the repository's Releases page.

### 1.5A The desktop app

Download the installer for this computer from the latest release (the **Desktop app <version>** release on the Releases page):

| Computer                     | Pattern                    |
| ---------------------------- | -------------------------- |
| Mac with an Apple chip       | `Takewon_*_aarch64.dmg`    |
| Mac with Intel               | `Takewon_*_x64.dmg`        |
| Windows                      | `Takewon_*_x64-setup.exe`  |
| Linux (Debian, Ubuntu)       | `Takewon_*_amd64.deb`      |
| Linux (Fedora, RHEL)         | `Takewon-*.x86_64.rpm`     |
| Linux (any, without install) | `Takewon_*_amd64.AppImage` |

```sh
gh release download --repo hamchowderr/takewon --pattern 'Takewon_*_aarch64.dmg' --dir ~/Downloads
```

Install it: on a Mac, open the `.dmg` and drag Takewon to Applications. On Windows, run the `-setup.exe`. On Linux, `sudo apt install ./Takewon_*_amd64.deb`, `sudo dnf install ./Takewon-*.x86_64.rpm`, or `chmod +x` the AppImage and run it.

**The first open.** The installers are not signed yet, so the system warns once:

- **Mac:** Control-click Takewon in Applications, choose **Open**, then **Open** again. If macOS still refuses (macOS 15 and later do not offer Open there), open System Settings, Privacy & Security, scroll to the message about Takewon and choose **Open Anyway** **(vendor docs: Apple; not checked by this repository)**.
- **Windows:** on the blue SmartScreen warning ("Windows protected your PC"), choose **More info**, then **Run anyway**.
- **Linux:** no warning; the AppImage only needs to be executable.

After that the app updates itself.

**Run the stack.** The buyer does this in the app; the agent says what each screen asks for and does not type keys:

1. On Connect, choose **Run one on this computer**. The app checks cores, memory, disk, and Docker with Compose, running, and says how to fix whatever falls short.
2. The buyer's storage bucket: the buyer clicks **Connect Cloudflare**, signs in to Cloudflare in the browser and clicks Allow, picks one of their R2 buckets or makes a new one, and the app makes its keys and CORS rule and fills them in (R2 must be turned on in their Cloudflare account, which asks for a card). Or, under **Enter keys myself**, they enter any bucket's endpoint, bucket name, access key and secret key (for R2 the region stays empty). The toolkit runs on the computer with it, and every team uses it by itself, so nothing about the toolkit is asked in the dashboard.
3. Pick the AI gateway (OpenRouter unless the buyer has another) and enter its key.
4. Addresses: after Connect Cloudflare (or with a Cloudflare token: Zone: Read, DNS: Edit, Cloudflare Tunnel: Edit), pick the domain and a name; the app makes the tunnel and routes `name.yourdomain.com` to the dashboard and `name-api`, `name-actions`, `name-agent` and `name-toolkit` to the rest. The token is used once and not kept. With a tunnel or reverse proxy of your own, choose **I have my own** and type the four addresses.
5. The app downloads the programs (about 9 GB the first time), starts them, makes the database's key, sets up the backend and opens the dashboard.

The app keeps the computer awake and opens when the buyer signs in, so automations keep running; both can be turned off from its tray icon. Its settings file is `stack/.env` in the app's data folder, readable only by the buyer: `~/Library/Application Support/io.otakusolutions.desktop/stack/` on a Mac. On Windows and Linux it is Tauri's default data folder for that name (`%APPDATA%\io.otakusolutions.desktop\stack\`, `~/.local/share/io.otakusolutions.desktop/stack/`; not checked on those systems).

Then go on to [After It Starts](#after-it-starts). In the commands there, use the app's `stack` folder, with `compose.yml` and `.env` in place of `deploy/compose.yml` and `deploy/.env`.

### 1.5B Docker Compose

Choose how the addresses reach this computer: a Cloudflare Tunnel (no ports opened on the router), or a reverse proxy of your own. Then follow [Compose Setup](#compose-setup) in the clone, and [After It Starts](#after-it-starts).

## Path 2: A Cloud Server

The agent runs on the buyer's computer and runs each server command over SSH (`ssh <user>@<server> '<command>'`). The buyer can instead run the agent on the server itself and use Prompt 1's rules there.

### 2.1 Connect over SSH

The buyer gives the server's address and user; the server's provider shows both. Check the sign-in works without a password prompt:

```sh
ssh -o BatchMode=yes <user>@<server> 'echo connected; uname -sm'
```

If it asks for a password or fails, the buyer sets up an SSH key for the server in the provider's panel or with `ssh-copy-id <user>@<server>` **(vendor docs: OpenSSH)**. Commands that ask questions (`gh auth login`, editing the settings file) need a terminal: the buyer runs them with `ssh -t <user>@<server> '<command>'`.

### 2.2 Check the server

Run the macOS and Linux check from [1.1](#11-check-the-computer) on the server (`ssh <user>@<server> 'sh -s' < check.sh`, with the check saved as `check.sh`). A `STOP` on memory or disk means the server plan is too small: tell the buyer to pick a plan with at least 4 cores, 8 GB of memory and 60 GB of SSD disk. A server can use every core and all its memory for takewon, since nothing else runs there.

### 2.3 Install Docker Engine

On the server:

1. Docker Engine with the Compose plugin, from the packages for the distribution at docs.docker.com/engine/install, or Docker's script: `curl -fsSL https://get.docker.com | sudo sh` **(vendor docs: Docker)**. Ask before running it.
2. Start it at boot: `sudo systemctl enable --now docker`.
3. Run Docker without sudo: `sudo usermod -aG docker "$USER"`, then reconnect **(vendor docs: docs.docker.com/engine/install/linux-postinstall)**.
4. `git`, `curl` and `openssl` (on Debian or Ubuntu: `sudo apt-get install -y git curl openssl`).
5. GitHub CLI: the steps for the distribution at cli.github.com **(vendor docs)**.

Check: `docker version`, `docker compose version` and `gh --version` each answer.

### 2.4 Firewall and ports

Every service in `deploy/compose.yml` listens on `127.0.0.1` only, so none is reachable from the internet until a tunnel or reverse proxy forwards to it.

- **With a Cloudflare Tunnel:** open nothing but SSH. The tunnel connects outward.
- **With a reverse proxy:** open SSH, 80 and 443 only. On Ubuntu with `ufw`: `sudo ufw allow OpenSSH`, `sudo ufw allow 80/tcp`, `sudo ufw allow 443/tcp`, then `sudo ufw enable` **(vendor docs: Ubuntu)**. Allow SSH before enabling, or the connection drops. If the provider has its own firewall in its panel, the buyer opens the same ports there.

Never publish 3210, 3211, 4111, 6791 or 8080 directly; the Convex admin page (6791) stays private.

### 2.5 Get the code

The buyer signs in to GitHub on the server, then the agent clones:

```sh
ssh -t <user>@<server> 'gh auth login --hostname github.com --git-protocol https'
ssh <user>@<server> 'cd ~ && gh repo clone hamchowderr/takewon'
```

Accept an invitation first if Takewon was shared that way ([1.4](#14-sign-in-to-github-and-get-the-code)). `gh auth login` on a server without a browser shows a one-time code to enter at github.com/login/device.

### 2.6 Addresses for teammates and webhooks

Pick one:

- **Cloudflare Tunnel.** The buyer makes a remotely-managed tunnel in Cloudflare with a route for each address to its piece by name on Docker's network (`http://web:3000`, `http://convex:3210`, `http://convex:3211`, `http://agent:4111`, `http://toolkit:8080`). Its token goes into `TUNNEL_TOKEN` in [Compose Setup](#compose-setup).
- **Reverse proxy.** The buyer adds a DNS `A` record for each of the five names, pointing at the server's public IP address. Then a reverse proxy with HTTPS forwards each name to its port. With Caddy, which gets the certificates itself (install it from caddyserver.com/docs/install), the Caddyfile is **(vendor docs: Caddy; not checked by this repository)**:

  ```text
  app.example.com {
  	reverse_proxy 127.0.0.1:3000
  }
  toolkit.example.com {
  	reverse_proxy 127.0.0.1:8080
  }
  api.example.com {
  	reverse_proxy 127.0.0.1:3210
  }
  site.example.com {
  	reverse_proxy 127.0.0.1:3211
  }
  agent.example.com {
  	reverse_proxy 127.0.0.1:4111
  }
  ```

  On Coolify, follow the Coolify paragraph in [Start the services](self-hosting.md#1-start-the-services) instead.

### 2.7 Start it

Follow [Compose Setup](#compose-setup) in `~/takewon` on the server, then [After It Starts](#after-it-starts). On a server, the toolkit may use all but about 3 GB of memory and every core: set `TOOLKIT_CPUS` to the core count and `TOOLKIT_MEMORY` accordingly (for 8 GB, `5g`).

## Compose Setup

Used by 1.5B and Path 2. Run these in the clone's top folder (on a server, over SSH).

**Settings file.** `deploy/.env` holds every secret; it is never committed or printed.

```sh
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
# Sets NAME=value in deploy/.env without printing the value.
set_env() { grep -v "^$1=" deploy/.env > deploy/.env.tmp; printf '%s=%s\n' "$1" "$2" >> deploy/.env.tmp; mv deploy/.env.tmp deploy/.env; chmod 600 deploy/.env; }
for name in CONVEX_INSTANCE_SECRET TOOLKIT_API_KEY AGENT_APP_SECRET MASTRA_JWT_SECRET; do
  grep -q "^$name=." deploy/.env || set_env "$name" "$(openssl rand -hex 32)"
done
```

`set_env` is defined for one shell only: define it again in each new shell or SSH command. Running the loop again keeps the secrets already made.

**Addresses.** Ask the buyer for the public addresses (these are not secrets), then set them:

```sh
set_env CONVEX_URL https://api.example.com        # -> 127.0.0.1:3210
set_env CONVEX_SITE_URL https://site.example.com  # -> 127.0.0.1:3211
set_env SITE_URL https://app.example.com          # -> 127.0.0.1:3000, the dashboard
set_env AGENT_URL https://agent.example.com       # -> 127.0.0.1:4111
# The toolkit's address (-> 127.0.0.1:8080) is typed into the dashboard later.
```

With a Cloudflare Tunnel, the buyer types its token into `TUNNEL_TOKEN=` in `deploy/.env` in their own editor (on a server: `ssh -t <user>@<server> 'nano ~/takewon/deploy/.env'`), then `set_env COMPOSE_PROFILES tunnel`.

**Keys only the buyer has.** The buyer opens `deploy/.env` in their editor and fills in `S3_ENDPOINT_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_NAME`, `S3_REGION` (`auto` for R2), `S3_PUBLIC_URL` (optional) and `ANTHROPIC_API_KEY`, then saves. Check them by length only:

```sh
for name in S3_ENDPOINT_URL S3_ACCESS_KEY S3_SECRET_KEY S3_BUCKET_NAME ANTHROPIC_API_KEY \
            CONVEX_INSTANCE_SECRET TOOLKIT_API_KEY AGENT_APP_SECRET MASTRA_JWT_SECRET; do
  value=$(grep "^$name=" deploy/.env | tail -1 | cut -d= -f2- | sed 's/[[:space:]]*#.*//; s/[[:space:]]*$//')
  if [ -n "$value" ]; then echo "set   $name (${#value} characters)"; else echo "EMPTY $name"; fi
done
```

`TOOLKIT_CPUS` (4) and `TOOLKIT_MEMORY` (8g) cap the toolkit. On a computer that also runs other things, leave room: the desktop app gives the toolkit all cores but two, and Docker's memory minus 3 GB.

**Start it:**

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env up -d
```

The first start downloads about 9 GB. Compose refuses to start and names the setting when a required one is empty.

**The admin key.** It opens the whole database, so it goes straight into the file:

```sh
set_env CONVEX_ADMIN_KEY "$(docker compose -f deploy/compose.yml --env-file deploy/.env exec -T convex ./generate_admin_key.sh | tail -1)"
grep -q '^CONVEX_ADMIN_KEY=.' deploy/.env && echo "admin key saved"
```

Tell the buyer to keep a copy of `deploy/.env` in their password manager or secrets manager.

**Push the backend:**

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm setup
```

It ends with "The backend is up to date". It makes `BETTER_AUTH_SECRET` and `CONNECTIONS_SECRET` once and sets sign-ups to invite-only.

## After It Starts

Used by every path.

### Check that it runs

On the machine that runs the stack:

```sh
docker compose -f deploy/compose.yml --env-file deploy/.env ps     # every service Up; convex healthy
curl -fsS http://127.0.0.1:3210/version                             # Convex answers with its version
curl -fsS http://127.0.0.1:4111/health                              # {"success":true}
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/sign-up   # 200
curl -fsS -H "x-api-key: $(grep '^TOOLKIT_API_KEY=' deploy/.env | cut -d= -f2-)" \
  http://127.0.0.1:8080/v1/toolkit/test                             # "message":"success"
```

The toolkit's test writes `success.txt` to the bucket, so a success also proves the bucket keys work. Then the same from outside, against the public addresses: `CONVEX_URL/version`, the agent's address `/health`, the dashboard's `/sign-up`, and the toolkit's address `/v1/toolkit/test` with the key.

If a check fails, look it up in [When Something Is Wrong](self-hosting.md#when-something-is-wrong) and read `docker compose ... logs --tail 80 <service>` for errors. Never paste the settings file.

### Let browsers reach the bucket

Uploads go straight from the browser to the bucket, so the bucket needs a CORS rule for the dashboard's address. The buyer adds it in the storage provider's dashboard (for R2: the bucket, Settings, CORS Policy), with the dashboard's real address:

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

`ETag` must be exposed: uploads of 100 MiB or more go up in parts and need it.

### Sign up and test

1. Open the dashboard's address and create the first account (the owner's; with invite-only sign-ups, it is the only one until the owner invites people from Settings, Team). Name the team.
2. When asked "Do you have a toolkit?", choose Yes and enter the toolkit's public address and `TOOLKIT_API_KEY`. The buyer copies the key from the settings file (`deploy/.env`, or `stack/.env` for the desktop app) themselves.
3. Under Builder, Steps, open Video Thumbnail, give it a link to a short video and press Run step. Jobs shows it Done within seconds. If it stays Running, the toolkit cannot reach `CONVEX_SITE_URL/toolkit/webhook`.

### Tell the buyer what to open and how to look after it

- **Open:** the dashboard's address, in a browser or in the desktop app (Connect, the same address). Teammates open the same address once invited.
- **Stop:** `docker compose -f deploy/compose.yml --env-file deploy/.env stop`; `up -d` starts it again. For the desktop app, run it in the app's `stack` folder: the docs do not say that quitting the app stops the stack, and Docker restarts its services by itself (`restart: unless-stopped`).
- **Update:** desktop app: Run one on this computer, then **Update** (downloads the newest programs, restarts them and sets up the backend again; settings and data stay); the app updates itself. Compose: `git pull`, then `docker compose -f deploy/compose.yml --env-file deploy/.env pull`, `... up -d`, and `... run --rm setup` from the same commit. On a machine you rely on, pin the images to a `sha-<commit>` tag, as in [Updating](self-hosting.md#updating).
- **Back up:** desktop app: a backup is made each day in Documents, `Takewon Backups`, and **Back up now** is in the tray. Compose: see [Backups](self-hosting.md#backups). Videos live in the bucket, not in backups.
- **Uninstall:** back up first. Then `docker compose -f deploy/compose.yml --env-file deploy/.env down -v` removes the containers and deletes the database, the agent's memory and the queue; without `-v` the data stays. `docker image prune -a` removes the downloaded programs (about 9 GB) and every other unused image on that machine. Then remove the desktop app (Mac: drag it from Applications to the Bin; Windows: Settings, Apps, Installed apps; Linux: the package manager) or delete the clone. On a server, cancel the plan with the provider once the backup is copied off. Files in the bucket stay until the buyer deletes them there.
