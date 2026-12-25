#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
给知乎-- 墨水屏版注入「Yota EPD 硬件幕布翻页」原生补丁。

做四件事：
  1. 用 apktool 反编译底包（已含音量键/最新 bundle 的 APK）。
  2. 把同目录的 EpdTurn.smali（轮询命令文件 + DexClassLoader 反射调用 Yota SDK）
     和 EpdCmd.smali（主线程 Runnable）拷进 smali 源码目录；
     并在 MainActivity.onCreate 末尾（invoke-super 之后）注入
     `invoke-static {p0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->startWatcher(Landroid/app/Activity;)V`。
  3. 用 apktool 回编，只取新的 AndroidManifest.xml 与 classes*.dex。
  4. 把 dex/manifest（以及可选的新 JS bundle）换进底包，其余条目原样保留，
     再用 uber-apk-signer 签名（与旧包同一 debug 证书，可覆盖安装保留登录）。

注意（踩过的坑，改动前先读 EINK_EDITION.md §3.8 / AGENTS.md）：
  - 不要在 AndroidManifest.xml 里加 `<uses-library android:name="com.yotadevices.sdk"/>`：
    Yota 框架会按 SDK 应用改变窗口布局度量，界面会被压成 480x853（屏幕的 2/3）。
    EpdTurn 用 DexClassLoader 直接加载 /system/priv-app/YotaDevicesSDK/YotaDevicesSDK.apk。
  - MainActivity 不能出现第二个 onCreate，否则 dex 校验失败、应用直接打不开。
  - 新增的 smali 类构造函数必须写 `.method constructor <init>`，写成 `.method public <init>`
    会被归到 virtual methods，同样导致 dex 校验失败。

用法（在仓库根目录执行，路径按需替换）：
  python native/epdturn/apply_epdturn.py \
    --base-apk ../../out/zhihu-minus-minus-v0.6.1-paged-inkbook-noinput-sujian-volkeys-arm64-v8a.apk \
    --bundle build/eink-bundle/index.android.bundle \
    --apktool-jar ../../tools/apktool_2.9.3.jar \
    --signer-jar ../../build/uber-apk-signer-1.3.0.jar \
    --out-dir build/epdturn \
    --out-name zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk
