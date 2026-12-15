import { createChristmasTreeScene } from './scene.js';
import {
  LocalSession,
  createSyncedSession,
  detectServer,
  roomFromLocation,
} from './sync.js';

function readLabel(value, maxLength = 48) {
  if (!value) return '';
  const normalized = String(value)
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(normalized).slice(0, maxLength).join('');
}

function readSponsorUrl(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

const searchParams = new URLSearchParams(window.location.search);
const directFull = searchParams.get('mode') === 'full';
const clubName = readLabel(searchParams.get('club') || searchParams.get('group'));
const sponsorName = readLabel(searchParams.get('sponsor'));
const sponsorUrl = readSponsorUrl(searchParams.get('sponsorUrl'));

const app = document.querySelector('#app');
const canvas = document.querySelector('#scene');
const entry = document.querySelector('#entry');
const greeting = document.querySelector('#greeting');
const greetingClub = document.querySelector('#greetingClub');
const greetingSponsor = document.querySelector('#greetingSponsor');
const greetingSponsorLink = document.querySelector('#greetingSponsorLink');
const greetingSponsorText = document.querySelector('#greetingSponsorText');
const modeButtons = [...document.querySelectorAll('.mode-button')];
const pairIndicator = document.querySelector('#pairIndicator');
const pairSlots = [...pairIndicator.querySelectorAll('.slot')];
const musicBtn = document.querySelector('#musicBtn');
const fullscreenBtn = document.querySelector('#fullscreenBtn');
const menuBtn = document.querySelector('#menuBtn');
const creditsBtn = document.querySelector('#creditsBtn');
const credits = document.querySelector('#credits');
const creditsClose = document.querySelector('#creditsClose');
const creditsSponsor = document.querySelector('#creditsSponsor');
const fatal = document.querySelector('#fatal');

const room = roomFromLocation();

let scene = null;
let session = new LocalSession();
let mode = null;
let busy = false;
const pointers = new Map();
let dragState = null;
let pinchState = null;
let pendingDragX = 0;
let pendingZoomFactor = 1;
let gestureHadPinch = false;
let audio = null;
let musicDesired = false;
let serverPromise = null;
let lastPairState = '';
let firstFrameDone = false;
let directFullscreenPending = directFull;

function updateMusicButton() {
  if (!audio) return;
  const muted = audio.paused;
  musicBtn.classList.toggle('is-muted', muted);
  musicBtn.setAttribute('aria-label', muted ? '开启背景音乐' : '关闭背景音乐');
  musicBtn.title = muted ? '开启背景音乐' : '关闭背景音乐';
}

function tryPlayMusic() {
  if (!audio || !musicDesired) return;
  const result = audio.play();
  if (result && typeof result.catch === 'function') {
    result.catch(() => {
      updateMusicButton();
    });
  }
  updateMusicButton();
}

function setMusic(want) {
  musicDesired = Boolean(want);
  if (!audio) return;
  if (musicDesired) tryPlayMusic();
  else audio.pause();
  updateMusicButton();
}

function setupAudio() {
  audio = new Audio('./audio/we-wish-you-a-merry-christmas.mp3');
  audio.loop = true;
  audio.preload = 'metadata';
  audio.volume = 0.58;
  for (const eventName of ['play', 'playing', 'pause', 'ended', 'loadedmetadata']) {
    audio.addEventListener(eventName, updateMusicButton);
  }
  updateMusicButton();
}

function applyPromoBranding() {
  if (clubName) {
    greetingClub.textContent = clubName;
    greetingClub.hidden = false;
    document.title = `${clubName} · Merry Christmas`;
  }

  if (!sponsorName) return;

  greetingSponsor.hidden = false;
  if (sponsorUrl) {
    greetingSponsorLink.textContent = sponsorName;
    greetingSponsorLink.href = sponsorUrl;
    greetingSponsorLink.setAttribute('aria-label', `鸣谢：${sponsorName}`);
    greetingSponsorLink.hidden = false;
    greetingSponsorText.hidden = true;
  } else {
    greetingSponsorText.textContent = sponsorName;
    greetingSponsorText.hidden = false;
    greetingSponsorLink.hidden = true;
  }

  creditsSponsor.hidden = false;
  creditsSponsor.replaceChildren('鸣谢：');
  if (sponsorUrl) {
    const link = document.createElement('a');
    link.href = sponsorUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = sponsorName;
    creditsSponsor.append(link);
  } else {
    creditsSponsor.append(sponsorName);
  }
}

function setBusy(value) {
  busy = value;
  app.classList.toggle('is-busy', value);
  entry.classList.toggle('is-busy', value);
  for (const button of modeButtons) button.disabled = value;
}

function requestFullscreenQuietly() {
  if (document.fullscreenElement) return;
  const request = document.documentElement.requestFullscreen?.();
  if (request && typeof request.catch === 'function') {
    request.catch(() => {
      // Fullscreen is a convenience; the single-screen scene still works without it.
    });
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  } else {
    requestFullscreenQuietly();
  }
}

async function chooseMode(choice) {
  if (busy) return;
  setBusy(true);
  setMusic(choice === 'left' || choice === 'full');

  if (choice === 'full') {
    requestFullscreenQuietly();
    activateMode('full', new LocalSession());
    setBusy(false);
    return;
  }

  try {
    const serverAvailable = await serverPromise;
    const nextSession = await createSyncedSession({ side: choice, room, serverAvailable });
    activateMode(choice, nextSession);
  } catch (error) {
    console.error('Unable to start the synced scene.', error);
  } finally {
    setBusy(false);
  }
}

function activateMode(nextMode, nextSession) {
  if (session && session !== nextSession) session.close();
  session = nextSession;
  mode = nextMode;
  app.dataset.mode = nextMode;
  if (nextMode === 'left' || nextMode === 'right') {
    app.dataset.side = nextMode;
  } else {
    delete app.dataset.side;
  }
  scene.setMode(nextMode === 'full' ? 'full' : nextMode);
  document.documentElement.classList.remove('direct-full');
  greeting.setAttribute('aria-hidden', String(nextMode === 'right'));
  entry.classList.add('is-hidden');
  entry.setAttribute('aria-hidden', 'true');
  pairIndicator.hidden = nextMode === 'full';
  lastPairState = '';
  updatePairIndicator(true);
  closeCredits();
}

function showMenu() {
  if (busy) return;
  document.documentElement.classList.remove('direct-full');
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch(() => {});
  }
  if (session) session.close();
  session = new LocalSession();
  mode = null;
  delete app.dataset.mode;
  delete app.dataset.side;
  scene.setMode('full');
  setMusic(false);
  greeting.setAttribute('aria-hidden', 'false');
  entry.classList.remove('is-hidden');
  entry.setAttribute('aria-hidden', 'false');
  pairIndicator.hidden = true;
  lastPairState = '';
  closeCredits();
}

