// Packs cli/ into the archive that npx downloads. It's made when the server starts, so it always matches the files.
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from './config.js';

const FILES = ['package.json', 'README.md', 'veilcheck.mjs'];
const octal = (n, size) => `${n.toString(8).padStart(size - 1, '0')}\0`;

// One file in a tar archive: a header of 512 bytes, then the content, filled up to the next 512
function entry(name, content) {
  const head = Buffer.alloc(512);
  head.write(`package/${name}`, 0);
  head.write(octal(name.endsWith('.mjs') ? 0o755 : 0o644, 8), 100);
  head.write(octal(0, 8), 108);
  head.write(octal(0, 8), 116);
  head.write(octal(content.length, 12), 124);
  head.write(octal(499162500, 12), 136); // always the same date, so the same files make the same archive
  head.write('        ', 148);
  head.write('0', 156);
  head.write('ustar\0' + '00', 257);
  head.write(`${head.reduce((sum, b) => sum + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return Buffer.concat([head, content, Buffer.alloc((512 - (content.length % 512)) % 512)]);
}

export async function packCli() {
  // Windows line endings would stop the first line from working on a Mac or Linux
  const files = await Promise.all(FILES.map(async (f) => [f, Buffer.from((await readFile(join(ROOT, 'cli', f), 'utf8')).replace(/\r\n/g, '\n'))]));
  return { script: files.find(([f]) => f === 'veilcheck.mjs')[1], archive: gzipSync(Buffer.concat([...files.map(([f, c]) => entry(f, c)), Buffer.alloc(1024)])) };
}
