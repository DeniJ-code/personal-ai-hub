import fs from 'node:fs';
import path from 'node:path';
import { emptyState, normalize, merge, addVideos } from '../public/shared.js';

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'state.json');
  let state = emptyState();
  if (fs.existsSync(file)) {
    const n = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (n) state = n;
  }
  const nachtragen = addVideos(state);
  function persist() {
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  if (nachtragen && fs.existsSync(file)) persist();
  return {
    get: () => state,
    put(incoming) {
      const n = normalize(incoming);
      if (!n) return null;
      state = merge(n, state);
      persist();
      return state;
    }
  };
}
