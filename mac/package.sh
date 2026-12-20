#!/bin/bash
# Turns a release build (bash mac/build.sh --release) into the files of a GitHub release, in mac/build/dist:
#   Taste.dmg               what people download from the website
#   Taste-<version>.tar.xz  what the app downloads to update itself
#   appcast.xml             the update feed, signed, listing that archive with its signature
#   SHA256SUMS.txt          checksums of the three
#   notes.md                the release notes
#
# The update key: SPARKLE_ED_PRIVATE_KEY holds it in CI; on a Mac it is read from the login keychain.
# Without a Developer ID, the app is signed with Taste's own certificate, so every release has the same
# identity and macOS keeps the permissions people gave it (Accessibility and the rest) across updates:
#   SELF_SIGN_IDENTITY      the name of that identity in the keychain ("Taste Code Signing")
# Signing with a Developer ID and notarizing happen only when these are set, and are skipped otherwise:
#   SIGN_IDENTITY           the name of a Developer ID Application identity in the keychain
#   NOTARY_KEY, NOTARY_KEY_ID, NOTARY_ISSUER
#                           an App Store Connect API key (.p8 file path, its ID and issuer) for notarytool
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(dirname "$here")"
source "$here/vendor.sh"
app="$here/build/Taste.app"
dist="$here/build/dist"
sparkle="$here/build/cache/sparkle-$SPARKLE_VERSION"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
tag="v$version"

[ -x "$sparkle/bin/generate_appcast" ] || { echo "Build the release app first: bash mac/build.sh --release" >&2; exit 1; }
/usr/libexec/PlistBuddy -c 'Print :SUFeedURL' "$app/Contents/Info.plist" >/dev/null 2>&1 || { echo "$app is not a release build" >&2; exit 1; }
rm -rf "$dist"
mkdir -p "$dist/updates"

notarize() {
  [ -n "${NOTARY_KEY:-}" ] || return 0
  xcrun notarytool submit "$1" --key "$NOTARY_KEY" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER" --wait --timeout 30m
}

if [ -z "${SIGN_IDENTITY:-}" ] && [ -n "${SELF_SIGN_IDENTITY:-}" ]; then
  # Only the app: node and Sparkle keep the signatures they came with, as in the ad-hoc build.
  codesign --force --sign "$SELF_SIGN_IDENTITY" "$app"
  codesign --verify --deep --strict "$app"
  codesign -d -r- "$app" 2>&1 | grep -q 'certificate leaf' || { echo "The app's identity does not name its certificate" >&2; exit 1; }
fi

if [ -n "${SIGN_IDENTITY:-}" ]; then
  # Inside out, with the hardened runtime and a secure timestamp, as notarization asks.
  sign() { codesign --force --timestamp --options runtime --sign "$SIGN_IDENTITY" "$@"; }
  find "$app/Contents/Resources/taste/node_modules" -type f -perm -u+x -exec sh -c 'file -b "$1" | grep -q Mach-O' _ {} \; -print |
    while read -r bin; do sign "$bin"; done
  sign --entitlements "$here/node.entitlements" "$app/Contents/Helpers/node"
  fw="$app/Contents/Frameworks/Sparkle.framework/Versions/B"
  sign "$fw/XPCServices/Installer.xpc"
  sign --preserve-metadata=entitlements "$fw/XPCServices/Downloader.xpc"
  sign "$fw/Autoupdate"
  sign "$fw/Updater.app"
  sign "$app/Contents/Frameworks/Sparkle.framework"
  sign "$app"
  codesign --verify --deep --strict "$app"
  if [ -n "${NOTARY_KEY:-}" ]; then
    ditto -c -k --keepParent "$app" "$dist/notarize.zip"
    notarize "$dist/notarize.zip"
    xcrun stapler staple "$app"
    rm "$dist/notarize.zip"
  fi
fi

# The update, as small as it gets. Extended attributes stay out: the signature lives in the bundle's own files.
(cd "$(dirname "$app")" && COPYFILE_DISABLE=1 tar --no-mac-metadata --no-xattrs --no-acls \
  --options xz:compression-level=9,xz:threads=0 -cJf "$dist/updates/Taste-$version.tar.xz" Taste.app)

# The download: the app and a link to Applications, to drag it onto.
stage="$here/build/dmg"
rm -rf "$stage" && mkdir -p "$stage"
ditto --norsrc --noextattr --noacl "$app" "$stage/Taste.app"
ln -s /Applications "$stage/Applications"
for try in 1 2 3; do
  hdiutil create -quiet -volname Taste -srcfolder "$stage" -fs HFS+ -format ULMO -ov "$dist/Taste.dmg" && break
  [ "$try" = 3 ] && exit 1
  sleep 5
done
rm -rf "$stage"
if [ -n "${SIGN_IDENTITY:-}" ]; then
  codesign --force --timestamp --sign "$SIGN_IDENTITY" "$dist/Taste.dmg"
  if [ -n "${NOTARY_KEY:-}" ]; then
    notarize "$dist/Taste.dmg"
    xcrun stapler staple "$dist/Taste.dmg"
  fi
fi

# Release notes: the commits since the last release, in the app's update window and on GitHub.
previous="$(git -C "$repo" describe --tags --abbrev=0 --match 'v*' "$tag^" 2>/dev/null || true)"
if [ -n "$previous" ]; then
  subjects="$(git -C "$repo" log --no-merges --format='%s' "$previous..HEAD" | head -40)"
else
  subjects="The first release of the Mac app you can download."
fi
{
  echo "<ul>"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    line="${line//&/&amp;}"; line="${line//</&lt;}"; line="${line//>/&gt;}"
    echo "<li>$line</li>"
  done <<<"$subjects"
  echo "</ul>"
} >"$dist/updates/Taste-$version.html"

# The feed, signed: the app refuses a feed or an update that the update key did not sign.
appcast=("$sparkle/bin/generate_appcast" --download-url-prefix "$REPO_URL/releases/download/$tag/" --link "$REPO_URL"
  --embed-release-notes --maximum-versions 1 --maximum-deltas 0)
if [ -n "${SPARKLE_ED_PRIVATE_KEY:-}" ]; then
  printf '%s' "$SPARKLE_ED_PRIVATE_KEY" | "${appcast[@]}" --ed-key-file - "$dist/updates"
else
  "${appcast[@]}" --account "${SPARKLE_ACCOUNT:-taste-updates}" "$dist/updates"
fi
grep -q 'sparkle-signatures' "$dist/updates/appcast.xml" || { echo "The appcast is not signed" >&2; exit 1; }
mv "$dist/updates/appcast.xml" "$dist/updates/Taste-$version.tar.xz" "$dist/"
rm -rf "$dist/updates" "$dist/old_updates"

{
  echo "## What changed"
  echo
  sed 's/^/- /' <<<"$subjects"
  echo
  echo "## Install"
  echo
  echo "Download **Taste.dmg**, open it and drag Taste to Applications. Taste updates itself after that."
  if [ -z "${NOTARY_KEY:-}" ]; then
    echo
    echo "This build is not notarized by Apple. The first time you open it, macOS stops it: open"
    echo "**System Settings, Privacy & Security** and choose **Open Anyway** next to Taste."
  fi
  echo
  echo "Check a download with \`shasum -a 256 -c SHA256SUMS.txt\`, or with \`gh attestation verify Taste.dmg -R medpar/taste\`."
} >"$dist/notes.md"

(cd "$dist" && shasum -a 256 Taste.dmg "Taste-$version.tar.xz" appcast.xml >SHA256SUMS.txt)
ls -lh "$dist"
