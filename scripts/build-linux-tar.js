const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const srcDir = process.argv[2];
const outFile = process.argv[3];
const rootName = process.argv[4] || path.basename(srcDir);

if (!srcDir || !outFile) {
  console.error('Usage: node build-linux-tar.js <srcDir> <outTarGz> [archiveRootName]');
  process.exit(1);
}

const EXEC_NAMES = new Set([
  'for-all',
  'chrome_crashpad_handler',
  'chrome-sandbox',
  'install-linux.sh',
]);

function isExecutableFile(relPath) {
  const base = path.posix.basename(relPath);
  if (EXEC_NAMES.has(base)) return true;
  if (base.endsWith('.sh') || base.endsWith('.so') || /\.so\.\d+/.test(base)) return true;
  return false;
}

function writeOctal(buf, offset, length, value) {
  const str = value.toString(8).padStart(length - 1, '0') + '\0';
  buf.write(str, offset, length, 'ascii');
}

function splitUstarName(fullPath) {
  const buf = Buffer.from(fullPath, 'utf8');
  if (buf.length <= 100) return { name: fullPath, prefix: '' };
  const idx = fullPath.lastIndexOf('/');
  if (idx > 0 && idx <= 155 && fullPath.length - idx - 1 <= 100) {
    return { prefix: fullPath.slice(0, idx), name: fullPath.slice(idx + 1) };
  }
  return null;
}

function createHeader(entryPath, size, mode, mtimeSec, typeFlag) {
  const header = Buffer.alloc(512, 0);
  const split = splitUstarName(entryPath);
  if (!split) {
    throw new Error(`Path too long for USTAR header: ${entryPath}`);
  }
  header.write(split.name, 0, 100, 'utf8');
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 0); // uid
  writeOctal(header, 116, 8, 0); // gid
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, mtimeSec);
  header.fill(0x20, 148, 156); // checksum spaces
  header.write(typeFlag, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('root', 265, 32, 'ascii');
  header.write('root', 297, 32, 'ascii');
  if (split.prefix) header.write(split.prefix, 345, 155, 'utf8');

  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  const chksum = sum.toString(8).padStart(6, '0') + '\0 ';
  header.write(chksum, 148, 8, 'ascii');
  return header;
}

function writeAll(stream, chunk) {
  return new Promise((resolve, reject) => {
    if (stream.write(chunk)) {
      resolve();
      return;
    }
    const onDrain = () => {
      stream.removeListener('error', onError);
      resolve();
    };
    const onError = (err) => {
      stream.removeListener('drain', onDrain);
      reject(err);
    };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

async function copyFileStreaming(gzip, fullPath, size) {
  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(fullPath);
    rs.on('error', reject);
    rs.on('data', (chunk) => {
      if (!gzip.write(chunk)) {
        rs.pause();
        gzip.once('drain', () => rs.resume());
      }
    });
    rs.on('end', resolve);
  });
  const rem = size % 512;
  if (rem !== 0) {
    await writeAll(gzip, Buffer.alloc(512 - rem, 0));
  }
}

async function walkAndWrite(gzip, absDir, relDir) {
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const dirStat = fs.statSync(absDir);
  const dirTarPath = relDir ? `${rootName}/${relDir}/` : `${rootName}/`;
  await writeAll(gzip, createHeader(dirTarPath, 0, 0o755, Math.floor(dirStat.mtimeMs / 1000), '5'));

  for (const ent of entries) {
    const absPath = path.join(absDir, ent.name);
    const relPath = relDir ? `${relDir}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      await walkAndWrite(gzip, absPath, relPath);
    } else if (ent.isFile()) {
      const st = fs.statSync(absPath);
      const mode = isExecutableFile(relPath) ? 0o755 : 0o644;
      const tarPath = `${rootName}/${relPath}`;
      await writeAll(gzip, createHeader(tarPath, st.size, mode, Math.floor(st.mtimeMs / 1000), '0'));
      await copyFileStreaming(gzip, absPath, st.size);
    }
  }
}

(async () => {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const ws = fs.createWriteStream(outFile);
  const gzip = zlib.createGzip({ level: 6 });
  const done = new Promise((resolve, reject) => {
    ws.on('finish', resolve);
    ws.on('error', reject);
    gzip.on('error', reject);
  });
  gzip.pipe(ws);
  await walkAndWrite(gzip, srcDir, '');
  await writeAll(gzip, Buffer.alloc(1024, 0)); // EOF blocks
  gzip.end();
  await done;
  const mb = (fs.statSync(outFile).size / (1024 * 1024)).toFixed(2);
  console.log(`POSIX tar.gz created: ${outFile} (${mb} MB)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
