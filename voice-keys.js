// Keep credentials separate from the audio cache and Tavern settings. Only
// explicit, key-inclusive backups transfer them between browsers.
// The browser scopes IndexedDB to the page origin. Each saved endpoint has its
// own non-exportable CryptoKey. Same-origin scripts still have access to it.
function browserStorage() {
    let opening;
    function open() {
        return opening ??= new Promise((resolve, reject) => {
            const request = indexedDB.open('pp-voice-credentials', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('keys');
            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => { db.close(); opening = null; };
                resolve(db);
            };
            request.onerror = request.onblocked = () => reject(new Error('无法访问本机密钥'));
        }).catch(error => { opening = null; throw error; });
    }
    async function run(mode, action) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('keys', mode);
            let result;
            try { result = action(tx.objectStore('keys')); }
            catch (error) { tx.abort(); reject(error); return; }
            tx.oncomplete = () => resolve(result?.result);
            tx.onabort = () => reject(new Error('无法更新本机密钥'));
        });
    }
    return {
        get: id => run('readonly', store => store.get(id)),
        has: id => run('readonly', store => store.count(id)),
        put: (id, data) => run('readwrite', store => store.put(data, id)),
        list: account => run('readonly', store =>
            store.getAllKeys(IDBKeyRange.bound([account], [account, []]))),
        putAll: entries => run('readwrite', store => {
            for (const [id, record] of entries) store.put(record, id);
        }),
        remove: id => run('readwrite', store => store.delete(id)),
        removeProvider: ([account, provider]) => run('readwrite', store =>
            store.delete(IDBKeyRange.bound([account, provider], [account, provider, []]))),
    };
}

function checkEndpoint(url) {
    let target;
    try { target = new URL(url); } catch { /* Do not include the address in errors. */ }
    if (!target || target.username || target.password || target.search || target.hash ||
        !(target.protocol === 'https:' || (target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname)))) {
        throw new Error('请填写有效的 HTTPS 服务地址或本机地址');
    }
}

function cleanKey(input) {
    const key = typeof input === 'string' ? input.trim().replace(/^Bearer\s+/i, '').trim() : '';
    if (!key || /[^\x21-\x7e]/.test(key)) throw new Error('语音密钥格式异常，请重新粘贴纯密钥');
    return key;
}

export function createVoiceKeyStore(storage = browserStorage(), webCrypto = globalThis.crypto) {
    const temporary = new Map();
    function identity(account, provider, url) {
        if (!account || !provider) throw new Error('请先登录酒馆');
        return [account, provider === 'customEleven' ? 'elevenlabs' : provider, String(url || '').trim().replace(/\/+$/, '')];
    }
    function params(id, iv) {
        return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(JSON.stringify(id)) };
    }
    async function encode(id, key, allowPlain) {
        if (!webCrypto?.subtle) {
            if (allowPlain) return { local: key };
            throw new Error('此页面不支持加密存储');
        }
        const cryptoKey = await webCrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const iv = webCrypto.getRandomValues(new Uint8Array(12));
        const bytes = await webCrypto.subtle.encrypt(params(id, iv), cryptoKey, new TextEncoder().encode(key));
        return { bytes, iv, cryptoKey };
    }
    return {
        async status(account, provider, url) {
            const id = identity(account, provider, url);
            if (temporary.has(JSON.stringify(id))) return 'session';
            try { return await storage.has(id) ? 'saved' : 'empty'; }
            catch { return 'unavailable'; }
        },
        async read(account, provider, url) {
            const id = identity(account, provider, url);
            const key = temporary.get(JSON.stringify(id));
            if (key) return key;
            try {
                const record = await storage.get(id);
                if (!record) return '';
                if (record.local) return record.local;
                const bytes = await webCrypto.subtle.decrypt(params(id, record.iv), record.cryptoKey, record.bytes);
                return new TextDecoder().decode(bytes);
            } catch {
                throw new Error('无法读取本机语音密钥，请检查网站存储权限或重新保存');
            }
        },
        async save(account, provider, url, input, allowPlain = false) {
            const id = identity(account, provider, url);
            checkEndpoint(url);
            const key = cleanKey(input);
            try {
                await storage.put(id, await encode(id, key, allowPlain));
                temporary.delete(JSON.stringify(id));
                return 'saved';
            } catch {
                temporary.set(JSON.stringify(id), key);
                return 'session';
            }
        },
        async exportForBackup(account, providers) {
            const rows = [];
            for (const [owner, provider, url] of await storage.list(account)) {
                if (owner !== account || !providers.has(provider)) continue;
                // A session-only replacement was never approved for persistence.
                if (temporary.has(JSON.stringify([owner, provider, url]))) continue;
                const key = await this.read(account, provider, url);
                if (key) rows.push({ provider, url, key });
            }
            return rows;
        },
        async restoreBackup(account, providers, rows, allowPlain = false) {
            const prepared = [];
            const seen = new Set();
            for (const { provider, url, key } of rows) {
                if (typeof provider !== 'string' || !providers.has(provider) || typeof url !== 'string') {
                    throw new Error('备份中的语音连接无效');
                }
                checkEndpoint(url);
                const id = identity(account, provider, url);
                if (seen.has(JSON.stringify(id))) throw new Error('备份中有重复的语音密钥');
                seen.add(JSON.stringify(id));
                prepared.push([id, await encode(id, cleanKey(key), allowPlain)]);
            }
            // Commit all endpoints together. An import must not silently fall
            // back to session-only storage or partially replace existing keys.
            if (prepared.length) await storage.putAll(prepared);
            for (const name of seen) temporary.delete(name);
        },
        async remove(account, provider, url) {
            const id = identity(account, provider, url);
            temporary.delete(JSON.stringify(id));
            await storage.remove(id);
        },
        async removeProvider(account, provider) {
            const id = identity(account, provider);
            for (const name of temporary.keys()) {
                const [owner, service] = JSON.parse(name);
                if (owner === account && service === provider) temporary.delete(name);
            }
            await storage.removeProvider(id);
        },
        clearSession: () => temporary.clear(),
    };
}
