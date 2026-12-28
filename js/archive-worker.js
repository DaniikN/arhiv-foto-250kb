import SevenZip from '../vendor/7zz.es6.js';

let cachedWasmBinary = null;

async function getWasmBinary() {
  if (cachedWasmBinary) return cachedWasmBinary;
  const wasmUrl = new URL('../vendor/7zz.wasm', import.meta.url).href;
  const resp = await fetch(wasmUrl);
  if (!resp.ok) {
    throw new Error(`Не удалось загрузить модуль распаковки 7zz.wasm (${resp.status})`);
  }
  cachedWasmBinary = new Uint8Array(await resp.arrayBuffer());
  return cachedWasmBinary;
}

/**
 * Inspect ZIP Central Directory to detect legacy Cyrillic encodings (CP866 / CP1251)
 * used by Windows Explorer / older archivers when UTF-8 bit 11 is not set.
 */
async function detectZipCodepage(fileOrBytes) {
  try {
    let tail;
    if (fileOrBytes instanceof Uint8Array) {
      const start = Math.max(0, fileOrBytes.byteLength - 65557);
      tail = fileOrBytes.subarray(start);
    } else {
      const size = fileOrBytes.size;
      const start = Math.max(0, size - 65557);
      tail = new Uint8Array(await fileOrBytes.slice(start, size).arrayBuffer());
    }

    // Find End of Central Directory signature 0x06054b50
    let eocdOffset = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (
        tail[i] === 0x50 &&
        tail[i + 1] === 0x4b &&
        tail[i + 2] === 0x05 &&
        tail[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) return null;

    const dv = new DataView(tail.buffer, tail.byteOffset + eocdOffset, 22);
    const cdSize = dv.getUint32(12, true);
    const cdOffset = dv.getUint32(16, true);
    if (cdOffset === 0xffffffff || cdSize === 0) return null;

    const maxRead = Math.min(cdSize, 131072);
    let cdBytes;
    if (fileOrBytes instanceof Uint8Array) {
      if (cdOffset + maxRead > fileOrBytes.byteLength) return null;
      cdBytes = fileOrBytes.subarray(cdOffset, cdOffset + maxRead);
    } else {
      if (cdOffset + maxRead > fileOrBytes.size) return null;
      cdBytes = new Uint8Array(
        await fileOrBytes.slice(cdOffset, cdOffset + maxRead).arrayBuffer()
      );
    }

    const utf8Fatal = new TextDecoder('utf-8', { fatal: true });
    let cp866Score = 0;
    let cp1251Score = 0;
    let nonUtf8Found = false;

    let pos = 0;
    let entriesChecked = 0;
    while (pos + 46 <= cdBytes.length && entriesChecked < 200) {
      if (
        cdBytes[pos] !== 0x50 ||
        cdBytes[pos + 1] !== 0x4b ||
        cdBytes[pos + 2] !== 0x01 ||
        cdBytes[pos + 3] !== 0x02
      ) {
        break;
      }
      const entryDv = new DataView(cdBytes.buffer, cdBytes.byteOffset + pos, 46);
      const gpbf = entryDv.getUint16(8, true);
      const nameLen = entryDv.getUint16(28, true);
      const extraLen = entryDv.getUint16(30, true);
      const commentLen = entryDv.getUint16(32, true);

      if (pos + 46 + nameLen > cdBytes.length) break;

      const isUtf8Flag = (gpbf & 0x0800) !== 0;
      if (!isUtf8Flag && nameLen > 0) {
        const nameBytes = cdBytes.subarray(pos + 46, pos + 46 + nameLen);
        let hasHighByte = false;
        for (let b of nameBytes) {
          if (b >= 0x80) {
            hasHighByte = true;
            break;
          }
        }
        if (hasHighByte) {
          let validUtf8 = true;
          try {
            utf8Fatal.decode(nameBytes);
          } catch {
            validUtf8 = false;
          }
          if (!validUtf8) {
            nonUtf8Found = true;
            for (let b of nameBytes) {
              // CP866 Russian letters: А-п (0x80..0xAF), р-я + Ё/ё (0xE0..0xF1)
              if ((b >= 0x80 && b <= 0xaf) || (b >= 0xe0 && b <= 0xf1)) {
                cp866Score += 2;
              }
              // CP866 box-drawing range 0xB0..0xDF is common in CP1251 uppercase/lowercase letters!
              if (b >= 0xc0 && b <= 0xff) {
                cp1251Score += 1;
              }
              if (b >= 0xc0 && b <= 0xdf) {
                // In CP866, 0xC0..0xDF are box drawing chars ─│┌┐└┘, almost never in filenames
                cp1251Score += 2;
                cp866Score -= 2;
              }
            }
          }
        }
      }

      pos += 46 + nameLen + extraLen + commentLen;
      entriesChecked++;
    }

    if (!nonUtf8Found) return null;
    return cp1251Score > cp866Score ? '1251' : '866';
  } catch {
    return null;
  }
}

function isIgnoredJunkPath(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === '__MACOSX' || part === '.DS_Store' || part === 'Thumbs.db' || part === 'desktop.ini') {
      return true;
    }
    if (part.startsWith('._')) {
      return true;
    }
  }
  return false;
}

