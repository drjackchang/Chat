'use strict';
/* ───────────── 語音／視訊通話（WebRTC） ─────────────
   伺服器只轉送訊號（call_*）；聲音和畫面由兩台裝置直接傳，直連不通時走 TURN 轉接。
   流程：撥打方 call_invite → 對方 call_accept → 撥打方建立 offer → 對方 answer → 交換 ICE → 通話中 */

// ck：iOS 系統來電畫面（CallKit）的狀態：已經在系統響鈴的 callId、在系統畫面按了接聽的 callId
const CALL = { cur: null, ice: null, tone: null, ck: { incoming: new Set(), answer: '' } };
// 通話步驟紀錄：接了卻沒連上時送到伺服器日誌，判斷卡在哪一步（例如收到 offer 後沒有回 answer）
function step(c, s) {
  if (!c) return;
  const log = (c.steps ||= []);
  log.push(`${((Date.now() - (c.t0 || Date.now())) / 1000).toFixed(1)}s ${s}`);
  // 通話很久時留下開頭和最近的紀錄：「講到一半沒聲音」要看的是最後那幾步
  if (log.length > 60) log.splice(20, 1);
}

async function iceConfig() {
  if (CALL.ice && CALL.ice.exp > Date.now()) return CALL.ice.servers;
  try {
    const d = await api('GET', '/api/ice');
    CALL.ice = { servers: d.iceServers, exp: Date.now() + 30 * 60e3 }; CALL.turn = d.turn;
    return d.iceServers;
  } catch { return [{ urls: 'stun:stun.cloudflare.com:3478' }]; }
}

function mediaError(e, video) {
  const what = video ? '麥克風和相機' : '麥克風';
  if (!navigator.mediaDevices?.getUserMedia) return '這個瀏覽器不支援通話，請改用最新版的 Safari 或 Chrome（網址必須是 https）';
  if (e?.name === 'NotAllowedError') return `沒有${what}權限。請到手機或瀏覽器的設定允許 Lian 使用${what}，再試一次`;
  if (e?.name === 'NotFoundError') return `找不到${what}`;
  if (e?.name === 'NotReadableError') return `${what}正被其他 App 使用中`;
  return `無法使用${what}：${e?.message || e}`;
}
function getMedia(video, facing = 'user') {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: video ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
  });
}

// ── 鈴聲：來電響鈴、撥出等待音（Web Audio 合成，不需要音效檔）
function startTone(kind) {
  stopTone();
  const play = () => {
    try {
      soundCtx = soundCtx || new AudioContext();
      if (soundCtx.state === 'suspended') soundCtx.resume();
      if (kind === 'ring') {
        [0, 0.22, 0.9, 1.12].forEach((at, i) => tone(soundCtx, { freq: i % 2 ? 1046.5 : 1318.5, type: 'triangle', at, dur: 0.2, vol: 0.18 }));
        navigator.vibrate?.([400, 200, 400]);
      } else {
        tone(soundCtx, { freq: 440, at: 0, dur: 1.6, vol: 0.05, attack: 0.05 });
        tone(soundCtx, { freq: 480, at: 0, dur: 1.6, vol: 0.05, attack: 0.05 });
      }
    } catch { /* ignore */ }
  };
  play();
  CALL.tone = setInterval(play, kind === 'ring' ? 2600 : 4000);
}
function stopTone() { clearInterval(CALL.tone); CALL.tone = null; navigator.vibrate?.(0); }

// ── 撥打
async function startCall(chatId, video) {
  if (CALL.cur) return toast('你已經在通話中');
  const chat = S.chats.get(chatId);
  if (!chat || chat.type !== 'direct') return;
  if (!wsReady()) return;
  const peer = otherMember(chat);
  const c = CALL.cur = { ref: Math.random().toString(36).slice(2), id: null, chatId, peerId: peer.id, video, role: 'caller', state: 'calling', iceBuf: [], camOn: video, micOn: true, facing: 'user', t0: Date.now() };
  callUI();
  try { c.local = await getMedia(video); } catch (e) { endCallLocal(); return toast(mediaError(e, video), 6000); }
  if (CALL.cur !== c) { c.local.getTracks().forEach((t) => t.stop()); return; }
  showLocal();
  startTone('ringback');
  wsSend({ type: 'call_invite', chatId, video, ref: c.ref });
}

