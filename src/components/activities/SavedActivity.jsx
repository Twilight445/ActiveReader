import React from 'react';
import ConceptMap from './ConceptMap';
import TimelineGame from './TimelineGame';
import NanoFlashcard from './NanoFlashcard';
import QuizCard from './QuizCard';

export default function SavedActivity({ data, onNext }) {
  if (!data) return <p role="status">This activity is no longer in the notebook.</p>;
  if (data.type === 'timeline') return <TimelineGame data={data} onNext={onNext} />;
  if (data.type === 'visual') return <NanoFlashcard data={data} onNext={onNext} />;
  if (data.type === 'concept_map') return <ConceptMap data={data} onNext={onNext} />;
  if (data.type === 'summary') return (
    <section className="w-full max-w-lg rounded-xl bg-white text-gray-900 p-5 max-h-[80dvh] overflow-auto">
      <h2 className="text-xl font-bold">{data.title}</h2>
      <p className="whitespace-pre-line my-4">{data.summary}</p>
      <button className="p-3 font-semibold" onClick={() => onNext(true)}>Continue</button>
    </section>
  );
  return <QuizCard data={data} onNext={onNext} />;
}
