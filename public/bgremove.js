'use strict';
/* ───────────── 照片自動去背（在使用者的裝置上執行，照片不會上傳） ─────────────
 * 使用 MediaPipe Interactive Segmenter（Legacy API + 6MB 的 magic_touch 模型；新版 API 的模型要 30MB）：給一個「主體在哪裡」的點，
 * 回傳每個像素屬於主體的機率。預設點在照片中央，使用者點別的地方可以重新選取。
 * 第一次使用要下載約 21MB（程式 + 模型），之後瀏覽器會快取。
 */
const BGR = { base: '/vendor/mediapipe-1.3.0', seg: null, loading: null };
const BGR_MAX = 1024;   // 去背前先把照片縮到這個大小以內，手機上才不會太慢

function bgSegmenter() {
  if (BGR.seg) return Promise.resolve(BGR.seg);
  BGR.loading ||= (async () => {
    const { InteractiveSegmenterLegacy: InteractiveSegmenter, FilesetResolver } = await import(BGR.base + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(BGR.base + '/wasm');
    const make = (delegate) => InteractiveSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: BGR.base + '/magic_touch.tflite', delegate },
      outputCategoryMask: false, outputConfidenceMasks: true,
    });
    // 先試 GPU（快），不行再用 CPU
    try { BGR.seg = await make('GPU'); } catch { BGR.seg = await make('CPU'); }
    return BGR.seg;
  })().catch((e) => { BGR.loading = null; throw e; });
  return BGR.loading;
}

// 回傳一張和照片同比例、背景透明的 canvas；point 是 0–1 的相對座標
async function removeBackground(img, iw, ih, point = { x: 0.5, y: 0.5 }) {
  const seg = await bgSegmenter();
  const k = Math.min(1, BGR_MAX / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * k)), hgt = Math.max(1, Math.round(ih * k));
  const work = document.createElement('canvas');
  work.width = w; work.height = hgt;
  const wctx = work.getContext('2d');
  wctx.drawImage(img, 0, 0, w, hgt);

  const conf = await new Promise((resolve, reject) => {
    try {
      seg.segment(work, { keypoint: { x: Math.min(0.999, Math.max(0, point.x)), y: Math.min(0.999, Math.max(0, point.y)) } }, (r) => {
        const m = r.confidenceMasks?.[0];
        if (!m) return reject(new Error('去背失敗'));
        // 結果只在 callback 裡有效，先複製出來
        resolve({ data: new Float32Array(m.getAsFloat32Array()), w: m.width, h: m.height });
        r.close?.();
      });
    } catch (e) { reject(e); }
  });

  // 機率轉成透明度：邊緣保留一點柔和過渡，避免鋸齒
  const mask = document.createElement('canvas');
  mask.width = conf.w; mask.height = conf.h;
  const mctx = mask.getContext('2d');
  const id = mctx.createImageData(conf.w, conf.h);
  let kept = 0;
  for (let i = 0; i < conf.data.length; i++) {
    const v = Math.min(1, Math.max(0, (conf.data[i] - 0.3) / 0.4));
    const a = Math.round(v * v * (3 - 2 * v) * 255);
    id.data[i * 4 + 3] = a;
    if (a > 127) kept++;
  }
  if (kept < conf.data.length * 0.01) throw new Error('找不到主體，點一下照片裡想保留的東西再試一次');
  mctx.putImageData(id, 0, 0);
  wctx.globalCompositeOperation = 'destination-in';
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(mask, 0, 0, w, hgt);
  wctx.globalCompositeOperation = 'source-over';
  return work;
}

// 去背後的白色外框：把主體的形狀塗白，用來在四周描邊
function silhouette(src, color = '#fff') {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
  return c;
}
