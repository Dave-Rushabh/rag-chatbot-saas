#!/usr/bin/env bash
# In a codespace, the main disk is too small for the Ollama image (8.6 GB unpacked) and the
# models. /tmp is a much larger disk, so Docker keeps its images there, inside a disk file of
# its own: /tmp has access rules (ACLs) that stop containers from reading their own files.
# The data that must stay (database, files, models) goes to /workspaces/.plugsy-data instead,
# see compose.codespaces.yaml. /tmp may be emptied when the codespace stops. Then the next
# start downloads the images again.
set -euo pipefail
[ -n "${CODESPACES:-}" ] || exit 0

mkdir -p /workspaces/.plugsy-data/postgres /workspaces/.plugsy-data/ollama /workspaces/.plugsy-data/files

image=/tmp/docker-disk.img
target=/mnt/docker-data
if [ "$(df --output=avail -k /tmp | tail -1)" -le "$(df --output=avail -k / | tail -1)" ]; then
  exit 0 # no larger disk here
fi
current=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)
if [ "$current" = "$target" ] && mountpoint -q "$target"; then exit 0; fi

echo "Moving Docker's storage to the larger disk"
sudo pkill -x dockerd || true
for _ in $(seq 30); do pgrep -x dockerd >/dev/null || break; sleep 1; done
if ! mountpoint -q "$target"; then
  sudo mkdir -p "$target"
  if [ ! -f "$image" ]; then
    sudo truncate -s 80G "$image" # takes space only as it fills
    sudo mkfs.ext4 -q -F "$image"
  fi
  sudo mount -o loop "$image" "$target"
fi
sudo mkdir -p /etc/docker
echo "{\"data-root\": \"$target\"}" | sudo tee /etc/docker/daemon.json >/dev/null
# The old storage on the small disk holds only downloaded images. It is a mount point itself.
sudo find /var/lib/docker -mindepth 1 -maxdepth 1 -exec rm -rf {} +
sudo sh -c 'nohup dockerd > /tmp/dockerd.log 2>&1 &'
for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info --format 'Docker keeps its images in {{.DockerRootDir}}'
