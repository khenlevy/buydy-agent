#!/bin/bash
# Buydy agent one-line installer for macOS on Apple silicon:
#   curl -fsSL https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.sh | bash
# Single job: put the system tools in place (Homebrew, Node 24, Ollama), download the
# release file for this Mac, check its checksum, and hand over to installAgent.js. Run it again
# at any time; every step skips what is already there.
set -euo pipefail

REPO_RAW="https://raw.githubusercontent.com/khenlevy/buydy-agent/main"
PLATFORM="darwin-arm64"

say() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nBuydy agent install stopped: %s\n' "$1" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "this installer is for macOS. On Windows, use install.ps1."
[ "$(uname -m)" = "arm64" ] || fail "this Mac has an Intel chip; the agent needs Apple silicon."
# Ollama and Homebrew's current builds need macOS 14 (Sonoma) or newer.
MACOS_MAJOR="$(sw_vers -productVersion | cut -d. -f1)"
[ "$MACOS_MAJOR" -ge 14 ] || fail "this Mac runs macOS $(sw_vers -productVersion); the agent needs macOS 14 (Sonoma) or newer. Update macOS in System Settings, then paste the line again."

# `curl | bash` takes up stdin, so questions read from the terminal itself. Homebrew's installer
# without a terminal runs non-interactive: it cannot ask for the Mac password and stops on a new Mac.
TTY_IN=/dev/null
if (: </dev/tty) 2>/dev/null; then TTY_IN=/dev/tty; fi

if [ ! -x /opt/homebrew/bin/brew ]; then
  [ "$TTY_IN" = /dev/tty ] || fail "Homebrew is missing and this window cannot ask for your Mac password. Open Terminal and paste the line there."
  say "Installing Homebrew, the tool that installs the rest."
  printf '%s\n' "    When it asks, press Return, then type your Mac password (nothing shows as you type)" \
    "    and press Return. It may also install Apple's developer tools; that can take 10 minutes."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" </dev/tty \
    || fail "Homebrew did not install. Read the lines above, then paste the same line again."
  say "Homebrew is installed. Skip its \"Next steps\": this installer does them for you."
fi
eval "$(/opt/homebrew/bin/brew shellenv)"

say "Installing Node.js 24 and Ollama"
# Only what this installer adds is recorded, so Uninstall removes it and leaves the rest alone.
ADDED=""
for formula in node@24 ollama; do
  if ! brew list --formula "$formula" >/dev/null 2>&1; then
    # brew also exits non-zero when it installed the tool but could not link it, because another
    # copy of npm or ollama is already there. The agent uses the unlinked path, so only a missing
    # formula is a failure.
    brew install "$formula" </dev/null || brew list --formula "$formula" >/dev/null 2>&1 \
      || fail "Homebrew could not install $formula."
    ADDED="$ADDED $formula"
  fi
done
NODE="$(brew --prefix node@24)/bin/node"
brew services start ollama </dev/null >/dev/null

say "Downloading the Buydy agent"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
curl -fsSL "$REPO_RAW/release.json" -o "$WORK/release.json"
read -r URL SHA256 MODEL < <("$NODE" -e '
  const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  const a = (m.assets || {})[process.argv[2]];
  if (!a) { console.error("This release has no build for " + process.argv[2] + "."); process.exit(1); }
  console.log(a.url + " " + a.sha256 + " " + (m.model || "qwen3.5:9b"));
' "$WORK/release.json" "$PLATFORM")
# The model is about 8 GB the first time; the agent and its tools add a few more.
NEED_GB=3
[ -f "$HOME/.ollama/models/manifests/registry.ollama.ai/library/${MODEL%%:*}/${MODEL#*:}" ] || NEED_GB=15
FREE_GB=$(( $(df -k "$HOME" | awk 'NR==2 {print $4}') / 1048576 ))
[ "$FREE_GB" -ge "$NEED_GB" ] \
  || fail "this Mac has ${FREE_GB} GB free and the install needs about ${NEED_GB} GB. Free some space, then paste the line again."
curl -fSL --progress-bar "$URL" -o "$WORK/release.tar.gz"
echo "$SHA256  $WORK/release.tar.gz" | shasum -a 256 -c - >/dev/null \
  || fail "the download does not match its checksum. Nothing was installed."
mkdir "$WORK/release"
tar -xzf "$WORK/release.tar.gz" -C "$WORK/release"

say "Installing the agent and the local model (the model is a few GB the first time)"
"$NODE" "$WORK/release/packages/server/se-agent-update/bin/linkWorkspaces.js" "$WORK/release"
BUYDY_ADDED_TOOLS="brew:${ADDED# }" "$NODE" "$WORK/release/apps/app-agent-cron/src/install/installAgent.js" <"$TTY_IN"
# installAgent.js once exited 0 without installing (it did not see it was started directly).
INSTALL_HOME="${BUYDY_AGENT_INSTALL:-$HOME/.buydy-agent}"
[ -e "$INSTALL_HOME/current" ] || fail "the agent was not installed ($INSTALL_HOME/current is missing)."
