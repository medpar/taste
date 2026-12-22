#!/bin/bash
# Builds Taste.app with the Swift compiler that ships with Xcode. No Xcode project needed.
#   bash mac/build.sh            build into mac/build/Taste.app, for this Mac, running the node it was built with
#   bash mac/build.sh --install  also copy it to /Applications
#   bash mac/build.sh --release  the app people download: Apple silicon and Intel, with its own node, Sparkle
#                                for updates, and only committed files, with no path of this Mac in it
# TASTE_VERSION overrides the version, to try an update locally. package.sh turns a release build into the
# files of a GitHub release.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(dirname "$here")"
out="$here/build"
app="$out/Taste.app"
release=false
install=false
for arg in "$@"; do
  case "$arg" in
    --release) release=true ;;
    --install) install=true ;;
    *) echo "Unknown option $arg" >&2; exit 1 ;;
  esac
done
version="${TASTE_VERSION:-$(node -p "require('$repo/package.json').version")}"

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$out/Taste.iconset"

swiftc -O -swift-version 5 "$here/icon.swift" -o "$out/icon"
"$out/icon" "$out/Taste.iconset"
iconutil -c icns "$out/Taste.iconset" -o "$app/Contents/Resources/Taste.icns"

# The canvas runtime travels inside the app, so the app never reads its own code from the folder it was
# built in. Built in Documents, it would otherwise need access to Documents just to start.
runtime="$app/Contents/Resources/taste"
mkdir -p "$runtime"

if $release; then
  source "$here/vendor.sh"
  cache="$out/cache"
  sparkle="$cache/sparkle-$SPARKLE_VERSION"
  fetch "https://github.com/sparkle-project/Sparkle/releases/download/$SPARKLE_VERSION/Sparkle-$SPARKLE_VERSION.tar.xz" "$SPARKLE_SHA256" "$cache/Sparkle-$SPARKLE_VERSION.tar.xz"
  fetch "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-arm64.tar.xz" "$NODE_ARM64_SHA256" "$cache/node-v$NODE_VERSION-darwin-arm64.tar.xz"
  fetch "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-x64.tar.xz" "$NODE_X64_SHA256" "$cache/node-v$NODE_VERSION-darwin-x64.tar.xz"
  if [ ! -d "$sparkle/Sparkle.framework" ]; then
    mkdir -p "$sparkle"
    tar -xJf "$cache/Sparkle-$SPARKLE_VERSION.tar.xz" -C "$sparkle"
  fi

  # One binary for both kinds of Mac. Paths of the machine that builds it are mapped away.
  for arch in arm64 x86_64; do
    swiftc -O -swift-version 5 -target "$arch-apple-macos13.0" -file-prefix-map "$repo=taste" \
      -F "$sparkle" -framework Sparkle -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
      -framework AppKit -framework WebKit "$here"/Sources/*.swift -o "$out/Taste-$arch"
  done
  lipo -create "$out/Taste-arm64" "$out/Taste-x86_64" -output "$app/Contents/MacOS/Taste"
  rm "$out/Taste-arm64" "$out/Taste-x86_64"
  mkdir -p "$app/Contents/Frameworks"
  ditto "$sparkle/Sparkle.framework" "$app/Contents/Frameworks/Sparkle.framework"

  # Node, as its release team signed it: both slices keep their signature inside the universal file.
  mkdir -p "$app/Contents/Helpers" "$app/Contents/Resources/licenses"
  for arch in arm64 x64; do
    tar -xJf "$cache/node-v$NODE_VERSION-darwin-$arch.tar.xz" -C "$cache" "node-v$NODE_VERSION-darwin-$arch/bin/node" "node-v$NODE_VERSION-darwin-$arch/LICENSE"
  done
  lipo -create "$cache/node-v$NODE_VERSION-darwin-arm64/bin/node" "$cache/node-v$NODE_VERSION-darwin-x64/bin/node" -output "$app/Contents/Helpers/node"
  cp "$cache/node-v$NODE_VERSION-darwin-arm64/LICENSE" "$app/Contents/Resources/licenses/node.txt"
  cp "$sparkle/LICENSE" "$app/Contents/Resources/licenses/sparkle.txt"

  # Only what is committed, never a file that happens to sit in this folder, and esbuild for both kinds of Mac.
  # Install scripts never run: esbuild's binary comes from its platform package, checked against the lockfile.
  git -C "$repo" archive HEAD bin src ui LICENSE package.json package-lock.json | tar -x -C "$runtime"
  (cd "$runtime" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os=darwin --cpu=arm64 >/dev/null)
  intel="$out/intel-modules"
  rm -rf "$intel" && mkdir -p "$intel"
  cp "$runtime/package.json" "$runtime/package-lock.json" "$intel/"
  (cd "$intel" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os=darwin --cpu=x64 >/dev/null)
  cp -R "$intel/node_modules/@esbuild/darwin-x64" "$runtime/node_modules/@esbuild/"
  rm -rf "$intel" "$runtime/package-lock.json"

  read -r -d '' extra <<KEYS || true
  <key>SUFeedURL</key><string>$FEED_URL</string>
  <key>SUPublicEDKey</key><string>$SPARKLE_PUBLIC_KEY</string>
  <key>SUEnableAutomaticChecks</key><true/>
  <key>SUAutomaticallyUpdate</key><true/>
  <key>SUScheduledCheckInterval</key><integer>86400</integer>
  <key>SUEnableSystemProfiling</key><false/>
  <key>SURequireSignedFeed</key><true/>
  <key>SURequireFeedBundleIdentifier</key><true/>
  <key>SUVerifyUpdateBeforeExtraction</key><true/>
  <key>SUAllowsPackageUpdates</key><false/>
  <key>SUAllowsKeyRotationBeforeExtraction</key><false/>
  <key>SUEnableJavaScript</key><false/>
KEYS
else
  swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
    -framework AppKit -framework WebKit \
    "$here"/Sources/*.swift -o "$app/Contents/MacOS/Taste"
  cp -R "$repo/bin" "$repo/src" "$repo/ui" "$repo/LICENSE" "$repo/package.json" "$runtime/"
  [ -d "$repo/node_modules" ] && cp -R "$repo/node_modules" "$runtime/"
  # A build from source runs the node it was built with, and has no updater.
  extra="  <key>TasteNode</key><string>$(command -v node)</string>
  <key>TasteCLI</key><string>$repo/bin/taste.js</string>"
fi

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
$extra
</dict>
</plist>
PLIST
plutil -lint -s "$app/Contents/Info.plist"

if $release; then
  # Ad hoc, and only the app itself: node and Sparkle keep the signatures they came with.
  # package.sh signs it again with a Developer ID when the release has one.
  codesign --force --sign - "$app"
  codesign --verify --deep --strict "$app"
  "$app/Contents/Helpers/node" "$runtime/bin/taste.js" help >/dev/null
else
  # With Taste's certificate in the keychain, a build from source keeps the permissions the app was
  # given, as a release does; without it, an ad-hoc signature is enough to run on the Mac that built it.
  codesign --force --deep --sign - "$app" >/dev/null 2>&1
  if security find-identity -p codesigning 2>/dev/null | grep -q '"Taste Code Signing"'; then
    codesign --force --sign "Taste Code Signing" "$app"
  fi
fi
echo "Built $app"

if $install; then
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
