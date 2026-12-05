#!/bin/sh
# Renders the brand PNGs from these SVG sources. Needs rsvg-convert (brew: librsvg).
# Run from this folder: sh render.sh
# The hero is drawn in code (components/ui/Hero.tsx); its grain tile comes
# from grain.py in this folder.
set -e
out=../images
r() { rsvg-convert -w "$2" -h "$3" -o "$out/$4" "$1"; }
for s in 1 2 3; do
  suf=""; [ "$s" != 1 ] && suf="@${s}x"
  r card-highlight.svg $((340*s)) $((120*s)) "card-highlight$suf.png"
  r bar-gradient.svg $((360*s)) $((8*s)) "bar-gradient$suf.png"
  r bar-good.svg $((360*s)) $((8*s)) "bar-good$suf.png"
  r bar-okay.svg $((360*s)) $((8*s)) "bar-okay$suf.png"
  r bar-low.svg $((360*s)) $((8*s)) "bar-low$suf.png"
  r spark-m.svg $((64*s)) $((64*s)) "logo-mark$suf.png"
  r spark-m-ink.svg $((64*s)) $((64*s)) "logo-mark-ink$suf.png"
  r wordmark.svg $((160*s)) $((45*s)) "logo-wordmark$suf.png"
  r wordmark-ink.svg $((160*s)) $((45*s)) "logo-wordmark-ink$suf.png"
done
r icon.svg 1024 1024 icon.png
r spark-m.svg 200 200 splash-icon.png
r android-fg.svg 512 512 android-icon-foreground.png
r android-bg.svg 512 512 android-icon-background.png
r android-mono.svg 432 432 android-icon-monochrome.png
