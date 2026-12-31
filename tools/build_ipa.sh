#!/bin/bash
# 在 macOS 上本地构建 IPA（未签名）
# 用法： bash tools/build_ipa.sh [output_dir]
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

OUT="${1:-$ROOT/build}"
mkdir -p "$OUT"

echo "==> 1/4 生成 xcodeproj"
python3 tools/gen_xcodeproj.py

echo "==> 2/4 同步 www 资源（若尚未同步）"
if [ ! -f "XiaoGaoSanFu/www/index.html" ]; then
  if [ -n "$APK_PATH" ] && [ -f "$APK_PATH" ]; then
    python3 tools/sync_assets.py "$APK_PATH"
  else
    echo "!! 缺少 XiaoGaoSanFu/www/index.html，请先执行："
    echo "   APK_PATH=/path/to/小高学三副_1.0_fixed.apk python3 tools/sync_assets.py \$APK_PATH"
    exit 1
  fi
fi

echo "==> 3/4 xcodebuild archive（不签名）"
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

echo "==> 4/4 打成 IPA"
APP="$OUT/XiaoGaoSanFu.xcarchive/Products/Applications/XiaoGaoSanFu.app"
rm -rf "$OUT/Payload"
mkdir -p "$OUT/Payload"
cp -R "$APP" "$OUT/Payload/"
(cd "$OUT" && rm -f XiaoGaoSanFu.ipa && zip -qry XiaoGaoSanFu.ipa Payload)

echo "完成：$OUT/XiaoGaoSanFu.ipa"
ls -lh "$OUT/XiaoGaoSanFu.ipa"
