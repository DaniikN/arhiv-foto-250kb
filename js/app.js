import {
  isArchiveFileName,
  isImageEntry,
  computeStrictMaxBytes,
  compressImageToLimit,
  buildOutputZipBlob,
  getExtension
} from './compressor.js';

// DOM Elements
const maxSizeInput = document.getElementById('maxSizeInput');
const strictBytesHint = document.getElementById('strictBytesHint');
const presetChips = document.querySelectorAll('.chip[data-kb]');
const formatSelect = document.getElementById('formatSelect');
const dimensionSelect = document.getElementById('dimensionSelect');
const skipUnderLimitCheckbox = document.getElementById('skipUnderLimitCheckbox');
const keepOtherFilesCheckbox = document.getElementById('keepOtherFilesCheckbox');
const reprocessBtn = document.getElementById('reprocessBtn');

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('fileInput');
const folderInput = document.getElementById('folderInput');
const pickFilesBtn = document.getElementById('pickFilesBtn');
const pickFolderBtn = document.getElementById('pickFolderBtn');

const progressSection = document.getElementById('progressSection');
const progressStageTitle = document.getElementById('progressStageTitle');
const progressSubText = document.getElementById('progressSubText');
const progressPercent = document.getElementById('progressPercent');
const progressBarFill = document.getElementById('progressBarFill');
const cancelBtn = document.getElementById('cancelBtn');

const alertBanner = document.getElementById('alertBanner');
const resultsSection = document.getElementById('resultsSection');
const guaranteeBanner = document.getElementById('guaranteeBanner');
const guaranteeIcon = document.getElementById('guaranteeIcon');
const guaranteeTitle = document.getElementById('guaranteeTitle');
const guaranteeDesc = document.getElementById('guaranteeDesc');

const statTotalPhotos = document.getElementById('statTotalPhotos');
const statBreakdownNote = document.getElementById('statBreakdownNote');
const statOrigSize = document.getElementById('statOrigSize');
const statArchivesCount = document.getElementById('statArchivesCount');
const statNewSize = document.getElementById('statNewSize');
const statSavedPercent = document.getElementById('statSavedPercent');
const statMaxPhotoSize = document.getElementById('statMaxPhotoSize');
const statTargetNote = document.getElementById('statTargetNote');

const downloadAllZipBtn = document.getElementById('downloadAllZipBtn');
const downloadAllBtnLabel = document.getElementById('downloadAllBtnLabel');
const clearResultsBtn = document.getElementById('clearResultsBtn');
const perArchiveDownloads = document.getElementById('perArchiveDownloads');
const shareCopyBtn = document.getElementById('shareCopyBtn');
const shareTelegramBtn = document.getElementById('shareTelegramBtn');

const filterTabBtns = document.querySelectorAll('.tab-btn[data-filter]');
const countAll = document.getElementById('countAll');
const countCompressed = document.getElementById('countCompressed');
const countKept = document.getElementById('countKept');
const countOther = document.getElementById('countOther');
const searchInput = document.getElementById('searchInput');
const filesListContainer = document.getElementById('filesListContainer');

// Preview Modal
const previewModal = document.getElementById('previewModal');
const previewModalTitle = document.getElementById('previewModalTitle');
const previewOrigMeta = document.getElementById('previewOrigMeta');
const previewNewMeta = document.getElementById('previewNewMeta');
const previewOrigImg = document.getElementById('previewOrigImg');
const previewNewImg = document.getElementById('previewNewImg');
const downloadSingleBtn = document.getElementById('downloadSingleBtn');
const closePreviewBtn = document.getElementById('closePreviewBtn');
const closePreviewFooterBtn = document.getElementById('closePreviewFooterBtn');

// Password Modal
const passwordModal = document.getElementById('passwordModal');
const passwordForm = document.getElementById('passwordForm');
const passwordPromptDesc = document.getElementById('passwordPromptDesc');
const passwordInput = document.getElementById('passwordInput');
const skipPasswordBtn = document.getElementById('skipPasswordBtn');

// Application State
let archiveWorker = null;
let workerReqSeq = 1;
const workerPending = new Map();

let loadedBatches = []; // [{ id, name, stem, rawEntries: [{ path, data, mtime }] }]
let processedItems = []; // Processed items across all loaded batches
let objectUrlsPool = [];
let activePreviewUrls = [];
let currentFilter = 'all';
let renderLimit = 200;
let isProcessing = false;
let abortRequested = false;

// Formatting helpers
function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

function formatInt(n) {
  return Math.round(n).toLocaleString('ru-RU');
}

function stripArchiveExtension(filename) {
  return filename
    .replace(/\.(tar\.gz|tar\.bz2|tar\.xz|tar\.zst|tgz|tbz2|txz|zip|rar|7z|tar|gz|bz2|xz|cab|iso|wim|arj|lzh)$/i, '')
    .trim() || 'photos';
}

