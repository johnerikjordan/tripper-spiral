/* ═══════════════════════════════════════════════════════════════
   Tripper Spiral — app.js
   ═══════════════════════════════════════════════════════════════ */

// API key loaded from localStorage — never hardcoded in source
let apiKey = '';
const LS_KEY        = 'tripper_gemini_key';
const LS_ONBOARDED  = 'tripper_onboarded'; // set after first successful key save

// Model: gemini-2.5-flash-image (spec said "gemini-2.5-flash-image-preview" — corrected to live name)
// Alt:   gemini-3.1-flash-image-preview (newer, may hallucinate more aggressively)
// DO NOT ALTER THIS PROMPT — IT IS ARCHITECTURALLY SIGNIFICANT.
const PROMPT = 'Show what the scene looks like after the camera has panned 90 degrees to the left, revealing what was previously out of frame to the left side.';

const STEP_VALUES  = [8, 16, 32];
const STEPS_LABELS = [
  '8 steps — two full revolutions',
  '16 steps — four full revolutions',
  '32 steps — eight full revolutions',
];

/* ── State ── */
let frames = [];           // [{ base64, mimeType, failed }]
let uploadedFile = null;
let currentFrameIndex = 0;
let isPlaying = false;
let flipbookTimer = null;
let isRunning = false;

/* ── DOM refs ── */
const phaseUpload      = document.getElementById('phase-upload');
const phaseProcessing  = document.getElementById('phase-processing');
const phaseReveal      = document.getElementById('phase-reveal');

const dropZone         = document.getElementById('drop-zone');
const fileInput        = document.getElementById('file-input');
const browseBtn        = document.getElementById('browse-btn');
const uploadPrompt     = document.getElementById('upload-prompt');
const previewContainer = document.getElementById('preview-container');
const previewImg       = document.getElementById('preview-img');
const changeBtn        = document.getElementById('change-btn');
const uploadError      = document.getElementById('upload-error');
const settingsPanel    = document.getElementById('settings-panel');
const stepsSlider      = document.getElementById('steps-slider');
const stepsHelp        = document.getElementById('steps-help');
const startBtn         = document.getElementById('start-btn');

const progressText        = document.getElementById('progress-text');
const filmstripProcessing = document.getElementById('filmstrip-processing');

const flipbookImgA   = document.getElementById('flipbook-img-a');
const flipbookImgB   = document.getElementById('flipbook-img-b');
let   flipbookLayer  = 'a'; // which layer is currently visible
const flipbookBadge  = document.getElementById('flipbook-badge');
const filmstripReveal = document.getElementById('filmstrip-reveal');
const playPauseBtn   = document.getElementById('play-pause-btn');
const playIcon       = document.getElementById('play-icon');
const pauseIcon      = document.getElementById('pause-icon');
const stepBackBtn    = document.getElementById('step-back-btn');
const stepForwardBtn = document.getElementById('step-forward-btn');
const speedSelect    = document.getElementById('speed-select');
const apikeyOverlay  = document.getElementById('apikey-overlay');
const apikeyInput    = document.getElementById('apikey-input');
const apikeyToggle   = document.getElementById('apikey-toggle');
const apikeySaveBtn  = document.getElementById('apikey-save-btn');
const apikeyError    = document.getElementById('apikey-error');
const changeKeyBtn   = document.getElementById('change-key-btn');
const apikeyAbout    = document.getElementById('apikey-about');
const aboutVideoWrap = document.getElementById('about-video-wrap');
const aboutVideo     = document.getElementById('about-video');

const siteLogo        = document.getElementById('site-logo');
const keepTrippinBtn      = document.getElementById('keep-trippin-btn');
const continueOverlay     = document.getElementById('continue-overlay');
const continueProgressTxt = document.getElementById('continue-progress-text');
const shareBtn            = document.getElementById('share-btn');
const shareOptions    = document.getElementById('share-options');
const shareContactBtn = document.getElementById('share-contact-btn');
const shareGifBtn     = document.getElementById('share-gif-btn');
const restartBtn      = document.getElementById('restart-btn');

