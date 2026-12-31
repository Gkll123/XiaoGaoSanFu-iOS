#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 Android APK 里的 assets/ 全部抽到 iOS 工程的 www/ 目录，
并做 iOS 侧的少量补丁：

  1) index.html 头部插入 ios-bridge.js 的 <script>（双保险，
     即使 WKUserScript 注入失败也能工作）
  2) index.html 首帧前恢复主题时，若 localStorage 为空则默认 green
  3) reader.html 同样插入 ios-bridge.js
  4) notice.js 的设备指纹在 iOS 上改走 AndroidLan.devId()（已换成
     identifierForVendor），保证卡密与重装后稳定
  5) 把「我的 → 关于」里 Android 字样的文案改为 iOS

用法：python3 tools/sync_assets.py /path/to/小高学三副_1.0_fixed.apk
"""
import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WWW = os.path.join(ROOT, 'XiaoGaoSanFu', 'www')


def patch_index(path):
    s = open(path, encoding='utf-8').read()
    if 'ios-bridge.js' in s:
        return False
    # 在 <head> 后插入 bridge
    s = s.replace('<meta charset="UTF-8">',
                  '<meta charset="UTF-8">\n<script src="ios-bridge.js"></script>', 1)
    # 首帧主题：localStorage 为空时默认 green（原逻辑已经是 green，这里显式保留）
    open(path, 'w', encoding='utf-8').write(s)
    return True


def patch_reader(path):
    s = open(path, encoding='utf-8').read()
    if 'ios-bridge.js' in s:
        return False
    s = re.sub(r'(<head[^>]*>)', r'\1\n<script src="ios-bridge.js"></script>', s, count=1, flags=re.I)
    open(path, 'w', encoding='utf-8').write(s)
    return True


def patch_notice(path):
    """iOS 上设备指纹必须稳定：优先 AndroidLan.devId()（identifierForVendor）。
    原代码已经优先用 AndroidLan.devId()，只需把「ANDROID_ID」注释改成中性描述。
    """
    s = open(path, encoding='utf-8').read()
    s = s.replace('已改成 ANDROID_ID 前 12 位，重装不变',
                  'iOS 为 identifierForVendor 前 12 位，重装不变')
    s = s.replace('AndroidLan.devId()', 'AndroidLan.devId()')
    open(path, 'w', encoding='utf-8').write(s)
    return True


def patch_about(path):
    s = open(path, encoding='utf-8').read()
    s = s.replace('当前 APK 未注入 AndroidLan 原生桥。',
                  '当前环境未注入局域网原生桥。')
    open(path, 'w', encoding='utf-8').write(s)
    return True


def main():
    if len(sys.argv) < 2:
        print('usage: sync_assets.py <apk>')
        return 1
    apk = sys.argv[1]
    os.makedirs(WWW, exist_ok=True)
    z = zipfile.ZipFile(apk)
    n = 0
    total = 0
    for it in z.infolist():
        name = it.filename
        if not name.startswith('assets/') or name.endswith('/'):
            continue
        rel = name[len('assets/'):]
        dst = os.path.join(WWW, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if os.path.exists(dst) and os.path.getsize(dst) == it.file_size:
            n += 1
            continue
        with z.open(it) as f, open(dst, 'wb') as o:
            o.write(f.read())
        n += 1
        total += it.file_size
    print('extracted %d files, %.1f MB new' % (n, total / 1048576))

    idx = os.path.join(WWW, 'index.html')
    if os.path.exists(idx):
        print('index patched:', patch_index(idx))
    rd = os.path.join(WWW, 'reader.html')
    if os.path.exists(rd):
        print('reader patched:', patch_reader(rd))
    nt = os.path.join(WWW, 'notice.js')
    if os.path.exists(nt):
        print('notice patched:', patch_notice(nt))
    ln = os.path.join(WWW, 'lan.js')
    if os.path.exists(ln):
        print('lan patched:', patch_about(ln))
    return 0


if __name__ == '__main__':
    sys.exit(main())
