export const useSmartTrigger = (page, total, chapters = []) => {
  if (!page || !total || page < 1 || page > total) return { show: false, type: null };
  if (page === total || chapters.some(chapter => chapter.page === page + 1)) return { show: true, type: 'CHAPTER_END' };
  if (page % 5 === 0) return { show: true, type: 'MICRO' };
  return { show: false, type: null };
};