function getCurrentSettings() {
  const kb = Math.max(10, Number(maxSizeInput.value) || 250);
  const dimVal = dimensionSelect.value;
  return {
    maxSizeKB: kb,
    strictMaxBytes: computeStrictMaxBytes(kb),
    outputFormat: formatSelect.value,
    maxDimension: dimVal === 'auto' || dimVal === 'keep' ? dimVal : Number(dimVal),
    skipIfUnderLimit: skipUnderLimitCheckbox.checked,
    keepOtherFiles: keepOtherFilesCheckbox.checked
  };
}

function updateLimitHint() {
  const kb = Math.max(10, Number(maxSizeInput.value) || 250);
  const strictBytes = computeStrictMaxBytes(kb);
  const winKb = (strictBytes / 1024).toFixed(1);
  strictBytesHint.textContent = `Строгий порог: до ${formatInt(strictBytes)} байт (~${winKb} КБ в Проводнике Windows)`;

  presetChips.forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.kb) === kb);
  });

  if (loadedBatches.length > 0 && !isProcessing) {
    reprocessBtn.classList.remove('hidden');
  }
}

maxSizeInput.addEventListener('input', updateLimitHint);
formatSelect.addEventListener('change', () => {
  if (loadedBatches.length > 0 && !isProcessing) reprocessBtn.classList.remove('hidden');
});
dimensionSelect.addEventListener('change', () => {
  if (loadedBatches.length > 0 && !isProcessing) reprocessBtn.classList.remove('hidden');
});
skipUnderLimitCheckbox.addEventListener('change', () => {
  if (loadedBatches.length > 0 && !isProcessing) reprocessBtn.classList.remove('hidden');
});
keepOtherFilesCheckbox.addEventListener('change', () => {
  if (processedItems.length > 0 && !isProcessing) {
    renderSummaryAndList();
  }
});

presetChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    maxSizeInput.value = chip.dataset.kb;
    function trackMetrikaGoal(goalName, params) {
  try {
    if (typeof window.ym === 'function') {
      window.ym(115994386, 'reachGoal', goalName, params);
    }
  } catch {}
}

// Apply optional page-level preset defaults for specialized SEO landing pages
(function applyPageDefaults() {
  const ds = document.body?.dataset || {};
  if (ds.defaultKb) {
    maxSizeInput.value = ds.defaultKb;
  }
  if (ds.defaultFormat && ['auto', 'jpeg', 'webp'].includes(ds.defaultFormat)) {
    formatSelect.value = ds.defaultFormat;
  }
  if (ds.defaultDimension) {
    dimensionSelect.value = ds.defaultDimension;
  }
})();

updateLimitHint();

if (shareCopyBtn) {
  shareCopyBtn.addEventListener('click', async () => {
    const shareUrl = window.location.origin + '/';
    const shareText = `Бесплатный сайт для сжатия всех фото из ZIP/RAR/7Z архивов меньше 250 КБ прямо в браузере: ${shareUrl}`;
    trackMetrikaGoal('share_click', { channel: 'copy' });
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'АрхивФото < 250 КБ',
          text: 'Сжатие всех фото из ZIP, RAR, 7Z архивов меньше 250 КБ прямо в браузере',
          url: shareUrl
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareText);
      const prev = shareCopyBtn.textContent;
      shareCopyBtn.textContent = '✓ Ссылка скопирована!';
      setTimeout(() => {
        shareCopyBtn.textContent = prev;
      }, 2200);
    } catch {
      window.prompt('Скопируйте ссылку:', shareUrl);
    }
  });
}

if (shareTelegramBtn) {
  shareTelegramBtn.addEventListener('click', () => {
    trackMetrikaGoal('share_click', { channel: 'telegram' });
  });
}
  });
});

function trackMetrikaGoal(goalName, params) {
  try {
    if (typeof window.ym === 'function') {
      window.ym(115994386, 'reachGoal', goalName, params);
    }
  } catch {}
}

// Apply optional page-level preset defaults for specialized SEO landing pages
(function applyPageDefaults() {
  const ds = document.body?.dataset || {};
  if (ds.defaultKb) {
    maxSizeInput.value = ds.defaultKb;
  }
  if (ds.defaultFormat && ['auto', 'jpeg', 'webp'].includes(ds.defaultFormat)) {
    formatSelect.value = ds.defaultFormat;
  }
  if (ds.defaultDimension) {
    dimensionSelect.value = ds.defaultDimension;
  }
})();

updateLimitHint();

