export const useSmartTrigger = (page, total) => {
  if (page && total && page >= total - 1) return { show: true, type: 'CHAPTER_END' };
  if (page > 0 && page % 5 === 0 && total - page >= 3) return { show: true, type: 'MICRO' };
  return { show: false, type: null };
};
