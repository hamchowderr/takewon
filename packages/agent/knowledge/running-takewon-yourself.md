---
description: Hosted or self-hosted, what it takes to run takewon on your own computer or server, and the licence.
---

# Running takewon yourself

**Hosted** under the team name means takewon runs this copy for you: nothing to install,
and the media work is done on takewon's own toolkit. **Self-hosted** means the team runs its
own copy.

takewon also runs on your own computer, or on a server you own:

- **What it needs**: a machine that stays on while automations run, such as an always-on
  Mac Mini, a Windows or Linux PC, or a rented Linux server, with Docker. It runs four
  services: the dashboard, its backend, the agent server and the NCA Toolkit, which does the
  media work. Your own toolkit and storage bucket can be used instead of takewon's.
- **How**: the self-hosting guide walks through it step by step:
  https://github.com/hamchowderr/takewon/blob/main/docs/self-hosting.md. An AI coding agent
  can do the install for you by following
  https://github.com/hamchowderr/takewon/blob/main/docs/install-with-ai.md.
- **The licence**: takewon is source-available, not open source. Anyone can read the code,
  change it and run it for their own business or for personal use under the Sustainable Use
  License. The paid features (in files marked `.paid`) need a licence key or a hosted plan
  to use in production. The NCA Toolkit is a separate program under its own open-source
  licence (GPL-2.0). Details: https://github.com/hamchowderr/takewon/blob/main/docs/licensing.md.
- **A key**: a self-hosted copy enters its licence key under Settings, Plan & Usage.

When someone asks whether they can run takewon themselves, answer from this page and link
the guide and the licence. Never say that no server is needed: the machine running it must
be on for automations to run.
