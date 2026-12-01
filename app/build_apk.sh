#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANDROID_DIR="$APP_DIR/android"
BUILD_DIR="$ANDROID_DIR/build"
PUBLIC_DIR="$APP_DIR/public"

SDK_ROOT="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-$SDK_ROOT/build-tools/35.0.0}"
PLATFORM_JAR="$SDK_ROOT/platforms/android-35/android.jar"

AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"

KEYSTORE="$ANDROID_DIR/nicprint-debug.keystore"
OUT_APK="$APP_DIR/NICPrint-Mobile.apk"

for bin in "$AAPT2" "$D8" "$ZIPALIGN" "$APKSIGNER" "$PLATFORM_JAR"; do
  if [[ ! -e "$bin" ]]; then
    echo "Missing required Android SDK tool/jar: $bin" >&2
    exit 1
  fi
done

if [[ ! -f "$PUBLIC_DIR/data/nicprint_bundle.json" ]]; then
  echo "Missing $PUBLIC_DIR/data/nicprint_bundle.json — run export_web_bundle.py first." >&2
  exit 1
fi

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"/{res,gen,classes,dex,assets/public,res_compiled}

# Stage assets & launcher icons
cp -R "$PUBLIC_DIR/"* "$BUILD_DIR/assets/public/"
mkdir -p "$ANDROID_DIR/res/mipmap-xxhdpi"
cp "$PUBLIC_DIR/icons/icon-192.png" "$ANDROID_DIR/res/mipmap-xxhdpi/ic_launcher.png"

# 1. Compile resources with aapt2
"$AAPT2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/res_compiled/resources.zip"

# 2. Link manifest + resources + assets -> base APK + R.java
"$AAPT2" link \
  -o "$BUILD_DIR/base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  -A "$BUILD_DIR/assets" \
  --java "$BUILD_DIR/gen" \
  "$BUILD_DIR/res_compiled/resources.zip"

# 3. Compile Java sources -> .class
find "$ANDROID_DIR/src" "$BUILD_DIR/gen" -name "*.java" > "$BUILD_DIR/sources.txt"
javac --release 11 -classpath "$PLATFORM_JAR" -d "$BUILD_DIR/classes" @"$BUILD_DIR/sources.txt"

# 4. Dex classes -> classes.dex
CLASS_FILES=()
while IFS= read -r -d '' f; do
  CLASS_FILES+=("$f")
done < <(find "$BUILD_DIR/classes" -name "*.class" -print0)

"$D8" --min-api 26 --lib "$PLATFORM_JAR" --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

# 5. Add classes.dex into APK archive
cp "$BUILD_DIR/base.apk" "$BUILD_DIR/unsigned.apk"
(cd "$BUILD_DIR/dex" && zip -q "$BUILD_DIR/unsigned.apk" classes.dex)

# 6. Align APK
"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

# 7. Generate local signing keystore if needed and sign APK
if [[ ! -f "$KEYSTORE" ]]; then
  keytool -genkeypair -v -keystore "$KEYSTORE" -alias nicprint \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass nicprint -keypass nicprint \
    -dname "CN=NICPrint Mobile, OU=SPLICE, O=Local, C=US" >/dev/null 2>&1
fi

"$APKSIGNER" sign \
  --v4-signing-enabled false \
  --ks "$KEYSTORE" \
  --ks-key-alias nicprint \
  --ks-pass pass:nicprint \
  --key-pass pass:nicprint \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$APKSIGNER" verify --verbose "$OUT_APK"
ls -lh "$OUT_APK"
echo "Built signed standalone APK: $OUT_APK"