// ── 接聽／拒接
async function acceptCall() {
  const c = CALL.cur;
  if (!c || c.role !== 'callee' || c.state !== 'incoming') return;
  stopTone();
  nativeCall()?.clearIncoming?.({ callId: c.id }).catch?.(() => {});
  c.state = 'connecting'; renderCallUI();
  step(c, '按接聽');
  if (CALL.ck.answer === c.id) CALL.ck.answer = '';
  try { c.local = nativeCall() && !ANDROID ? await answerMediaIOS(c) : await getMedia(c.video); } catch (e) {
    if (CALL.cur !== c) return;
    step(c, '麥克風失敗 ' + (e?.name || e));
    toast(mediaError(e, c.video), 6000);
    wsSend({ type: 'call_reject', callId: c.id }); return endCallLocal();
  }
  if (CALL.cur !== c) { c.local.getTracks().forEach((t) => t.stop()); return; }
  showLocal();
  step(c, '麥克風OK');
  try { await createPeer(c); } catch (e) { step(c, '建立連線失敗 ' + (e?.message || e)); return callFailed(c, 'peer-error'); }
  wsSend({ type: 'call_accept', callId: c.id });
  step(c, '送出接聽');
}
// iPhone 接聽：系統來電畫面（CallKit）通話中會占住音訊，WKWebView 拿不到麥克風也播不出聲音，
// 所以系統畫面只負責響鈴。等 App 回到前景、收掉系統通話後，再取得麥克風；音訊還沒放開就多試幾次
async function answerMediaIOS(c) {
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const gone = () => { if (CALL.cur !== c) throw new Error('call-ended'); };
  if (document.hidden) {
    step(c, '等 App 回到前景');
    while (document.hidden) { await wait(300); gone(); }
  }
  await nativeCall().callEnded?.({ callId: c.id })?.catch?.(() => {});
  step(c, '音訊：已收掉系統來電畫面');
  for (let i = 1; ; i++) {
    await wait(i === 1 ? 400 : 800); gone();
    try { return await getMedia(c.video); } catch (e) {
      step(c, `音訊：第 ${i} 次取得麥克風失敗 ${e?.name || e}`);
      if (i >= 4) throw e;
    }
  }
}
function declineCall() {
  const c = CALL.cur;
  if (!c) return;
  wsSend({ type: c.role === 'callee' && c.state === 'incoming' ? 'call_reject' : 'call_hangup', callId: c.id });
  endCallLocal();
}
function hangUp() {
  const c = CALL.cur;
  if (!c) return;
  step(c, '按掛斷');
  if (c.id) wsSend({ type: 'call_hangup', callId: c.id });
  endCallLocal();
}

async function createPeer(c) {
  nativeCallStart(c);   // 原生 App：一接通就切成通話音訊（語音預設聽筒）
  const servers = await iceConfig();
  const pc = c.pc = new RTCPeerConnection({ iceServers: servers });
  step(c, `建立連線（${CALL.turn ? '有' : '無'}轉接設定，${servers.length} 組伺服器）`);
  c.local.getTracks().forEach((t) => pc.addTrack(t, c.local));
  c.remote = new MediaStream();
  pc.ontrack = (e) => { c.remote.addTrack(e.track); attachRemote(); };
  c.diag = { local: {}, remote: {}, sdp: 0 };
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    const typ = candType(e.candidate.candidate); c.diag.local[typ] = (c.diag.local[typ] || 0) + 1;
    wsSend({ type: 'call_signal', callId: c.id, data: { candidate: e.candidate.toJSON() } });
  };
  // 30 秒還連不上就結束，避免一直停在「連線中…」
  clearTimeout(c.connectTimer);
  c.connectTimer = setTimeout(() => { if (CALL.cur === c && c.state !== 'active') callFailed(c, 'timeout'); }, 30000);
  pc.oniceconnectionstatechange = () => {
    step(c, 'ice ' + pc.iceConnectionState);
    if (CALL.cur !== c) return;
    if (pc.iceConnectionState === 'failed' && !c.startedAt) callFailed(c, 'ice-failed');
    if ((pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') && pc.connectionState === undefined && c.state !== 'active') {
      onCallActive(c); renderCallUI();
    }
  };
  pc.onconnectionstatechange = () => {
    if (CALL.cur !== c) return;
    const st = pc.connectionState;
    step(c, '連線 ' + st);
    if (st === 'connected') {
      clearTimeout(c.connectTimer);
      if (c.state !== 'active') onCallActive(c);
      if (c.lostAt) { step(c, `連線：恢復（斷了 ${Math.round((Date.now() - c.lostAt) / 1000)} 秒）`); c.lostAt = 0; clearTimeout(c.repairTimer); c.repairTimer = null; }
      c.weak = false; renderCallUI();
    } else if (st === 'disconnected') { c.weak = true; renderCallUI(); }
    else if (st === 'failed' && !c.startedAt) callFailed(c, 'failed');
    if (c.startedAt && (st === 'disconnected' || st === 'failed')) repairLink(c);
  };
  return pc;
}
// ── 通話中斷線（例如 Wi-Fi 換成行動網路）：保留通話，重新找一條路連上；30 秒救不回來才結束
// 一律由撥出方送新的 offer，避免兩邊同時送；接聽方先發現時請對方送
const LINK_REPAIR_MS = 30000;
function repairLink(c, now = false) {
  if (c.repairTimer && !now) return;
  c.lostAt ||= Date.now();
  clearTimeout(c.repairTimer);
  const attempt = async () => {
    c.repairTimer = null;
    if (CALL.cur !== c || !c.pc) return;
    if (c.pc.connectionState === 'connected') { c.lostAt = 0; return; }
    if (Date.now() - c.lostAt > LINK_REPAIR_MS) return callFailed(c, 'failed');
    c.repairTimer = setTimeout(attempt, 6000);
    try {
      if (c.role === 'caller') await restartLink(c);
      else if (S.ws?.readyState === 1) { step(c, '連線：請對方重新連線'); wsSend({ type: 'call_signal', callId: c.id, data: { restart: true } }); }
    } catch (e) { step(c, '連線：重新連線失敗 ' + (e?.name || e)); }
  };
  // 短暫不穩通常幾秒內會自己恢復，先等一下；已經斷掉就馬上處理
  c.repairTimer = setTimeout(attempt, now || c.pc?.connectionState === 'failed' ? 0 : 2500);
}
async function restartLink(c) {
  if (S.ws?.readyState !== 1 || Date.now() - (c.restartAt || 0) < 4000) return;
  c.restartAt = Date.now();
  step(c, '連線：重新連線');
  const servers = await iceConfig(); // 通話很久時轉接憑證可能過期，換新的
  if (CALL.cur !== c || !c.pc) return;
  try { c.pc.setConfiguration({ iceServers: servers }); } catch { /* 舊瀏覽器不支援就沿用 */ }
  await c.pc.setLocalDescription(await c.pc.createOffer({ iceRestart: true }));
  wsSend({ type: 'call_signal', callId: c.id, data: { sdp: c.pc.localDescription.toJSON() } });
}

