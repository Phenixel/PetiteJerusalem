/**
 * Just enough of Firestore and Cloud Storage, in memory, for the tests of
 * what the functions do to the lessons. Transactions run one after the other,
 * as Firestore makes them appear.
 */
type Data = Record<string, unknown>;

export class FakeFirestore {
  docs = new Map<string, Data>();
  reads = 0;
  private last: Promise<unknown> = Promise.resolve();

  collection(name: string) {
    const all = () => [...this.docs.keys()].filter((path) => path.startsWith(`${name}/`));
    const query = (keep: (data: Data) => boolean) => ({
      where: (field: string, op: string, value: unknown) =>
        query(
          (d) =>
            keep(d) && (op === "in" ? (value as unknown[]).includes(d[field]) : d[field] === value),
        ),
      get: async () => {
        const docs = all()
          .filter((path) => keep(this.docs.get(path)!))
          .map((path) => this.snap(path));
        this.reads += docs.length;
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    });
    return { ...query(() => true), doc: (id: string) => this.ref(`${name}/${id}`) };
  }

  private ref(path: string) {
    return {
      path,
      id: path.split("/")[1],
      get: async () => this.snap(path),
      set: async (data: Data, options?: { merge?: boolean }) =>
        this.write(path, data, options?.merge),
      update: async (data: Data) => this.update(path, data),
      delete: async () => void this.docs.delete(path),
    };
  }

  private snap(path: string) {
    const data = this.docs.get(path);
    return {
      id: path.split("/")[1],
      ref: this.ref(path),
      exists: !!data,
      data: () => (data ? { ...data } : undefined),
    };
  }

  private write(path: string, data: Data, merge = false) {
    this.docs.set(path, merge ? { ...this.docs.get(path), ...data } : { ...data });
  }

  private update(path: string, data: Data) {
    if (!this.docs.has(path)) throw new Error(`NOT_FOUND ${path}`);
    this.write(path, data, true);
  }

  async getAll(...refs: { path: string }[]) {
    this.reads += refs.length;
    return refs.map((ref) => this.snap(ref.path));
  }

  batch() {
    const writes: (() => Promise<void>)[] = [];
    return {
      update: (ref: { path: string }, data: Data) =>
        void writes.push(async () => this.update(ref.path, data)),
      commit: async () => {
        for (const write of writes) await write();
      },
    };
  }

  runTransaction<T>(work: (tx: unknown) => Promise<T>): Promise<T> {
    const run = this.last.then(async () => {
      const writes: (() => void)[] = [];
      const result = await work({
        get: async (ref: { path: string }) => this.snap(ref.path),
        getAll: (...refs: { path: string }[]) => this.getAll(...refs),
        create: (ref: { path: string }, data: Data) =>
          writes.push(() => {
            if (this.docs.has(ref.path)) throw new Error(`ALREADY_EXISTS ${ref.path}`);
            this.write(ref.path, data);
          }),
        set: (ref: { path: string }, data: Data, options?: { merge?: boolean }) =>
          writes.push(() => this.write(ref.path, data, options?.merge)),
        update: (ref: { path: string }, data: Data) =>
          writes.push(() => this.update(ref.path, data)),
        delete: (ref: { path: string }) => writes.push(() => void this.docs.delete(ref.path)),
      });
      writes.forEach((write) => write());
      return result;
    });
    this.last = run.catch(() => undefined);
    return run;
  }
}

export class FakeBucket {
  name = "bucket.test";
  files = new Map<string, { size: number; body?: Buffer; token?: string; generation: number }>();
  downloads = 0;
  private generation = 0;

  put(path: string, size = 10, token?: string) {
    this.files.set(path, { size, token, generation: ++this.generation });
  }

  /** Paths whose deletion Storage refuses. */
  stuck = new Set<string>();

  async getFiles({ prefix }: { prefix: string }) {
    return [[...this.files.keys()].filter((p) => p.startsWith(prefix)).map((p) => this.file(p))];
  }

  file(path: string) {
    const file = () => {
      const found = this.files.get(path);
      if (!found) throw Object.assign(new Error(`No such object: ${path}`), { code: 404 });
      return found;
    };
    return {
      path,
      exists: async () => [this.files.has(path)],
      copy: async (target: { path: string }) => {
        this.files.set(target.path, { ...file(), generation: ++this.generation });
      },
      delete: async () => {
        if (this.stuck.has(path)) throw Object.assign(new Error("unavailable"), { code: 503 });
        this.files.delete(path);
      },
      setMetadata: async (m: { metadata: { firebaseStorageDownloadTokens: string } }) => {
        file().token = m.metadata.firebaseStorageDownloadTokens;
      },
      getMetadata: async () => [{ size: String(file().size), generation: file().generation }],
      save: async (body: Buffer) => {
        this.files.set(path, { size: body.length, body, generation: ++this.generation });
      },
      download: async () => {
        this.downloads += 1;
        return [file().body!];
      },
    };
  }
}