function collectExtractedFiles(FS, dirPath, baseDir = dirPath, out = []) {
  const names = FS.readdir(dirPath);
  for (const name of names) {
    if (name === '.' || name === '..') continue;
    const fullPath = dirPath === '/' ? `/${name}` : `${dirPath}/${name}`;
    const stat = FS.lstat(fullPath);
    if (FS.isDir(stat.mode)) {
      collectExtractedFiles(FS, fullPath, baseDir, out);
    } else if (FS.isFile(stat.mode)) {
      const relPath = fullPath.slice(baseDir.length).replace(/^\/+/, '');
      if (!relPath || isIgnoredJunkPath(relPath)) continue;
      const bytes = FS.readFile(fullPath); // Uint8Array copy
      out.push({
        path: relPath,
        data: bytes,
        size: bytes.byteLength,
        mtime: stat.mtime ? stat.mtime.getTime() : Date.now()
      });
      // Immediately unlink from MEMFS so memory stays low on large archives
      try {
        FS.unlink(fullPath);
      } catch {}
    }
  }
  return out;
}

async function runSevenZipExtract(inputSource, fileName, password = '', extraArgs = []) {
  const wasmBinary = await getWasmBinary();
  const stdoutLines = [];
  const stderrLines = [];

  const sz = await SevenZip({
    wasmBinary,
    stdin: () => null,
    print: (line) => stdoutLines.push(String(line)),
    printErr: (line) => stderrLines.push(String(line))
  });

  const safeExtMatch = fileName.match(/(\.[a-zA-Z0-9]{1,8})$/);
  const ext = safeExtMatch ? safeExtMatch[1].toLowerCase() : '';
  let archivePathInFs = `/in/archive${ext}`;

  sz.FS.mkdir('/in');
  sz.FS.mkdir('/out');

  if (inputSource instanceof Uint8Array) {
    sz.FS.writeFile(archivePathInFs, inputSource);
  } else if (inputSource instanceof Blob) {
    // Works for both File and Blob via zero-copy FileReaderSync slicing in WORKERFS,
    // while giving 7zz a clean safe path free of leading dashes or special characters.
    sz.FS.mkdir('/mnt');
    sz.FS.mount(sz.WORKERFS, { blobs: [{ name: `archive${ext}`, data: inputSource }] }, '/mnt');
    archivePathInFs = `/mnt/archive${ext}`;
  } else {
    throw new Error('Неподдерживаемый источник данных архива');
  }

  const args = ['x', archivePathInFs, '-o/out', '-y', `-p${password || ''}`, ...extraArgs];
  const exitCode = sz.callMain(args);

  const combinedLog = [...stdoutLines, ...stderrLines].join('\n');
  const files = collectExtractedFiles(sz.FS, '/out');

  // Unmount WORKERFS if mounted
  try {
    sz.FS.unmount('/mnt');
  } catch {}

  if (exitCode !== 0 && files.length === 0) {
    const lowerLog = combinedLog.toLowerCase();
    if (
      lowerLog.includes('wrong password') ||
      lowerLog.includes('encrypted') ||
      lowerLog.includes('data error in encrypted file') ||
      lowerLog.includes('can not open encrypted archive')
    ) {
      const err = new Error('Архив защищён паролем или введён неверный пароль.');
      err.code = 'PASSWORD_REQUIRED';
      throw err;
    }
    throw new Error(
      `Не удалось распаковать «${fileName}» (код ${exitCode}). Проверьте, не повреждён ли архив.`
    );
  }

  // Even when exitCode !== 0 (e.g. wrong password on encrypted file headers/data), check password errors
  if (exitCode !== 0) {
    const lowerLog = combinedLog.toLowerCase();
    if (lowerLog.includes('wrong password') || lowerLog.includes('encrypted')) {
      const err = new Error('Неверный пароль для зашифрованного архива.');
      err.code = 'PASSWORD_REQUIRED';
      throw err;
    }
  }

  return files;
}

async function extractArchive(file, fileName, password = '') {
  const lowerName = fileName.toLowerCase();
  const extraArgs = [];

  if (lowerName.endsWith('.zip')) {
    const cp = await detectZipCodepage(file);
    if (cp) {
      extraArgs.push(`-mcp=${cp}`);
    }
  }

  let files = await runSevenZipExtract(file, fileName, password, extraArgs);

  // Handle compound tar archives (.tar.gz, .tgz, .tar.bz2, .tbz2, .tar.xz, .txz)
  const isCompoundTar =
    /\.(tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz|txz|tar\.zst)$/i.test(lowerName) ||
    (files.length === 1 && /\.tar$/i.test(files[0].path));

  if (isCompoundTar && files.length === 1) {
    const innerTar = files[0];
    files = await runSevenZipExtract(innerTar.data, innerTar.path || 'inner.tar', password);
  }

  return files;
}

self.onmessage = async (event) => {
  const { id, type, file, fileName, password } = event.data || {};
  if (type !== 'EXTRACT') return;

  try {
    const extracted = await extractArchive(file, fileName || file?.name || 'archive', password);
    const transferList = [];
    const seenBuffers = new Set();
    for (const item of extracted) {
      if (item.data && item.data.buffer && !seenBuffers.has(item.data.buffer)) {
        seenBuffers.add(item.data.buffer);
        transferList.push(item.data.buffer);
      }
    }
    self.postMessage(
      {
        id,
        ok: true,
        files: extracted
      },
      transferList
    );
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      errorCode: err.code || 'EXTRACT_ERROR',
      error: err.message || String(err)
    });
  }
};