// ── 通話中顧好聲音：每 5 秒檢查一次，麥克風被系統停掉就重新取得，對方的聲音停播就重新播放
async function watchAudio(c) {
  if (CALL.cur !== c || c.state !== 'active' || !c.pc) return;
  playRemote(c);
  const mic = c.local?.getAudioTracks()[0];
  let sent = null, energy = null;
  try {
    (await c.pc.getStats()).forEach((x) => {
      if (x.kind !== 'audio') return;
      if (x.type === 'outbound-rtp') sent = x.packetsSent || 0;
      if (x.type === 'media-source') energy = x.totalAudioEnergy ?? null;
    });
  } catch { return; }
  if (CALL.cur !== c) return;
  const old = c.watch || {};
  const linked = c.pc.connectionState === 'connected';
  const dead = !mic || mic.readyState !== 'live' || mic.muted;
  // 真的麥克風一定有一點底噪；開著卻完全是 0，代表系統只給靜音
  const silent = c.micOn && energy != null && old.energy === energy;
  const stuck = linked && sent != null && old.sent === sent;
  c.watch = { sent, energy, bad: dead || stuck || silent ? (old.bad || 0) + 1 : 0 };
  if (!c.watch.bad || document.hidden) return;
  // 連續兩次才處理；只有「完全靜音」的情況最多試 3 次，免得一直重開麥克風
  if (c.watch.bad < 2 || (!dead && !stuck && (c.silentTries = (c.silentTries || 0) + 1) > 3)) return;
  c.watch = null;
  await renewMic(c, mic?.muted ? '被系統靜音' : dead ? '已停止' : stuck ? '沒有送出' : '只有靜音');
}
function playRemote(c) {
  const el = c.video ? c.els?.remoteV : c.els?.remoteA;
  if (!el || !c.remote || !el.paused) return;
  step(c, '音訊：對方的聲音停播，重新播放');
  attachRemote();
}
// 通話中不讓螢幕自動關掉（貼近耳朵時仍會由距離感測器關螢幕）：螢幕一關，系統就可能停掉麥克風
async function keepAwake(c) {
  if (!navigator.wakeLock || document.hidden || CALL.cur !== c || (c.wake && !c.wake.released)) return;
  try {
    const w = await navigator.wakeLock.request('screen');
    if (CALL.cur === c) c.wake = w; else w.release();
  } catch { /* 省電模式等情況會被拒絕 */ }
}
document.addEventListener('visibilitychange', () => {
  const c = CALL.cur;
  if (!c?.startedAt) return;
  step(c, document.hidden ? '音訊：App 到背景' : '音訊：App 回到前景');
  if (document.hidden) return;
  keepAwake(c); playRemote(c);
  setTimeout(() => watchAudio(c), 1000);
  setTimeout(() => watchAudio(c), 2500);
});
window.addEventListener('online', () => { const c = CALL.cur; if (c?.startedAt && c.pc?.connectionState !== 'connected') repairLink(c, true); });

