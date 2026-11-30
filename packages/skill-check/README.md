# Skill check

The service behind the Agent page's skill check. It runs
[NVIDIA SkillSpector](https://github.com/NVIDIA/skillspector) (Apache-2.0) on a skill's
text files and answers with its JSON report. Takewon's own check
(`packages/automation-core/src/skill-check.ts`) always runs too; this adds SkillSpector's
71 patterns and its 0 to 100 risk score.

- `POST /scan` with `Authorization: Bearer $SKILL_CHECK_TOKEN` and
  `{"files": [{"path": "SKILL.md", "content": "..."}]}`. Scripts are never sent.
- `GET /health`.

It runs the static checks only (`--no-llm`): no key, and nothing leaves the server.

Image: `ghcr.io/<owner>/takewon-skill-check`, built for amd64 and arm64 by
`.github/workflows/skill-check-image.yml`. Run it next to the backend and set
`SKILL_CHECK_URL` and `SKILL_CHECK_TOKEN` on the Convex backend (docs/self-hosting.md).

Tests: `python -m unittest` in this folder.
