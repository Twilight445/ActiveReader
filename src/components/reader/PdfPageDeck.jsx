import React, { memo, useCallback, useState } from 'react';
import { Page } from 'react-pdf';
import { Loader2 } from 'lucide-react';

/** @param {{pageNumber: number, active: boolean, viewport: {width: number, height: number}, isDrawMode: boolean, onReady: () => void}} props */
function CachedPage({ pageNumber, active, viewport, isDrawMode, onReady }) {
  const [aspect, setAspect] = useState(0.707);
  const width = Math.max(1, Math.floor(Math.min(viewport.width - 12, (viewport.height - 12) * aspect, 1000)));
  const onLoadSuccess = useCallback(page => {
    const size = page.getViewport({ scale: 1 });
    if (size.height > 0) setAspect(size.width / size.height);
  }, []);
  return <div aria-hidden={!active} className={active ? 'relative' : 'hidden'}>
    <Page
      pageNumber={pageNumber}
      width={width}
      devicePixelRatio={Math.min(window.devicePixelRatio || 1, 2)}
      renderTextLayer={active && !isDrawMode}
      renderAnnotationLayer={false}
      onLoadSuccess={onLoadSuccess}
      onRenderSuccess={onReady}
      loading={<div style={{ width, height: width / aspect }} className="grid place-items-center"><Loader2 className="animate-spin text-gray-400" aria-label="Loading page" /></div>}
    />
  </div>;
}
const MemoCachedPage = memo(CachedPage);

// Only the neighbouring canvases are kept. Stable keys reuse the rendered
// canvas on a page turn while the hidden pages have no interactive text layer.
/** @param {{currentPage: number, numPages: number, viewport: {width: number, height: number}, isDrawMode: boolean}} props */
function PdfPageDeck({ currentPage, numPages, viewport, isDrawMode }) {
  const [warmed, setWarmed] = useState(false);
  const onReady = useCallback(() => setWarmed(true), []);
  if (!numPages) return null;
  const pages = [currentPage, ...(warmed ? [currentPage - 1, currentPage + 1] : [])].filter(page => page >= 1 && page <= numPages);
  return <div className="relative" data-current-page={currentPage}>
    {pages.map(page => <MemoCachedPage key={page} pageNumber={page} active={page === currentPage} viewport={viewport} isDrawMode={isDrawMode} onReady={onReady} />)}
  </div>;
}

export default memo(PdfPageDeck);