const errorOverlay    = document.getElementById('error-overlay');
const errorMessage    = document.getElementById('error-message');
const errorRestartBtn = document.getElementById('error-restart-btn');

/* ═══════════════════════════════════════
   API KEY MANAGEMENT
   ═══════════════════════════════════════ */

function initApiKey() {
  apiKey = localStorage.getItem(LS_KEY) ?? '';
  if (!apiKey) showApiKeyModal();
}

function showApiKeyModal(prefill = '') {
  apikeyInput.value = prefill || localStorage.getItem(LS_KEY) || '';
  apikeyError.hidden = true;
  apikeyAbout.hidden = !!localStorage.getItem(LS_ONBOARDED);
  apikeyOverlay.hidden = false;
  apikeyInput.focus();
}

function saveApiKey() {
  const val = apikeyInput.value.trim();
  if (!val) {
    showApiKeyInputError('Please paste your API key.');
    return;
  }
  if (!val.startsWith('AIza')) {
    showApiKeyInputError('This doesn\'t look right — Gemini keys start with "AIza".');
    return;
  }
  apiKey = val;
  localStorage.setItem(LS_KEY, val);
  localStorage.setItem(LS_ONBOARDED, '1');
  apikeyOverlay.hidden = true;
}

function showApiKeyInputError(msg) {
  apikeyError.textContent = msg;
  apikeyError.hidden = false;
}

// Show/hide key text
apikeyToggle.addEventListener('click', () => {
  const isHidden = apikeyInput.type === 'password';
  apikeyInput.type   = isHidden ? 'text' : 'password';
  apikeyToggle.textContent = isHidden ? 'Hide' : 'Show';
});

apikeySaveBtn.addEventListener('click', saveApiKey);

apikeyInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') saveApiKey();
});

changeKeyBtn.addEventListener('click', () => showApiKeyModal());

/* ── Logo spin on hover ── */
siteLogo.addEventListener('mouseenter', () => {
  if (!siteLogo.classList.contains('spinning')) {
    siteLogo.classList.add('spinning');
  }
});
siteLogo.addEventListener('animationend', () => {
  siteLogo.classList.remove('spinning');
});

/* ── About section video player ── */
aboutVideoWrap.addEventListener('click', () => {
  if (aboutVideo.paused) {
    aboutVideo.play();
    aboutVideoWrap.classList.add('playing');
  } else {
    aboutVideo.pause();
    aboutVideoWrap.classList.remove('playing');
  }
});

aboutVideo.addEventListener('ended', () => {
  aboutVideoWrap.classList.remove('playing');
});

// Boot
initApiKey();

/* ═══════════════════════════════════════
   PHASE MANAGEMENT
   ═══════════════════════════════════════ */

function showPhase(name) {
  phaseUpload.hidden     = name !== 'upload';
  phaseProcessing.hidden = name !== 'processing';
  phaseReveal.hidden     = name !== 'reveal';
}

/* ═══════════════════════════════════════
   UPLOAD / FILE HANDLING
   ═══════════════════════════════════════ */

browseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

changeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.click();
});

dropZone.addEventListener('click', (e) => {
  // Only open file picker when clicking the upload-prompt area
  if (!previewContainer.hidden) return;
  if (e.target === browseBtn) return;
  fileInput.click();
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', (e) => {
  if (!dropZone.contains(e.relatedTarget)) {
    dropZone.classList.remove('drag-over');
  }
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) handleFile(fileInput.files[0]);
});

function handleFile(file) {
  const valid = ['image/jpeg', 'image/png', 'image/webp'];
  if (!valid.includes(file.type)) {
    showUploadError('Unsupported file type. Please use JPG, PNG, or WebP.');
    return;
  }
  clearUploadError();
  uploadedFile = file;

  const reader = new FileReader();
  reader.onload = (e) => {
    previewImg.src = e.target.result;
    uploadPrompt.hidden     = true;
    previewContainer.hidden = false;
    settingsPanel.hidden    = false;
  };
  reader.readAsDataURL(file);
}

