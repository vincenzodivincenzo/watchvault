#!/bin/zsh
# Render src/logo.svg into every app icon size.
# macOS icons sit on a 1024 canvas with ~10% margin and a soft shadow, so the
# tile is drawn at 824px centred; `tauri icon` then writes icns/ico/png sizes.
set -e
root=${0:A:h:h}
work=$(mktemp -d)
cp "$root/src/logo.svg" "$work/logo.svg"
cat > "$work/icon.html" <<'HTML'
<!doctype html><html><body style="margin:0;width:1024px;height:1024px;background:transparent;display:grid;place-items:center">
<img src="logo.svg" width="824" height="824" style="filter:drop-shadow(0 18px 24px rgba(40,20,120,.35))">
</body></html>
HTML
"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" --headless --disable-gpu \
  --allow-file-access-from-files --hide-scrollbars --default-background-color=00000000 \
  --window-size=1024,1024 --force-device-scale-factor=1 \
  --screenshot="$work/icon.png" "file://$work/icon.html" >/dev/null 2>&1
cd "$root"
npx tauri icon "$work/icon.png"
rm -rf "$work"
