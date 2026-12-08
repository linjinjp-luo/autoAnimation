#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
mkdir -p "$HOME/ac13/outputs" "$HOME/ac13/source" "$HOME/ac13/runtime"
cd "$HOME/ac13"
exec > >(tee -a "$HOME/ac13/outputs/deployment.log") 2>&1
cat /etc/os-release
uname -a
sudo cloud-init status --wait
sudo sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources
sudo apt-get update
sudo apt-get install -y --no-install-recommends ca-certificates curl xz-utils ffmpeg
curl -fL --retry 2 https://nodejs.org/dist/v22.16.0/node-v22.16.0-linux-x64.tar.xz -o runtime/node.tar.xz
tar -xJf runtime/node.tar.xz -C runtime
export PATH="$HOME/ac13/runtime/node-v22.16.0-linux-x64/bin:$PATH"
curl -fL --retry 2 https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o /tmp/ac13-google-chrome.deb
sudo apt-get install -y --no-install-recommends /tmp/ac13-google-chrome.deb
export CHROME_PATH=/usr/bin/google-chrome
export VOICEVOX_URL=http://10.0.2.2:50021
node --version
npm --version
ffmpeg -version | head -n 1 || true
ffprobe -version | head -n 1 || true
google-chrome --version
curl --fail --max-time 15 "$VOICEVOX_URL/version"
tar -xzf "$HOME/source.tar.gz" -C source
cd source
npm ci --no-audit --no-fund
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out ../outputs/family-gift.mp4
ffprobe -v error -show_streams -show_format -of json ../outputs/family-gift.mp4 > ../outputs/family-gift.ffprobe.json