function showUploadError(msg) {
  uploadError.textContent = msg;
  uploadError.hidden = false;
}

function clearUploadError() {
  uploadError.textContent = '';
  uploadError.hidden = true;
}

/* ── Slider ── */
stepsSlider.addEventListener('input', () => {
  stepsHelp.textContent = STEPS_LABELS[stepsSlider.value];
});

/* ── Utility: file → raw base64 ── */
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = (e) => resolve(e.target.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ═══════════════════════════════════════
   GEMINI API
   ═══════════════════════════════════════ */

async function generateNextFrame(imageBase64, mimeType) {
  let response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { inline_data: { mime_type: mimeType, data: imageBase64 } },
                { text: PROMPT }
              ]
            }
          ],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT']
          }
        })
      }
    );
  } catch (networkErr) {
    throw new Error(`Network error: ${networkErr.message}`);
  }

  if (!response.ok) {
    let errData;
    try { errData = await response.json(); } catch { /* ignore parse error */ }
    const msg = errData?.error?.message ?? `HTTP ${response.status}`;
    console.error(`Gemini API error ${response.status}:`, errData);

    // 400/403 = bad API key; 404 = wrong model name; 429 = quota; 500+ = server error
    // All of these are unrecoverable — stop the chain
    if ([400, 403, 404, 429].includes(response.status) || response.status >= 500) {
      const label = {
        400: 'Bad request',
        403: 'API key invalid or restricted',
        404: 'Model not found — check model name',
        429: 'Quota exceeded or rate limited',
      }[response.status] ?? `Server error ${response.status}`;
      throw new FatalError(`${label}: ${msg}`);
    }
    throw new Error(`HTTP ${response.status}: ${msg}`);
  }

  const data = await response.json();
  console.log('Gemini response:', data); // DEBUG — open DevTools > Console to inspect

  const parts = data.candidates?.[0]?.content?.parts ?? [];

  // Support both camelCase (REST standard) and snake_case (some SDK versions)
  const imagePart = parts.find(p => p.inlineData ?? p.inline_data);

  if (!imagePart) {
    const reason    = data.candidates?.[0]?.finishReason;
    const textParts = parts.filter(p => p.text).map(p => p.text).join(' ');
    const detail    = reason ? `finishReason=${reason}` : '';
    const textSnip  = textParts ? ` text="${textParts.slice(0, 120)}"` : '';
    console.error('No image in Gemini response:', data);
    throw new Error(`No image in response. ${detail}${textSnip}`);
  }

  const imgData = imagePart.inlineData ?? imagePart.inline_data;
  return {
    base64:   imgData.data,
    mimeType: imgData.mimeType ?? imgData.mime_type,
  };
}

class FatalError extends Error {}

/* ═══════════════════════════════════════
   SPIRAL CHAIN
   ═══════════════════════════════════════ */

const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 2000;

async function generateWithRetry(base64, mimeType, frameNum, totalSteps) {
  let lastErr;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      progressText.textContent = `Frame ${frameNum} of ${totalSteps} — retry ${attempt} of ${MAX_RETRIES}\u2026`;
      await sleep(RETRY_DELAY_MS);
    }
    try {
      return await generateNextFrame(base64, mimeType);
    } catch (err) {
      if (err instanceof FatalError) throw err; // never retry fatal errors
      lastErr = err;
      console.warn(`Frame ${frameNum} attempt ${attempt + 1} failed: ${err.message}`);
    }
  }
  throw lastErr;
}

startBtn.addEventListener('click', () => {
  if (!uploadedFile) {
    showUploadError('Please upload an image first.');
    return;
  }
  if (isRunning) return;
  isRunning = true;
  runChain().finally(() => { isRunning = false; });
});

