#!/bin/sh
# Build phase of the app. Copies the Node.js project into the app and embeds its
# native addons.
set -e

# The directory of the Podfile, or of the Xcode project in apps without CocoaPods.
if [ -n "$PODS_ROOT" ]; then
  export NODEJS_MOBILE_IOS_DIR="$PODS_ROOT/.."
else
  export NODEJS_MOBILE_IOS_DIR="$SRCROOT"
fi

# Xcode does not use the PATH of the terminal. These files are how React Native
# apps tell it where Node.js is.
for env_file in "$NODEJS_MOBILE_IOS_DIR/.xcode.env" "$NODEJS_MOBILE_IOS_DIR/.xcode.env.local"; do
  if [ -f "$env_file" ]; then
    . "$env_file"
  fi
done

if [ -z "$NODE_BINARY" ] || [ ! -x "$NODE_BINARY" ]; then
  NODE_BINARY=""
  for candidate in \
    "$(command -v node || true)" \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    "$HOME/.volta/bin/node" \
    "$HOME/.asdf/shims/node" \
    "$HOME/.local/share/mise/shims/node" \
    "$HOME"/.nvm/versions/node/*/bin/node; do
    if [ -x "$candidate" ]; then
      NODE_BINARY="$candidate"
      break
    fi
  done
fi

if [ -z "$NODE_BINARY" ]; then
  echo "error: Node.js was not found. Run this in the ios directory: echo \"export NODE_BINARY=\$(command -v node)\" > .xcode.env.local"
  exit 1
fi

"$NODE_BINARY" "$NODEJS_MOBILE_PACKAGE_DIR/scripts/package-project.js" ios
