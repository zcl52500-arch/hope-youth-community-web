export const MAX_IMAGES = 9;
const MEBIBYTE = 1024 * 1024;
const FEEDBACK_INPUT_LIMIT = 12 * MEBIBYTE;
export const POST_IMAGE_LIMIT_MB = 20;
export const INPUT_LIMIT = POST_IMAGE_LIMIT_MB * MEBIBYTE;
const STORED_LIMIT = 640 * 1024;
const MAX_RECORDS = 64;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const IMAGE_ACCEPT = TYPES.join(',');

export function validateImage(file, limit = INPUT_LIMIT) {
  if (!TYPES.includes(file.type)) throw Error('请选择 JPEG、PNG 或 WebP 图片。');
  if (!file.size || file.size > limit) throw Error(`每张原图须小于或等于 ${limit / MEBIBYTE} MB。`);
}

export async function prepareImage(file, {feedback = false} = {}) {
  validateImage(file, feedback ? FEEDBACK_INPUT_LIMIT : INPUT_LIMIT);
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const matches = (offset, values) => values.every((value, index) => header[offset + index] === value);
  const valid = file.type === 'image/jpeg' ? matches(0, [255, 216, 255])
    : file.type === 'image/png' ? matches(0, [137, 80, 78, 71, 13, 10, 26, 10])
    : matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80]);
  if (!valid) throw Error('文件内容与图片格式不符，请换一张。');
  // Decode pixels and re-encode a fresh image without copying source metadata.
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
  } catch {
    throw Error('这张图片无法解码，请换一张。');
  }
  try {
    if (bitmap.width * bitmap.height > 48_000_000) throw Error('图片像素过多，请先缩小图片。');
    const canvas = document.createElement('canvas');
    let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    for (const quality of [.86, .75, .65, .6]) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (blob && blob.size <= STORED_LIMIT) return {id: crypto.randomUUID(), blob, width: canvas.width, height: canvas.height};
      scale *= .75;
    }
    throw Error('图片压缩后仍然太大，请换一张。');
  } finally {
    bitmap.close();
  }
}

export function createAttachmentStore(database = globalThis.indexedDB, databaseName = 'hope-community-attachments-preview-v1.6.5') {
  let connection;
  function open() {
    if (!database) return Promise.reject(Error('浏览器无法使用本机图片存储。'));
    connection ??= new Promise((resolve, reject) => {
      const request = database.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images', {keyPath: 'id'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(Error('无法打开本机图片存储。'));
    }).catch(error => {
      connection = undefined;
      throw error;
    });
    return connection;
  }
  async function run(mode, operation) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('images', mode);
      let value;
      let reason;
      transaction.oncomplete = () => resolve(value);
      transaction.onabort = () => reject(Error(reason || '无法保存或读取图片，请检查浏览器权限及可用空间。'));
      operation(transaction.objectStore('images'), result => { value = result; }, message => {
        reason = message;
        transaction.abort();
      });
    });
  }
  return {
    get(id) { return run('readonly', (store, done) => { const request = store.get(id); request.onsuccess = () => done(request.result); }); },
    add(records) {
      if (!records.length) return Promise.resolve();
      return run('readwrite', (store, done, abort) => {
        const count = store.count();
        count.onsuccess = () => {
          if (count.result + records.length > MAX_RECORDS) {
            abort('本机图片已达到 64 张上限，请先移除或撤回旧图片。');
            return;
          }
          records.forEach(row => store.add(row));
        };
      });
    },
    remove(ids) {
      if (!ids.length) return Promise.resolve();
      return run('readwrite', store => ids.forEach(id => store.delete(id)));
    },
    clear() { return run('readwrite', store => store.clear()); }
  };
}
