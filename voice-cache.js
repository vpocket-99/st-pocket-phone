// Cache the bytes of a successful synthesis, never the API key or script.
// IndexedDB works on phones served over a local network without HTTPS.
const DISK_LIMIT = 64 * 1024 * 1024;
const MEMORY_LIMIT = 12 * 1024 * 1024;

function openStore(name) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
            const store = request.result.createObjectStore('audio');
            store.createIndex('recent', ['used', 'size']);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = request.onblocked = () => reject(new Error('Voice storage unavailable'));
    });
}

function transaction(db, run) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction('audio', 'readwrite');
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error);
        run(tx.objectStore('audio'), value => { result = value; });
    });
}

function diskCache(name) {
    let opening;
    async function access(run) {
        opening ??= openStore(name);
        const db = await opening;
        return transaction(db, run);
    }
    return {
        read: key => access((store, done) => {
            const request = store.get(key);
            request.onsuccess = () => {
                const entry = request.result;
                if (!entry?.bytes?.byteLength || !entry.type?.startsWith('audio/')) return;
                entry.used = Date.now();
                store.put(entry, key);
                done(new Blob([entry.bytes], { type: entry.type }));
            };
        }),
        write: (key, bytes, type) => access(store => {
            store.put({ bytes, type, used: Date.now(), size: bytes.byteLength }, key);
            // Scan only index keys, not the audio payloads.
            let total = 0;
            const request = store.index('recent').openKeyCursor(null, 'prev');
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) return;
                total += cursor.key[1];
                if (total > DISK_LIMIT) store.delete(cursor.primaryKey);
                cursor.continue();
            };
        }),
        remove: key => access(store => store.delete(key)),
        clear: () => access(store => store.clear()),
    };
}

export function createVoiceCache(scope, hash, storage = diskCache('pp-voice-' + hash(scope))) {
    const memory = new Map();
    const pending = new Map();
    let size = 0;
    let generation = 0;
    let clearing;
    function remember(key, blob) {
        if (memory.has(key)) {
            size -= memory.get(key).size;
            memory.delete(key);
        }
        memory.set(key, blob);
        size += blob.size;
        while (size > MEMORY_LIMIT && memory.size > 1) {
            const oldest = memory.keys().next().value;
            size -= memory.get(oldest).size;
            memory.delete(oldest);
        }
        return blob;
    }
    return {
        async get(signature, signal, synthesize) {
            const key = hash(signature);
            if (pending.has(key)) return pending.get(key).task;
            if (memory.has(key)) return remember(key, memory.get(key));
            const epoch = generation;
            if (clearing) await clearing;
            let cached;
            try { cached = await storage.read(key); } catch { /* private mode or unavailable storage */ }
            signal.throwIfAborted();
            if (epoch !== generation) throw new DOMException('Cleared', 'AbortError');
            if (cached) return remember(key, cached);
            // A second play may have completed the same lookup while this one was waiting.
            if (pending.has(key)) return pending.get(key).task;
            if (memory.has(key)) return remember(key, memory.get(key));
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), 90000);
            // Once submitted, this segment may already be billable. Stopping playback
            // prevents subsequent segments but lets this one finish and be reused.
            const task = Promise.resolve().then(() => synthesize(controller.signal)).then(async audio => {
                controller.signal.throwIfAborted();
                if (!audio?.size || !audio.type?.startsWith('audio/')) throw new Error('没有收到可播放的音频');
                // Store raw bytes so playback doesn't depend on browser-specific
                // support for persisting file-backed Blobs in IndexedDB.
                const bytes = await audio.arrayBuffer();
                controller.signal.throwIfAborted();
                remember(key, audio);
                try { await storage.write(key, bytes, audio.type); } catch { /* keep the in-memory copy */ }
                return audio;
            }).finally(() => {
                clearTimeout(timer);
                if (pending.get(key)?.task === task) pending.delete(key);
            });
            pending.set(key, { task, controller });
            return task;
        },
        async remove(signature) {
            const key = hash(signature);
            if (memory.has(key)) {
                size -= memory.get(key).size;
                memory.delete(key);
            }
            try { await storage.remove(key); } catch { /* storage may be unavailable */ }
        },
        async clear() {
            generation++;
            for (const { controller } of pending.values()) controller.abort();
            pending.clear();
            memory.clear();
            size = 0;
            clearing = storage.clear();
            try { await clearing; } finally { clearing = null; }
        },
    };
}
