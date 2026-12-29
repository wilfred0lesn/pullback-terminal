#!/bin/bash
# Bygger "Pullback Terminal.app" med swiftc, uden et Xcode-projekt. Resultat: apple/build/mac/
# Valgfrit: VERSION=1.2.0  ARCHS="arm64"  (standard: arm64 + x86_64)  OUT=mappe
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${SDK:-$(xcrun --sdk macosx --show-sdk-path)}"
MINIMUM="26.0"
VERSION="${VERSION:-1.0.0}"
BUILD="$(git -C "$ROOT" rev-list --count HEAD 2>/dev/null || echo 1)"
ARCHS="${ARCHS:-arm64 x86_64}"
NAME="Pullback Terminal"
BIN="PullbackTerminal"
BUNDLE_ID="dk.pullback.terminal.mac"
OUT="${OUT:-$ROOT/build/mac}"
WORK="$OUT/work"
APP="$OUT/$NAME.app"
PLIST="$WORK/Info.plist"

[ -d "$SDK" ] || { echo "Missing SDK: $SDK" >&2; exit 1; }
rm -rf "$WORK" "$APP"
mkdir -p "$WORK/icon"

# 1. Kode. Bygges fra en kopi, så arm64 og x86_64 altid får præcis samme filer
mkdir -p "$WORK/apple"
cp -R "$ROOT/Shared" "$ROOT/macOS" "$WORK/apple/"
SOURCES=()
while IFS= read -r -d '' f; do SOURCES+=("$f"); done < <(find "$WORK/apple" -name '*.swift' -print0 | sort -z)
SLICES=()
for arch in $ARCHS; do
  echo "Compiling $arch"
  if xcrun swiftc -sdk "$SDK" -target "$arch-apple-macosx$MINIMUM" -swift-version 6 \
      -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances -parse-as-library -O -whole-module-optimization \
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

# 2. Ikon: lagene i icon/AppIcon.icon bliver til Assets.car og en almindelig icns
xcrun actool "$ROOT/icon/AppIcon.icon" --compile "$WORK/icon" --app-icon AppIcon --platform macosx --target-device mac \
  --minimum-deployment-target "$MINIMUM" --output-partial-info-plist "$WORK/icon.plist" --errors --warnings >/dev/null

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
<key>CFBundleIconName</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>CFBundleVersion</key><string>$BUILD</string>
<key>CFBundleDevelopmentRegion</key><string>en</string>
<key>CFBundleLocalizations</key><array><string>en</string></array>
<key>LSMinimumSystemVersion</key><string>$MINIMUM</string>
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
cp "$WORK/icon/Assets.car" "$WORK/icon/AppIcon.icns" "$APP/Contents/Resources/"
# Skriften læses fra Resources (QSFont). Uden den ville appen falde tilbage til systemets, så bygget stopper hellere.
FONTS=("$ROOT"/Shared/Fonts/*.woff2)
[ -s "${FONTS[0]}" ] || { echo "Missing fonts in Shared/Fonts" >&2; exit 1; }
cp "${FONTS[@]}" "$APP/Contents/Resources/"
printf '"CFBundleDisplayName" = "%s";\n' "$NAME" > "$APP/Contents/Resources/en.lproj/InfoPlist.strings"
xattr -cr "$APP"
codesign --force --sign - --options runtime --entitlements "$ROOT/macOS/App.entitlements" "$APP"
codesign --verify --strict "$APP"
rm -rf "$WORK"
echo "Done: $NAME.app ($(lipo -archs "$APP/Contents/MacOS/$BIN"), version $VERSION, build $BUILD)"
