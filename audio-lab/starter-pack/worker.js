// Module worker: renders starter pack sounds off the main thread.
import { CATALOGUE, renderStarter } from './generate.js';

onmessage = e => {
  for (const id of e.data) {
    try {
      const entry = CATALOGUE.find(x => x.id === id);
      const result = renderStarter(entry);
      postMessage({ id, result }, result.channels.map(c => c.buffer));
    } catch (err) {
      postMessage({ error: String(err && err.message || err) });
      return;
    }
  }
};
