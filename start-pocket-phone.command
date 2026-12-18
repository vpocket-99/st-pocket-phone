#!/bin/zsh
# Pocket Phone has no server plugin dependency.
set -eu
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
cd "${SILLYTAVERN_HOME:-$HOME/SillyTavern}"
export NODE_ENV=production
exec node server.js --listen=false --browserLaunchEnabled=false
