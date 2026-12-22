#!/bin/bash
# Bygger "Pullback Terminal.app" uden Xcode. Resultat: apple/build/mac/
# Valgfrit: VERSION=1.2.0  ARCHS="arm64"  (standard: arm64 + x86_64)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${SDK:-/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk}"
VERSION="${VERSION:-1.0.0}"
BUILD="$(git -C "$ROOT" rev-list --count HEAD 2>/dev/null || echo 1)"
ARCHS="${ARCHS:-arm64 x86_64}"
NAME="Pullback Terminal"
BIN="PullbackTerminal"
BUNDLE_ID="dk.pullback.terminal.mac"
OUT="$ROOT/build/mac"
WORK="$OUT/work"
APP="$OUT/$NAME.app"
PLIST="$WORK/Info.plist"

[ -d "$SDK" ] || { echo "Missing SDK: $SDK" >&2; exit 1; }
rm -rf "$WORK" "$APP"
mkdir -p "$WORK/AppIcon.iconset"

# 1. Kode. Bygges fra en kopi, så arm64 og x86_64 altid får præcis samme filer
mkdir -p "$WORK/apple"
cp -R "$ROOT/Shared" "$ROOT/macOS" "$WORK/apple/"
SOURCES=()
while IFS= read -r -d '' f; do SOURCES+=("$f"); done < <(find "$WORK/apple" -name '*.swift' -print0 | sort -z)
SLICES=()
for arch in $ARCHS; do
  echo "Compiling $arch"
  if swiftc -sdk "$SDK" -target "$arch-apple-macosx14.0" -swift-version 6 -parse-as-library -O -whole-module-optimization \
      -file-prefix-map "$WORK/=" -module-name PullbackTerminal "${SOURCES[@]}" -o "$WORK/$BIN-$arch"; then
    SLICES+=("$WORK/$BIN-$arch")
  elif [ "$arch" = arm64 ]; then
    exit 1
  else
    echo "Warning: $arch could not be built and was left out" >&2
  fi
done
lipo -create "${SLICES[@]}" -output "$WORK/$BIN"
# Fjerner lokale symboler, så stier på denne Mac ikke følger med
strip -x "$WORK/$BIN"

# 2. Ikon: tegnes af icon.swift. 16 og 32 px har tykkere kam og større fly
swiftc -O -sdk "$SDK" "$ROOT/scripts/icon.swift" -o "$WORK/icon"
"$WORK/icon" "$WORK/icon.png" mac
"$WORK/icon" "$WORK/icon-lille.png" small
for s in 16 32 128 256 512; do
  [ $s -le 32 ] && src=icon-lille.png || src=icon.png
  sips -z $s $s "$WORK/$src" --out "$WORK/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  [ $s -le 16 ] && src=icon-lille.png || src=icon.png
  sips -z $((s * 2)) $((s * 2)) "$WORK/$src" --out "$WORK/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done

# 3. Info.plist
cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>$NAME</string>
<key>CFBundleDisplayName</key><string>$NAME</string>
<key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
<key>CFBundleExecutable</key><string>$BIN</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$BUILD</string>
<key>CFBundleDevelopmentRegion</key><string>en</string>
<key>CFBundleLocalizations</key><array><string>en</string></array>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
XML
# Serveradressen er ikke i repoet. Mangler filen, spørger login-skærmen.
if [ -f "$ROOT/.server-url" ]; then
  URL="$(tr -d '[:space:]' < "$ROOT/.server-url")"
  case "$URL" in
    "") ;;
    https://*|http://localhost|http://localhost:*) plutil -insert QSServerURL -string "$URL" "$PLIST" ;;
    *) echo "apple/.server-url must start with https://" >&2; exit 1 ;;
  esac
fi
plutil -lint -s "$PLIST"

# 4. Saml og signér (ad hoc: der er intet certifikat på denne Mac)
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/en.lproj"
cp "$PLIST" "$APP/Contents/Info.plist"
cp "$WORK/$BIN" "$APP/Contents/MacOS/$BIN"
iconutil -c icns "$WORK/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"
printf '"CFBundleDisplayName" = "%s";\n' "$NAME" > "$APP/Contents/Resources/en.lproj/InfoPlist.strings"
xattr -cr "$APP"
codesign --force --sign - --options runtime --entitlements "$ROOT/macOS/App.entitlements" "$APP"
codesign --verify --strict "$APP"
rm -rf "$WORK"
echo "Done: apple/build/mac/$NAME.app ($(lipo -archs "$APP/Contents/MacOS/$BIN"), version $VERSION, build $BUILD)"
