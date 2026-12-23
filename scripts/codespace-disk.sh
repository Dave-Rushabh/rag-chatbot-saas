#!/usr/bin/env bash
# In a codespace, the main disk is too small for the Ollama image (8.6 GB unpacked) and the
# models. /tmp is a much larger disk, so Docker keeps its images there. The data that must stay
# (database, files, models) goes to /workspaces/.plugsy-data instead, see compose.codespaces.yaml.
# /tmp may be emptied when the codespace stops. Then the next start downloads the images again.
set -euo pipefail
[ -n "${CODESPACES:-}" ] || exit 0

mkdir -p /workspaces/.plugsy-data/postgres /workspaces/.plugsy-data/ollama /workspaces/.plugsy-data/files

target=/tmp/docker
current=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)
[ "$current" = "$target" ] && exit 0
if [ "$(df --output=avail -k /tmp | tail -1)" -le "$(df --output=avail -k / | tail -1)" ]; then
  exit 0 # no larger disk here
fi

echo "Moving Docker's storage to the larger disk at $target"
sudo mkdir -p /etc/docker "$target"
# /tmp has default access rules (ACLs) that new folders inherit. They stop containers from
# reading their own files, so the folder must have none.
sudo setfacl --remove-all --remove-default "$target" 2>/dev/null || true
sudo chmod 711 "$target"
echo "{\"data-root\": \"$target\"}" | sudo tee /etc/docker/daemon.json >/dev/null
sudo pkill -x dockerd || true
for _ in $(seq 30); do pgrep -x dockerd >/dev/null || break; sleep 1; done
# The old storage on the small disk holds only downloaded images. It is a mount point itself.
sudo find /var/lib/docker -mindepth 1 -maxdepth 1 -exec rm -rf {} +
sudo sh -c 'nohup dockerd > /tmp/dockerd.log 2>&1 &'
for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info --format 'Docker keeps its images in {{.DockerRootDir}}'