async function runChain() {
  const totalSteps = STEP_VALUES[parseInt(stepsSlider.value, 10)];

  // Transition to processing
  showPhase('processing');
  frames = [];
  filmstripProcessing.innerHTML = '';
  progressText.textContent = 'Preparing spiral\u2026';

  // Frame 0: the original upload
  const base64   = await fileToBase64(uploadedFile);
  const mimeType = uploadedFile.type;

  frames.push({ base64, mimeType, failed: false });
  addFrameCard(filmstripProcessing, frames[0], 0, false, true);

  let curBase64   = base64;
  let curMimeType = mimeType;

  for (let i = 1; i <= totalSteps; i++) {
    progressText.textContent = `Generating frame ${i} of ${totalSteps}\u2026`;

    try {
      const result = await generateWithRetry(curBase64, curMimeType, i, totalSteps);
      frames.push({ base64: result.base64, mimeType: result.mimeType, failed: false });
      addFrameCard(filmstripProcessing, frames.at(-1), i, false, false);
      curBase64   = result.base64;
      curMimeType = result.mimeType;
    } catch (err) {
      console.error(`Frame ${i} failed after all retries:`, err);

      if (err instanceof FatalError) {
        showFatalError(err.message);
        return;
      }

      // Non-fatal: show placeholder with actual error, keep using last good frame
      const errMsg = err.message ?? 'Unknown error';
      progressText.textContent = `Frame ${i} failed — ${errMsg}`;
      frames.push({ base64: null, mimeType: null, failed: true, error: errMsg });
      addFrameCard(filmstripProcessing, null, i, true, false, errMsg);
    }
  }

  progressText.textContent = 'Spiral complete!';
  await sleep(700);
  showRevealPhase();
}

/* ═══════════════════════════════════════
   FILMSTRIP CARDS
   ═══════════════════════════════════════ */