function onCallActive(c) {
  c.state = 'active'; c.startedAt = Date.now();
  clearInterval(c.watchTimer);
  c.watchTimer = setInterval(() => watchAudio(c), 5000);
  keepAwake(c);
  wsSend({ type: 'call_connected', callId: c.id });
  clearInterval(c.statsTimer);
  setTimeout(() => sampleCallStats(c), 4000);
  c.statsTimer = setInterval(() => sampleCallStats(c), 15000);
  if (nativeCall()) nativeCallStart(c); else detectOutputs(c);
  if (nativeCall() && !ANDROID) [1500, 4500, 8000].forEach((ms) => setTimeout(() => reviveMic(c), ms));
}
// iPhone：系統來電畫面（CallKit）接手音訊時可能打斷麥克風。沒有送出封包就重新取得麥克風換上去
async function reviveMic(c) {
  const live = () => CALL.cur === c && c.state === 'active' && !!c.pc;
  if (!live() || c.reviving) return;
  c.reviving = true;
  try {
    let sent = 0;
    (await c.pc.getStats()).forEach((x) => { if (x.type === 'outbound-rtp' && x.kind === 'audio') sent = x.packetsSent || 0; });
    const old = c.local?.getAudioTracks()[0];
    const stuck = sent === (c.micSent || 0) || !old || old.readyState !== 'live' || old.muted;
    c.micSent = sent;
    if (stuck && live()) await swapMic(c, `沒有送出聲音（${sent}）`);
  } catch (e) { step(c, '音訊：重新取得麥克風失敗 ' + (e?.name || e)); } finally { c.reviving = false; }
}
async function renewMic(c, why) {
  if (c.reviving) return;
  c.reviving = true;
  try { await swapMic(c, why); } catch (e) { step(c, '音訊：重新取得麥克風失敗 ' + (e?.name || e)); } finally { c.reviving = false; }
}
async function swapMic(c, why) {
  const live = () => CALL.cur === c && c.state === 'active' && !!c.pc;
  const old = c.local?.getAudioTracks()[0];
  step(c, `音訊：麥克風${why}，重新取得`);
  const fresh = (await getMedia(false)).getAudioTracks()[0];
  const sender = c.pc.getSenders().find((x) => x.track?.kind === 'audio');
  if (!live() || !sender) { fresh.stop(); return; }
  fresh.enabled = c.micOn !== false;
  await sender.replaceTrack(fresh);
  if (old) { c.local.removeTrack(old); old.stop(); }
  c.local.addTrack(fresh);
  attachRemote();
  step(c, '音訊：麥克風已重新取得');
}
const candType = (line) => (/ typ (\w+)/.exec(line || '') || [])[1] || '?';
// 連線失敗：告訴伺服器卡在哪裡（記在 NAS 日誌），方便判斷是網路擋住還是程式問題
function callFailed(c, why) {
  if (CALL.cur !== c || c.failed) return;
  c.failed = true;
  clearTimeout(c.connectTimer);
  const fmt = (o) => Object.entries(o).map(([k, v]) => k + v).join(' ') || '無';
  const pc = c.pc;
  const diag = `${why}｜${c.role === 'caller' ? '撥出方' : '接聽方'}｜本機候選 ${fmt(c.diag?.local || {})}｜對方候選 ${fmt(c.diag?.remote || {})}｜SDP ${c.diag?.sdp || 0}｜ice ${pc?.iceConnectionState}/${pc?.iceGatheringState}｜轉接 ${CALL.turn ? '有' : '無'}`;
  toast(c.startedAt ? '通話中斷了' : '連不上對方，可能是網路限制。管理員設定通話轉接（TURN）後就能改善', 6000);
  step(c, '失敗 ' + why);
  wsSend({ type: 'call_failed', callId: c.id, diag });
  endCallLocal();
}
async function flushIce(c) {
  for (const cand of c.iceBuf.splice(0)) await c.pc.addIceCandidate(cand).catch(() => {});
}

// ── 伺服器傳來的通話事件
async function onCallEvent(ev) {
  try { await handleCallEvent(ev); } catch (e) {
    // 以前這裡出錯會被默默吞掉，畫面一直停在「連線中…」；現在記下來並結束這通電話
    const c = CALL.cur;
    if (!c || (ev.callId && c.id !== ev.callId)) return;
    step(c, `${ev.type} 出錯：${e?.name || ''} ${e?.message || e}`);
    if (c.state !== 'active') callFailed(c, 'signal-error');
  }
}
async function handleCallEvent(ev) {
  const c = CALL.cur;
  switch (ev.type) {
    case 'call_created':
      if (c && c.ref === ev.ref) c.id = ev.callId;
      break;
    case 'call_error':
      if (c && (!ev.ref || c.ref === ev.ref)) { toast(ev.message, 5000); endCallLocal(); }
      break;
    case 'call_invite': {
      if (c) return; // 已在通話中，伺服器會判斷忙線
      const chat = await ensureChat(ev.chatId);
      if (!chat || CALL.cur) return;
      CALL.cur = { id: ev.callId, chatId: ev.chatId, peerId: ev.from, video: !!ev.video, role: 'callee', state: 'incoming', iceBuf: [], camOn: !!ev.video, micOn: true, facing: 'user', t0: Date.now() };
      callUI();
      // 在原生來電畫面已經按了接聽：直接接起，不再響鈴
      if (CALL.ck.answer === ev.callId || (typeof takeNativeAutoAnswer === 'function' && takeNativeAutoAnswer(ev.callId))) { step(CALL.cur, '原生畫面接聽'); acceptCall(); break; }
      // iOS 系統來電畫面已經在響，網頁就不要再響一次
      if (!CALL.ck.incoming.has(ev.callId)) startTone('ring');
      if (document.visibilityState !== 'visible' && 'Notification' in window && Notification.permission === 'granted' && !pushActive()) {
        try { new Notification(userOf(ev.from).displayName, { body: t(ev.video ? '視訊來電' : '語音來電'), tag: 'call-' + ev.callId }); } catch { /* ignore */ }
      }
      break;
    }
    case 'call_accepted': {
      if (!c || c.id !== ev.callId || c.role !== 'caller') return;
      stopTone();
      c.state = 'connecting'; renderCallUI();
      step(c, '對方已接聽');
      const pc = await createPeer(c);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsSend({ type: 'call_signal', callId: c.id, data: { sdp: pc.localDescription.toJSON() } });
      step(c, '送出 offer');
      break;
    }
    case 'call_signal': {
      if (!c || c.id !== ev.callId || !c.pc) return;
      const { sdp, candidate, restart } = ev.data || {};
      if (restart) { if (c.role === 'caller' && c.startedAt) { step(c, '連線：對方要求重新連線'); await restartLink(c); } break; }
      if (sdp) c.diag.sdp++;
      if (candidate) { const typ = candType(candidate.candidate); c.diag.remote[typ] = (c.diag.remote[typ] || 0) + 1; }
      if (sdp) {
        step(c, '收到 ' + sdp.type);
        await c.pc.setRemoteDescription(sdp);
        if (sdp.type === 'offer') {
          const ans = await c.pc.createAnswer();
          await c.pc.setLocalDescription(ans);
          wsSend({ type: 'call_signal', callId: c.id, data: { sdp: c.pc.localDescription.toJSON() } });
          step(c, '送出 answer');
        }
        await flushIce(c);
      } else if (candidate) {
        if (c.pc.remoteDescription) await c.pc.addIceCandidate(candidate).catch(() => {});
        else c.iceBuf.push(candidate);
      }
      break;
    }
    case 'call_taken':
      // 這支 iPhone 在系統來電畫面接聽時，伺服器也會送 call_taken，這時不能結束
      if (c && c.id === ev.callId && CALL.ck.answer !== ev.callId && c.state === 'incoming') { toast('已在其他裝置接聽'); endCallLocal(); }
      break;
    case 'call_answering':
      if (c && c.id === ev.callId && c.role === 'caller') { c.answering = true; renderCallUI(); }
      break;
    case 'call_peer_away':
      if (c && c.id === ev.callId) { step(c, '對方斷線'); c.weak = true; renderCallUI(); }
      break;
    case 'call_peer_back':
      if (c && c.id === ev.callId) { c.weak = false; renderCallUI(); }
      break;
    case 'call_end':
      if (c && c.id === ev.callId) {
        step(c, '伺服器結束 ' + ev.status);
        const msg = { rejected: c.role === 'caller' ? '對方已拒接' : '', busy: '對方忙線中', missed: c.role === 'caller' ? '對方沒有接聽' : '', failed: '通話失敗' }[ev.status];
        if (msg) toast(msg);
        endCallLocal();
      }
      break;
  }
}
// WebSocket 重新連上時，把這通電話接回來
function callOnReconnect() {
  const c = CALL.cur;
  if (c?.id && c.state !== 'incoming') wsSend({ type: 'call_rejoin', callId: c.id });
  if (c?.startedAt && c.pc && c.pc.connectionState !== 'connected') repairLink(c, true);
}

