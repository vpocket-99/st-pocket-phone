#!/bin/zsh
# Enable the local voice adapter for this run without changing config.yaml.
set -eu
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
cd "${SILLYTAVERN_HOME:-$HOME/SillyTavern}"
export NODE_ENV=production
export SILLYTAVERN_ENABLESERVERPLUGINS=true
export SILLYTAVERN_ENABLESERVERPLUGINSAUTOUPDATE=false
exec node server.js --listen=false --browserLaunchEnabled=false
