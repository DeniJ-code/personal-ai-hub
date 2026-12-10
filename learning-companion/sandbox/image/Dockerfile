# Übungsumgebung für die Sandbox: klein, ohne Netz benutzt, Benutzer "lernen" (kein root).
# Bauen: docker build -t lern-assistent-sandbox:1 sandbox/image
FROM debian:stable-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git bash coreutils nano less procps util-linux ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 1000 --shell /bin/bash lernen
USER lernen
WORKDIR /home/lernen
ENV HOME=/home/lernen TERM=xterm-256color LANG=C.UTF-8
CMD ["sleep", "infinity"]
