import { set, get, del } from 'idb-keyval';

/**
 * Storage Service for managing local IndexedDB blobs
 */
export const localDb = {
  /**
   * @param {string} prefix e.g., 'pdf' or 'epub'
   * @param {string|number} id The book ID
   * @param {Blob|File} file The file content
   */
  saveBookFile: async (prefix, id, file) => {
    const key = `${prefix.toLowerCase()}_${id}`;
    return await set(key, file);
  },

  /**
   * @param {string} prefix e.g., 'pdf' or 'epub'
   * @param {string|number} id The book ID
   * @returns {Promise<Blob|File|undefined>}
   */
  getBookFile: async (prefix, id) => {
    const key = `${prefix.toLowerCase()}_${id}`;
    return await get(key);
  },

  /**
   * @param {string} prefix e.g., 'pdf' or 'epub'
   * @param {string|number} id The book ID
   */
  deleteBookFile: async (prefix, id) => {
    const key = `${prefix.toLowerCase()}_${id}`;
    await del(key);
    if (prefix.toLowerCase() === 'epub') await del(`epub_locations_v1_${id}`);
  },
  getEpubLocations: async (id, file) => {
    const cached = await get(`epub_locations_v1_${id}`);
    if (cached?.size === file.size && cached?.lastModified === (file.lastModified || 0)) return cached.locations;
    return null;
  },
  saveEpubLocations: async (id, file, locations) => set(`epub_locations_v1_${id}`, { size: file.size, lastModified: file.lastModified || 0, locations }),
};
