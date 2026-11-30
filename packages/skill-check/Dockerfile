# The skill-check service: NVIDIA SkillSpector (Apache-2.0) behind POST /scan.
# Built by .github/workflows/skill-check-image.yml, never on the server that runs it.
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PORT=8080

# Pinned: a new SkillSpector can change its report, which Takewon reads
# (packages/automation-core/src/skill-check.ts, mergeScanner).
RUN pip install skillspector==2.13.7 && useradd --system --uid 10001 --home /app check

WORKDIR /app
COPY server.py ./

USER check
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/health')"
CMD ["python", "server.py"]
