#!/usr/bin/env bash
# 下載並固定嘸蝦米查碼所需的原始資料到 tools/raw/。
# 可重複執行；已存在的檔案不會重新下載（除非設定 FORCE=1）。
set -euo pipefail

cd "$(dirname "$0")"
RAW_DIR="raw"
mkdir -p "$RAW_DIR"

RIME_COMMIT="ca07d9f7dcad938a4c18d5257dbe92892d6d8a4d"
LIU57A_COMMIT="947c8c345f585cd277df45af5a4085048471d709"
OPENCC_COMMIT="d2d21fda6606efb7b39bcc0225a8d2e567836651"
UNIHAN_URL="https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip"

fetch() {
  local url="$1" out="$2" dir="${3:-$RAW_DIR}"
  mkdir -p "$dir"
  if [[ -s "$dir/$out" && "${FORCE:-0}" != "1" ]]; then
    echo "skip   ${dir}/$out"
    return
  fi
  echo "fetch  ${dir}/$out"
  curl -fsSL --retry 3 --max-time 180 "$url" -o "$dir/$out.part"
  mv "$dir/$out.part" "$dir/$out"
}

RIME_BASE="https://raw.githubusercontent.com/housechou/RIME-Liur2024/$RIME_COMMIT/Rime"
for f in liur_Trad.dict.yaml liur_TradToSimp.dict.yaml liur_Japan.dict.yaml liur_TradExt.dict.yaml; do
  fetch "$RIME_BASE/$f" "$f"
done

fetch "https://raw.githubusercontent.com/amigo821/my-cin-tables/$LIU57A_COMMIT/boshiamy261012.cin" "boshiamy261012.cin"
fetch "https://raw.githubusercontent.com/BYVoid/OpenCC/$OPENCC_COMMIT/data/dictionary/TSCharacters.txt" "TSCharacters.txt"
fetch "https://raw.githubusercontent.com/BYVoid/OpenCC/$OPENCC_COMMIT/data/dictionary/STCharacters.txt" "STCharacters.txt"
fetch "$UNIHAN_URL" "Unihan.zip"

if [[ ! -s "$RAW_DIR/Unihan_Readings.txt" || "$RAW_DIR/Unihan.zip" -nt "$RAW_DIR/Unihan_Readings.txt" || "${FORCE:-0}" == "1" ]]; then
  echo "unzip  Unihan_Readings.txt"
  unzip -o -q "$RAW_DIR/Unihan.zip" Unihan_Readings.txt -d "$RAW_DIR"
fi

# ---------- 字型原始檔（tools/build_fonts.py 會裁切成 public/fonts/ 子集） ----------
FONT_DIR="$RAW_DIR/fonts"
NOTO_CJK_TAG="Sans2.004"
PLANGOTHIC_TAG="V2.9.5795"
DEJAVU_VERSION="2.37"

fetch "https://raw.githubusercontent.com/notofonts/noto-cjk/$NOTO_CJK_TAG/Sans/OTF/TraditionalChinese/NotoSansCJKtc-Regular.otf" \
  "NotoSansCJKtc-Regular.otf" "$FONT_DIR"
fetch "https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project/releases/download/$PLANGOTHIC_TAG/PlangothicP1-Regular.ttf" \
  "PlangothicP1-Regular.ttf" "$FONT_DIR"
fetch "https://github.com/dejavu-fonts/dejavu-fonts/releases/download/version_2_37/dejavu-fonts-ttf-$DEJAVU_VERSION.zip" \
  "dejavu-fonts-ttf-$DEJAVU_VERSION.zip"

if [[ ! -s "$FONT_DIR/DejaVuSans.ttf" || "$RAW_DIR/dejavu-fonts-ttf-$DEJAVU_VERSION.zip" -nt "$FONT_DIR/DejaVuSans.ttf" || "${FORCE:-0}" == "1" ]]; then
  echo "unzip  fonts/DejaVuSans.ttf"
  unzip -p "$RAW_DIR/dejavu-fonts-ttf-$DEJAVU_VERSION.zip" \
    "dejavu-fonts-ttf-$DEJAVU_VERSION/ttf/DejaVuSans.ttf" > "$FONT_DIR/DejaVuSans.ttf.part"
  mv "$FONT_DIR/DejaVuSans.ttf.part" "$FONT_DIR/DejaVuSans.ttf"
fi

cat > "$RAW_DIR/SOURCES.txt" <<EOF
# tools/fetch_sources.sh 下載的原始資料來源
RIME-Liur2024  https://github.com/housechou/RIME-Liur2024  commit=$RIME_COMMIT
  Rime/liur_Trad.dict.yaml
  Rime/liur_TradToSimp.dict.yaml
  Rime/liur_Japan.dict.yaml
  Rime/liur_TradExt.dict.yaml
my-cin-tables  https://github.com/amigo821/my-cin-tables  commit=$LIU57A_COMMIT
  boshiamy261012.cin  (liu57a_ersu, (c) 行易有限公司, Free for non-commercial use)
OpenCC         https://github.com/BYVoid/OpenCC  commit=$OPENCC_COMMIT
  data/dictionary/TSCharacters.txt  (Apache-2.0；繁→簡)
  data/dictionary/STCharacters.txt  (Apache-2.0；簡→繁)
Unicode Unihan https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip  18.0.0
  Unihan_Readings.txt  (Unicode License)
noto-cjk       https://github.com/notofonts/noto-cjk  tag=$NOTO_CJK_TAG
  fonts/NotoSansCJKtc-Regular.otf  (SIL OFL 1.1；裁切後見 public/fonts/BoshiamySans.woff2)
Plangothic     https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project  tag=$PLANGOTHIC_TAG
  fonts/PlangothicP1-Regular.ttf  (SIL OFL 1.1；裁切後見 public/fonts/BoshiamyRare.woff2)
DejaVu Fonts   https://github.com/dejavu-fonts/dejavu-fonts  version=$DEJAVU_VERSION
  fonts/DejaVuSans.ttf  (Bitstream Vera / DejaVu；裁切後見 public/fonts/BoshiamySymbols.woff2)
EOF

echo "done. raw files are in tools/raw/"
