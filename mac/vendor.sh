# What a release of the Mac app carries besides Taste itself, pinned by version and SHA-256, and where it
# looks for updates. Sourced by build.sh and package.sh. To move to a newer Sparkle or Node, change the
# version and its hashes here: Sparkle's are on its GitHub release, Node's in the release's SHASUMS256.txt,
# which is signed by Node's release keys (https://github.com/nodejs/release-keys).

SPARKLE_VERSION=2.11.0
SPARKLE_SHA256=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e

NODE_VERSION=26.15.1
NODE_ARM64_SHA256=6c0bb15defe2f5ce840456c1fbb47a9e53a5783ae6a6da0014b73bb81f0d2d20
NODE_X64_SHA256=ebe87985d5839d0a8e44eadaab59b7beb8c06e5f76edd492c3f00c4859311fc9

# The app checks this signed feed once a day. Updates are signed with the private half of this key, which
# lives only in the maintainer's keychain and in the release environment's secrets on GitHub.
REPO_URL=https://github.com/medpar/taste
FEED_URL=$REPO_URL/releases/latest/download/appcast.xml
SPARKLE_PUBLIC_KEY=Am8kjJDv1PnFnv6QqtwgYWQJfGaX+BnLMptmpKFA++w=

# Downloads $1 to $3 once, and only keeps it when its SHA-256 is $2.
fetch() {
  local url="$1" sum="$2" out="$3"
  if [ -f "$out" ] && echo "$sum  $out" | shasum -a 256 -c --status; then return; fi
  mkdir -p "$(dirname "$out")"
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$out.part" "$url"
  if ! echo "$sum  $out.part" | shasum -a 256 -c --status; then
    rm -f "$out.part"
    echo "Checksum mismatch for $url" >&2
    return 1
  fi
  mv "$out.part" "$out"
}
