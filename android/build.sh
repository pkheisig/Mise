#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-36/android.jar"
keys=${MISE_KEYS:-"$HOME/.config/mise/android"}
out=${MISE_APK_OUT:-"$HOME/.local/share/mise/android"}
version=$(cat version)
[[ "$version" =~ ^[1-9][0-9]*$ ]]
mkdir -p "$out"
tmp=$(mktemp -d "$out/build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp"/{classes,res/drawable-nodpi}
cp ../public/512.png "$tmp/res/drawable-nodpi/icon.png"
"$tools/aapt2" compile --dir "$tmp/res" -o "$tmp/res.zip"
"$tools/aapt2" link -A assets -I "$platform" --manifest AndroidManifest.xml --version-code "$version" \
  --version-name "1.$version" "$tmp/res.zip" -o "$tmp/base.apk"
javac --release 11 -classpath "$platform" -d "$tmp/classes" src/*.java
"$tools/d8" --min-api 26 --lib "$platform" --output "$tmp" "$tmp"/classes/dev/pkheisig/mise/*.class
(cd "$tmp"; zip -q base.apk classes.dex)
"$tools/zipalign" -f 4 "$tmp/base.apk" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$keys/mise.p12" --ks-key-alias mise --ks-pass "file:$keys/pass" \
  --v4-signing-enabled false --out "$tmp/mise.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$tmp/mise.apk"
hash=$(shasum -a 256 "$tmp/mise.apk" | awk '{print $1}')
printf '{"versionCode":%s,"sha256":"%s"}\n' "$version" "$hash" >"$tmp/latest.json"
mv "$tmp/mise.apk" "$tmp/latest.json" "$out/"
echo "Built Mise 1.$version"
