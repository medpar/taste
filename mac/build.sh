#!/bin/bash
# Builds Taste.app with the Swift compiler that ships with Xcode. No Xcode project needed.
#   bash mac/build.sh            build into mac/build/Taste.app
#   bash mac/build.sh --install  also copy it to /Applications
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(dirname "$here")"
out="$here/build"
app="$out/Taste.app"
node="$(command -v node)"
version="$(node -p "require('$repo/package.json').version")"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out/Taste.iconset"

swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
  -framework AppKit -framework WebKit \
  "$here"/Sources/*.swift -o "$app/Contents/MacOS/Taste"

swiftc -O -swift-version 5 "$here/icon.swift" -o "$out/icon"
"$out/icon" "$out/Taste.iconset"
iconutil -c icns "$out/Taste.iconset" -o "$app/Contents/Resources/Taste.icns"

# The canvas runtime travels inside the app, so the app never reads its own code from the folder it was
# built in. Built in Documents, it would otherwise need access to Documents just to start.
runtime="$app/Contents/Resources/taste"
mkdir -p "$runtime"
cp -R "$repo/bin" "$repo/src" "$repo/ui" "$repo/package.json" "$runtime/"
[ -d "$repo/node_modules" ] && cp -R "$repo/node_modules" "$runtime/"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Taste</string>
  <key>CFBundleDisplayName</key><string>Taste</string>
  <key>CFBundleIdentifier</key><string>design.taste.canvas</string>
  <key>CFBundleExecutable</key><string>Taste</string>
  <key>CFBundleIconFile</key><string>Taste</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.graphics-design</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>CFBundleDocumentTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeName</key><string>Folder</string>
      <key>CFBundleTypeRole</key><string>Viewer</string>
      <key>LSItemContentTypes</key><array><string>public.folder</string></array>
    </dict>
  </array>
  <key>NSDocumentsFolderUsageDescription</key><string>Taste reads and writes the design files in your project's taste folder.</string>
  <key>NSDesktopFolderUsageDescription</key><string>Taste reads and writes the design files in your project's taste folder.</string>
  <key>NSDownloadsFolderUsageDescription</key><string>Taste reads and writes the design files in your project's taste folder.</string>
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>TasteNode</key><string>$node</string>
  <key>TasteCLI</key><string>$repo/bin/taste.js</string>
</dict>
</plist>
PLIST

# An ad-hoc signature is enough to run on the Mac that built it.
codesign --force --deep --sign - "$app" >/dev/null 2>&1
echo "Built $app"

if [ "${1:-}" = "--install" ]; then
  dest="/Applications/Taste.app"
  [ -w /Applications ] || dest="$HOME/Applications/Taste.app"
  mkdir -p "$(dirname "$dest")"
  rm -rf "$dest"
  cp -R "$app" "$dest"
  # Finder and the Dock cache an app's icon: register the new copy and restart the Dock so they show this one.
  touch "$dest"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$dest" || true
  killall Dock 2>/dev/null || true
  echo "Installed $dest"
  pgrep -qf "$dest/Contents/MacOS/Taste" && echo "Quit and reopen Taste to run this build."
fi