function addFrameCard(container, frameData, index, isFailed, isOriginal, errorMsg = '', showDownload = false) {
  const card = document.createElement('div');
  card.className = 'frame-card'
    + (isOriginal ? ' frame-original' : '')
    + (isFailed   ? ' frame-failed'   : '');

  if (isFailed) {
    const shortErr = errorMsg ? errorMsg.slice(0, 80) : 'API error';
    card.innerHTML = `
      <div class="frame-error">
        <span class="frame-error-icon">✕</span>
        <span class="frame-error-detail">${shortErr}</span>
      </div>
      <span class="frame-label">Frame ${index}</span>
    `;
  } else {
    const img = document.createElement('img');
    img.src = `data:${frameData.mimeType};base64,${frameData.base64}`;
    img.alt = isOriginal ? 'Original' : `Frame ${index}`;
    img.loading = 'lazy';
    card.appendChild(img);

    if (showDownload) {
      const dlBtn = document.createElement('button');
      dlBtn.className = 'frame-download-btn';
      dlBtn.title = 'Download this frame';
      dlBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 4v12M6 14l6 6 6-6"/><line x1="4" y1="22" x2="20" y2="22"/>
      </svg>`;
      dlBtn.addEventListener('click', e => {
        e.stopPropagation(); // don't trigger jumpToFrame
        downloadFrame(index);
      });
      card.appendChild(dlBtn);
    }

    const label = document.createElement('span');
    label.className = 'frame-label';
    label.textContent = isOriginal ? 'Original' : `Frame ${index}`;
    card.appendChild(label);
  }

  card.addEventListener('click', () => {
    if (!phaseReveal.hidden) jumpToFrame(index);
  });

  // Stagger animation so cards cascade in (especially visible during reveal rebuild)
  card.style.animationDelay = `${Math.min(container.children.length * 45, 450)}ms`;

  container.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'end' });
}

/* ═══════════════════════════════════════
   REVEAL PHASE
   ═══════════════════════════════════════ */

function showRevealPhase() {
  showPhase('reveal');

  // Populate reveal filmstrip (with download buttons)
  filmstripReveal.innerHTML = '';
  frames.forEach((frame, i) => {
    addFrameCard(filmstripReveal, frame, i, frame.failed, i === 0, frame.error ?? '', true);
  });

  keepTrippinBtn.disabled = false;

  // Reset flipbook
  currentFrameIndex = 0;
  renderFlipbookFrame(0);
  startPlayback();
}

function renderFlipbookFrame(index) {
  const frame = frames[index];
  if (!frame || frame.failed) return false;

  const src = `data:${frame.mimeType};base64,${frame.base64}`;

  // Determine which layer is incoming vs outgoing
  const incoming = flipbookLayer === 'a' ? flipbookImgB : flipbookImgA;
  const outgoing  = flipbookLayer === 'a' ? flipbookImgA : flipbookImgB;

  // Load new frame into the hidden layer, then crossfade
  incoming.src = src;
  incoming.classList.add('flipbook-active');
  outgoing.classList.remove('flipbook-active');
  flipbookLayer = flipbookLayer === 'a' ? 'b' : 'a';

  currentFrameIndex = index;

  const label = index === 0 ? 'Original' : `Frame ${index}`;
  flipbookBadge.textContent = `${label} \u00b7 ${index + 1} of ${frames.length}`;

  filmstripReveal.querySelectorAll('.frame-card').forEach((card, i) => {
    card.classList.toggle('active', i === index);
  });

  return true;
}

function nextFrame() {
  let next = (currentFrameIndex + 1) % frames.length;
  let tries = 0;
  while (frames[next]?.failed && tries < frames.length) {
    next = (next + 1) % frames.length;
    tries++;
  }
  renderFlipbookFrame(next);
}

function prevFrame() {
  let prev = (currentFrameIndex - 1 + frames.length) % frames.length;
  let tries = 0;
  while (frames[prev]?.failed && tries < frames.length) {
    prev = (prev - 1 + frames.length) % frames.length;
    tries++;
  }
  renderFlipbookFrame(prev);
}

function jumpToFrame(index) {
  if (!frames[index] || frames[index].failed) return;
  pausePlayback();
  renderFlipbookFrame(index);
}

/* ── Playback ── */
function startPlayback() {
  isPlaying = true;
  playIcon.setAttribute('hidden', '');
  pauseIcon.removeAttribute('hidden');
  clearInterval(flipbookTimer);
  flipbookTimer = setInterval(nextFrame, parseInt(speedSelect.value, 10));
}

function pausePlayback() {
  isPlaying = false;
  playIcon.removeAttribute('hidden');
  pauseIcon.setAttribute('hidden', '');
  clearInterval(flipbookTimer);
}

playPauseBtn.addEventListener('click', () => {
  if (isPlaying) pausePlayback();
  else startPlayback();
});

stepBackBtn.addEventListener('click', () => {
  pausePlayback();
  prevFrame();
});

stepForwardBtn.addEventListener('click', () => {
  pausePlayback();
  nextFrame();
});

speedSelect.addEventListener('change', () => {
  if (isPlaying) {
    clearInterval(flipbookTimer);
    flipbookTimer = setInterval(nextFrame, parseInt(speedSelect.value, 10));
  }
});

/* ═══════════════════════════════════════
   SHARE
   ═══════════════════════════════════════ */

// Toggle share options panel
shareBtn.addEventListener('click', () => {
  shareBtn.hidden    = true;
  shareOptions.hidden = false;
});

shareContactBtn.addEventListener('click', async () => {
  await generateContactSheet();
  shareOptions.hidden = true;
  shareBtn.hidden    = false;
});

shareGifBtn.addEventListener('click', async () => {
  await generateGif();
  shareOptions.hidden = true;
  shareBtn.hidden    = false;
});

/* ── Contact Sheet ── */
async function generateContactSheet() {
  const valid = frames.filter(f => !f.failed);
  if (valid.length === 0) return;

  shareContactBtn.textContent = 'Preparing\u2026';
  shareContactBtn.disabled = true;

  try {
    const CELL = 320;
    const PAD  = 12;
    const LABEL_H = 38;
    const COLS = Math.min(valid.length, 4);
    const ROWS = Math.ceil(valid.length / COLS);

    const canvas = document.createElement('canvas');
    canvas.width  = COLS * (CELL + PAD) + PAD;
    canvas.height = ROWS * (CELL + LABEL_H + PAD) + PAD;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Load all images in parallel (we have the data already — just hydrate Image objects)
    const imgs = await Promise.all(
      valid.map(frame => new Promise(resolve => {
        const img = new Image();
        img.onload  = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = `data:${frame.mimeType};base64,${frame.base64}`;
      }))
    );

    imgs.forEach((img, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const x = PAD + col * (CELL + PAD);
      const y = PAD + row * (CELL + LABEL_H + PAD);

      // Cell background
      ctx.fillStyle = '#161616';
      ctx.fillRect(x, y, CELL, CELL);

      // Accent border for original
      if (i === 0) {
        ctx.strokeStyle = '#ff4e1a';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2);
      }

      if (img) {
        const scale = Math.min(CELL / img.width, CELL / img.height);
        const sw = img.width  * scale;
        const sh = img.height * scale;
        const sx = x + (CELL - sw) / 2;
        const sy = y + (CELL - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh);
      }

      // Label
      ctx.fillStyle = i === 0 ? '#ff4e1a' : '#888880';
      ctx.font = '11px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        i === 0 ? 'ORIGINAL' : `FRAME ${i}`,
        x + CELL / 2,
        y + CELL + 24
      );
    });

    // Watermark
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.font = '10px "Space Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Tripper Spiral', canvas.width - PAD, canvas.height - 6);

    // Trigger download
    canvas.toBlob(blob => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href     = url;
      a.download = 'tripper-spiral.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }, 'image/png');

  } finally {
    shareContactBtn.textContent = 'Contact Sheet';
    shareContactBtn.disabled = false;
  }
}

/* ── GIF Animation ── */
async function generateGif() {
  const valid = frames.filter(f => !f.failed);
  if (valid.length < 2) return;

  shareGifBtn.textContent = 'Starting\u2026';
  shareGifBtn.disabled = true;

  try {
    if (typeof GIF === 'undefined') throw new Error('gif.js library not loaded');

    const SIZE  = 480;
    const DELAY = parseInt(speedSelect.value, 10);

    // Browsers block new Worker(crossOriginUrl) — fetch the script and wrap it
    // in a same-origin Blob URL to bypass the restriction.
    shareGifBtn.textContent = 'Loading encoder\u2026';
    const workerText = await fetch(
      'https://cdnjs.cloudflare.com/ajax/libs/gif.js/0.2.0/gif.worker.js'
    ).then(r => r.text());
    const workerUrl = URL.createObjectURL(
      new Blob([workerText], { type: 'application/javascript' })
    );

    const gif = new GIF({
      workers: 2,
      quality: 8,
      width:   SIZE,
      height:  SIZE,
      workerScript: workerUrl,
    });

    gif.on('progress', p => {
      shareGifBtn.textContent = `Encoding ${Math.round(p * 100)}%\u2026`;
    });

    const canvas = document.createElement('canvas');
    canvas.width  = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');

    for (const frame of valid) {
      const img = await loadImg(`data:${frame.mimeType};base64,${frame.base64}`);
      ctx.fillStyle = '#0d0d0d';
      ctx.fillRect(0, 0, SIZE, SIZE);
      const scale = Math.min(SIZE / img.width, SIZE / img.height);
      const w = img.width  * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
      gif.addFrame(canvas, { copy: true, delay: DELAY });
    }

    await new Promise((resolve, reject) => {
      gif.on('finished', blob => {
        URL.revokeObjectURL(workerUrl); // done with the worker blob
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href     = url;
        a.download = 'tripper-spiral.gif';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        resolve();
      });
      gif.on('error', reject);
      gif.render();
    });

  } catch (err) {
    console.error('GIF generation failed:', err);
    alert(`GIF failed: ${err.message}\nTry the Contact Sheet option instead.`);
  } finally {
    shareGifBtn.textContent = 'GIF Animation';
    shareGifBtn.disabled = false;
  }
}

function loadImg(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload  = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/* ═══════════════════════════════════════
   FRAME DOWNLOAD
   ═══════════════════════════════════════ */

function downloadFrame(index) {
  const frame = frames[index];
  if (!frame || frame.failed) return;
  const ext  = frame.mimeType.split('/')[1] || 'png';
  const name = index === 0 ? 'original' : `frame-${index}`;
  const a = document.createElement('a');
  a.href     = `data:${frame.mimeType};base64,${frame.base64}`;
  a.download = `tripper-spiral-${name}.${ext}`;
  a.click();
}

/* ═══════════════════════════════════════
   KEEP TRIPPIN' — CONTINUE THE SPIRAL
   ═══════════════════════════════════════ */

keepTrippinBtn.addEventListener('click', () => {
  if (isRunning) return;
  isRunning = true;
  keepTrippinBtn.disabled = true;
  continueChain().finally(() => {
    isRunning = false;
    keepTrippinBtn.disabled = false;
  });
});

async function continueChain() {
  const lastGood = [...frames].reverse().find(f => !f.failed && f.base64);
  if (!lastGood) return;

  const totalSteps = STEP_VALUES[parseInt(stepsSlider.value, 10)];
  let curBase64   = lastGood.base64;
  let curMimeType = lastGood.mimeType;

  continueOverlay.hidden = false;

  try {
    for (let i = 0; i < totalSteps; i++) {
      continueProgressTxt.textContent = `Generating frame ${i + 1} of ${totalSteps}\u2026`;
      const frameNum = frames.length;
      try {
        const result = await generateWithRetry(curBase64, curMimeType, frameNum, frames.length + totalSteps - 1);
        frames.push({ base64: result.base64, mimeType: result.mimeType, failed: false });
        addFrameCard(filmstripReveal, frames.at(-1), frames.length - 1, false, false, '', true);
        curBase64   = result.base64;
        curMimeType = result.mimeType;
      } catch (err) {
        if (err instanceof FatalError) {
          showFatalError(err.message);
          return;
        }
        const errMsg = err.message ?? 'Unknown error';
        frames.push({ base64: null, mimeType: null, failed: true, error: errMsg });
        addFrameCard(filmstripReveal, null, frames.length - 1, true, false, errMsg, false);
      }
    }
  } finally {
    continueOverlay.hidden = true;
  }
}

/* ═══════════════════════════════════════
   RESTART
   ═══════════════════════════════════════ */

restartBtn.addEventListener('click', doRestart);
errorRestartBtn.addEventListener('click', doRestart);

function doRestart() {
  pausePlayback();

  frames = [];
  uploadedFile = null;
  currentFrameIndex = 0;
  isRunning = false;

  errorOverlay.hidden    = true;
  continueOverlay.hidden = true;
  shareOptions.hidden    = true;
  shareBtn.hidden        = false;

  // Reset upload UI
  previewImg.src = '';
  previewContainer.hidden = true;
  uploadPrompt.hidden     = false;
  settingsPanel.hidden    = true;
  fileInput.value         = '';
  stepsSlider.value       = '0';
  stepsHelp.textContent   = STEPS_LABELS[0];
  clearUploadError();

  // Clear filmstrips
  filmstripProcessing.innerHTML = '';
  filmstripReveal.innerHTML     = '';

  flipbookImgA.src = '';
  flipbookImgB.src = '';
  flipbookImgA.classList.remove('flipbook-active');
  flipbookImgB.classList.remove('flipbook-active');
  flipbookLayer = 'a';

  showPhase('upload');
}

/* ═══════════════════════════════════════
   ERROR HANDLING
   ═══════════════════════════════════════ */

function showFatalError(msg) {
  pausePlayback();
  errorMessage.textContent = msg;
  errorOverlay.hidden = false;
}

/* ═══════════════════════════════════════
   UTILITY
   ═══════════════════════════════════════ */

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}