function endCallLocal() {
  const c = CALL.cur;
  if (!c) return;
  CALL.cur = null;
  // 接了卻沒連上：把步驟送到伺服器日誌
  if (c.id && c.state === 'connecting' && !c.startedAt) wsSend({ type: 'call_diag', callId: c.id, role: c.role, steps: c.steps || [] });
  // 原生 App 的通話：音訊路徑（聽筒、擴音、藍牙）也送到伺服器日誌，方便查「聽不到聲音」
  else if (c.id && c.nativeStarted) wsSend({ type: 'call_diag', callId: c.id, role: c.role, steps: (c.steps || []).filter((x) => /音訊|audio|連線|斷線|失敗/.test(x)).slice(-40) });
  clearTimeout(c.connectTimer); clearInterval(c.statsTimer); clearInterval(c.watchTimer); clearTimeout(c.repairTimer);
  c.wake?.release?.().catch?.(() => {});
  nativeCallEnd(c);
  if (c.role === 'callee' && c.id) nativeCall()?.clearIncoming?.({ callId: c.id }).catch?.(() => {});
  if (c.id && !ANDROID) {
    CALL.ck.incoming.delete(c.id);
    if (CALL.ck.answer === c.id) CALL.ck.answer = '';
    nativeCall()?.callEnded?.({ callId: c.id }).catch?.(() => {}); // iOS：收掉系統的來電／通話畫面
  }
  stopTone();
  clearInterval(c.clock);
  try { c.pc?.close(); } catch { /* ignore */ }
  c.local?.getTracks().forEach((t) => t.stop());
  c.ui?.remove();
  document.body.classList.remove('in-call');
}

// ── 通話中控制
function toggleMic() {
  const c = CALL.cur; if (!c?.local) return;
  c.micOn = !c.micOn;
  c.local.getAudioTracks().forEach((t) => { t.enabled = c.micOn; });
  renderCallUI();
}
function toggleCam() {
  const c = CALL.cur; if (!c?.local || !c.video) return;
  c.camOn = !c.camOn;
  c.local.getVideoTracks().forEach((t) => { t.enabled = c.camOn; });
  renderCallUI();
}
async function flipCam() {
  const c = CALL.cur; if (!c?.local || !c.video) return;
  const facing = c.facing === 'user' ? 'environment' : 'user';
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
    const track = s.getVideoTracks()[0];
    const old = c.local.getVideoTracks()[0];
    const sender = c.pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (sender) await sender.replaceTrack(track);
    if (old) { c.local.removeTrack(old); old.stop(); }
    c.local.addTrack(track);
    track.enabled = c.camOn;
    c.facing = facing; showLocal(); renderCallUI();
  } catch { toast('無法切換鏡頭'); }
}

