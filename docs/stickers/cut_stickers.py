#!/usr/bin/env python3
"""把一張排成格子的貼圖大圖，切成 Lian 和 LINE 可以直接用的檔案。

靜態：python3 cut_stickers.py 大圖.png --cols 4 --rows 2
動態：python3 cut_stickers.py 大圖.png --cols 8 --rows 8 --anim   （一列 = 一張動態貼圖，由左到右是每一格）
需要：python3 -m pip install pillow numpy
"""
import argparse
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

MB = 1024 * 1024
LINE_STATIC, LINE_ANIM, LIAN = (370, 320), (320, 270), (512, 512)
STATIC_COUNTS, ANIM_COUNTS = (8, 16, 24, 32, 40), (8, 16, 24)
warnings = []


def warn(msg):
    warnings.append(msg)


def remove_bg(img, mode):
    """回傳背景透明的 RGBA。auto：本來就透明→不處理；鮮豔底色→整張去掉；白底等→只去掉從外圍連進來的部分"""
    img = img.convert('RGBA')
    a = np.asarray(img).astype(np.float32)
    if mode == 'none' or (mode == 'auto' and (a[..., 3] < 250).mean() > 0.02):
        return img
    rgb = a[..., :3]
    if mode.startswith('#'):
        key = np.array([int(mode[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
    else:
        edge = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
        key = np.median(edge, axis=0)
    dist = np.sqrt(((rgb - key) ** 2).sum(-1))
    alpha = np.clip((dist - 40) / 80, 0, 1)
    if key.max() - key.min() < 100:                       # 白、灰、黑底：主體裡可能有同色（眼白、牙齒），只從外圍去
        near = Image.fromarray(np.where(dist < 60, 0, 255).astype(np.uint8))
        w, h = near.size
        pad = Image.new('L', (w + 2, h + 2), 0)           # 外加一圈背景，從角落就能填到所有邊
        pad.paste(near, (1, 1))
        ImageDraw.floodfill(pad, (0, 0), 128)
        outside = pad.crop((1, 1, w + 1, h + 1)).point(lambda v: 255 if v == 128 else 0)
        outside = np.asarray(outside.filter(ImageFilter.MaxFilter(3))) > 0
        alpha = np.where(outside, alpha, 1)
    safe = np.maximum(alpha, 0.05)[..., None]             # 把邊緣混到的底色扣掉，避免一圈綠邊或白邊
    rgb = np.where(alpha[..., None] < 1, (rgb - key * (1 - safe)) / safe, rgb)
    if key.max() - key.min() >= 100:                      # 綠幕這類鮮豔底色：邊緣 2 像素內壓掉殘留的底色
        solid = Image.fromarray(np.where(alpha > 0.98, 255, 0).astype(np.uint8)).filter(ImageFilter.MinFilter(5))
        band = np.asarray(solid) == 0
        hi = key > (key.max() + key.min()) / 2
        limit = rgb[..., ~hi].max(-1)
        for ch in np.flatnonzero(hi):
            rgb[..., ch] = np.where(band, np.minimum(rgb[..., ch], limit), rgb[..., ch])
    out = np.dstack([np.clip(rgb, 0, 255), alpha * a[..., 3]])
    return Image.fromarray(out.round().astype(np.uint8))


def bbox(img):
    return img.getchannel('A').point(lambda v: 255 if v > 16 else 0).getbbox()


def fit(img, size, margin):
    """等比例縮放後置中放進 size，四周留 margin"""
    k = min((size[0] - margin * 2) / img.width, (size[1] - margin * 2) / img.height)
    small = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
    out = Image.new('RGBA', size, (0, 0, 0, 0))
    out.paste(small, ((size[0] - small.width) // 2, (size[1] - small.height) // 2))
    return out


def save(img, path):
    img.save(path, optimize=True)
    if path.stat().st_size > MB:
        warn(f'{path.name} 超過 1MB，LINE 不收')


def save_apng(frames, path, ms, loops):
    frames[0].save(path, format='PNG', save_all=True, append_images=frames[1:],
                   duration=ms, loop=loops, disposal=1, blend=0)
    if path.stat().st_size > MB:
        warn(f'{path.name} 超過 1MB，LINE 不收：減少格數或簡化畫面')


def main():
    p = argparse.ArgumentParser(description='切割貼圖大圖')
    p.add_argument('sheet')
    p.add_argument('--cols', type=int, required=True)
    p.add_argument('--rows', type=int, required=True)
    p.add_argument('--bg', default='auto', help="auto（預設）、none（不去背）或底色，例如 '#00ff00'")
    p.add_argument('--main', type=int, default=1, help='用第幾張做主要圖片和標籤圖片')
    p.add_argument('--out', default='', help='輸出資料夾，預設是「大圖檔名_cut」')
    p.add_argument('--anim', action='store_true', help='動態貼圖：一列是一張')
    p.add_argument('--ms', type=int, default=100, help='動態：每格毫秒')
    p.add_argument('--loops', type=int, default=0, help='動態：重複次數 1–4，預設在 4 秒內盡量多')
    o = p.parse_args()

    src = Path(o.sheet)
    sheet = Image.open(src)
    print(f'大圖 {sheet.width}×{sheet.height}，每格約 {sheet.width // o.cols}×{sheet.height // o.rows}')
    sheet = remove_bg(sheet, o.bg)
    cells = []
    for r in range(o.rows):
        for c in range(o.cols):
            cells.append(sheet.crop((round(c * sheet.width / o.cols), round(r * sheet.height / o.rows),
                                     round((c + 1) * sheet.width / o.cols), round((r + 1) * sheet.height / o.rows))))
    for i, cell in enumerate(cells):
        b = bbox(cell)
        if b and (b[0] == 0 or b[1] == 0 or b[2] == cell.width or b[3] == cell.height):
            warn(f'第 {i // o.cols + 1} 列第 {i % o.cols + 1} 格的圖碰到格線，可能被切到或混到隔壁')

    count = o.rows if o.anim else len(cells)
    if not 1 <= o.main <= count:
        p.error(f'--main 要在 1 到 {count} 之間')
    if count not in (ANIM_COUNTS if o.anim else STATIC_COUNTS):
        warn(f'共 {count} 張，不符合 LINE 規定的張數（Lian 沒有這個限制）')
    out = Path(o.out) if o.out else src.with_name(src.stem + '_cut')
    line, lian = out / 'line', out / 'lian'
    for d in (line, lian):
        d.mkdir(parents=True, exist_ok=True)
        for old in d.glob('*.png'):                       # 清掉這支腳本上次輸出的圖，避免新舊混在一起
            if old.stem in ('main', 'tab') or old.stem.isdigit():
                old.unlink()

    if o.anim:
        n = o.cols
        if not 5 <= n <= 20:
            warn(f'每張 {n} 格，LINE 規定 5–20 格')
        loops = o.loops or max(1, min(4, 4000 // (n * o.ms)))
        if n * o.ms * loops > 4000 or loops > 4:
            warn(f'總長 {n * o.ms * loops / 1000:g} 秒、重複 {loops} 次，LINE 上限是 4 秒、4 次')
        for r in range(o.rows):
            row = cells[r * n:(r + 1) * n]
            boxes = [b for b in map(bbox, row) if b]
            if not boxes:
                warn(f'第 {r + 1} 列是空的，已略過')
                continue
            # 整列用同一個裁切範圍，角色才不會每格大小、位置亂跳
            w0, h0 = min(f.width for f in row), min(f.height for f in row)
            box = (min(b[0] for b in boxes), min(b[1] for b in boxes),
                   min(w0, max(b[2] for b in boxes)), min(h0, max(b[3] for b in boxes)))
            row = [f.crop(box) for f in row]
            name = f'{r + 1:02d}.png'
            save_apng([fit(f, LINE_ANIM, 4) for f in row], line / name, o.ms, loops)
            save_apng([fit(f, LINE_ANIM, 4) for f in row], lian / name, o.ms, 0)   # Lian：一直循環
            if r + 1 == o.main:
                save_apng([fit(f, (240, 240), 4) for f in row], line / 'main.png', o.ms, loops)
                save(fit(row[0], (96, 74), 2), line / 'tab.png')
    else:
        for i, cell in enumerate(cells):
            b = bbox(cell)
            if not b:
                warn(f'第 {i + 1} 張是空的，已略過')
                continue
            art = cell.crop(b)
            if max(art.size) < 300:
                warn(f'第 {i + 1} 張原圖只有 {art.width}×{art.height}，放大後會模糊')
            save(fit(art, LINE_STATIC, 10), line / f'{i + 1:02d}.png')
            save(fit(art, LIAN, 14), lian / f'{i + 1:02d}.png')
            if i + 1 == o.main:
                save(fit(art, (240, 240), 6), line / 'main.png')
                save(fit(art, (96, 74), 2), line / 'tab.png')

    files = sorted(line.glob('*.png'))
    zp = out / 'line.zip'
    with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in files:
            z.write(f, f.name)
    if zp.stat().st_size > 60 * MB:
        warn('line.zip 超過 60MB，LINE 不收')
    print(f'完成：{out}/lian（匯入 Lian）、{out}/line.zip（上傳 LINE，{len(files)} 個檔）')
    for w in warnings:
        print('⚠️ ', w)


if __name__ == '__main__':
    main()
