/** Binary audio library backed by IndexedDB. Audio bytes never enter localStorage project JSON. */
const DB_NAME = 'action-editor-audio-library-v1';
const DB_VERSION = 1;
const STORE_NAME = 'audio';
const MAX_AUDIO_FILE_BYTES = 50 * 1024 * 1024;
let databasePromise = null;
const objectUrls = new Map();

function openDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('このブラウザーではIndexedDBを利用できません。別のブラウザーで開くか、ブラウザーのサイトデータ設定を確認してください。'));
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('音声ライブラリを開けませんでした。'));
    request.onblocked = () => reject(new Error('別のタブが音声ライブラリの更新を妨げています。ほかのActionEditorタブを閉じてください。'));
  }).catch(error => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
}

function runTransaction(mode, operation) {
  return openDatabase().then(database => new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, mode);
    const store = transaction.objectStore(STORE_NAME);
    let request;
    try { request = operation(store); }
    catch (error) { reject(error); return; }
    let result;
    if (request) {
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error('音声ライブラリの操作に失敗しました。'));
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error('音声ライブラリへの保存に失敗しました。'));
    transaction.onabort = () => reject(transaction.error || new Error('音声ライブラリへの保存が中断されました。'));
  }));
}

export async function checkAudioStorageCapacity(fileSize) {
  const size = Math.max(0, Number(fileSize) || 0);
  if (size > MAX_AUDIO_FILE_BYTES) throw new Error('音声ファイルは1ファイル50MBまでです。');
  if (globalThis.navigator?.storage?.estimate) {
    try {
      const estimate = await globalThis.navigator.storage.estimate();
      const quota = Number(estimate.quota) || 0;
      const usage = Number(estimate.usage) || 0;
      if (quota > 0 && quota - usage < size * 1.1) {
        const available = Math.max(0, Math.floor((quota - usage) / (1024 * 1024)));
        throw new Error(`ブラウザーの保存空き容量が不足しています（推定約${available}MB）。不要なサイトデータを整理してください。`);
      }
    } catch (error) {
      if (error instanceof Error && /保存空き容量/.test(error.message)) throw error;
      // Some browsers expose estimate() but deny quota details. The IndexedDB write remains authoritative.
    }
  }
}

export async function putAudioAssetBlob(id, blob) {
  if (!id || !(blob instanceof Blob)) throw new Error('音声素材の識別子またはデータが不正です。');
  await checkAudioStorageCapacity(blob.size);
  await runTransaction('readwrite', store => store.put({ id: String(id), blob, size: blob.size, type: blob.type || '', updatedAt: Date.now() }));
  return { id: String(id), size: blob.size };
}

export async function getAudioAssetBlob(id) {
  if (!id) return null;
  const record = await runTransaction('readonly', store => store.get(String(id)));
  return record?.blob instanceof Blob ? record.blob : null;
}

export async function deleteAudioAssetBlob(id) {
  if (!id) return;
  const key = String(id);
  await runTransaction('readwrite', store => store.delete(key));
  const url = objectUrls.get(key);
  if (url) URL.revokeObjectURL(url);
  objectUrls.delete(key);
}

export async function resolveAudioAssetUrl(asset) {
  if (!asset || asset.type !== 'audio') throw new Error('音声素材が指定されていません。');
  if (typeof asset.dataUrl === 'string' && asset.dataUrl.startsWith('data:')) return asset.dataUrl;
  if (typeof asset.bundlePath === 'string' && asset.bundlePath) return new URL(asset.bundlePath, globalThis.location?.href || import.meta.url).href;
  const key = String(asset.blobKey || asset.id || '');
  if (!key) throw new Error(`音声素材「${asset.name || '名称未設定'}」の保存先がありません。`);
  if (objectUrls.has(key)) return objectUrls.get(key);
  const blob = await getAudioAssetBlob(key);
  if (!blob) throw new Error(`音声素材「${asset.name || key}」が音声ライブラリに見つかりません。再読み込みまたは再登録してください。`);
  const url = URL.createObjectURL(blob);
  objectUrls.set(key, url);
  return url;
}

