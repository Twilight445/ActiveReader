import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Document, pdfjs } from 'react-pdf';
import { Brain, Loader2, ArrowLeft, ZoomIn, ZoomOut, Maximize, PenTool, X, Trash2, UploadCloud, BookOpen, Moon, Sun } from 'lucide-react';
import useAppStore from '../../store/useAppStore';

// Hooks & Components
import { useSmartTrigger } from '../../hooks/useSmartTrigger';
import CheckpointPrompt from '../overlays/CheckpointPrompt';
import ActivityOverlay from '../overlays/ActivityOverlay';
import LoadingOverlay from '../overlays/LoadingOverlay';
import SettingsOverlay from '../overlays/SettingsOverlay';
import ReaderHeader from './ReaderHeader';
import ReaderFooter from './ReaderFooter';
import DictionaryModal from './DictionaryModal';

// Services
import { saveActivities } from '../../services/saveActivities';
import { parsePdf } from '../../services/bookParser';
import { generateActivities } from '../../services/aiFactory';
import useSettingsStore from '../../store/useSettingsStore';

import { analyzeTextStructure, getPdfOutline } from '../../services/structureService';

// Worker Config
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

// Zen Reader
import ZenControls from './ZenControls';
import PdfPageDeck from './PdfPageDeck';

// --- Gesture Constants ---
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4.0;
const ZOOM_STEP = 0.15;
const DOUBLE_TAP_DELAY = 300;
const DOUBLE_TAP_ZOOM = 2.5;

