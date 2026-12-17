#!/usr/bin/env bash
# =====================================================================
#  Обработка записей эфиров Марьям Микаелян (скачанных с Телебосс)
#  1) обрезает лишнее в начале и в конце (+ можно вырезать куски из середины)
#  2) приводит к 1920x1080 / 30 fps / AAC 48 кГц
#  3) ставит в начало заставку-визитку «Марьям Микаелян • Психолог · Энергопрактик · Ясновидящая»
#  4) ставит в конец финальную карточку с короткой музыкальной точкой
#  5) накладывает водяной знак «© Марьям Микаелян» (отключить: --no-watermark)
#
#  Один файл:  ./scripts/process_video.sh raw/efir.mp4 ready/efir_MM.mp4 --start 00:45 --end 30
#  Пакетно:    ./scripts/process_video.sh --batch raw/ ready/ --start 45 --end 30
#  Опции:      --start <сек|мм:сс>  сколько отрезать в начале (по умолч. 0)
#              --end <сек|мм:сс>    сколько отрезать в конце (по умолч. 0)
#              --cut <a-b>          вырезать фрагмент из середины (в секундах), можно несколько раз
#              --intro <файл>  --outro <файл>  свои заставка/финал
#              --no-watermark
#  Нужен ffmpeg (Windows: https://www.gyan.dev/ffmpeg/builds/ , запуск из Git Bash / WSL).
# =====================================================================
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
INTRO="$DIR/assets/brand/intro.mp4"; OUTRO="$DIR/assets/brand/outro.mp4"; WM="$DIR/assets/brand/watermark.png"
START=0; END=0; WMON=1; BATCH=0; CUTS=(); POS=()
while [[ $# -gt 0 ]]; do case "$1" in
  --start) START="$2"; shift 2;; --end) END="$2"; shift 2;; --cut) CUTS+=("$2"); shift 2;;
  --intro) INTRO="$2"; shift 2;; --outro) OUTRO="$2"; shift 2;; --no-watermark) WMON=0; shift;;
  --batch) BATCH=1; shift;; -h|--help) sed -n '2,20p' "$0"; exit 0;; *) POS+=("$1"); shift;; esac; done
tosec(){ awk -F: '{s=0; for(i=1;i<=NF;i++) s=s*60+$i; print s}' <<<"$1"; }
process(){
  local in="$1" out="$2"; mkdir -p "$(dirname "$out")"
  local dur s e hasA; dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$in")
  s=$(tosec "$START"); e=$(awk -v d="$dur" -v x="$(tosec "$END")" 'BEGIN{printf "%.3f", d-x}')
  hasA=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$in" | head -1)
  local sel="between(t,$s,$e)"; local c
  for c in "${CUTS[@]:-}"; do [[ -z "$c" ]] && continue; sel="$sel*not(between(t,${c%-*},${c#*-}))"; done
  local norm="scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x1c0f22,fps=30,format=yuv420p,setsar=1"
  local amain="[0:a]aselect='$sel',asetpts=N/SR/TB,aresample=48000,aformat=channel_layouts=stereo[am]"
  [[ -z "$hasA" ]] && amain="anullsrc=r=48000:cl=stereo[am0];[am0]atrim=0:$(awk -v a="$e" -v b="$s" 'BEGIN{print a-b}')[am]"
  local vmain="[0:v]select='$sel',setpts=N/FRAME_RATE/TB,$norm[vm0]"
  local wmf="[vm0]null[vm]"; local wmin=()
  if [[ $WMON == 1 && -f "$WM" ]]; then wmin=(-i "$WM"); wmf="[3:v]scale=-1:44,format=rgba,colorchannelmixer=aa=0.75[wm];[vm0][wm]overlay=W-w-36:H-h-30[vm]"; fi
  echo "▶ $in  →  $out   (обрезка: начало ${s}s, конец $END)"
  ffmpeg -hide_banner -loglevel error -stats -y -i "$in" -i "$INTRO" -i "$OUTRO" "${wmin[@]}" -filter_complex "
    $vmain; $wmf; $amain;
    [1:v]$norm[vi];[1:a]aresample=48000,aformat=channel_layouts=stereo[ai];
    [2:v]$norm[vo];[2:a]aresample=48000,aformat=channel_layouts=stereo[ao];
    [vi][ai][vm][am][vo][ao]concat=n=3:v=1:a=1[v][a]" \
    -map "[v]" -map "[a]" -c:v libx264 -preset medium -crf 21 -c:a aac -b:a 160k -movflags +faststart "$out"
}
if [[ $BATCH == 1 ]]; then
  src="${POS[0]:-raw}"; dst="${POS[1]:-ready}"
  shopt -s nullglob nocaseglob; for f in "$src"/*.{mp4,mov,mkv,webm,m4v}; do b="$(basename "${f%.*}")"; process "$f" "$dst/${b}_MM.mp4"; done
else
  [[ ${#POS[@]} -lt 1 ]] && { sed -n '2,20p' "$0"; exit 1; }
  in="${POS[0]}"; out="${POS[1]:-${in%.*}_MM.mp4}"; process "$in" "$out"
fi
echo "✅ Готово"
