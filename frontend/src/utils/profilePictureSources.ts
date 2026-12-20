export type PictureCropView = { zoom: number; x: number; y: number };
export type ProfilePictureSource = { image: Blob; view: PictureCropView };
type StoredSource = ProfilePictureSource & { picture: string };

async function accessSources(
  accountId: number,
  update?: (sources: StoredSource[]) => StoredSource[],
): Promise<StoredSource[]> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("seenary-profile-pictures", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sources");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("sources", update ? "readwrite" : "readonly");
      const store = tx.objectStore("sources");
      const request = store.get(accountId);
      let sources: StoredSource[] = [];
      request.onsuccess = () => {
        sources = request.result ?? [];
        if (!update) return;
        sources = update(sources);
        if (sources.length) store.put(sources, accountId);
        else store.delete(accountId);
      };
      tx.oncomplete = () => resolve(sources);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Profile picture storage was interrupted."));
    });
  } finally {
    db.close();
  }
}

export async function getProfilePictureSource(accountId: number, picture: string) {
  const sources = await accessSources(accountId);
  return sources.find((source) => source.picture === picture);
}

export async function rememberProfilePictureSource(accountId: number, picture: string, source: ProfilePictureSource) {
  await accessSources(accountId, (sources) => [
    { picture, ...source },
    ...sources.filter((entry) => entry.picture !== picture),
  ].slice(0, 5));
}

export async function clearProfilePictureSources(accountId: number) {
  await accessSources(accountId, () => []);
}

export async function forgetProfilePictureSource(accountId: number, picture: string) {
  await accessSources(accountId, (sources) => sources.filter((source) => source.picture !== picture));
}