function updatePairIndicator(force = false) {
  const connectsToPartner = Boolean(session && session.partnerOnline);
  app.classList.toggle('has-partner', connectsToPartner);
  // In split mode the greeting lives at the left edge of the combined stage.
  // If a right screen is standing alone, show it there as well.
  greeting.setAttribute('aria-hidden', String(mode === 'right' && connectsToPartner));

  const split = mode === 'left' || mode === 'right';
  if (!split) {
    if (force || lastPairState !== 'hidden') {
      pairIndicator.hidden = true;
      lastPairState = 'hidden';
    }
    return;
  }
  const isLeft = mode === 'left';
  const partnerOnline = Boolean(session && session.partnerOnline);
  const key = `${isLeft ? 'L' : 'R'}:${partnerOnline ? 'on' : 'off'}`;
  if (!force && key === lastPairState) return;
  lastPairState = key;
  pairIndicator.hidden = false;
  pairSlots[0].classList.toggle('is-self', isLeft);
  pairSlots[1].classList.toggle('is-self', !isLeft);
  pairSlots[0].classList.toggle('is-partner', !isLeft);
  pairSlots[1].classList.toggle('is-partner', isLeft);
  pairSlots[0].classList.toggle('is-online', !isLeft && partnerOnline);
  pairSlots[1].classList.toggle('is-online', isLeft && partnerOnline);
  pairIndicator.setAttribute('aria-label', partnerOnline ? '双屏已连接' : '等待另一侧上线');
}

function closeCredits() {
  if (credits.hidden) return;
  credits.hidden = true;
  creditsBtn.setAttribute('aria-expanded', 'false');
}

function openCredits() {
  credits.hidden = false;
  creditsBtn.setAttribute('aria-expanded', 'true');
  creditsClose.focus();
}

