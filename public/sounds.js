'use strict';
/* ───────────── 提示音：全部用 Web Audio 即時合成，不需要音效檔 ───────────── */

const SOUNDS = [
  { id: 'ding', name: '叮' },
  { id: 'chime', name: '叮咚' },
  { id: 'drop', name: '水滴' },
  { id: 'marimba', name: '木琴' },
  { id: 'bell', name: '鐘聲' },
  { id: 'pop', name: '啵' },
];

let soundCtx;
function tone(ctx, { freq, to, type = 'sine', at = 0, dur = 0.25, vol = 0.15, attack = 0.01 }) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

function playSound(id) {
  try {
    soundCtx = soundCtx || new AudioContext();
    if (soundCtx.state === 'suspended') soundCtx.resume();
    const c = soundCtx;
    switch (id) {
      case 'chime':
        tone(c, { freq: 1318.5, type: 'triangle', dur: 0.35, vol: 0.16 });
        tone(c, { freq: 1046.5, type: 'triangle', at: 0.16, dur: 0.5, vol: 0.16 });
        break;
      case 'drop':
        tone(c, { freq: 1500, to: 420, dur: 0.18, vol: 0.18, attack: 0.005 });
        break;
      case 'marimba':
        [1046.5, 1318.5, 1568].forEach((f, i) => tone(c, { freq: f, at: i * 0.09, dur: 0.22, vol: 0.14, attack: 0.004 }));
        break;
      case 'bell':
        tone(c, { freq: 880, dur: 1.1, vol: 0.12, attack: 0.004 });
        tone(c, { freq: 1760, dur: 0.6, vol: 0.05, attack: 0.004 });
        tone(c, { freq: 2640, dur: 0.35, vol: 0.03, attack: 0.004 });
        break;
      case 'pop':
        tone(c, { freq: 520, to: 180, type: 'square', dur: 0.08, vol: 0.06, attack: 0.002 });
        break;
      default: // ding
        tone(c, { freq: 880, to: 1320, dur: 0.25, vol: 0.15, attack: 0.02 });
    }
  } catch { /* 瀏覽器不支援或還沒互動過，略過 */ }
}

/** 設定頁：選擇提示音（點一下會試聽） */
function soundPicker() {
  const wrap = h('div', { class: 'sound-picker' + (S.settings.sound ? '' : ' off') });
  const draw = () => wrap.replaceChildren(...SOUNDS.map((s) => h('button', {
    class: 'sound-chip' + (S.settings.soundType === s.id ? ' on' : ''),
    onclick: () => { S.settings.soundType = s.id; saveSettings(); playSound(s.id); draw(); },
  }, '♪ ' + t(s.name))));
  draw();
  return wrap;
}