export async function audioAssetToBlob(asset) {
  if (!asset || asset.type !== 'audio') return null;
  if (typeof asset.dataUrl === 'string' && asset.dataUrl.startsWith('data:')) {
    const response = await fetch(asset.dataUrl);
    return response.blob();
  }
  if (asset.bundlePath) {
    const response = await fetch(new URL(asset.bundlePath, globalThis.location?.href || import.meta.url));
    if (!response.ok) throw new Error(`音声ファイルを取得できません: ${asset.name || asset.bundlePath}`);
    return response.blob();
  }
  return getAudioAssetBlob(asset.blobKey || asset.id);
}

/** Convert legacy inline audio in project/stage documents into the shared IndexedDB library. */
export async function migrateAudioAssetsToIndexedDB(projectSettings, stages = []) {
  const projectAssets = Array.isArray(projectSettings?.assets) ? projectSettings.assets : [];
  const legacyAssets = [];
  const seen = new Set();
  for (const asset of [...projectAssets, ...stages.flatMap(stage => Array.isArray(stage?.assets) ? stage.assets : [])]) {
    if (asset?.type !== 'audio' || !asset.id || seen.has(asset.id)) continue;
    seen.add(asset.id);
    legacyAssets.push(asset);
  }
  let changed = false;
  for (const asset of legacyAssets) {
    if (!asset.dataUrl || !String(asset.dataUrl).startsWith('data:')) continue;
    const response = await fetch(asset.dataUrl);
    const blob = await response.blob();
    await putAudioAssetBlob(asset.id, blob);
    asset.mime = asset.mime || blob.type || '';
    asset.size = blob.size;
    asset.blobKey = asset.id;
    asset.storage = 'indexeddb';
    delete asset.dataUrl;
    changed = true;
  }
  // Keep the project library authoritative and remove duplicate stage-local audio payloads.
  const commonIds = new Set(projectAssets.filter(asset => asset?.type === 'audio').map(asset => asset.id));
  for (const stage of stages) {
    if (!Array.isArray(stage?.assets)) continue;
    const before = stage.assets.length;
    stage.assets = stage.assets.filter(asset => asset?.type !== 'audio' || !commonIds.has(asset.id));
    if (stage.assets.length !== before) changed = true;
  }
  return { changed, migratedCount: legacyAssets.filter(asset => asset.storage === 'indexeddb' && !asset.dataUrl).length };
}

/** Build portable single-stage JSON by embedding audio bytes only at the export boundary. */
export async function embedAudioAssetsForPortableStage(stage, projectSettings) {
  const output = JSON.parse(JSON.stringify(stage));
  output.assets ||= [];
  for (const asset of projectSettings?.assets || []) {
    if (asset?.type !== 'audio') continue;
    const existingIndex = output.assets.findIndex(item => item.id === asset.id);
    if (existingIndex >= 0 && typeof output.assets[existingIndex].dataUrl === 'string') continue;
    const blob = await audioAssetToBlob(asset);
    if (!blob) throw new Error(`音声素材「${asset.name || asset.id}」を読み出せませんでした。`);
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`音声素材「${asset.name || asset.id}」をJSONへ変換できませんでした。`));
      reader.readAsDataURL(blob);
    });
    const portableAsset = { ...asset, dataUrl };
    delete portableAsset.storage;
    delete portableAsset.blobKey;
    delete portableAsset.bundlePath;
    if (existingIndex >= 0) output.assets[existingIndex] = portableAsset;
    else output.assets.push(portableAsset);
  }
  return output;
}

export function getAudioFileExtension(asset) {
  const name = String(asset?.name || 'audio').toLowerCase();
  const nameMatch = name.match(/\.([a-z0-9]{2,5})$/);
  if (nameMatch) return nameMatch[1];
  const mime = String(asset?.mime || '').toLowerCase();
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  return 'audio';
}

export const AUDIO_FILE_LIMIT_BYTES = MAX_AUDIO_FILE_BYTES;
