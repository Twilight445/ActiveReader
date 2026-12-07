const string = value => typeof value === 'string' ? value.trim() : '';

export function parseActivities(raw) {
  const text = string(raw);
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  let data;
  try { data = JSON.parse(json); } catch { throw new Error('The provider returned incomplete activity JSON. Try generating again.'); }

  const quiz = [];
  for (const item of Array.isArray(data?.quiz) ? data.quiz : []) {
    const options = Array.isArray(item?.options) ? item.options.map(string) : [];
    const answer = string(item?.answer);
    const letter = /^[A-Z]$/i.test(answer) ? answer.toUpperCase().charCodeAt(0) - 65 : -1;
    const correct = options.find(option => option.toLowerCase() === answer.toLowerCase()) || options[letter];
    if (string(item?.question) && correct && options.length >= 2 && options.every(Boolean)) {
      quiz.push({ type: 'mcq', question: item.question.trim(), options, answer: correct, explanation: string(item.explanation) });
    }
  }
  const bullets = Array.isArray(data.summary_bullet_points) ? data.summary_bullet_points.map(string).filter(Boolean) : [];
  const visual = string(data.visual_concept);
  if (visual) quiz.push({ type: 'visual', question: 'What concept does this image represent?', answer: bullets[0] || 'Key Concept', image_prompt: visual });
  const map = data.concept_map;
  const timeline = (Array.isArray(data.timeline) ? data.timeline : []).filter(task =>
    Array.isArray(task?.events) && task.events.length > 1 && task.events.every(event => string(event?.label) && Number.isFinite(event.order))
  ).map(task => ({ type: 'timeline', question: string(task.question), events: task.events.map((event, index) => ({ id: String(index), label: event.label, order: event.order })) }));
  const short_summary = string(data.short_summary) || bullets.join('\n');
  if (!quiz.length && !timeline.length && !short_summary && !string(map?.mermaid_code)) {
    throw new Error('The provider returned no usable activities. Try generating again or choose another model.');
  }
  return { quiz, timeline, visual_concept: visual, short_summary, summary_bullet_points: bullets,
    concept_map: string(map?.mermaid_code) ? { type: 'concept_map', title: string(map.title) || 'Concept map', mermaid_code: map.mermaid_code } : null };
}