// ── 畫面
function fmtDur(sec) { return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }
function callUI() {
  const c = CALL.cur;
  const u = userOf(c.peerId);
  c.els = {
    remoteV: h('video', { class: 'call-remote', autoplay: true, playsinline: true }),
    remoteA: h('audio', { autoplay: true }),
    localV: h('video', { class: 'call-local', autoplay: true, playsinline: true, muted: true }),
    status: h('div', { class: 'call-status' }),
    ctrls: h('div', { class: 'call-ctrls' }),
  };
  c.ui = h('div', { class: 'call-ov' + (c.video ? ' video' : ''), role: 'dialog', 'aria-label': '通話' },
    c.els.remoteV, c.els.remoteA, c.els.localV,
    h('div', { class: 'call-info' },
      h('div', { class: 'call-av' }, avatar(u.avatar, u.displayName, u.id, 112)),
      h('div', { class: 'call-name' }, chatMeta(S.chats.get(c.chatId)).name || u.displayName),
      c.els.status),
    c.els.ctrls);
  document.body.append(c.ui);
  document.body.classList.add('in-call');
  c.clock = setInterval(() => { if (CALL.cur === c && c.state === 'active') c.els.status.textContent = t((c.weak ? '網路不穩…' : '') + fmtDur(Math.round((Date.now() - c.startedAt) / 1000))); }, 1000);
  renderCallUI();
}
function showLocal() {
  const c = CALL.cur; if (!c?.els || !c.video || !c.local) return;
  // 前鏡頭才左右鏡像（像照鏡子）；後鏡頭照實際方向顯示
  c.ui?.classList.toggle('rear', c.facing === 'environment');
  // iOS WebKit：<video> 改大小或位置後常停止繪製（只剩透明方框），重新接上串流才會恢復
  const el = c.els.localV;
  el.srcObject = null;
  el.srcObject = c.local;
  el.play?.().catch(() => {});
  c.local.getVideoTracks().forEach((t) => { if (!t.lianWatch) { t.lianWatch = true; t.addEventListener('unmute', () => { if (CALL.cur === c) showLocal(); }); } });
}
function attachRemote() {
  const c = CALL.cur; if (!c?.els) return;
  // 視訊通話的聲音跟著 <video> 播；語音通話用 <audio>（只用一個，避免聲音重複）
  const el = c.video ? c.els.remoteV : c.els.remoteA;
  if (el.srcObject !== c.remote) el.srcObject = c.remote;
  el.play?.().catch((e) => { if (e?.name !== 'AbortError') step(c, '音訊播放失敗 ' + (e?.name || e)); });
  if (c.video && c.remote.getVideoTracks().length && !c.ui.classList.contains('has-remote')) {
    c.ui.classList.add('has-remote');
    // 自己的畫面從全螢幕背景縮到右上角，版面變了要重新接上，iOS 才不會變透明方框
    requestAnimationFrame(() => requestAnimationFrame(showLocal));
  }
}
function ctrlBtn(ic, label, fn, cls = '') {
  return h('button', { class: 'call-btn ' + cls, onclick: fn, 'aria-label': label }, h('span', { class: 'call-ic' }, icon(ic)), h('em', {}, label));
}
// ── 原生 App（iOS／Android）的通話音訊外掛 LianCall：聽筒／擴音切換、靠近臉關螢幕
// 規格見 docs/NATIVE-CALLS.md。在一般瀏覽器裡不存在，就用下面的網頁做法。
const nativeCall = () => (typeof NATIVE !== 'undefined' && NATIVE ? nativePlugin('LianCall') : null);
const ROUTE_LABEL = { earpiece: '聽筒', speaker: '擴音', bluetooth: '藍牙', headphones: '耳機' };
function nativeCallStart(c) {
  const N = nativeCall();
  if (!N || c.nativeStarted) return;
  c.nativeStarted = true;
  // iPhone：外掛的 start() 會在 App 這邊啟用 audio session，和 WKWebView 自己的搶，
  // 真機上出現過接通後麥克風一個封包都沒送出、兩邊都沒聲音。音訊改由 WKWebView 自己管理
  if (!ANDROID) { step(c, '音訊由 WebKit 管理'); iosProximity(c); detectOutputs(c); return; }
  if (!CALL.routeListener) {
    CALL.routeListener = true;
    N.addListener?.('routeChange', ({ route }) => { step(CALL.cur, '音訊改走 ' + route); nativeAudioDiag(CALL.cur); if (CALL.cur?.nativeStarted && route) { CALL.cur.nativeRoute = route; renderCallUI(); } });
  }
  step(c, '原生音訊開始');
  N.start({ video: !!c.video }).then((r) => { step(c, '音訊走 ' + (r?.route || '?')); nativeAudioDiag(c); setTimeout(() => nativeAudioDiag(c), 3000); if (CALL.cur === c) { c.nativeRoute = r?.route || (c.video ? 'speaker' : 'earpiece'); renderCallUI(); } }).catch((e) => step(c, '原生音訊失敗 ' + (e?.message || e)));
}
// iPhone 貼近耳朵自動關螢幕：語音通話而且沒有切到擴音時開啟。通話結束時由 end() 關掉
// 要新版 iOS App 才有 proximity()，舊版沒有這個方法就略過
function iosProximity(c) {
  if (ANDROID || !c?.nativeStarted || CALL.cur !== c) return;
  const enabled = !c.video && !(c.outputs && c.speaker);
  nativeCall()?.proximity?.({ enabled }).then?.((r) => step(c, '距離感測器 ' + (r?.enabled ? '開' : '關'))).catch?.(() => {});
}
// 新版 Android App 才有 diag()：目前的通訊裝置、可用裝置、音訊模式、通話音量
function nativeAudioDiag(c) {
  if (!c || CALL.cur !== c) return;
  nativeCall()?.diag?.().then?.((r) => { if (r?.text) step(c, '音訊狀態 ' + r.text); }).catch?.(() => {});
}
function nativeCallEnd(c) { if (c?.nativeStarted) nativeCall()?.end().catch?.(() => {}); }

