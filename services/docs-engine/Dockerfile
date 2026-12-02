# syntax=docker/dockerfile:1.7
#
# Formy docs-engine: stateless document service (PDF/DOCX/DOC) for the
# Document Studio. Build context is this directory:
#
#   docker buildx build --platform linux/arm64,linux/amd64 \
#     -t formy-docs-engine services/docs-engine
#
# Listens on :8080 as a non-root user. Health: GET /healthz.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

# LibreOffice Writer (headless, no GUI, no Java) for DOC->DOCX and DOCX->PDF,
# qpdf for structural checks, poppler-utils for pdffonts/pdftoppm, and the
# font set the renderer and the QA gate rely on. tini reaps LibreOffice's
# child processes and forwards signals.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui \
      fonts-noto-core \
      fonts-liberation \
      fonts-dejavu-core \
      fonts-opensymbol \
      fontconfig \
      qpdf \
      poppler-utils \
      tini \
 && fc-cache -f \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /srv/docs-engine

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# A pre-initialised LibreOffice profile. Every conversion copies it into its
# own throwaway -env:UserInstallation directory, which keeps concurrent calls
# isolated without paying LibreOffice's first-start cost on each one.
RUN mkdir -p /opt/lo-profile \
 && (timeout 180 soffice --headless --norestore --nologo --nodefault \
        --terminate_after_init "-env:UserInstallation=file:///opt/lo-profile" \
     || echo "LibreOffice profile warm-up skipped; profiles are created per call") \
 && chmod -R a+rX /opt/lo-profile

COPY app ./app

RUN useradd --system --uid 10001 --user-group --create-home --home-dir /home/docs docs

USER 10001:10001
ENV HOME=/home/docs \
    PORT=8080 \
    DOCS_ENGINE_LO_PROFILE_TEMPLATE=/opt/lo-profile

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-m", "app.healthcheck"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python", "-m", "app.serve"]
