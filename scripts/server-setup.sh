#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu server. Run as the normal user (not root).
set -euo pipefail

echo "==> Updating packages"
sudo apt-get update -y
sudo apt-get upgrade -y

echo "==> Installing Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER"

echo "==> Creating 2 GB swap (helps on small servers)"
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "==> Enabling automatic security updates"
sudo apt-get install -y unattended-upgrades

echo "==> Done. Log out and back in so the docker group applies, then run: docker compose version"