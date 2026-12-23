// Detector de pessoas (MediaPipe, EfficientDet-Lite0). Roda no aparelho; a imagem não sai daqui.
// Usado como worker de módulo ou, se o navegador não aceitar, importado direto pela página.
import { ObjectDetector } from '../../vendor/mediapipe/vision_bundle.mjs';
const at = f => new URL('../../vendor/mediapipe/' + f, import.meta.url).href;
export async function createDetector() {
  if (typeof document !== 'undefined') self.ModuleFactory = (await import(at('vision_wasm_module_internal.js'))).default; // na página, o carregador de módulo não se registra sozinho
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(16, 16) : undefined;
  return ObjectDetector.createFromOptions({ ...(typeof document === 'undefined' ? { wasmLoaderPath: at('vision_wasm_module_internal.js') } : {}), wasmBinaryPath: at('vision_wasm_module_internal.wasm') }, { baseOptions: { modelAssetPath: at('person.tflite'), delegate: 'CPU' }, canvas, runningMode: 'IMAGE', categoryAllowlist: ['person'], scoreThreshold: .32, maxResults: 8 });
}
/* cores da roupa: histograma de matiz e brilho do tronco (32 números), só para saber quem é quem */
export function look(img, b) {
  const W = img.width, H = img.height, D = img.data, h = new Float32Array(32), x0 = b[0] + (b[2] - b[0]) * .3, x1 = b[0] + (b[2] - b[0]) * .7, y0 = b[1] + (b[3] - b[1]) * .22, y1 = b[1] + (b[3] - b[1]) * .55; let n = 0;
  for (let j = 0; j < 20; j++) for (let i = 0; i < 12; i++) {
    const x = Math.max(0, Math.min(W - 1, Math.round(x0 + (x1 - x0) * (i + .5) / 12))), y = Math.max(0, Math.min(H - 1, Math.round(y0 + (y1 - y0) * (j + .5) / 20))), k = (y * W + x) * 4, r = D[k], g = D[k + 1], bl = D[k + 2], M = Math.max(r, g, bl), m = Math.min(r, g, bl), c = M - m, s = M ? c / M : 0;
    const sat = Math.max(0, Math.min(1, (s - .12) / .2)) * Math.min(1, M / 60);
    if (sat > 0) { let u = (M === r ? ((g - bl) / c + 6) % 6 : M === g ? (bl - r) / c + 2 : (r - g) / c + 4) * 4; const a = Math.floor(u) % 24, f = u - Math.floor(u); h[a] += sat * (1 - f); h[(a + 1) % 24] += sat * f; }
    if (sat < 1) { const u = Math.min(6.999, M / 255 * 7), a = Math.floor(u), f = u - a; h[24 + a] += (1 - sat) * (1 - f); h[25 + a] += (1 - sat) * f; } n++;
  }
  return Array.from(h, v => Math.round(v / n * 1000) / 1000);
}
export function detect(det, img) {
  let sq = img; if (img.width > img.height) { const a = new Uint8ClampedArray(img.width * img.width * 4).fill(128); a.set(img.data); sq = new ImageData(a, img.width, img.width); } // o modelo é quadrado: sem completar a altura, a pessoa chega achatada e some
  const r = det.detect(sq); return r.detections.map(d => { const b = d.boundingBox, q = [b.originX, b.originY, b.originX + b.width, b.originY + b.height]; return { s: d.categories[0].score, b: q, look: look(img, q) }; });
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let det; createDetector().then(d => { det = d; postMessage({ ready: 1 }); }, e => postMessage({ error: String(e?.message || e) }));
  onmessage = ({ data: m }) => { if (!det) return; const t = performance.now(); try { const img = new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h); postMessage({ id: m.id, out: detect(det, img), ms: performance.now() - t, buf: m.buf }, [m.buf]); } catch (e) { postMessage({ id: m.id, error: String(e?.message || e) }); } };
}
