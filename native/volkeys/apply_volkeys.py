#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
给知乎-- 墨水屏版（v0.6.1-eink）注入「原生音量键翻页」补丁。

做三件事：
  1. 用 apktool 反编译底包（官方 preview APK），在 MainActivity.smali 里加入
     inkKeyHandled 字段和 dispatchKeyEvent / inkFindZone / inkTapZone 三个方法
     （方法源码在同目录 volkeys_methods.smali，逻辑：音量下=点右侧「下一页」区，
     音量上=点左侧「上一页」区，无翻页区的页面交回系统调音量）。
  2. 用 apktool 回编，只取新的 classes.dex / classes2.dex。
  3. 把这两个 dex 换进带最新 JS bundle 的目标 APK（其余条目原样保留），再用
     uber-apk-signer 签名（与旧包同一 debug 证书，可覆盖安装保留登录）。

用法（在仓库根目录执行，路径按需替换；仓库位于 downloads/src061/zhihu-minus-minus-0.6.1）：
  python native/volkeys/apply_volkeys.py \
    --base-apk ../../zhihu-minus-minus-v0.6.1-preview-arm64-v8a.apk \
    --target-apk ../../zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-arm64-v8a.apk \
    --apktool-jar ../../tools/apktool_2.9.3.jar \
    --signer-jar ../../build/uber-apk-signer-1.3.0.jar \
    --out-dir build/volkeys \
    --out-name zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk

注意：
  - 本机只有 32 位 Java 8，apktool 需要 -Xmx1200m（再大起不来）。
  - apktool 2.7/2.9.3 都可用；apktool 3.x 需要更高版本 Java。
  - apktool 回编的 dex 会比原 dex 大（classes.dex 7.2→8.7MB，classes2.dex 3.0→3.7MB），
    APK 体积约 +0.5MB，属正常现象。
"""
import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import zipfile

FIELD = ".field private inkKeyHandled:Z"
FIELD_ANCHOR = "# direct methods"
SMALI_REL = os.path.join("smali", "com", "huamu013", "ZhihuMinusMinus", "MainActivity.smali")
MARKER = "# ===== 素笺原生音量键"


def run(cmd, **kw):
    print(">>", " ".join(str(c) for c in cmd), flush=True)
    return subprocess.run(cmd, check=True, **kw)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def patch_smali(dec_dir, template):
    path = os.path.join(dec_dir, SMALI_REL)
    if not os.path.isfile(path):
        sys.exit("MainActivity.smali not found: " + path)
    s = open(path, encoding="utf-8").read()
    if FIELD not in s:
        i = s.find(FIELD_ANCHOR)
        if i < 0:
            sys.exit("anchor '# direct methods' not found")
        s = s[:i] + "# instance fields\n" + FIELD + "\n\n\n" + s[i:]
    j = s.find(MARKER)
    if j > 0:
        s = s[:j].rstrip("\n") + "\n"
    block = open(template, encoding="utf-8").read().strip("\n")
    s = s + "\n\n" + block + "\n"
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(s)
    print("patched", path)


def merge_dex(target_apk, patched_apk, out_apk):
    newdex = {}
    with zipfile.ZipFile(patched_apk) as z:
        for n in ("classes.dex", "classes2.dex"):
            newdex[n] = z.read(n)
    with zipfile.ZipFile(target_apk) as zin, zipfile.ZipFile(out_apk, "w") as zout:
        for item in zin.infolist():
            data = newdex.get(item.filename)
            if data is None:
                data = zin.read(item.filename)
            zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
            zi.compress_type = item.compress_type
            zi.external_attr = item.external_attr
            zi.internal_attr = item.internal_attr
            zi.create_system = item.create_system
            zi.extra = item.extra
            zout.writestr(zi, data)
    with zipfile.ZipFile(out_apk) as z:
        for n, d in newdex.items():
            assert z.read(n) == d, "dex mismatch " + n
    print("merged dex ->", out_apk, os.path.getsize(out_apk), "bytes")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-apk", required=True, help="官方 preview 底包（含原生代码）")
    ap.add_argument("--target-apk", required=True, help="带最新 JS bundle 的 APK（素笺版）")
    ap.add_argument("--apktool-jar", required=True)
    ap.add_argument("--signer-jar", required=True)
    ap.add_argument("--out-dir", default="build/volkeys")
    ap.add_argument("--out-name", default="zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk")
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    template = os.path.join(here, "volkeys_methods.smali")
    out_dir = os.path.abspath(args.out_dir)
    work = os.path.join(out_dir, "work")
    if os.path.isdir(work):
        shutil.rmtree(work)
    os.makedirs(work, exist_ok=True)

    dec = os.path.join(work, "dec")
    run(["java", "-Xmx1200m", "-jar", os.path.abspath(args.apktool_jar), "d", "-f", os.path.abspath(args.base_apk), "-o", dec],
        stdout=subprocess.DEVNULL)
    patch_smali(dec, template)

    patched = os.path.join(work, "patched.apk")
    run(["java", "-Xmx1200m", "-jar", os.path.abspath(args.apktool_jar), "b", dec, "-o", patched],
        stdout=subprocess.DEVNULL)

    merged = os.path.join(work, "merged.apk")
    merge_dex(os.path.abspath(args.target_apk), patched, merged)

    signed_dir = os.path.join(work, "signed")
    run(["java", "-Xmx1200m", "-jar", os.path.abspath(args.signer_jar), "-a", merged, "-o", signed_dir, "--allowResign"],
        stdout=subprocess.DEVNULL)
    produced = os.path.join(signed_dir, "merged-aligned-debugSigned.apk")
    final = os.path.join(out_dir, args.out_name)
    shutil.copyfile(produced, final)
    print("DONE", final, os.path.getsize(final), "bytes")
    print("SHA-256", sha256(final))


if __name__ == "__main__":
    main()