function setupCredits() {
  creditsBtn.setAttribute('aria-expanded', 'false');
  creditsBtn.addEventListener('click', openCredits);
  creditsClose.addEventListener('click', () => {
    closeCredits();
    creditsBtn.focus();
  });
  credits.addEventListener('pointerdown', (event) => {
    if (event.target === credits) {
      closeCredits();
      creditsBtn.focus();
    }
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !credits.hidden) {
      event.preventDefault();
      closeCredits();
      creditsBtn.focus();
    }
  });
}

function setupControls() {
  musicBtn.addEventListener('click', () => {
    if (!audio) return;
    if (audio.paused) setMusic(true);
    else setMusic(false);
  });
  fullscreenBtn.addEventListener('click', toggleFullscreen);
  menuBtn.addEventListener('click', showMenu);

  document.addEventListener('fullscreenchange', () => {
    directFullscreenPending = false;
    const isFullscreen = Boolean(document.fullscreenElement);
    fullscreenBtn.setAttribute('aria-label', isFullscreen ? '退出全屏' : '进入全屏');
    fullscreenBtn.title = isFullscreen ? '退出全屏' : '全屏';
  });
}

function flushDrag() {
  if (Math.abs(pendingDragX) < 0.01) return;
  const dx = pendingDragX / Math.max(1, canvas.clientHeight);
  pendingDragX = 0;
  if (Math.abs(dx) > 0.00012) session.sendDrag(dx);
}

function flushZoom() {
  if (Math.abs(pendingZoomFactor - 1) < 0.0005) {
    pendingZoomFactor = 1;
    return;
  }
  const factor = Math.max(0.5, Math.min(2, pendingZoomFactor));
  pendingZoomFactor = 1;
  session.sendZoomFactor(factor);
}

function pointerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function releaseCapture(pointerId) {
  try {
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  } catch {
    // Pointer capture is optional.
  }
}

function setupInteraction() {
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (musicDesired && audio?.paused) tryPlayMusic();
    if (directFullscreenPending) {
      directFullscreenPending = false;
      if (!document.fullscreenElement) requestFullscreenQuietly();
    }
    if (pointers.size >= 2) {
      event.preventDefault();
      return;
    }

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    pointers.set(event.pointerId, {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    });

    if (pointers.size === 1) {
      gestureHadPinch = false;
      dragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        startedAt: performance.now(),
        moved: false,
      };
      pinchState = null;
      pendingDragX = 0;
      pendingZoomFactor = 1;
      app.classList.add('is-dragging');
    } else if (pointers.size === 2) {
      flushDrag();
      pendingDragX = 0;
      dragState = null;
      gestureHadPinch = true;
      const [a, b] = [...pointers.values()];
      pinchState = {
        ids: [a.id, b.id],
        lastDistance: Math.max(1, pointerDistance(a, b)),
      };
      pendingZoomFactor = 1;
      app.classList.add('is-dragging');
    }
    event.preventDefault();
  });

  canvas.addEventListener('pointermove', (event) => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    if (pinchState && pointers.size >= 2) {
      const a = pointers.get(pinchState.ids[0]);
      const b = pointers.get(pinchState.ids[1]);
      if (a && b) {
        const distance = pointerDistance(a, b);
        if (distance > 0 && pinchState.lastDistance > 0) {
          const factor = Math.max(0.6, Math.min(1.7, distance / pinchState.lastDistance));
          pendingZoomFactor *= factor;
          pinchState.lastDistance = distance;
        }
      }
      event.preventDefault();
      return;
    }

    if (dragState && dragState.pointerId === event.pointerId) {
      const dx = event.clientX - dragState.lastX;
      dragState.lastX = event.clientX;
      pendingDragX += dx;
      if (
        Math.abs(event.clientX - dragState.startX) > 5 ||
        Math.abs(event.clientY - dragState.startY) > 5
      ) {
        dragState.moved = true;
      }
      event.preventDefault();
    }
  });

  function endPointer(event, cancelled) {
    const pointerId = event.pointerId;
    const pointer = pointers.get(pointerId);
    if (!pointer) return;

    if (pinchState && pointers.size >= 2) {
      flushZoom();
      pointers.delete(pointerId);
      pinchState = null;
      releaseCapture(pointerId);
      if (pointers.size === 1) {
        const remaining = pointers.values().next().value;
        dragState = {
          pointerId: remaining.id,
          startX: remaining.x,
          startY: remaining.y,
          lastX: remaining.x,
          startedAt: performance.now(),
          moved: true,
        };
        pendingDragX = 0;
      } else {
        dragState = null;
        app.classList.remove('is-dragging');
      }
      if (pointers.size === 0) {
        gestureHadPinch = false;
        pendingZoomFactor = 1;
        app.classList.remove('is-dragging');
      }
      event.preventDefault();
      return;
    }

    if (dragState && dragState.pointerId === pointerId) {
      flushDrag();
      const elapsed = performance.now() - dragState.startedAt;
      if (!cancelled && !dragState.moved && elapsed < 700 && !gestureHadPinch) {
        session.sendTap();
      }
      pointers.delete(pointerId);
      releaseCapture(pointerId);
      dragState = null;
      pinchState = null;
      pendingDragX = 0;
      if (pointers.size === 0) {
        gestureHadPinch = false;
        pendingZoomFactor = 1;
        app.classList.remove('is-dragging');
      }
      event.preventDefault();
      return;
    }

    // Any unmatched pointer (for example a third finger) should still be cleaned up.
    pointers.delete(pointerId);
    releaseCapture(pointerId);
    if (pointers.size === 0) {
      dragState = null;
      pinchState = null;
      gestureHadPinch = false;
      app.classList.remove('is-dragging');
    }
  }

  canvas.addEventListener('pointerup', (event) => endPointer(event, false));
  canvas.addEventListener('pointercancel', (event) => endPointer(event, true));
  canvas.addEventListener('lostpointercapture', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const pointer = pointers.get(event.pointerId);
    endPointer(
      {
        pointerId: event.pointerId,
        clientX: pointer.x,
        clientY: pointer.y,
        preventDefault() {},
      },
      true,
    );
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
      const gain = event.ctrlKey ? 0.012 : 0.0012;
      let factor = Math.exp(-event.deltaY * unit * gain);
      if (!Number.isFinite(factor)) return;
      factor = Math.max(0.7, Math.min(1.4, factor));
      session.sendZoomFactor(factor);
    },
    { passive: false },
  );

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('dragstart', (event) => event.preventDefault());
}

