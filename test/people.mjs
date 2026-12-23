// Fotos de teste com pessoas. Não ficam no repositório: são baixadas na primeira execução.
import fs from 'fs'; import { execFileSync } from 'child_process'; const D = new URL('./people/', import.meta.url).pathname, U = 'https://raw.githubusercontent.com/ultralytics/ultralytics/main/ultralytics/assets/';
export async function people() { fs.mkdirSync(D, { recursive: true }); for (const f of ['bus.jpg', 'zidane.jpg']) if (!fs.existsSync(D + f)) execFileSync('curl', ['-sfL', '-o', D + f, U + f]); }
