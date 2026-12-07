export function notebookActivities(data, bookId) {
  const items = [...data.quiz, ...data.timeline];
  if (data.concept_map) items.push(data.concept_map);
  if (data.short_summary) items.push({ type: 'summary', title: 'Quick Recap', summary: data.short_summary });
  return items.map(item => ({ ...item, bookId: String(bookId) }));
}

export const favoriteKey = (item, bookId = undefined) => JSON.stringify([
  String(item.bookId ?? bookId ?? ''),
  item.image_prompt || item.summary || (item.type === 'timeline' && JSON.stringify(item.events)) ||
    item.question || item.title || item.mermaid_code
]);
