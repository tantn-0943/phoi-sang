// Save data: browser storage first, then the artifact's private per-user store when the viewer offers it.
const KEY = 'phoisang.save.v1';
const blank = () => ({ v: 1, updatedAt: 0, progress: {}, settings: {}, device: 'canon', learners: { aesthetic: [], landscape: [] }, characters: [], poses: [], seenHelp: false });
let data = blank();
let docRef = null, saveTimer = null, writing = Promise.resolve();
const listeners = new Set();

export function getSave() { return data; }
export function onSaveChange(fn) { listeners.add(fn); }

export function initStore() {
  try { const s = localStorage.getItem(KEY); if (s) data = { ...blank(), ...JSON.parse(s) }; } catch { /* storage unavailable */ }
  connectCloud();
  return data;
}

async function connectCloud() {
  const c = window.claude;
  if (!c?.use) return;
  try {
    const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
    if (!db || !user) return;
    const id = await user.id();
    if (!id) return;
    docRef = db.doc('data/users/' + id + '/save');
    const snap = await docRef.get();
    if (snap.exists) {
      const remote = snap.data();
      if ((remote.updatedAt || 0) > (data.updatedAt || 0)) {
        data = { ...blank(), ...JSON.parse(JSON.stringify(remote)) };
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
        listeners.forEach(f => f(data));
      } else if ((remote.updatedAt || 0) < (data.updatedAt || 0)) writeCloud();
    } else if (data.updatedAt) writeCloud();
  } catch { docRef = null; }
}

function writeCloud() {
  if (!docRef) return;
  const body = JSON.parse(JSON.stringify(data));
  writing = writing.then(() => docRef.set(body)).catch(() => { /* keep local copy */ });
}

export function save(mutator) {
  if (mutator) mutator(data);
  data.updatedAt = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeCloud, 1200);
}
