import { bankOf, banks, type PianoBank, type PianoFile } from "./pianoSampler";

// También se usan en pwa/sw.template.js. Ligero conserva la caché del roadmap 3.
export const cacheNames = { light: "mipiano-samples-v1", expressive: "mipiano-expressive-v1" };

export type DownloadState = "idle" | "saving" | "paused" | "incomplete" | "storage" | "removing";
function status() {
  return { saved: new Set<string>(), downloaded: 0, state: "idle" as DownloadState, revision: 0 };
}

export class PianoFiles {
  readonly info = { light: status(), expressive: status() };
  private readonly pending = new Map<string, Promise<ArrayBuffer>>();
  private readonly base: string;
  private readonly storage?: CacheStorage;
  private readonly network: typeof fetch;
  onChange = () => {};

  constructor(base: string, storage?: CacheStorage, network = fetch) {
    this.base = base;
    this.storage = storage;
    this.network = (url, options) => network(url, options);
  }

  async inspect(bank: PianoBank) {
    const info = this.info[bank];
    if (info.state === "removing" || info.state === "saving") return;
    const revision = ++info.revision;
    try {
      const cache = await this.storage?.open(cacheNames[bank]);
      if (!cache) throw new Error();
      const keys = new Set((await cache.keys()).map(r => r.url));
      if (revision !== info.revision) return;
      for (const file of banks[bank]) {
        if (keys.has(this.base + file.path)) info.saved.add(file.path);
        else if (!this.pending.has(file.path)) info.saved.delete(file.path);
      }
    } catch {
      if (revision === info.revision) info.state = "storage";
    }
    this.onChange();
  }

  // El reproductor y la descarga manual comparten las peticiones en curso.
  // decodeAudioData transfiere el ArrayBuffer, por eso se le entrega una copia.
  async read(file: PianoFile): Promise<ArrayBuffer> {
    let request = this.pending.get(file.path);
    if (!request) {
      request = this.obtain(file).finally(() => this.pending.delete(file.path));
      this.pending.set(file.path, request);
    }
    return (await request).slice(0);
  }

  private async obtain(file: PianoFile): Promise<ArrayBuffer> {
    const bank = bankOf(file);
    const info = this.info[bank];
    const url = this.base + file.path;
    let cache: Cache | undefined;
    try {
      cache = await this.storage?.open(cacheNames[bank]);
      const hit = await cache?.match(url);
      if (hit) {
        const bytes = await hit.arrayBuffer();
        if (hit.status === 200 && bytes.byteLength === file.bytes) {
          info.saved.add(file.path);
          this.onChange();
          return bytes;
        }
        await cache?.delete(url);
      }
    } catch {
      cache = undefined;
    }
    info.saved.delete(file.path);
    const response = await this.network(url, {
      headers: { "X-MIDICoach-Sample": "1" }, cache: "no-store", signal: AbortSignal.timeout?.(20000),
    });
    if (response.status !== 200) throw new Error("HTTP " + response.status);
    const bytes = await response.arrayBuffer();
    info.downloaded += bytes.byteLength;
    if (bytes.byteLength !== file.bytes) throw new Error(file.path);
    if (info.state !== "removing") {
      try {
        if (!cache) throw new Error();
        await cache.put(url, new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } }));
        info.saved.add(file.path);
      } catch {
        // La falta de cuota no debe silenciar el audio que ya llegó.
        info.state = "storage";
      }
    }
    this.onChange();
    return bytes;
  }

  pause(bank: PianoBank) {
    if (this.info[bank].state === "saving") this.info[bank].state = "paused";
    this.onChange();
  }

  async prepare(bank: PianoBank) {
    const info = this.info[bank];
    if (info.state === "saving" || info.state === "removing") return;
    const revision = ++info.revision;
    info.state = "saving";
    this.onChange();
    const todo = banks[bank].filter(file => !info.saved.has(file.path));
    const worker = async () => {
      while (info.state === "saving" && revision === info.revision) {
        const file = todo.shift();
        if (!file) return;
        try {
          await this.read(file);
        } catch {
          if (info.state === "saving" && revision === info.revision) info.state = "incomplete";
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (info.state === "saving" && revision === info.revision) info.state = info.saved.size === banks[bank].length ? "idle" : "incomplete";
    this.onChange();
  }

  async remove(bank: PianoBank) {
    const info = this.info[bank];
    info.revision++;
    info.state = "removing";
    this.onChange();
    try {
      const files = banks[bank];
      await Promise.allSettled(files.map(file => this.pending.get(file.path)));
      const cache = await this.storage?.open(cacheNames[bank]);
      if (!cache) throw new Error();
      // No borrar otras aplicaciones o instalaciones con distinto BASE_URL.
      for (const file of files) {
        await cache.delete(this.base + file.path);
        info.saved.delete(file.path);
      }
      info.state = "idle";
    } catch {
      info.state = "storage";
    }
    this.onChange();
  }
}
