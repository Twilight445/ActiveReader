import useAppStore from '../store/useAppStore';
import useSettingsStore from '../store/useSettingsStore';
import { generateImageBackground } from './imageGenService';
import { notebookActivities } from './notebookActivities';

export function saveActivities(data, bookId) {
  const store = useAppStore.getState();
  store.addMultipleFavorites(notebookActivities(data, bookId));
  const prompt = data.quiz.find(item => item.type === 'visual')?.image_prompt;
  if (!prompt || useSettingsStore.getState().imageGenProvider === 'NONE') return;

  const id = String(Date.now());
  store.addToGallery({ id, bookId, timestamp: Date.now(), prompt, url: null, status: 'pending' });
  generateImageBackground(prompt).then(
    url => store.updateGalleryImage(id, url, 'success'),
    () => store.updateGalleryImage(id, null, 'error')
  );
}
