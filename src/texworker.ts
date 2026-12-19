import { generate, SurfaceKey } from './texgen';

// Generates one surface per message so several workers can share the load.
self.onmessage = (e: MessageEvent<{ key: SurfaceKey; size: number }>) => {
  const d = generate(e.data.key, e.data.size);
  (self as unknown as Worker).postMessage({ key: e.data.key, ...d }, [d.color.buffer, d.normal.buffer, d.rough.buffer]);
};