if (shareCopyBtn) {
  shareCopyBtn.addEventListener('click', async () => {
    const shareUrl = window.location.origin + '/';
    const shareText = `Бесплатный сайт для сжатия всех фото из ZIP/RAR/7Z архивов меньше 250 КБ прямо в браузере: ${shareUrl}`;
    trackMetrikaGoal('share_click', { channel: 'copy' });
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'АрхивФото < 250 КБ',
          text: 'Сжатие всех фото из ZIP, RAR, 7Z архивов меньше 250 КБ прямо в браузере',
          url: shareUrl
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareText);
      const prev = shareCopyBtn.textContent;
      shareCopyBtn.textContent = '✓ Ссылка скопирована!';
      setTimeout(() => {
        shareCopyBtn.textContent = prev;
      }, 2200);
    } catch {
      window.prompt('Скопируйте ссылку:', shareUrl);
    }
  });
}

if (shareTelegramBtn) {
  shareTelegramBtn.addEventListener('click', () => {
    trackMetrikaGoal('share_click', { channel: 'telegram' });
  });
}

// Worker Management
function getArchiveWorker() {
  if (!archiveWorker) {
    archiveWorker = new Worker(new URL('./archive-worker.js', import.meta.url), {
      type: 'module'
    });
    archiveWorker.onmessage = (e) => {
      const msg = e.data || {};
      const pending = workerPending.get(msg.id);
      if (!pending) return;
      workerPending.delete(msg.id);
      if (msg.ok) {
        pending.resolve(msg.files);
      } else {
        const err = new Error(msg.error || 'Ошибка распаковки архива');
        err.code = msg.errorCode;
        pending.reject(err);
      }
    };
    archiveWorker.onerror = (err) => {
      for (const [, pending] of workerPending) {
        pending.reject(new Error(err.message || 'Сбой фонового потока распаковки'));
      }
      workerPending.clear();
      archiveWorker.terminate();
      archiveWorker = null;
    };
  }
  return archiveWorker;
}

function extractArchiveInWorker(file, fileName, password = '') {
  const worker = getArchiveWorker();
  const id = workerReqSeq++;
  return new Promise((resolve, reject) => {
    workerPending.set(id, { resolve, reject });
    worker.postMessage({
      id,
      type: 'EXTRACT',
      file,
      fileName,
      password
    });
  });
}

function promptPasswordModal(archiveName, isRetry = false) {
  return new Promise((resolve) => {
    passwordPromptDesc.textContent = isRetry
      ? `Неверный пароль для «${archiveName}». Попробуйте ещё раз:`
      : `Архив «${archiveName}» защищён паролем. Введите пароль:`;
    passwordInput.value = '';
    passwordModal.classList.remove('hidden');
    setTimeout(() => passwordInput.focus(), 40);

    const cleanup = () => {
      passwordModal.classList.add('hidden');
      passwordForm.removeEventListener('submit', onSubmit);
      skipPasswordBtn.removeEventListener('click', onSkip);
    };

    const onSubmit = (e) => {
      e.preventDefault();
      const val = passwordInput.value;
      cleanup();
      resolve(val);
    };

    const onSkip = () => {
      cleanup();
      resolve(null);
    };

    passwordForm.addEventListener('submit', onSubmit);
    skipPasswordBtn.addEventListener('click', onSkip);
  });
}

async function extractArchiveWithPasswordSupport(file, archiveName) {
  let password = '';
  let retry = false;
  while (true) {
    try {
      return await extractArchiveInWorker(file, archiveName, password);
    } catch (err) {
      if (err.code === 'PASSWORD_REQUIRED') {
        const entered = await promptPasswordModal(archiveName, retry);
        if (entered === null) {
          return null; // User skipped archive
        }
        password = entered;
        retry = true;
        continue;
      }
      throw err;
    }
  }
}

// Drag & Drop + Directory reading
async function readDroppedEntries(dataTransfer) {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
    .filter(Boolean);

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).map((file) => ({
      file,
      relativePath: file.webkitRelativePath || file.name
    }));
  }

  const collected = [];

  async function traverseEntry(entry, prefix = '') {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      collected.push({
        file,
        relativePath: prefix ? `${prefix}/${file.name}` : file.name
      });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const dirName = prefix ? `${prefix}/${entry.name}` : entry.name;
      while (true) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch || batch.length === 0) break;
        for (const child of batch) {
          await traverseEntry(child, dirName);
        }
      }
    }
  }

  for (const entry of entries) {
    await traverseEntry(entry, '');
  }
  return collected;
}

pickFilesBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  fileInput.value = '';
  fileInput.click();
});

pickFolderBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  folderInput.value = '';
  folderInput.click();
});

dropzone.addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  fileInput.value = '';
  fileInput.click();
});

dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileInput.value = '';
    fileInput.click();
  }
});

fileInput.addEventListener('change', () => {
  if (fileInput.files?.length) {
    const list = Array.from(fileInput.files).map((f) => ({
      file: f,
      relativePath: f.name
    }));
    handleIncomingFiles(list);
  }
});