const BookViewer = () => {
  const activeBook = useAppStore(s => s.activeBook);
  const updateBookProgress = useAppStore(s => s.updateBookProgress);
  const updateBookStructure = useAppStore(s => s.updateBookStructure);
  const setScreen = useAppStore(s => s.setScreen);
  const toggleActivity = useAppStore(s => s.toggleActivity);
  const addHighlight = useAppStore(s => s.addHighlight);
  const deleteHighlight = useAppStore(s => s.deleteHighlight);
  const highlights = useAppStore(s => s.highlights);
  const isActivityOpen = useAppStore(s => s.isActivityOpen);

  const pdfDocument = useRef(null);
  const hasNavigated = useRef(false);
  const [numPages, setNumPages] = useState(null);
  const [activityData, setActivityData] = useState(null);
  const generation = useRef(null);
  const [generationError, setGenerationError] = useState(null);
  const [showAiSettings, setShowAiSettings] = useState(false);
  useEffect(() => () => { generation.current = null; }, [activeBook?.id]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPromptDismissed, setIsPromptDismissed] = useState(false);
  const [pdfUrl, setPdfUrl] = useState(null);
  const [generationMode, setGenerationMode] = useState(null);
  const [showGoToPage, setShowGoToPage] = useState(false);
  const [goToPageInput, setGoToPageInput] = useState('');

  // --- Zoom & Pan State ---
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);

  // Tools State
  const [selection, setSelection] = useState(null);
  const [isDrawMode, setIsDrawMode] = useState(false);
  const canvasRef = useRef(null);
  const pageContainerRef = useRef(null);

  // Gesture Refs
  const gestureContainerRef = useRef(null);
  const panStartRef = useRef({ x: 0, y: 0 });
  const panOffsetStartRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef(0);
  const touchStartRef = useRef(null);
  const ignoreClickUntil = useRef(0);
  const pinchStartDistRef = useRef(null);
  const pinchStartZoomRef = useRef(1.0);

  // Dictionary State
  const [dictionaryData, setDictionaryData] = useState(null);

  const handleDefine = async () => {
    if (!selection?.text) return;
    const word = selection.text.trim();
    try {
      const res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${word}`);
      if (!res.ok) {
        setDictionaryData({ word, meanings: [] });
        setSelection(null);
        window.getSelection()?.removeAllRanges();
        return;
      }
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setDictionaryData(data[0]);
      } else {
        setDictionaryData({ word, meanings: [] });
      }
    } catch (e) {
      console.error("Dictionary API Error:", e);
      setDictionaryData({ word, meanings: [] });
    }
    setSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  // Settings
  const manualChapterMode = useSettingsStore(s => s.manualChapterMode);
  const enablePeriodicCheckpoints = useSettingsStore(s => s.enablePeriodicCheckpoints);
  const toggleReaderDarkMode = useSettingsStore(s => s.toggleReaderDarkMode);

  // Zen Reader Settings
  const zenMode = useSettingsStore(s => s.zenMode);
  const readerTheme = useSettingsStore(s => s.readerTheme);
  const readerDarkMode = ['dark', 'night'].includes(readerTheme);
  const readerFont = useSettingsStore(s => s.readerFont);

  // Zen Controls State
  const [showZenControls, setShowZenControls] = useState(false);
  const closeZenControls = useCallback(() => setShowZenControls(false), []);

  // --- GLOBAL DARK MODE EFFECT ---
  useEffect(() => {
    if (readerDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [readerDarkMode]);

  const bookId = activeBook?.id;
  const bookFile = activeBook?.fileData;
  const bookUrl = activeBook?.url;
  // --- 1. SETUP URL (Cloud vs Local) ---
  useEffect(() => {
    const activeBook = useAppStore.getState().activeBook;
    if (!activeBook) { setScreen('DASHBOARD'); return; }

    let url = null;
    if (activeBook.type === 'CLOUD') {
      setPdfUrl(activeBook.url);
    } else if (activeBook.fileData && activeBook.fileData instanceof Blob) {
      url = URL.createObjectURL(activeBook.fileData);
      setPdfUrl(url);
    }

    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [bookId, bookFile, bookUrl, setScreen]);

  const currentPage = Math.max(1, Math.min(numPages || Infinity, activeBook?.progress || 1));
  const navigateToPage = useCallback((page) => {
    if (!numPages || !Number.isFinite(page)) return;
    hasNavigated.current = true;
    updateBookProgress(Math.max(1, Math.min(numPages, Math.round(page))), numPages);
  }, [numPages, updateBookProgress]);
  const turnPage = useCallback(direction => {
    navigateToPage((useAppStore.getState().activeBook?.progress || 1) + direction);
  }, [navigateToPage]);
  const openPageJump = useCallback(() => {
    setGoToPageInput(String(currentPage));
    setShowGoToPage(true);
  }, [currentPage]);

  const onDocumentLoad = useCallback(doc => {
    pdfDocument.current = doc;
    setNumPages(doc.numPages);
    const book = useAppStore.getState().activeBook;
    if (book) updateBookProgress(Math.max(1, Math.min(doc.numPages, book.progress || 1)), doc.numPages);
  }, [updateBookProgress]);

  // Read the outline from the already opened PDF. Defer optional AI analysis
  // until after the initial page is displayed, and never interrupt navigation.
  useEffect(() => {
    const book = useAppStore.getState().activeBook;
    const doc = pdfDocument.current;
    if (!numPages || !doc || !book || book.structure || (book.progress || 1) > 1) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        let structure = await getPdfOutline(book.fileData, doc);
        const settings = useSettingsStore.getState();
        if (!structure && book.fileData && settings.enableAiFeatures && settings.enableAutoChapterAnalysis) structure = await analyzeTextStructure(book.fileData);
        if (cancelled || useAppStore.getState().activeBook?.id !== book.id || !structure) return;
        const chapters = Array.isArray(structure.chapters) ? structure.chapters.filter(chapter => Number.isInteger(chapter.page) && chapter.page >= 1 && chapter.page <= numPages) : [];
        if (chapters.length) updateBookStructure({ ...structure, chapters });
        if (!hasNavigated.current && useAppStore.getState().activeBook?.progress === 1 && Number.isInteger(structure.startPage) && structure.startPage >= 1 && structure.startPage <= numPages) updateBookProgress(structure.startPage, numPages);
      } catch { /* An optional outline must never interrupt the reader. */ }
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [numPages, updateBookProgress, updateBookStructure]);

  // --- RESET ON PAGE TURN ---
  useEffect(() => {
    setIsPromptDismissed(false);
    setSelection(null);
    window.getSelection()?.removeAllRanges();
    // Reset zoom & pan on page change
    setZoomLevel(1.0);
    setPanOffset({ x: 0, y: 0 });
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext('2d');
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
  }, [currentPage]);

  const triggerState = useSmartTrigger(currentPage, numPages, activeBook?.structure?.chapters);

  // --- HIGHLIGHTER & DRAWING ---
  useEffect(() => {
    const handleSelection = () => {
      if (isDrawMode) return;
      const sel = window.getSelection();
      if (sel?.rangeCount && sel.toString().trim().length > 0 && pageContainerRef.current?.contains(sel.anchorNode)) {
        setSelection({ text: sel.toString(), rawRange: sel.getRangeAt(0) });
      } else setSelection(null);
    };
    document.addEventListener('selectionchange', handleSelection);
    return () => { document.removeEventListener('selectionchange', handleSelection); };
  }, [isDrawMode]);

  const saveHighlight = (color) => {
    if (selection && selection.rawRange && pageContainerRef.current) {
      const pageRect = pageContainerRef.current.getBoundingClientRect();
      const selRect = selection.rawRange.getBoundingClientRect();
      const relativeRect = {
        top: ((selRect.top - pageRect.top) / pageRect.height) * 100,
        left: ((selRect.left - pageRect.left) / pageRect.width) * 100,
        width: (selRect.width / pageRect.width) * 100,
        height: (selRect.height / pageRect.height) * 100,
      };
      addHighlight(selection.text, color, currentPage, activeBook.id, relativeRect);
      setSelection(null);
      window.getSelection().removeAllRanges();
    }
  };

  const startDrawing = (e) => {
    if (!isDrawMode) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    const getPos = (evt) => {
      const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
      const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
      return { x: (clientX - rect.left) * canvas.width / rect.width, y: (clientY - rect.top) * canvas.height / rect.height };
    };
    const start = getPos(e.nativeEvent || e);
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = 'red';
    ctx.beginPath(); ctx.moveTo(start.x, start.y);
    const draw = (moveEvent) => {
      if (moveEvent.cancelable) moveEvent.preventDefault();
      const pos = getPos(moveEvent);
      ctx.lineTo(pos.x, pos.y); ctx.stroke();
    };
    const stop = () => {
      canvas.removeEventListener('mousemove', draw); canvas.removeEventListener('mouseup', stop);
      canvas.removeEventListener('touchmove', draw); canvas.removeEventListener('touchend', stop);
    };
    canvas.addEventListener('mousemove', draw); canvas.addEventListener('mouseup', stop);
    canvas.addEventListener('touchmove', draw, { passive: false }); canvas.addEventListener('touchend', stop);
  };

  // =============================================
  // GESTURE HANDLING — Zoom, Pan, Double-tap, Scrubber
  // =============================================

  const isZoomed = zoomLevel > 1.05;

  const clampZoom = useCallback((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)), []);

  const resetZoom = useCallback(() => {
    setZoomLevel(1.0);
    setPanOffset({ x: 0, y: 0 });
  }, []);

  // --- MOUSE: Ctrl+Wheel zoom, drag-to-pan ---
  const handleWheel = useCallback((e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
      setZoomLevel(prev => {
        const next = clampZoom(prev + delta);
        if (next <= 1.05) setPanOffset({ x: 0, y: 0 });
        return next;
      });
    }
  }, [clampZoom]);

  useEffect(() => {
    const el = gestureContainerRef.current;
    if (!el) return;
    // Must use non-passive to allow preventDefault on wheel with ctrlKey
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  const handleMouseDown = useCallback((e) => {
    if (isDrawMode) return;
    if (!isZoomed) return;
    if (e.button !== 0) return; // Left click only
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY };
    panOffsetStartRef.current = { ...panOffset };
    e.preventDefault();
  }, [isDrawMode, isZoomed, panOffset]);

  const handleMouseMove = useCallback((e) => {
    if (!isPanning) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    setPanOffset({
      x: panOffsetStartRef.current.x + dx / zoomLevel,
      y: panOffsetStartRef.current.y + dy / zoomLevel,
    });
  }, [isPanning, zoomLevel]);

  const handleMouseUp = useCallback(() => {
    setIsPanning(false);
  }, []);

  // --- TOUCH: Pinch-to-zoom, double-tap, single-finger pan ---
  const handleTouchStart = useCallback((e) => {
    if (isDrawMode) return;

    if (e.touches.length === 2) {
      touchStartRef.current = null;
      ignoreClickUntil.current = Date.now() + 400;
      // Pinch start
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoomLevel;
      e.preventDefault();
    } else if (e.touches.length === 1) {
      // Double-tap detection
      const now = Date.now();
      if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
        e.preventDefault();
        ignoreClickUntil.current = now + 400;
        touchStartRef.current = null;
        if (isZoomed) {
          resetZoom();
        } else {
          setZoomLevel(DOUBLE_TAP_ZOOM);
        }
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };

      // Pan start (when zoomed)
      if (isZoomed) {
        setIsPanning(true);
        panStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        panOffsetStartRef.current = { ...panOffset };
      }
    }
  }, [isDrawMode, zoomLevel, isZoomed, resetZoom, panOffset]);

  const handleTouchMove = useCallback((e) => {
    if (isDrawMode) return;

    if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scaleFactor = dist / pinchStartDistRef.current;
      const newZoom = clampZoom(pinchStartZoomRef.current * scaleFactor);
      setZoomLevel(newZoom);
      if (newZoom <= 1.05) setPanOffset({ x: 0, y: 0 });
    } else if (e.touches.length === 1 && isPanning) {
      const dx = e.touches[0].clientX - panStartRef.current.x;
      const dy = e.touches[0].clientY - panStartRef.current.y;
      setPanOffset({
        x: panOffsetStartRef.current.x + dx / zoomLevel,
        y: panOffsetStartRef.current.y + dy / zoomLevel,
      });
    }
  }, [isDrawMode, isPanning, zoomLevel, clampZoom]);

  const handleTouchEnd = useCallback((e) => {
    if (e.touches.length < 2) {
      pinchStartDistRef.current = null;
    }
    if (e.touches.length === 0) {
      setIsPanning(false);
      const start = touchStartRef.current;
      const end = e.changedTouches[0];
      if (start && end && !isDrawMode && !isZoomed && !window.getSelection()?.toString().trim()) {
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          ignoreClickUntil.current = Date.now() + 400;
          lastTapRef.current = 0;
          turnPage(dx < 0 ? 1 : -1);
        }
      }
      touchStartRef.current = null;
    }
  }, [isDrawMode, isZoomed, turnPage]);

  // --- CENTER TAP → toggle scrubber, LEFT/RIGHT → navigate ---
  const handleViewerClick = useCallback((e) => {
    // Skip if user is selecting text, drawing, or interacting with buttons
    if (isDrawMode || Date.now() < ignoreClickUntil.current) return;
    const target = e.target;
    if (target.closest('button') || target.closest('input') || target.closest('a') || target.closest('.interactive')) return;
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 0) return;

    // Ignore if panning happened (mouse moved > 5px)
    if (isPanning || isZoomed) return;

    const width = window.innerWidth;
    const x = e.clientX;

    if (zenMode) {
      // Zen mode zones
      if (x < width * 0.2) {
        turnPage(-1);
      } else if (x > width * 0.8) {
        turnPage(1);
      } else {
        setShowZenControls(visible => !visible);
      }
    } else {
      // Normal mode: footer is always available.
      if (x < width * 0.2) {
        turnPage(-1);
      } else if (x > width * 0.8) {
        turnPage(1);
      }
    }
  }, [isDrawMode, isPanning, isZoomed, zenMode, turnPage]);

  // --- Keyboard navigation ---
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (showGoToPage || isActivityOpen || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); turnPage(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); turnPage(-1); }
      if (e.key === '0' || e.key === 'Escape') resetZoom();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showGoToPage, isActivityOpen, turnPage, resetZoom]);

  // --- SMART AI HANDLER (VISION + TEXT) --- (Preserved from original)
  const handleStartActivity = async (triggerType = 'MICRO', background = false) => {
    if (generation.current) return;
    const request = { triggerType, background };
    generation.current = request;
    setGenerationError(null);
    setActivityData(null);
    setGenerationMode(background ? 'BACKGROUND' : 'FOREGROUND');
    if (background) {
      toggleActivity(false);
    } else {
      toggleActivity(true);
    }
    setIsGenerating(true);

    try {
      let fileToRead = activeBook.fileData;
      if (!fileToRead && activeBook.url) {
        try {
          const resp = await fetch(activeBook.url);
          fileToRead = await resp.blob();
        } catch (e) {
          console.error("Failed to fetch cloud PDF for analysis", e);
          throw new Error("Could not access cloud file.");
        }
      }
      if (!fileToRead) throw new Error("No file content found.");

      const settings = useSettingsStore.getState();
      let limit = 5;
      if (triggerType === 'CHAPTER_END') {
        limit = settings.chapterContextLimit || 15;
      } else {
        const isScanned = activeBook.isScanned === true;
        limit = isScanned ? (settings.scannedContextLimit || 3) : (settings.textContextLimit || 5);
      }
      if (!limit || typeof limit !== 'number' || limit < 1) {
        console.warn('Invalid context limit detected:', limit, 'Resetting to 5.');
        limit = 5;
      }

      const startPage = Math.max(1, currentPage - limit + 1);
      const parsedInput = await parsePdf(fileToRead, startPage, currentPage);

      if (!parsedInput || parsedInput.mode === 'ERROR' || !parsedInput.data) {
        console.error('PDF parsing failed or returned no data');
        throw new Error("Could not extract content from this page. The PDF may be corrupted or the page may be unreadable.");
      }

      const aiData = await generateActivities(parsedInput, triggerType || 'MICRO');

      if (generation.current !== request) return;
      saveActivities(aiData, activeBook.id);
      setActivityData(aiData);
    } catch (error) {
      if (generation.current === request) {
        toggleActivity(false);
        setGenerationError({ ...request, message: error.message || 'Activity generation failed.' });
      }
    } finally {
      if (generation.current === request) {
        generation.current = null;
        setIsGenerating(false);
      }
    }
  };

  const bookmarks = useAppStore(s => s.bookmarks);
  const pageHighlights = highlights.filter(h => String(h.bookId) === String(activeBook?.id) && h.page === currentPage);

  // --- RESPONSIVE PDF WIDTH ---
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight - 100 }));
  const [drawingSize, setDrawingSize] = useState({ width: 1, height: 1 });
  useEffect(() => {
    const container = gestureContainerRef.current;
    const page = pageContainerRef.current;
    if (!container || !page) return;
    const observer = new ResizeObserver(entries => entries.forEach(({ target, contentRect }) => {
      const size = { width: Math.floor(contentRect.width), height: Math.floor(contentRect.height) };
      if (target === container) setViewport(prev => prev.width === size.width && prev.height === size.height ? prev : size);
      else setDrawingSize(prev => prev.width === size.width && prev.height === size.height ? prev : size);
    }));
    observer.observe(container);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  if (!activeBook) return <div>Loading...</div>;

  // Theme helpers
  const getFontClass = () => {
    switch (readerFont) {
      case 'Georgia': return 'font-georgia';
      case 'OpenDyslexic': return 'font-dyslexic';
      case 'System': return 'font-system';
      default: return 'font-literata';
    }
  };

  return (
    <div
      className={`zen-reader h-dvh w-screen flex flex-col overflow-hidden theme-${readerTheme} ${getFontClass()}`}
    >
      {/* HEADER */}
      <ReaderHeader
        zenMode={zenMode}
        activeBook={activeBook}
        readerDarkMode={readerDarkMode}
        toggleReaderDarkMode={toggleReaderDarkMode}
        isDrawMode={isDrawMode}
        setIsDrawMode={setIsDrawMode}
        setScreen={setScreen}
      />

      {/* ========= MAIN VIEWER AREA ========= */}
      <div
        ref={gestureContainerRef}
        className={`min-h-0 flex-1 flex items-center justify-center overflow-hidden relative ${isZoomed && !isDrawMode ? 'cursor-grab active:cursor-grabbing' : ''}`}
        style={{ touchAction: isDrawMode ? 'auto' : 'none' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onClick={handleViewerClick}
      >
        <div
          className="relative transition-transform origin-center"
          style={{
            transform: `scale(${zoomLevel}) translate(${panOffset.x}px, ${panOffset.y}px)`,
            transition: isPanning ? 'none' : 'transform 0.2s ease-out',
            willChange: 'transform',
          }}
        >
          <div
            ref={pageContainerRef}
            className={`relative zen-page ${(readerTheme === 'dark' || readerTheme === 'night') ? 'pdf-dark-mode' : ''}`}
          >
            {pdfUrl ? (
              <Document
                file={pdfUrl}
                onLoadSuccess={onDocumentLoad}
                loading={<div className="h-96 flex flex-col items-center justify-center text-gray-500"><Loader2 className="animate-spin mb-2" size={40} /><p className="font-bold text-sm">Loading Book...</p></div>}
                error={<div className="h-96 flex items-center justify-center text-red-500 p-8 text-center font-bold">Failed to load PDF.</div>}
              >
                <PdfPageDeck currentPage={currentPage} numPages={numPages} viewport={viewport} isDrawMode={isDrawMode} />
              </Document>
            ) : (
              <div className="h-96 flex flex-col items-center justify-center text-gray-500"><Loader2 className="animate-spin mb-2" size={40} /><p className="font-bold text-sm">Preparing...</p></div>
            )}

            {/* BOOKMARK RIBBON */}
            {bookmarks.some(b => b.bookId === activeBook.id && b.page === currentPage) && (
              <div className="bookmark-indicator visible" />
            )}

            {/* HIGHLIGHTS */}
            {pageHighlights.map((h) => (
              h.rect ? (
                <div
                  key={h.id}
                  className="absolute cursor-pointer group"
                  style={{
                    top: `${h.rect.top}%`,
                    left: `${h.rect.left}%`,
                    width: `${h.rect.width}%`,
                    height: `${h.rect.height}%`,
                    backgroundColor: h.color,
                    opacity: 0.4,
                    mixBlendMode: 'multiply'
                  }}
                  onClick={(e) => { e.stopPropagation(); deleteHighlight(h.id); }}
                >
                  <button className="hidden md:block group-hover:flex absolute -top-4 -right-4 bg-red-500 text-white p-1 rounded-full shadow-sm z-10 scale-[0.6]"><Trash2 size={16} /></button>
                </div>
              ) : null
            ))}

            {isDrawMode && <canvas ref={canvasRef} className="absolute inset-0 w-full h-full z-50 cursor-crosshair touch-none" width={drawingSize.width} height={drawingSize.height} onMouseDown={startDrawing} onTouchStart={startDrawing} />}
          </div>
        </div>
      </div>

      {/* ========= FLOATING ZOOM CONTROLS ========= */}
      <div className={`fixed ${zenMode ? 'bottom-24' : manualChapterMode ? 'bottom-40' : 'bottom-28'} left-3 z-40 flex flex-col gap-1.5`}>
        <button
          onClick={(e) => { e.stopPropagation(); setZoomLevel(prev => clampZoom(prev + ZOOM_STEP * 2)); }}
          className="w-10 h-10 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg flex items-center justify-center text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors active:scale-95"
          title="Zoom In"
        >
          <ZoomIn size={18} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); const next = clampZoom(zoomLevel - ZOOM_STEP * 2); setZoomLevel(next); if (next <= 1.05) setPanOffset({ x: 0, y: 0 }); }}
          className="w-10 h-10 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-lg flex items-center justify-center text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors active:scale-95"
          title="Zoom Out"
        >
          <ZoomOut size={18} />
        </button>
        {isZoomed && (
          <button
            onClick={(e) => { e.stopPropagation(); resetZoom(); }}
            className="w-10 h-10 bg-indigo-600 text-white rounded-xl shadow-lg flex items-center justify-center hover:bg-indigo-700 transition-colors active:scale-95"
            title="Reset Zoom"
          >
            <Maximize size={16} />
          </button>
        )}
        <button onClick={() => handleStartActivity()} disabled={isGenerating || !pdfUrl}
          title="Generate AI Activities" aria-label="Generate AI Activities"
          className="w-11 h-11 rounded-xl bg-indigo-600 text-white grid place-items-center shadow disabled:opacity-50">
          <Brain size={20} />
        </button>
        {/* Zoom level indicator */}
        <div className="text-[10px] font-mono text-center text-gray-400 dark:text-gray-500 mt-0.5">
          {Math.round(zoomLevel * 100)}%
        </div>
      </div>

      {/* ========= PAGE SCRUBBER (Auto-hidden) ========= */}
      {zenMode && !showZenControls && !!numPages && <button type="button" aria-label="Show reader controls" onClick={() => setShowZenControls(true)} className="fixed bottom-3 right-3 z-40 px-3 py-2 rounded-full bg-black/65 text-white text-xs font-medium tabular-nums">{currentPage} / {numPages}</button>}
      <ReaderFooter
        zenMode={zenMode}
        numPages={numPages}
        currentPage={currentPage}
        showGoToPage={showGoToPage}
        setShowGoToPage={setShowGoToPage}
        goToPageInput={goToPageInput}
        setGoToPageInput={setGoToPageInput}
        onNavigate={navigateToPage}
        manualChapterMode={manualChapterMode}
        handleStartActivity={handleStartActivity}
      />

      {generationError && !showAiSettings && <div role="alert" className="fixed bottom-4 inset-x-3 mx-auto max-w-lg z-[120] rounded-xl bg-white text-gray-900 shadow-lg border p-4 max-h-[60dvh] overflow-y-auto">
        <p className="break-words">{generationError.message}</p>
        <button className="p-3 font-bold" onClick={() => handleStartActivity(generationError.triggerType, generationError.background)}>Retry generation</button>
        <button className="p-3 font-bold text-indigo-600" onClick={() => setShowAiSettings(true)}>AI settings</button>
        <button className="p-3" onClick={() => setGenerationError(null)}>Dismiss</button>
      </div>}
      {showAiSettings && <SettingsOverlay onClose={() => setShowAiSettings(false)} />}
      {isGenerating && generationMode === 'FOREGROUND' && <LoadingOverlay />}

      {/* CheckpointPrompt during background generation */}
      {
        (!isPromptDismissed && (
          (triggerState.show && (!isGenerating || generationMode === 'BACKGROUND') && !isActivityOpen) ||
          (isGenerating && generationMode === 'BACKGROUND') ||
          (activityData && !isActivityOpen && generationMode === 'BACKGROUND')
        ) && (
            (triggerState.type === 'CHAPTER_END' && !manualChapterMode) ||
            (triggerState.type !== 'CHAPTER_END' && enablePeriodicCheckpoints)
          )) && (
          <CheckpointPrompt
            show={true}
            page={currentPage}
            isGenerating={isGenerating && generationMode === 'BACKGROUND'}
            hasReadyActivities={!!activityData && !isActivityOpen && generationMode === 'BACKGROUND'}
            onStartActivity={() => handleStartActivity(triggerState.type, true)}
            onOpenActivity={() => { toggleActivity(true); setGenerationMode(null); }}
            onSkip={() => setIsPromptDismissed(true)}
          />
        )
      }

      {/* Text Selection Bar */}
      {
        selection && !isDrawMode && (
          <div className="fixed bottom-0 left-0 w-full bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 p-4 shadow-xl z-[60] animate-in slide-in-from-bottom flex flex-col gap-3">
            <div className="flex justify-between items-center">
              <div className="flex gap-2">
                <button onClick={handleDefine} className="px-4 py-1.5 bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 rounded-lg text-xs font-bold flex items-center gap-1 hover:bg-gray-700 dark:hover:bg-gray-300 transition">
                  <BookOpen size={14} /> Define
                </button>
                <span className="text-xs font-bold text-gray-500 uppercase self-center ml-2 border-l pl-2 border-gray-300 dark:border-gray-600">Highlight</span>
              </div>
              <button onClick={() => { setSelection(null); window.getSelection().removeAllRanges(); }} className="p-1 bg-gray-100 dark:bg-gray-700 rounded-full"><X size={16} /></button>
            </div>
            <div className="flex justify-between gap-3">{['#fff59d', '#a5d6a7', '#90caf9', '#ef9a9a'].map(color => (<button key={color} onClick={() => saveHighlight(color)} className="flex-1 h-12 rounded-xl border-2 border-transparent transition shadow-sm" style={{ backgroundColor: color }} />))}</div>
          </div>
        )
      }

      {/* FILE RECOVERY UI */}
      {
        activeBook.isMissingFile && (
          <div className="fixed inset-0 z-[100] bg-gray-100 dark:bg-gray-900 flex flex-col items-center justify-center p-6 text-center">
            <div className="bg-white dark:bg-gray-800 p-8 rounded-3xl shadow-xl max-w-md w-full animate-in zoom-in">
              <div className="bg-red-100 dark:bg-red-900/30 text-red-600 p-4 rounded-full inline-block mb-4">
                <Trash2 size={32} />
              </div>
              <h2 className="text-xl font-bold text-gray-800 dark:text-white mb-2">Local File Not Found</h2>
              <p className="text-gray-500 dark:text-gray-400 mb-6 text-sm">
                The PDF file for <span className="font-bold">"{activeBook.title}"</span> is missing from this device.
                This happens if you cleared browser data or synced from another device.
              </p>
              <label className="block w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl cursor-pointer transition shadow-lg">
                <span className="flex items-center justify-center gap-2">
                  <UploadCloud size={20} /> Re-upload PDF
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => { if (e.target.files[0]) useAppStore.getState().recoverLocalBook(e.target.files[0]); }}
                />
              </label>
              <button onClick={() => setScreen('DASHBOARD')} className="mt-4 text-gray-400 font-bold hover:text-gray-600 dark:hover:text-gray-200 text-sm">
                Go Back
              </button>
            </div>
          </div>
        )
      }

      {/* ACTIVITY OVERLAY */}
      {
        isActivityOpen && activityData && generationMode !== 'BACKGROUND' && (
          <ActivityOverlay
            data={activityData}
            bookId={activeBook.id}
            onClose={() => { setActivityData(null); toggleActivity(false); }}
          />
        )
      }

      {/* DICTIONARY MODAL */}
      <DictionaryModal
        dictionaryData={dictionaryData}
        onClose={() => setDictionaryData(null)}
      />

      {/* ZEN CONTROLS OVERLAY */}
      {
        zenMode && (
          <ZenControls
            visible={showZenControls}
            onClose={closeZenControls}
            currentPage={currentPage}
            numPages={numPages}
            onBack={() => setScreen('DASHBOARD')}
            onNavigateToPage={navigateToPage}
            onOpenPageJump={openPageJump}
            onStartActivity={handleStartActivity}
            manualChapterMode={manualChapterMode}
            scale={zoomLevel}
            setScale={setZoomLevel}
          />
        )
      }
    </div>
  );
};

export default BookViewer;
