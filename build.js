// Builds public/vendor/verify.js, which checks signed reports in the browser.
import { build } from 'esbuild';

await build({ entryPoints: ['src/verify.js'], bundle: true, minify: true, format: 'esm', legalComments: 'inline', outfile: 'public/vendor/verify.js' });
console.log('Built.');