folderInput.addEventListener('change', () => {
  if (folderInput.files?.length) {
    const list = Array.from(folderInput.files).map((f) => ({
      file: f,
      relativePath: f.webkitRelativePath || f.name
    }));
    handleIncomingFiles(list);
  }
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('drag-over');
});

dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  if (isProcessing) return;
  const list = await readDroppedEntries(e.dataTransfer);
  if (list.length > 0) {
    handleIncomingFiles(list);
  }
});

cancelBtn.addEventListener('click', () => {
  abortRequested = true;
  progressSubText.textContent = 'Остановка после текущих файлов...';
});

reprocessBtn.addEventListener('click', () => {
  if (!isProcessing && loadedBatches.length > 0) {
    reprocessBtn.classList.add('hidden');
    processLoadedBatches();
  }
});

clearResultsBtn.addEventListener('click', () => {
  if (isProcessing) return;
  revokeAllUrls();
  loadedBatches = [];
  processedItems = [];
  resultsSection.classList.add('hidden');
  reprocessBtn.classList.add('hidden');
  hideAlert();
});

function showAlert(messages) {
  const arr = Array.isArray(messages) ? messages : [messages];
  if (arr.length === 0) {
    hideAlert();
    return;
  }
  alertBanner.textContent = arr.join(' • ');
  alertBanner.classList.remove('hidden');
}

function hideAlert() {
  alertBanner.textContent = '';
  alertBanner.classList.add('hidden');
}

function updateProgress(title, sub, pct) {
  progressSection.classList.remove('hidden');
  progressStageTitle.textContent = title;
  progressSubText.textContent = sub;
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  progressPercent.textContent = `${clamped}%`;
  progressBarFill.style.width = `${clamped}%`;
}

