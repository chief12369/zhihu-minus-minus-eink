"""把 assets/fonts/InkSerif-*.otf 生成 base64 数据模块 constants/inkFontData.ts。

字体来源：Noto Serif CJK SC（思源宋体，SIL OFL 1.1），用 fontTools 按 GB2312 常用字集裁剪：
    python -m fontTools.subset <解压目录>/OTF/SimplifiedChinese/NotoSerifCJKsc-Regular.otf \
        --text-file=scripts/subset-chars.txt --output-file=assets/fonts/InkSerif-Regular.otf \
        --no-hinting --drop-tables+=DSIG
    （Bold 同理）
然后运行：
    python scripts/gen-font-data.py
"""
import base64
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def load(path: str) -> str:
    raw = (ROOT / path).read_bytes()
    return base64.b64encode(raw).decode('ascii')


def main() -> None:
    reg = load('assets/fonts/InkSerif-Regular.otf')
    bold = load('assets/fonts/InkSerif-Bold.otf')
    out = (
        '// 由 assets/fonts/InkSerif-Regular.otf / InkSerif-Bold.otf 生成的 base64 子集'
        '（Noto Serif CJK SC，SIL OFL 1.1）。\n'
        '// 底包没有打包字体资源，改为运行时把这两段 base64 写到缓存文件再用 expo-font 以 file:// 加载。\n'
        '// 重新生成：python scripts/gen-font-data.py（见 EINK_EDITION.md）\n'
        f"export const INK_SERIF_REGULAR_BASE64 =\n  '{reg}'\n"
        f"export const INK_SERIF_BOLD_BASE64 =\n  '{bold}'\n"
    )
    (ROOT / 'constants/inkFontData.ts').write_text(out, encoding='utf-8', newline='\n')
    print('constants/inkFontData.ts', len(out), 'chars')


if __name__ == '__main__':
    main()
