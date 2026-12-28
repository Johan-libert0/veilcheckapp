// Signs reports away from the main server, because an SLH-DSA signature takes a while to make.
import { parentPort, workerData } from 'node:worker_threads';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js';
import { CONTEXT, ML_DSA, SLH_DSA } from './verify.js';

const { ml, slh } = workerData;
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

parentPort.on('message', ({ id, payload }) => {
  const text = new TextEncoder().encode(payload);
  const options = { context: CONTEXT };
  try {
    parentPort.postMessage({ id, signatures: { [ML_DSA]: base64(ml_dsa65.sign(text, ml, options)), [SLH_DSA]: base64(slh_dsa_sha2_128f.sign(text, slh, options)) } });
  } catch (err) {
    parentPort.postMessage({ id, error: err.message });
  }
});
