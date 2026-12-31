#!/bin/bash
# 在 macOS 上一键构建未签名 IPA
#   bash build_ipa.sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

OUT="$ROOT/build"
mkdir -p "$OUT"

if [ ! -f "XiaoGaoSanFu/www/index.html" ]; then
  if [ -n "$APK_PATH" ] && [ -f "$APK_PATH" ]; then
    python3 tools/sync_assets.py "$APK_PATH"
  else
    echo "缺少 XiaoGaoSanFu/www，请设置 APK_PATH 或先执行 python3 tools/sync_assets.py <apk>"
    exit 1
  fi
fi

python3 tools/gen_xcodeproj.py

xcodebuild \
  -project XiaoGaoSanFu.xcodeproj \
  -scheme XiaoGaoSanFu \
  -configuration Release \
  -sdk iphoneos \
  -archivePath "$OUT/XiaoGaoSanFu.xcarchive" \
  CODE_SIGN_IDENTITY="" \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGNING_ALLOWED=NO \
  DEVELOPMENT_TEAM="" \
  ONLY_ACTIVE_ARCH=NO \
  clean archive

APP="$OUT/XiaoGaoSanFu.xcarchive/Products/Applications/XiaoGaoSanFu.app"
rm -rf "$OUT/Payload"
mkdir -p "$OUT/Payload"
cp -R "$APP" "$OUT/Payload/"
(cd "$OUT" && rm -f XiaoGaoSanFu.ipa && zip -qry XiaoGaoSanFu.ipa Payload)

ls -lh "$OUT/XiaoGaoSanFu.ipa"