// ── iOS 系統來電畫面（CallKit）：鎖定時也會點亮螢幕響鈴。規格見 docs/NATIVE-CALLS.md「來電畫面」
// 在系統畫面按接聽／拒接／結束／靜音，原生程式會發事件過來；App 冷啟動時先問有沒有已經接聽的電話
// （Android 走 native.js 的 callAction／getPendingAction）
(() => {
  const N = nativeCall();
  if (!N?.addListener || ANDROID) return;
  const cur = (id) => (CALL.cur && CALL.cur.id === id ? CALL.cur : null);
  N.addListener('callIncoming', ({ callId }) => {
    if (!callId) return;
    const c = cur(callId);
    // 已經在 App 裡接聽，推播才到：立刻收掉系統畫面，免得它搶走通話的聲音
    if (c && c.state !== 'incoming') { N.callEnded?.({ callId }).catch?.(() => {}); return; }
    CALL.ck.incoming.add(callId);
    if (c) stopTone();
  });
  // 還沒收到邀請：App 回到前景、WebSocket 連上後伺服器會重送 call_invite，那時自動接聽
  N.addListener('callAnswer', ({ callId }) => {
    if (!callId) return;
    CALL.ck.answer = callId;
    if (cur(callId)?.state === 'incoming') acceptCall();
  });
  N.addListener('callEnd', ({ callId }) => {
    const c = cur(callId);
    if (!c) return;
    // 響鈴中按拒接：原生已通知伺服器，這裡只收掉畫面
    if (c.state === 'incoming') endCallLocal(); else hangUp();
  });
  N.addListener('callMute', ({ callId, muted }) => {
    const c = cur(callId);
    if (c?.local && c.micOn === !!muted) toggleMic();
  });
  N.pendingAnswer?.().then((r) => { if (r?.callId) CALL.ck.answer = r.callId; }).catch?.(() => {});
})();

// ── 擴音／聽筒：只有瀏覽器能選擇輸出裝置時才顯示（多數手機瀏覽器不行，聲音由系統決定）
async function detectOutputs(c) {
  const el = c.video ? c.els?.remoteV : c.els?.remoteA;
  if (!el?.setSinkId || !navigator.mediaDevices?.enumerateDevices) { if (nativeCall()) step(c, '音訊輸出：不支援切換'); return; }
  try {
    const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId);
    const ear = outs.find((d) => /earpiece|receiver|handset|聽筒|接收器|受話/i.test(d.label));
    // iPhone 通話預設就是擴音，清單裡沒有列出喇叭時用系統預設（空字串）代表擴音
    const spk = outs.find((d) => d !== ear && /speaker|揚聲|擴音|喇叭/i.test(d.label)) || (nativeCall() && !ANDROID ? { deviceId: '' } : null);
    if (nativeCall()) step(c, '音訊輸出：' + (outs.map((d) => d.label || '未命名').join('、') || '無法選擇').slice(0, 90));
    if (ear && spk) { c.outputs = [ear, spk]; c.speaker = !c.video ? false : true; await el.setSinkId((c.speaker ? spk : ear).deviceId); renderCallUI(); }
  } catch { /* 不支援就不顯示 */ }
}
async function toggleSpeaker() {
  const c = CALL.cur; if (!c) return;
  if (c.nativeRoute) {
    const want = c.nativeRoute === 'speaker' ? 'earpiece' : 'speaker';
    try { const r = await nativeCall().setRoute({ route: want }); c.nativeRoute = r?.route || want; } catch { /* 保持原狀 */ }
    return renderCallUI();
  }
  if (!c.outputs) return;
  c.speaker = !c.speaker;
  const el = c.video ? c.els.remoteV : c.els.remoteA;
  try { await el.setSinkId(c.outputs[c.speaker ? 1 : 0].deviceId); } catch { c.speaker = !c.speaker; }
  iosProximity(c);
  renderCallUI();
}
// ── 通話品質：定期回報給伺服器（直連或轉接、延遲、掉包），寫在 NAS 日誌方便判斷
async function sampleCallStats(c) {
  if (CALL.cur !== c || !c.pc || c.state !== 'active') return;
  try {
    const st = await c.pc.getStats();
    let pair = null;
    st.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
    if (!pair) st.forEach((r) => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair ||= r; });
    let lost = 0, recv = 0, jitter = 0, buffer = 0;
    st.forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'audio') {
        lost = r.packetsLost || 0; recv = r.packetsReceived || 0; jitter = Math.round((r.jitter || 0) * 1000);
        if (r.jitterBufferEmittedCount) buffer = Math.round((r.jitterBufferDelay / r.jitterBufferEmittedCount) * 1000);
      }
    });
    const stats = {
      path: pair ? `${st.get(pair.localCandidateId)?.candidateType || '?'}-${st.get(pair.remoteCandidateId)?.candidateType || '?'}` : '?',
      rtt: pair?.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null,
      loss: recv + lost ? Math.round((lost / (recv + lost)) * 1000) / 10 : 0, jitter, buffer,
    };
    wsSend({ type: 'call_stats', callId: c.id, stats });
    audioLevelDiag(c, st);
  } catch { /* ignore */ }
}

