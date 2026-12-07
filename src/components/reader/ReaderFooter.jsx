import React from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';
import ReaderSlider from './ReaderSlider';

const ReaderFooter = ({ zenMode, numPages, currentPage, showGoToPage, setShowGoToPage, goToPageInput, setGoToPageInput, onNavigate, manualChapterMode, handleStartActivity }) => {
  const validPage = Number.isInteger(Number(goToPageInput)) && Number(goToPageInput) >= 1 && Number(goToPageInput) <= numPages;
  const openJump = () => { setGoToPageInput(String(currentPage)); setShowGoToPage(true); };
  return <>
    {!zenMode && <footer className="bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700 px-4 py-2 shrink-0 z-30 text-gray-800 dark:text-gray-100">
      <ReaderSlider max={numPages} value={currentPage} onCommit={onNavigate} label="Page slider" />
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous page" disabled={currentPage <= 1} onClick={() => onNavigate(currentPage - 1)} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-30"><ChevronLeft size={22}/></button>
        <button type="button" disabled={!numPages} onClick={openJump} className="px-4 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 font-medium text-sm" aria-label="Go to page">Page {currentPage} / {numPages || '–'}</button>
        <button type="button" aria-label="Next page" disabled={!numPages || currentPage >= numPages} onClick={() => onNavigate(currentPage + 1)} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-30"><ChevronRight size={22}/></button>
      </div>
      {manualChapterMode && <button onClick={() => handleStartActivity('CHAPTER_END')} className="w-full mt-1 py-2 bg-indigo-600 text-white font-semibold rounded-lg flex justify-center items-center gap-2"><CheckCircle2 size={18}/> Finish Chapter & Quiz</button>}
    </footer>}
    {showGoToPage && <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100] p-4" onClick={() => setShowGoToPage(false)}>
      <form role="dialog" aria-label="Go to page" className="bg-white dark:bg-gray-800 rounded-xl p-5 w-full max-w-xs shadow-xl" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); if (validPage) { onNavigate(Number(goToPageInput)); setShowGoToPage(false); } }}>
        <h3 className="text-lg font-bold text-gray-800 dark:text-white mb-4">Go to Page</h3>
        <div className="flex gap-2">
          <input type="number" aria-label="Page number" min="1" max={numPages || 1} required value={goToPageInput} onChange={e => setGoToPageInput(e.target.value)} className="min-w-0 flex-1 px-3 py-2 border rounded-lg text-center text-lg dark:bg-gray-700 dark:text-white" autoFocus />
          <button type="submit" disabled={!validPage} className="px-4 py-2 bg-indigo-600 text-white font-semibold rounded-lg disabled:opacity-40">Go</button>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">Enter a page number from 1 to {numPages}.</p>
        <button type="button" onClick={() => setShowGoToPage(false)} className="mt-3 text-sm text-gray-500 dark:text-gray-300">Cancel</button>
      </form>
    </div>}
  </>;
};

export default ReaderFooter;