function setupModeButtons() {
  for (const button of modeButtons) {
    button.addEventListener('click', () => {
      chooseMode(button.dataset.mode);
    });
  }
}

function resizeScene() {
  if (!scene) return;
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  scene.resize(width, height, pixelRatio);
}

function showFatal(message) {
  fatal.hidden = false;
  fatal.textContent = message;
}

function setupWindowLifecycle() {
  window.addEventListener('pagehide', () => {
    if (session) session.close();
    audio?.pause();
  });
  window.addEventListener('beforeunload', () => {
    if (session) session.close();
    audio?.pause();
  });
}

function frame() {
  window.requestAnimationFrame(frame);
  if (document.visibilityState === 'hidden') return;

  const nowMs = session.nowMs();
  session.tick(nowMs);
  flushDrag();
  flushZoom();
  const time = session.timeSec();

  scene.render({
    time,
    yaw: session.userYaw,
    zoom: session.zoom,
    scatterStart: session.scatterStart,
    nowMs,
  });

  updatePairIndicator();

  if (!firstFrameDone) {
    firstFrameDone = true;
    app.classList.add('is-ready');
  }
}

function boot() {
  serverPromise = detectServer();
  applyPromoBranding();
  try {
    scene = createChristmasTreeScene(canvas);
  } catch (error) {
    console.error(error);
    showFatal('WebGL 无法启动。请使用支持 WebGL 的浏览器，或开启浏览器的硬件加速。');
    return;
  }

  setupAudio();
  setupModeButtons();
  setupControls();
  setupCredits();
  setupInteraction();
  setupWindowLifecycle();
  resizeScene();

  const resizeObserver = new ResizeObserver(resizeScene);
  resizeObserver.observe(canvas);
  window.addEventListener('resize', resizeScene);

  scene.setMode('full');
  window.requestAnimationFrame(frame);

  window.__xmas = {
    getState() {
      return {
        mode,
        busy,
        direct: directFull,
        sync: session.kind,
        yaw: session.userYaw,
        zoom: session.zoom,
        scatterStart: session.scatterStart,
        partnerOnline: Boolean(session.partnerOnline),
        timeSec: session.timeSec(),
        music: audio
          ? { paused: audio.paused, desired: musicDesired, volume: audio.volume, currentTime: audio.currentTime }
          : null,
        entryHidden: entry.classList.contains('is-hidden'),
        creditsOpen: !credits.hidden,
        fullscreen: Boolean(document.fullscreenElement),
      };
    },
  };

  if (directFull) chooseMode('full');
}

boot();
