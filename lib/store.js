// 아주 단순한 JSON 파일 저장소 (단일 사용자 로컬 앱용)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function createStore(dataDir) {
  const mediaDir = path.join(dataDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  const dbFile = path.join(dataDir, 'db.json');

  let db = { config: {}, jobs: [] };
  if (fs.existsSync(dbFile)) {
    try {
      db = { config: {}, jobs: [], ...JSON.parse(fs.readFileSync(dbFile, 'utf8')) };
    } catch (e) {
      console.error('db.json 을 읽지 못했습니다. 백업 후 새로 시작합니다:', e.message);
      fs.copyFileSync(dbFile, dbFile + '.broken-' + Date.now());
    }
  }

  let timer = null;
  function save() {
    clearTimeout(timer);
    timer = setTimeout(flush, 50);
  }
  function flush() {
    const tmp = dbFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, dbFile);
  }

  const EXT = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
    'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/webm': 'webm',
  };
  const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
  MIME.mp3 = 'audio/mpeg'; MIME.wav = 'audio/wav'; MIME.webm = 'video/webm';

  return {
    mediaDir,
    get config() { return db.config; },
    setConfig(patch) {
      db.config = { ...db.config, ...patch };
      for (const k of Object.keys(db.config)) if (db.config[k] === null) delete db.config[k];
      save();
    },
    jobs: () => db.jobs,
    getJob: (id) => db.jobs.find((j) => j.id === id),
    addJob(job) {
      db.jobs.unshift(job);
      save();
      return job;
    },
    updateJob(id, patch) {
      const j = db.jobs.find((x) => x.id === id);
      if (!j) return null;
      Object.assign(j, patch, { updated_at: Date.now() });
      save();
      return j;
    },
    removeJob(id) {
      const j = db.jobs.find((x) => x.id === id);
      db.jobs = db.jobs.filter((x) => x.id !== id);
      save();
      return j;
    },
    saveMedia(buffer, mime, prefix = 'm') {
      const ext = EXT[(mime || '').split(';')[0]] || 'bin';
      const name = `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(mediaDir, name), buffer);
      return name;
    },
    mediaPath(name) {
      const safe = path.basename(name);
      return path.join(mediaDir, safe);
    },
    mimeOf(name) {
      return MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';
    },
    deleteMedia(name) {
      try { fs.unlinkSync(path.join(mediaDir, path.basename(name))); } catch {}
    },
    flush,
  };
}

export const newId = () => crypto.randomBytes(6).toString('hex');