// 查「接通但沒聲音」：這段時間麥克風有沒有收到音、對方傳來的有沒有聲音、播放器有沒有在播。
// 只記音量數字，不含通話內容；跟著「通話步驟」送到伺服器日誌
function audioLevelDiag(c, st) {
  const now = { mic: null, recv: null, sent: 0, got: 0 };
  st.forEach((r) => {
    if (r.kind !== 'audio') return;
    if (r.type === 'media-source') now.mic = r.totalAudioEnergy ?? null;
    if (r.type === 'inbound-rtp') { now.recv = r.totalAudioEnergy ?? null; now.got = r.packetsReceived || 0; }
    if (r.type === 'outbound-rtp') now.sent = r.packetsSent || 0;
  });
  const old = c.audioPrev || { mic: 0, recv: 0, sent: 0, got: 0 };
  c.audioPrev = now;
  const vol = (k) => (now[k] == null ? '?' : (now[k] - (old[k] || 0)).toExponential(1));
  const el = c.video ? c.els.remoteV : c.els.remoteA;
  const mic = c.local?.getAudioTracks()[0], rem = c.remote?.getAudioTracks()[0];
  const state = (tr) => (!tr ? '無' : tr.readyState !== 'live' ? '已停' : tr.muted ? '被系統靜音' : tr.enabled ? '開' : '關');
  step(c, `音訊量 麥克風${state(mic)} ${vol('mic')} 送${now.sent - old.sent}｜對方${state(rem)} ${vol('recv')} 收${now.got - old.got}｜播放${el.paused ? '停' : '中'} ${Math.round(el.currentTime)}s`);
}

function renderCallUI() {
  const c = CALL.cur; if (!c?.els) return;
  const kind = c.video ? '視訊' : '語音';
  c.els.status.textContent = t({
    calling: c.answering ? '對方已接聽，連線中…' : `${kind}通話撥號中…`, incoming: `${kind}來電`, connecting: '連線中…',
    active: (c.weak ? '網路不穩…' : '') + fmtDur(Math.round((Date.now() - (c.startedAt || Date.now())) / 1000)),
  }[c.state]);
  c.ui.classList.toggle('cam-off', !c.camOn);
  if (c.state === 'incoming') {
    c.els.ctrls.replaceChildren(
      ctrlBtn('phoneOff', '拒接', declineCall, 'end'),
      ctrlBtn(c.video ? 'video' : 'phone', '接聽', acceptCall, 'accept'));
    return;
  }
  // replaceChildren 會把 null 印成文字「null」，所以先濾掉不顯示的按鈕
  c.els.ctrls.replaceChildren(...[
    ctrlBtn(c.micOn ? 'mic' : 'micOff', c.micOn ? '靜音' : '取消靜音', toggleMic, c.micOn ? '' : 'on'),
    c.nativeRoute ? ctrlBtn('volume', ROUTE_LABEL[c.nativeRoute] || '擴音', toggleSpeaker, c.nativeRoute === 'speaker' ? 'on' : '')
      : c.outputs?.length > 1 ? ctrlBtn('volume', c.speaker ? '擴音' : '聽筒', toggleSpeaker, c.speaker ? 'on' : '') : null,
    c.video ? ctrlBtn(c.camOn ? 'video' : 'videoOff', c.camOn ? '關鏡頭' : '開鏡頭', toggleCam, c.camOn ? '' : 'on') : null,
    c.video ? ctrlBtn('refresh', '翻轉', flipCam) : null,
    ctrlBtn('phoneOff', c.state === 'active' ? '掛斷' : '取消', hangUp, 'end'),
  ].filter(Boolean));
}

// ── 聊天室裡的通話紀錄
function callInfo(m) {
  let d = {};
  try { d = JSON.parse(m.text); } catch { /* ignore */ }
  const mine = m.senderId === S.me.id; // 我是撥打方
  const kind = d.video ? '視訊' : '語音';
  const missedForMe = !mine && ['missed', 'cancelled', 'busy'].includes(d.status);
  const label = d.status === 'ended' ? `${kind}通話` : mine
    ? { missed: '對方未接聽', cancelled: '已取消', rejected: '對方已拒接', busy: '對方忙線中', failed: '通話失敗' }[d.status] || `${kind}通話`
    : { rejected: '已拒接', failed: '通話失敗' }[d.status] || `未接${kind}來電`;
  return { d, label, sub: d.status === 'ended' ? fmtDur(d.duration || 0) : kind + '通話', missed: missedForMe };
}
function callPreviewText(m) { const i = callInfo(m); return `[通話] ${i.label}${i.d.status === 'ended' ? ' ' + i.sub : ''}`; }
function callBubble(m, chat) {
  const i = callInfo(m);
  return h('div', { class: 'bubble callrec' + (i.missed ? ' missed' : '') },
    h('span', { class: 'callrec-ic' }, icon(i.d.status === 'ended' ? (i.d.video ? 'video' : 'phone') : 'phoneOff')),
    h('span', { class: 'callrec-t' }, h('b', {}, i.label), h('small', {}, i.sub)),
    chat.type === 'direct' && !chat.peerGone ? h('button', { class: 'callrec-btn', onclick: () => startCall(chat.id, !!i.d.video) }, '回撥') : null);
}
