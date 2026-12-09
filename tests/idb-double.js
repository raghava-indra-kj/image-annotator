/* Minimal IndexedDB test double for the specific get/put/delete transactions used by this app.
 * The restricted test browser cannot navigate to a persistent origin. This verifies application
 * logic and record shapes, not browser disk persistence or IndexedDB conformance. */
(seed) => {
    const records = new Map(Object.entries(structuredClone(seed)));
    window.__dbSnapshot = () => structuredClone(Object.fromEntries(records));
    const db = {
        transaction(name, mode = 'readonly') {
            if (name !== 'workspace') throw Error('Unexpected store');
            const changes = [];
            const tx = { objectStore: () => ({
                get(key) {
                    const req = {};
                    setTimeout(() => { req.result = structuredClone(records.get(key)); req.onsuccess?.(); }, 0);
                    return req;
                },
                put(value, key) { if (mode !== 'readwrite') throw Error('Read-only'); changes.push([key, structuredClone(value)]); },
                delete(key) { if (mode !== 'readwrite') throw Error('Read-only'); changes.push([key]); },
            }) };
            if (mode === 'readwrite') setTimeout(() => {
                for (const [key, value] of changes) value === undefined ? records.delete(key) : records.set(key, value);
                tx.oncomplete?.();
            }, 0);
            return tx;
        },
    };
    Object.defineProperty(window, 'indexedDB', { configurable: true, value: { open(name, version) {
        if (name !== 'markframe-workspace' || version !== 1) throw Error('Unexpected database');
        const request = {};
        setTimeout(() => { request.result = db; request.onsuccess?.(); }, 0);
        return request;
    } } });
}