"""
import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import zipfile

PKG_REL = os.path.join("com", "huamu013", "ZhihuMinusMinus")
SMALI_FILES = ("EpdTurn.smali", "EpdCmd.smali")
INJECT_MARKER = "EpdTurn;->startWatcher(Landroid/app/Activity;)V"
INJECT_LINE = (
    "    invoke-static {p0}, "
    "Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->startWatcher(Landroid/app/Activity;)V\n"
)


def is_apk_signature(name):
    """只丢弃旧 APK 签名条目；META-INF/services、*.version 等资源必须保留，
    否则 Kotlin 协程等 ServiceLoader 找不到 Main dispatcher 会在启动时崩溃。"""
    upper = name.upper()
    if not upper.startswith("META-INF/"):
        return False
    base = upper[len("META-INF/"):]
    if "/" in base:
        return False
    return (
        base == "MANIFEST.MF"
        or base.endswith(".SF")
        or base.endswith(".RSA")
        or base.endswith(".DSA")
        or base.endswith(".EC")
    )


def run(cmd, **kw):
    print(">>", " ".join(str(c) for c in cmd), flush=True)
    return subprocess.run(cmd, check=True, **kw)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def find_main_activity(dec_dir):
    """返回 MainActivity.smali 路径（支持 smali / smali_classes2 等多 dex 目录）。"""
    for d in sorted(os.listdir(dec_dir)):
        if d == "smali" or d.startswith("smali_classes"):
            p = os.path.join(dec_dir, d, *PKG_REL.split(os.sep), "MainActivity.smali")
            if os.path.isfile(p):
                return p
    sys.exit("MainActivity.smali not found under " + dec_dir)


def patch_smali(dec_dir, here):
    main_path = find_main_activity(dec_dir)
    smali_dir = os.path.dirname(main_path)
    for name in SMALI_FILES:
        src = os.path.join(here, name)
        if not os.path.isfile(src):
            sys.exit("missing smali template: " + src)
        shutil.copyfile(src, os.path.join(smali_dir, name))
        print("copied", name, "->", smali_dir)

    s = open(main_path, encoding="utf-8").read()
    if INJECT_MARKER in s:
        print("MainActivity already patched, skip injection")
        return
    # 只在 onCreate 方法里插入：定位 .method ... onCreate(Landroid/os/Bundle;)V 到 .end method
    m = re.search(r"\.method [^\n]*onCreate\(Landroid/os/Bundle;\)V[^\n]*\n", s)
    if not m:
        sys.exit("MainActivity.onCreate(Landroid/os/Bundle;)V not found")
    end = s.find(".end method", m.end())
    if end < 0:
        sys.exit("onCreate .end method not found")
    body = s[m.end():end]
    sup = re.search(
        r"^[ \t]*invoke-super \{p0, p1\}, L[^;]+;->onCreate\(Landroid/os/Bundle;\)V[ \t]*\n",
        body,
        re.M,
    )
    if not sup:
        sys.exit("invoke-super onCreate not found inside MainActivity.onCreate")
    # 保持 .locals 不变：注入行只用 p0，不需要额外寄存器
    insert_at = m.end() + sup.end()
    s = s[:insert_at] + "\n" + INJECT_LINE + s[insert_at:]
    with open(main_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(s)
    print("patched", main_path)


def merge_apk(base_apk, patched_apk, bundle, out_apk):
    with zipfile.ZipFile(patched_apk) as zp:
        override = {"AndroidManifest.xml": zp.read("AndroidManifest.xml")}
        for name in zp.namelist():
            if re.fullmatch(r"classes\d*\.dex", name):
                override[name] = zp.read(name)
    if bundle:
        override["assets/index.android.bundle"] = open(bundle, "rb").read()
    with zipfile.ZipFile(base_apk) as zin, zipfile.ZipFile(out_apk, "w") as zout:
        for item in zin.infolist():
            if is_apk_signature(item.filename):
                continue  # 旧签名条目丢弃，交给 uber-apk-signer 重签
            data = override.get(item.filename)
            if data is None:
                data = zin.read(item.filename)
            zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
            zi.compress_type = item.compress_type
            zi.external_attr = item.external_attr
            zout.writestr(zi, data)
    with zipfile.ZipFile(out_apk) as z:
        for name, data in override.items():
            assert z.read(name) == data, "merge mismatch " + name
    print("merged ->", out_apk, os.path.getsize(out_apk), "bytes")
    for name in sorted(override):
        print("  override", name, len(override[name]), "bytes")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-apk", required=True, help="底包（含最新 JS bundle 的 APK，如 volkeys 版）")
    ap.add_argument("--bundle", default=None, help="可选：新的 Hermes 字节码 bundle；不传则保留底包内的 bundle")
    ap.add_argument("--apktool-jar", required=True)
    ap.add_argument("--signer-jar", required=True)
    ap.add_argument(
        "--ks-debug",
        default=None,
        help="可选的旧 debug keystore 路径（uber-apk-signer --ksDebug）；"
        "不传时 signer 会使用 ~/.android/debug.keystore 或内嵌 keystore，"
        "可能与本机已安装版本的证书不一致",
    )
    ap.add_argument("--out-dir", default="build/epdturn")
    ap.add_argument("--out-name", default="zhihu-minus-minus-v0.6.1-hwwipe-arm64-v8a.apk")
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    base_apk = os.path.abspath(args.base_apk)
    out_dir = os.path.abspath(args.out_dir)
    work = os.path.join(out_dir, "work")
    if os.path.isdir(work):
        shutil.rmtree(work)
    os.makedirs(work, exist_ok=True)

    dec = os.path.join(work, "dec")
    run(
        ["java", "-Xmx1200m", "-jar", os.path.abspath(args.apktool_jar), "d", "-f", base_apk, "-o", dec],
        stdout=subprocess.DEVNULL,
    )
    manifest = open(os.path.join(dec, "AndroidManifest.xml"), encoding="utf-8").read()
    if "com.yotadevices.sdk" in manifest:
        sys.exit(
            "base APK declares uses-library com.yotadevices.sdk; remove it first "
            "(it squeezes the window to 480x853 on Y277/Y3)"
        )
    patch_smali(dec, here)

    patched = os.path.join(work, "patched.apk")
    run(["java", "-Xmx1200m", "-jar", os.path.abspath(args.apktool_jar), "b", dec, "-o", patched],
        stdout=subprocess.DEVNULL)

    merged = os.path.join(work, "merged.apk")
    merge_apk(base_apk, patched, args.bundle, merged)

    signed_dir = os.path.join(work, "signed")
    sign_cmd = ["java", "-Xmx1200m", "-jar", os.path.abspath(args.signer_jar), "-a", merged, "-o", signed_dir, "--allowResign"]
    if args.ks_debug:
        sign_cmd += ["--ksDebug", os.path.abspath(args.ks_debug)]
    run(sign_cmd, stdout=subprocess.DEVNULL)
    produced = os.path.join(signed_dir, "merged-aligned-debugSigned.apk")
    final = os.path.join(out_dir, args.out_name)
    shutil.copyfile(produced, final)
    print("DONE", final, os.path.getsize(final), "bytes")
    print("SHA-256", sha256(final))


if __name__ == "__main__":
    main()