function revokeAllUrls() {
  for (const url of objectUrlsPool) {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
  objectUrlsPool = [];
}

function makeUniquePath(desiredPath, usedLowerPaths) {
  const normalized = desiredPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!usedLowerPaths.has(normalized.toLowerCase())) {
    usedLowerPaths.add(normalized.toLowerCase());
    return normalized;
  }
  const slashIdx = normalized.lastIndexOf('/');
  const dotIdx = normalized.lastIndexOf('.');
  const hasExt = dotIdx > slashIdx + 1;
  const base = hasExt ? normalized.slice(0, dotIdx) : normalized;
  const ext = hasExt ? normalized.slice(dotIdx) : '';
  let counter = 1;
  while (true) {
    const candidate = `${base}_${counter}${ext}`;
    if (!usedLowerPaths.has(candidate.toLowerCase())) {
      usedLowerPaths.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }
}

async function handleIncomingFiles(fileItems) {
  if (isProcessing) return;
  hideAlert();
  isProcessing = true;
  abortRequested = false;

  const warnings = [];
  const newBatches = [];
  const directFiles = [];

  try {
    for (let i = 0; i < fileItems.length; i++) {
      if (abortRequested) break;
      const { file, relativePath } = fileItems[i];
      const displayName = file.name;

      if (isArchiveFileName(displayName)) {
        updateProgress(
          `Распаковка архива (${i + 1} из ${fileItems.length})`,
          `${displayName} (${formatSize(file.size)})`,
          Math.round((i / Math.max(1, fileItems.length)) * 25)
        );
        try {
          const extracted = await extractArchiveWithPasswordSupport(file, displayName);
          if (extracted === null) {
            warnings.push(`Архив «${displayName}» пропущен`);
            continue;
          }
          if (extracted.length === 0) {
            warnings.push(`Архив «${displayName}» пуст`);
            continue;
          }
          newBatches.push({
            id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: displayName,
            stem: stripArchiveExtension(displayName),
            rawEntries: extracted
          });
        } catch (err) {
          warnings.push(err.message || `Ошибка распаковки «${displayName}»`);
        }
      } else {
        // Direct file or file inside a dropped folder
        const bytes = new Uint8Array(await file.arrayBuffer());
        directFiles.push({
          path: relativePath.replace(/\\/g, '/').replace(/^\/+/, ''),
          data: bytes,
          size: bytes.byteLength,
          mtime: file.lastModified || Date.now()
        });
      }
    }

    if (directFiles.length > 0) {
      const firstFolder = directFiles[0].path.includes('/')
        ? directFiles[0].path.split('/')[0]
        : 'photos';
      newBatches.push({
        id: `batch_${Date.now()}_direct`,
        name: directFiles.length === 1 ? directFiles[0].path : `Файлы (${directFiles.length} шт.)`,
        stem: firstFolder,
        rawEntries: directFiles
      });
    }

    if (warnings.length > 0) {
      showAlert(warnings);
    }

    if (newBatches.length > 0) {
      loadedBatches = [...loadedBatches, ...newBatches];
      await runCompressionOnBatches(warnings);
    } else {
      progressSection.classList.add('hidden');
    }
  } finally {
    isProcessing = false;
  }
}

async function processLoadedBatches() {
  if (isProcessing || loadedBatches.length === 0) return;
  hideAlert();
  isProcessing = true;
  abortRequested = false;
  try {
    await runCompressionOnBatches([]);
  } finally {
    isProcessing = false;
  }
}

async function runCompressionOnBatches(existingWarnings = []) {
  revokeAllUrls();
  processedItems = [];
  const settings = getCurrentSettings();
  const warnings = [...existingWarnings];

  // Build flat job list across all loaded batches
  const jobs = [];
  for (const batch of loadedBatches) {
    for (const rawEntry of batch.rawEntries) {
      const isImg = isImageEntry(rawEntry.path, rawEntry.data);
      jobs.push({
        batch,
        rawEntry,
        isImage: isImg
      });
    }
  }

  const totalImages = jobs.filter((j) => j.isImage).length;
  let completedImages = 0;
  const resultsByIndex = new Array(jobs.length);

  updateProgress(
    'Сжатие фотографий...',
    `Подготовлено фото: ${totalImages} (лимит < ${settings.maxSizeKB} КБ)`,
    25
  );

  // Process with concurrency pool = 3 for responsive UI + multi-core throughput
  const CONCURRENCY = 3;
  let cursor = 0;

  async function workerLoop() {
    while (cursor < jobs.length) {
      if (abortRequested) break;
      const idx = cursor++;
      const job = jobs[idx];
      const { batch, rawEntry, isImage } = job;

      if (!isImage) {
        resultsByIndex[idx] = {
          id: `item_${idx}`,
          batchId: batch.id,
          batchName: batch.name,
          batchStem: batch.stem,
          isImage: false,
          status: 'other',
          originalPath: rawEntry.path,
          desiredOutputPath: rawEntry.path,
          originalData: rawEntry.data,
          data: rawEntry.data,
          originalSize: rawEntry.data.byteLength,
          newSize: rawEntry.data.byteLength,
          mtime: rawEntry.mtime
        };
        continue;
      }

      try {
        const res = await compressImageToLimit(rawEntry.data, rawEntry.path, settings);
        completedImages++;
        const pct = 25 + Math.round((completedImages / Math.max(1, totalImages)) * 73);
        updateProgress(
          `Сжатие фото ${completedImages} из ${totalImages}`,
          `${rawEntry.path} → ${formatSize(res.newSize)}`,
          pct
        );

        resultsByIndex[idx] = {
          id: `item_${idx}`,
          batchId: batch.id,
          batchName: batch.name,
          batchStem: batch.stem,
          isImage: true,
          status: res.status, // 'compressed' | 'kept'
          originalPath: rawEntry.path,
          desiredOutputPath: res.path,
          originalData: rawEntry.data,
          data: res.data,
          originalSize: res.originalSize,
          newSize: res.newSize,
          origWidth: res.origWidth,
          origHeight: res.origHeight,
          newWidth: res.newWidth,
          newHeight: res.newHeight,
          quality: res.quality,
          mimeType: res.mimeType,
          mtime: rawEntry.mtime
        };
      } catch (err) {
        completedImages++;
        warnings.push(`Не удалось обработать «${rawEntry.path}»: ${err.message}`);
        resultsByIndex[idx] = {
          id: `item_${idx}`,
          batchId: batch.id,
          batchName: batch.name,
          batchStem: batch.stem,
          isImage: false,
          status: 'other',
          errorNote: err.message,
          originalPath: rawEntry.path,
          desiredOutputPath: rawEntry.path,
          originalData: rawEntry.data,
          data: rawEntry.data,
          originalSize: rawEntry.data.byteLength,
          newSize: rawEntry.data.byteLength,
          mtime: rawEntry.mtime
        };
      }
    }
  }

  const workers = Array.from({ length: CONCURRENCY }, () => workerLoop());
  await Promise.all(workers);

  // Assign collision-free output paths per batch AND combined
  const perBatchUsed = new Map();
  const combinedUsed = new Set();
  const multiBatch = loadedBatches.length > 1;

  for (const item of resultsByIndex) {
    if (!item) continue;
    if (!perBatchUsed.has(item.batchId)) {
      perBatchUsed.set(item.batchId, new Set());
    }
    item.batchOutputPath = makeUniquePath(
      item.desiredOutputPath,
      perBatchUsed.get(item.batchId)
    );
    const combinedDesired = multiBatch
      ? `${item.batchStem}/${item.batchOutputPath}`
      : item.batchOutputPath;
    item.combinedOutputPath = makeUniquePath(combinedDesired, combinedUsed);
    processedItems.push(item);
  }

  progressSection.classList.add('hidden');
  if (warnings.length > 0) {
    showAlert(warnings);
  }

  renderLimit = 200;
  renderSummaryAndList();
  trackMetrikaGoal('compress_done', {
    photos: processedItems.filter((it) => it.isImage).length,
    limitKB: settings.maxSizeKB
  });
}

// Rendering Summary & File List
function renderSummaryAndList() {
  if (processedItems.length === 0) {
    resultsSection.classList.add('hidden');
    return;
  }

  resultsSection.classList.remove('hidden');
  const settings = getCurrentSettings();

  const photoItems = processedItems.filter((it) => it.isImage);
  const compressedPhotos = photoItems.filter((it) => it.status === 'compressed');
  const keptPhotos = photoItems.filter((it) => it.status === 'kept');
  const otherItems = processedItems.filter((it) => !it.isImage);

  let origPhotosBytes = 0;
  let newPhotosBytes = 0;
  let maxSinglePhotoBytes = 0;
  let overLimitCount = 0;

  for (const p of photoItems) {
    origPhotosBytes += p.originalSize;
    newPhotosBytes += p.newSize;
    if (p.newSize > maxSinglePhotoBytes) {
      maxSinglePhotoBytes = p.newSize;
    }
    if (p.newSize >= settings.maxSizeKB * 1000) {
      overLimitCount++;
    }
  }

  const savedBytes = Math.max(0, origPhotosBytes - newPhotosBytes);
  const savedPct = origPhotosBytes > 0 ? Math.round((savedBytes / origPhotosBytes) * 100) : 0;

  statTotalPhotos.textContent = String(photoItems.length);
  statBreakdownNote.textContent = `${compressedPhotos.length} сжато • ${keptPhotos.length} уже < ${settings.maxSizeKB} КБ`;
  statOrigSize.textContent = formatSize(origPhotosBytes);
  statArchivesCount.textContent =
    loadedBatches.length === 1
      ? `Источник: ${loadedBatches[0].name}`
      : `Источников: ${loadedBatches.length}`;
  statNewSize.textContent = formatSize(newPhotosBytes);
  statSavedPercent.textContent =
    savedBytes > 0 ? `Экономия ${savedPct}% (−${formatSize(savedBytes)})` : 'Без потерь качества';
  statMaxPhotoSize.textContent = photoItems.length > 0 ? formatSize(maxSinglePhotoBytes) : '0 КБ';
  statTargetNote.textContent = `Лимит < ${settings.maxSizeKB} КБ`;

  // Guarantee Banner
  if (photoItems.length === 0) {
    guaranteeBanner.classList.add('warn');
    guaranteeIcon.textContent = '!';
    guaranteeTitle.textContent = 'В загруженном архиве не найдено фотографий';
    guaranteeDesc.textContent = `Найдено прочих файлов: ${otherItems.length}`;
  } else if (overLimitCount === 0) {
    guaranteeBanner.classList.remove('warn');
    guaranteeIcon.textContent = '✓';
    guaranteeTitle.textContent = `Гарантия выполнена: все ${photoItems.length} фото весят строго меньше ${settings.maxSizeKB} КБ!`;
    guaranteeDesc.textContent = `Самая большая картинка после сжатия: ${formatSize(maxSinglePhotoBytes)} (${formatInt(maxSinglePhotoBytes)} байт)`;
  } else {
    guaranteeBanner.classList.add('warn');
    guaranteeIcon.textContent = '!';
    guaranteeTitle.textContent = `Обработано фото: ${photoItems.length}`;
    guaranteeDesc.textContent = `Макс. размер файла: ${formatSize(maxSinglePhotoBytes)}`;
  }

  // Primary & Per-Archive Download Buttons
  if (loadedBatches.length > 1) {
    downloadAllBtnLabel.textContent = `Скачать всё одним ZIP-архивом (${loadedBatches.length} арх.)`;
    perArchiveDownloads.classList.remove('hidden');
    perArchiveDownloads.innerHTML = '<span class="per-archive-label">Или по отдельности:</span>';
    for (const batch of loadedBatches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = `⬇ ${batch.stem}_${settings.maxSizeKB}kb.zip`;
      btn.addEventListener('click', () => downloadBatchZip(batch.id));
      perArchiveDownloads.appendChild(btn);
    }
  } else {
    const singleStem = loadedBatches[0]?.stem || 'photos';
    downloadAllBtnLabel.textContent = `Скачать готовый ZIP (${singleStem}_${settings.maxSizeKB}kb.zip)`;
    perArchiveDownloads.classList.add('hidden');
    perArchiveDownloads.innerHTML = '';
  }

  // Update tab counters
  const visiblePool = settings.keepOtherFiles
    ? processedItems
    : processedItems.filter((it) => it.isImage);
  countAll.textContent = String(visiblePool.length);
  countCompressed.textContent = String(compressedPhotos.length);
  countKept.textContent = String(keptPhotos.length);
  countOther.textContent = String(settings.keepOtherFiles ? otherItems.length : 0);

  renderFilteredRows();
}

function renderFilteredRows() {
  const settings = getCurrentSettings();
  const query = searchInput.value.trim().toLowerCase();

  const filtered = processedItems.filter((item) => {
    if (!settings.keepOtherFiles && !item.isImage) return false;
    if (currentFilter === 'compressed' && item.status !== 'compressed') return false;
    if (currentFilter === 'kept' && item.status !== 'kept') return false;
    if (currentFilter === 'other' && item.isImage) return false;
    if (query) {
      const hay = `${item.batchName} ${item.originalPath} ${item.batchOutputPath}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  filesListContainer.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-list-msg';
    empty.textContent = 'Нет файлов для выбранного фильтра';
    filesListContainer.appendChild(empty);
    return;
  }

  const slice = filtered.slice(0, renderLimit);
  for (const item of slice) {
    const row = document.createElement('div');
    row.className = 'file-row';

    // Thumbnail
    if (item.isImage) {
      const img = document.createElement('img');
      img.className = 'file-thumb';
      img.loading = 'lazy';
      img.alt = item.batchOutputPath;
      if (!item.thumbUrl) {
        item.thumbUrl = URL.createObjectURL(
          new Blob([item.data], { type: item.mimeType || 'image/jpeg' })
        );
        objectUrlsPool.push(item.thumbUrl);
      }
      img.src = item.thumbUrl;
      row.appendChild(img);
    } else {
      const box = document.createElement('div');
      box.className = 'file-thumb';
      box.textContent = (getExtension(item.originalPath) || 'ФАЙЛ').slice(0, 5).toUpperCase();
      row.appendChild(box);
    }

    // Info
    const info = document.createElement('div');
    info.className = 'file-info';
    const nameEl = document.createElement('div');
    nameEl.className = 'file-name';
    nameEl.title = item.combinedOutputPath;
    nameEl.textContent =
      loadedBatches.length > 1 ? `${item.batchStem}/${item.batchOutputPath}` : item.batchOutputPath;

    const subEl = document.createElement('div');
    subEl.className = 'file-sub';
    if (item.isImage && item.origWidth && item.newWidth) {
      const dimChanged = item.origWidth !== item.newWidth || item.origHeight !== item.newHeight;
      const dimText = dimChanged
        ? `${item.origWidth}×${item.origHeight} → ${item.newWidth}×${item.newHeight} px`
        : `${item.newWidth}×${item.newHeight} px`;
      const qText = item.status === 'compressed' ? ` • Качество ${Math.round(item.quality * 100)}%` : '';
      subEl.textContent = `${dimText}${qText} • ${formatInt(item.newSize)} байт`;
    } else if (item.errorNote) {
      subEl.textContent = `Оставлен без изменений (${item.errorNote})`;
    } else {
      subEl.textContent = `Прочий файл из «${item.batchName}»`;
    }
    info.appendChild(nameEl);
    info.appendChild(subEl);
    row.appendChild(info);

    // Metrics
    const metrics = document.createElement('div');
    metrics.className = 'file-metrics';
    if (item.status === 'compressed') {
      const pct =
        item.originalSize > 0
          ? Math.round(((item.originalSize - item.newSize) / item.originalSize) * 100)
          : 0;
      metrics.innerHTML = `
        <span class="size-old">${formatSize(item.originalSize)}</span>
        <span class="size-arrow">→</span>
        <span class="size-new">${formatSize(item.newSize)}</span>
        <span class="status-pill status-compressed">${pct > 0 ? `−${pct}%` : 'Сжато'}</span>
      `;
    } else if (item.status === 'kept') {
      metrics.innerHTML = `
        <span class="size-new">${formatSize(item.newSize)}</span>
        <span class="status-pill status-kept">Уже &lt; ${settings.maxSizeKB} КБ</span>
      `;
    } else {
      metrics.innerHTML = `
        <span>${formatSize(item.newSize)}</span>
        <span class="status-pill ${item.errorNote ? 'status-error' : 'status-other'}">
          ${item.errorNote ? 'Ошибка' : 'Без сжатия'}
        </span>
      `;
    }
    row.appendChild(metrics);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'file-actions';
    if (item.isImage) {
      const previewBtn = document.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'btn btn-secondary btn-sm';
      previewBtn.textContent = 'Просмотр';
      previewBtn.addEventListener('click', () => openPreviewModal(item));
      actions.appendChild(previewBtn);
    }

    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'btn btn-secondary btn-sm';
    dlBtn.title = 'Скачать файл';
    dlBtn.textContent = '⬇';
    dlBtn.addEventListener('click', () => downloadSingleItem(item));
    actions.appendChild(dlBtn);

    row.appendChild(actions);
    filesListContainer.appendChild(row);
  }

  if (filtered.length > renderLimit) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn btn-secondary btn-sm';
    moreBtn.style.alignSelf = 'center';
    moreBtn.style.marginTop = '8px';
    moreBtn.textContent = `Показать ещё (${filtered.length - renderLimit} файлов)`;
    moreBtn.addEventListener('click', () => {
      renderLimit += 200;
      renderFilteredRows();
    });
    filesListContainer.appendChild(moreBtn);
  }
}

filterTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterTabBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentFilter = btn.dataset.filter;
    renderLimit = 200;
    renderFilteredRows();
  });
});

searchInput.addEventListener('input', () => {
  renderLimit = 200;
  renderFilteredRows();
});

// Download Handlers
function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function downloadSingleItem(item) {
  const baseName = item.batchOutputPath.split('/').pop();
  const blob = new Blob([item.data], { type: item.mimeType || 'application/octet-stream' });
  triggerBlobDownload(blob, baseName);
}

async function downloadBatchZip(batchId = null) {
  const settings = getCurrentSettings();
  const entriesToPack = processedItems
    .filter((item) => {
      if (batchId && item.batchId !== batchId) return false;
      if (!settings.keepOtherFiles && !item.isImage) return false;
      return true;
    })
    .map((item) => ({
      outputPath: batchId || loadedBatches.length === 1 ? item.batchOutputPath : item.combinedOutputPath,
      data: item.data,
      mtime: item.mtime
    }));

  if (entriesToPack.length === 0) {
    showAlert('Нет файлов для упаковки в ZIP-архив.');
    return;
  }

  downloadAllZipBtn.disabled = true;
  try {
    updateProgress('Упаковка готового ZIP-архива...', `Файлов: ${entriesToPack.length}`, 60);
    const zipBlob = await buildOutputZipBlob(entriesToPack, (pct) => {
      updateProgress('Упаковка готового ZIP-архива...', `Файлов: ${entriesToPack.length}`, pct);
    });
    const batchObj = batchId
      ? loadedBatches.find((b) => b.id === batchId)
      : loadedBatches.length === 1
      ? loadedBatches[0]
      : null;
    const stem = batchObj ? batchObj.stem : 'archives_compressed';
    triggerBlobDownload(zipBlob, `${stem}_${settings.maxSizeKB}kb.zip`);
    trackMetrikaGoal('download_zip', { files: entriesToPack.length });
  } catch (err) {
    showAlert(`Ошибка создания ZIP: ${err.message}`);
  } finally {
    progressSection.classList.add('hidden');
    downloadAllZipBtn.disabled = false;
  }
}

downloadAllZipBtn.addEventListener('click', () => downloadBatchZip(null));

// Preview Modal
function cleanupPreviewUrls() {
  for (const u of activePreviewUrls) {
    try {
      URL.revokeObjectURL(u);
    } catch {}
  }
  activePreviewUrls = [];
}

function openPreviewModal(item) {
  cleanupPreviewUrls();
  previewModalTitle.textContent = item.batchOutputPath;

  const origDim = item.origWidth ? ` (${item.origWidth}×${item.origHeight})` : '';
  const newDim = item.newWidth ? ` (${item.newWidth}×${item.newHeight})` : '';
  previewOrigMeta.textContent = `${formatSize(item.originalSize)}${origDim}`;
  previewNewMeta.textContent = `${formatSize(item.newSize)}${newDim} • ${formatInt(item.newSize)} байт`;

  const origExt = getExtension(item.originalPath);
  const newUrl = URL.createObjectURL(new Blob([item.data], { type: item.mimeType || 'image/jpeg' }));
  activePreviewUrls.push(newUrl);
  previewNewImg.src = newUrl;

  if (['heic', 'heif', 'tif', 'tiff'].includes(origExt)) {
    // Raw HEIC/TIFF isn't directly renderable in <img>; display decoded preview
    previewOrigImg.src = newUrl;
  } else {
    const origUrl = URL.createObjectURL(new Blob([item.originalData]));
    activePreviewUrls.push(origUrl);
    previewOrigImg.src = origUrl;
  }

  downloadSingleBtn.onclick = () => downloadSingleItem(item);
  previewModal.classList.remove('hidden');
}

function closePreviewModal() {
  previewModal.classList.add('hidden');
  previewOrigImg.removeAttribute('src');
  previewNewImg.removeAttribute('src');
  cleanupPreviewUrls();
}

closePreviewBtn.addEventListener('click', closePreviewModal);
closePreviewFooterBtn.addEventListener('click', closePreviewModal);
previewModal.addEventListener('click', (e) => {
  if (e.target === previewModal) closePreviewModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !previewModal.classList.contains('hidden')) {
    closePreviewModal();
  }
});
