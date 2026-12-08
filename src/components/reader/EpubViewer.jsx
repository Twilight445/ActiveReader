import React, { useState, useEffect, useRef } from 'react';
import ePub from 'epubjs';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, X, List, Bookmark, Settings, Sun, Moon, Brain, Sparkles } from 'lucide-react';
import useAppStore from '../../store/useAppStore';
import useSettingsStore from '../../store/useSettingsStore';
import ReaderSlider from './ReaderSlider';
import { localDb } from '../../services/db';
import EpubPageManager from '../../services/EpubPageManager';

// Checkpoint Components
import CheckpointPrompt from '../overlays/CheckpointPrompt';
import ActivityOverlay from '../overlays/ActivityOverlay';
import LoadingOverlay from '../overlays/LoadingOverlay';
import SettingsOverlay from '../overlays/SettingsOverlay';

// AI Services
import { saveActivities } from '../../services/saveActivities';
import { generateActivities } from '../../services/aiFactory';

// Theme configurations
const themes = {
    paper: { bg: '#FAFAF8', text: '#1A1A1A', accent: '#4F46E5' },
    sepia: { bg: '#F4ECD8', text: '#3D3222', accent: '#92400E' },
    dark: { bg: '#1C1C1E', text: '#E5E5E5', accent: '#818CF8' },
    night: { bg: '#1A1612', text: '#D4C4A8', accent: '#F59E0B' }
};
const applyTheme = (rendition, themeName, fontSize) => {
    const theme = themes[themeName] || themes.paper;
    rendition.themes.register('custom', {
        body: {
            background: theme.bg,
            color: theme.text,
            'font-size': `${fontSize}px !important`,
            'line-height': '1.8 !important',
            'padding': '20px !important'
        }
    });
    rendition.themes.select('custom');
};

const EpubViewer = () => {
    const activeBook = useAppStore(s => s.activeBook);
    const setScreen = useAppStore(s => s.setScreen);
    const toggleBookmark = useAppStore(s => s.toggleBookmark);
    const bookmarks = useAppStore(s => s.bookmarks);
    const updateBookProgress = useAppStore(s => s.updateBookProgress);
    const toggleActivity = useAppStore(s => s.toggleActivity);
    const isActivityOpen = useAppStore(s => s.isActivityOpen);
    const readerTheme = useSettingsStore(s => s.readerTheme);
    const setReaderTheme = useSettingsStore(s => s.setReaderTheme);
    const fontSize = useSettingsStore(s => s.fontSize);
    const setFontSize = useSettingsStore(s => s.setFontSize);
    const enablePeriodicCheckpoints = useSettingsStore(s => s.enablePeriodicCheckpoints);

    const containerRef = useRef(null);
    const bookRef = useRef(null);
    const renditionRef = useRef(null);
    const isInitializedRef = useRef(false);
    const lastCheckpointRef = useRef(0);

    // Core State
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(null);
    const [toc, setToc] = useState([]);
    const [progress, setProgress] = useState(0);
    const [currentCfi, setCurrentCfi] = useState(null);
    const [totalPages, setTotalPages] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [locationsReady, setLocationsReady] = useState(false);
    const [locationError, setLocationError] = useState('');
    const [navigationError, setNavigationError] = useState('');

    // UI State
    const [showControls, setShowControls] = useState(true);
    const [showToc, setShowToc] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [showGoToPage, setShowGoToPage] = useState(false);
    const [goToPageInput, setGoToPageInput] = useState('');


    // Checkpoint State
    const [showCheckpoint, setShowCheckpoint] = useState(false);
    const generation = useRef(null);
    const [generationError, setGenerationError] = useState(null);
    const [showAiSettings, setShowAiSettings] = useState(false);
    useEffect(() => () => { generation.current = null; }, [activeBook?.id]);
    const [isGenerating, setIsGenerating] = useState(false);
    const [generationMode, setGenerationMode] = useState(null);
    const [activityData, setActivityData] = useState(null);
    const [isPromptDismissed, setIsPromptDismissed] = useState(false);

    const currentTheme = themes[readerTheme] || themes.paper;

    const bookId = activeBook?.id;
    const bookFile = activeBook?.fileData;
    const navigating = useRef(false);
    const pendingNavigation = useRef(null);
    const navigate = React.useCallback(async (action, target = undefined) => {
        const rendition = renditionRef.current;
        if (!rendition) return;
        if (navigating.current) {
            // Keep at most the last requested action while a page is turning.
            pendingNavigation.current = { action, target };
            return;
        }
        navigating.current = true;
        setNavigationError('');
        try {
            let next = { action, target };
            while (next && renditionRef.current === rendition) {
                pendingNavigation.current = null;
                if (next.action === 'display') await rendition.display(next.target);
                else if (next.action === 'next') await rendition.next();
                else await rendition.prev();
                next = pendingNavigation.current;
            }
        } catch { if (renditionRef.current === rendition) setNavigationError('Could not turn to that page. Please try again.'); }
        finally { navigating.current = false; pendingNavigation.current = null; }
    }, []);
    const goNext = React.useCallback(() => navigate('next'), [navigate]);
    const goPrev = React.useCallback(() => navigate('prev'), [navigate]);

    // Initialize EPUB
    useEffect(() => {
        const activeBook = useAppStore.getState().activeBook;
        const container = containerRef.current;
        if (!activeBook) {
            setScreen('DASHBOARD');
            return;
        }

        if (!activeBook.fileData) {
            return;
        }

        if (!container) {
            return;
        }

        if (isInitializedRef.current) {
            return;
        }

        isInitializedRef.current = true;

        let cancelled = false;
        const initBook = async () => {
            try {
                const viewerDiv = document.createElement('div');
                viewerDiv.id = 'epub-viewer';
                viewerDiv.style.cssText = 'width: 100%; height: 100%;';
                container.appendChild(viewerDiv);

                const book = ePub();
                bookRef.current = book;

                const arrayBuffer = await activeBook.fileData.arrayBuffer();
                if (cancelled) return;
                await book.open(arrayBuffer);
                if (cancelled) return;

                const navigation = await book.loaded.navigation;
                setToc(navigation.toc || []);

                const rendition = book.renderTo(viewerDiv, {
                    width: '100%',
                    height: '100%',
                    spread: 'none',
                    flow: 'paginated',
                    manager: EpubPageManager
                });
                renditionRef.current = rendition;

                const settings = useSettingsStore.getState();
                applyTheme(rendition, settings.readerTheme, settings.fontSize);

                let firstLocation = true;
                let indexed = false;
                let latestCfi = null;
                const updateLocation = cfi => {
                    if (cancelled || !cfi) return;
                    if (indexed) {
                        const pct = book.locations.percentageFromCfi(cfi);
                        const newProgress = Math.round(pct * 100);
                        const location = Math.max(1, Number(book.locations.locationFromCfi(cfi)) + 1);
                        setProgress(newProgress);
                        setCurrentPage(location);

                        // Check for checkpoint trigger
                        if (firstLocation) lastCheckpointRef.current = newProgress;
                        else checkForCheckpoint(newProgress);
                        firstLocation = false;
                        updateBookProgress(location, book.locations.length(), cfi);
                    } else {
                        updateBookProgress(null, null, cfi);
                    }
                };
                rendition.on('relocated', ({ start }) => {
                    if (cancelled || !start?.cfi) return;
                    latestCfi = start.cfi;
                    setCurrentCfi(latestCfi);
                    updateLocation(latestCfi);
                });

                if (activeBook.epubLocation) {
                    await rendition.display(activeBook.epubLocation);
                } else {
                    await rendition.display();
                }
                if (cancelled) return;

                // Tap zones
                rendition.on('click', (e) => {
                    if (e.target?.closest?.('a, button, input') || e.target?.ownerDocument?.getSelection()?.toString().trim()) return;
                    const width = e.target?.ownerDocument?.defaultView?.innerWidth || window.innerWidth;
                    const x = e.clientX ?? e.touches?.[0]?.clientX;

                    if (x < width * 0.25) {
                        goPrev();
                    } else if (x > width * 0.75) {
                        goNext();
                    } else {
                        setShowControls(prev => !prev);
                    }
                });

                setIsLoading(false);

                // Display first, then prepare scrubbing. Persist the index so
                // subsequent opens don't scan every chapter again.
                try {
                    const cached = await localDb.getEpubLocations(activeBook.id, activeBook.fileData).catch(() => null);
                    if (cancelled) return;
                    if (cached) book.locations.load(cached);
                    else {
                        await book.locations.generate(1600);
                        if (cancelled) return;
                        void localDb.saveEpubLocations(activeBook.id, activeBook.fileData, book.locations.save()).catch(() => {});
                    }
                    if (cancelled) return;
                    indexed = book.locations.length() > 0;
                    setLocationsReady(indexed);
                    setTotalPages(book.locations.length());
                    updateLocation(latestCfi);
                    if (!indexed) setLocationError('This EPUB has no indexed text locations. Use previous/next or its chapters.');
                } catch {
                    if (!cancelled) setLocationError('Could not prepare the page slider. Previous/next and chapters still work.');
                }

            } catch (err) {
                if (cancelled) return;
                console.error('Failed to initialize book:', err);
                setError('Failed to load EPUB: ' + err.message);
                setIsLoading(false);
            }
        };

        initBook();

        return () => {
            cancelled = true;
            renditionRef.current = null;
            if (bookRef.current) {
                try { bookRef.current.destroy(); } catch { /* Already detached. */ }
                bookRef.current = null;
            }
            if (container) {
                const viewerDiv = container.querySelector('#epub-viewer');
                if (viewerDiv) {
                    try { container.removeChild(viewerDiv); } catch { /* Already detached. */ }
                }
            }
            isInitializedRef.current = false;
        };
    }, [bookId, bookFile, setScreen, updateBookProgress, goNext, goPrev]);

    // Extract visible text from current view
    const extractVisibleText = async (rendition) => {
        if (!rendition || !rendition.manager) return '';

        const contents = rendition.getContents();
        let text = '';

        contents.forEach(content => {
            const doc = content.document;
            if (doc && doc.body) {
                text += doc.body.textContent || '';
            }
        });

        return text.slice(0, 8000); // Limit context size
    };

    // Checkpoint trigger logic
    const checkForCheckpoint = (newProgress) => {
        const { enablePeriodicCheckpoints, checkpointIntervalPercent } = useSettingsStore.getState();
        if (!enablePeriodicCheckpoints) return;

        const interval = checkpointIntervalPercent || 10;
        const checkpointNumber = Math.floor(newProgress / interval);
        const lastCheckpoint = Math.floor(lastCheckpointRef.current / interval);

        if (checkpointNumber > lastCheckpoint && newProgress > 5) {
            setShowCheckpoint(true);
            setIsPromptDismissed(false);
        }

        lastCheckpointRef.current = newProgress;
    };

    // AI Activity Generation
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
        setShowCheckpoint(background);

        try {
            // Extract only when needed; never force layout on every page turn.
            const currentChapterText = await extractVisibleText(renditionRef.current);
            if (!currentChapterText || !currentChapterText.trim()) {
                throw new Error("Not enough text content on this page for AI analysis.");
            }

            console.log(`Generating EPUB Activity with ${currentChapterText.length} chars of context`);

            // Create parsed input in the format the AI expects
            const parsedInput = {
                mode: 'TEXT',
                data: currentChapterText
            };

            // Generate activities
            const aiData = await generateActivities(parsedInput, triggerType);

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

    useEffect(() => {
        if (renditionRef.current) {
            applyTheme(renditionRef.current, readerTheme, fontSize);
            renditionRef.current.themes.fontSize(`${fontSize}px`);
        }
    }, [readerTheme, fontSize]);

    // Navigation
    const goToChapter = (href) => {
        if (renditionRef.current) {
            void navigate('display', href);
            setShowToc(false);
        }
    };

    const goToPercentage = async (pct) => {
        if (!locationsReady || !bookRef.current || !Number.isFinite(pct)) return;
        try {
            const cfi = bookRef.current.locations.cfiFromPercentage(Math.max(0, Math.min(100, pct)) / 100);
            if (typeof cfi === 'string') await navigate('display', cfi);
            else setNavigationError('Could not find that position. Try another percentage.');
        } catch { setNavigationError('Could not find that position. Try another percentage.'); }
    };

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (showGoToPage || isActivityOpen || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
            if (e.key === 'Escape') setShowControls(prev => !prev);
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showGoToPage, isActivityOpen, goNext, goPrev]);

    const isBookmarked = bookmarks.some(b => b.bookId === activeBook?.id && b.epubLocation === currentCfi);

    if (activeBook?.isMissingFile) {
        return <main className="p-6 max-w-md mx-auto space-y-4">
            <h1 className="text-xl font-bold">Reconnect your EPUB</h1>
            <p>Select the original copy of {activeBook.title} to resume at your saved position.</p>
            <label className="block">EPUB file <input type="file" accept=".epub" onChange={event => {
                const file = event.target.files?.[0];
                if (file) useAppStore.getState().recoverLocalBook(file);
            }} /></label>
            <button onClick={() => setScreen('DASHBOARD')}>Back to library</button>
        </main>;
    }

    // Error state
    if (error) {
        return (
            <div className="h-screen w-screen flex flex-col items-center justify-center" style={{ background: currentTheme.bg }}>
                <X className="text-red-500 mb-4" size={48} />
                <p className="text-lg font-bold mb-2" style={{ color: currentTheme.text }}>Error Loading EPUB</p>
                <p className="text-gray-500 mb-6">{error}</p>
                <button
                    onClick={() => setScreen('DASHBOARD')}
                    className="px-6 py-2 bg-indigo-600 text-white rounded-lg font-bold hover:bg-indigo-700"
                >
                    Back to Library
                </button>
            </div>
        );
    }

    return (
        <div className="h-dvh w-screen flex flex-col relative overflow-hidden" style={{ background: currentTheme.bg }}>

            {/* Header */}
            <div
                className={`absolute top-0 left-0 right-0 z-50 transition-all duration-200 ${showControls ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'
                    }`}
                style={{ background: `linear-gradient(to bottom, ${currentTheme.bg}, transparent)` }}
            >
                <div className="flex items-center justify-between px-4 py-4">
                    <button
                        onClick={() => setScreen('DASHBOARD')}
                        className="p-2.5 rounded-full backdrop-blur-sm"
                        style={{ background: `${currentTheme.text}20`, color: currentTheme.text }}
                    >
                        <ArrowLeft size={20} />
                    </button>

                    <div className="flex-1 mx-4 truncate text-center font-semibold" style={{ color: currentTheme.text }}>
                        {activeBook?.title || 'EPUB Reader'}
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Quick AI Button */}
                        <button
                            onClick={() => handleStartActivity('MICRO', false)}
                            disabled={isGenerating || isLoading}
                            className="p-2.5 rounded-full backdrop-blur-sm"
                            style={{ background: `${currentTheme.accent}30`, color: currentTheme.accent }}
                            title="Generate AI Activities"
                        >
                            {isGenerating ? <Loader2 className="animate-spin" size={18} /> : <Brain size={18} />}
                        </button>
                        <button
                            onClick={() => toggleBookmark(activeBook?.id, null, currentCfi)}
                            className="p-2.5 rounded-full backdrop-blur-sm"
                            style={{
                                background: isBookmarked ? currentTheme.accent : `${currentTheme.text}20`,
                                color: isBookmarked ? '#fff' : currentTheme.text
                            }}
                        >
                            <Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'none'} />
                        </button>
                        <button
                            onClick={() => setShowToc(!showToc)}
                            className="p-2.5 rounded-full backdrop-blur-sm"
                            style={{
                                background: showToc ? currentTheme.accent : `${currentTheme.text}20`,
                                color: showToc ? '#fff' : currentTheme.text
                            }}
                        >
                            <List size={18} />
                        </button>
                        <button
                            onClick={() => setShowSettings(!showSettings)}
                            className="p-2.5 rounded-full backdrop-blur-sm"
                            style={{
                                background: showSettings ? currentTheme.accent : `${currentTheme.text}20`,
                                color: showSettings ? '#fff' : currentTheme.text
                            }}
                        >
                            <Settings size={18} />
                        </button>
                    </div>
                </div>
            </div>

            {/* TOC Panel */}
            {showToc && showControls && (
                <div
                    className="absolute top-20 right-4 w-80 max-h-[60vh] rounded-xl shadow-2xl z-50 overflow-hidden"
                    style={{ background: currentTheme.bg, border: `1px solid ${currentTheme.text}20` }}
                >
                    <div className="p-4 font-bold border-b" style={{ color: currentTheme.text, borderColor: `${currentTheme.text}20` }}>
                        Table of Contents
                    </div>
                    <div className="overflow-y-auto max-h-[50vh]">
                        {toc.map((item, i) => (
                            <button
                                key={i}
                                onClick={() => goToChapter(item.href)}
                                className="w-full text-left px-4 py-3 border-b text-sm hover:opacity-70 transition"
                                style={{ color: currentTheme.text, borderColor: `${currentTheme.text}10` }}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Settings Panel */}
            {showSettings && showControls && (
                <div
                    className="absolute top-20 right-4 w-72 rounded-xl shadow-2xl z-50 p-4"
                    style={{ background: currentTheme.bg, border: `1px solid ${currentTheme.text}20` }}
                >
                    <h3 className="font-bold mb-4" style={{ color: currentTheme.text }}>Settings</h3>

                    <div className="mb-4">
                        <label className="text-sm opacity-70 mb-2 block" style={{ color: currentTheme.text }}>Font Size</label>
                        <div className="flex items-center gap-3">
                            <button onClick={() => setFontSize(Math.max(12, fontSize - 2))} className="px-3 py-1 rounded-lg" style={{ background: `${currentTheme.text}20`, color: currentTheme.text }}>A-</button>
                            <span className="flex-1 text-center font-bold" style={{ color: currentTheme.text }}>{fontSize}px</span>
                            <button onClick={() => setFontSize(Math.min(32, fontSize + 2))} className="px-3 py-1 rounded-lg" style={{ background: `${currentTheme.text}20`, color: currentTheme.text }}>A+</button>
                        </div>
                    </div>

                    <div>
                        <label className="text-sm opacity-70 mb-2 block" style={{ color: currentTheme.text }}>Theme</label>
                        <div className="grid grid-cols-4 gap-2">
                            {Object.entries(themes).map(([name, t]) => (
                                <button
                                    key={name}
                                    onClick={() => setReaderTheme(name)}
                                    className={`p-3 rounded-lg border-2 transition ${readerTheme === name ? 'ring-2 ring-offset-2' : ''}`}
                                    style={{
                                        background: t.bg,
                                        borderColor: readerTheme === name ? t.accent : 'transparent',
                                        outlineColor: t.accent
                                    }}
                                >
                                    {name === 'dark' || name === 'night' ? <Moon size={16} style={{ color: t.text }} /> : <Sun size={16} style={{ color: t.text }} />}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* EPUB Container */}
            <div
                ref={containerRef}
                className="min-h-0 flex-1 overflow-hidden relative mx-auto"
                style={{
                    maxWidth: '800px',
                    width: '100%',
                    margin: '68px auto 110px',
                    boxShadow: readerTheme === 'paper' ? '0 4px 20px rgba(0,0,0,0.1)' : '0 4px 20px rgba(0,0,0,0.3)',
                    borderRadius: '4px',
                    background: currentTheme.bg
                }}
            />

            {/* Loading Overlay */}
            {isLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center z-20" style={{ background: currentTheme.bg }}>
                    <Loader2 className="animate-spin mb-4" size={48} style={{ color: currentTheme.accent }} />
                    <p className="text-lg font-bold" style={{ color: currentTheme.text }}>Loading EPUB...</p>
                </div>
            )}

            {/* Footer */}
            <div
                className={`absolute bottom-0 left-0 right-0 z-50 transition-all duration-200 ${showControls ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
                    }`}
                style={{ background: `linear-gradient(to top, ${currentTheme.bg}, transparent)` }}
            >
                <div className="px-6 py-4 space-y-3">
                    {/* Progress Slider */}
                    <div style={{ color: currentTheme.text }}>
                        <ReaderSlider min={0} max={100} value={progress} onCommit={goToPercentage} label="Reading progress slider" suffix="%" disabled={!locationsReady || isLoading}/>
                        {!locationsReady && <p className="text-[11px]" role="status">{locationError || 'Preparing page index…'}</p>}
                    </div>

                    {/* Navigation */}
                    <div className="flex justify-between items-center">
                        <button
                            onClick={goPrev}
                            aria-label="Previous page"
                            disabled={isLoading}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg transition"
                            style={{ background: `${currentTheme.text}10`, color: currentTheme.text }}
                        >
                            <ChevronLeft size={20} />
                            <span className="hidden sm:inline font-medium">Prev</span>
                        </button>

                        <button
                            onClick={() => {
                                setGoToPageInput(String(progress));
                                setShowGoToPage(true);
                            }}
                            disabled={!locationsReady}
                            aria-label="Jump to percentage"
                            className="font-mono text-sm font-bold px-4 py-1.5 rounded-full transition hover:scale-105"
                            style={{ background: `${currentTheme.text}15`, color: currentTheme.text }}
                        >
                            {progress}% · {locationsReady ? `Location ${currentPage}/${totalPages}` : 'Indexing…'}
                        </button>

                        <button
                            onClick={goNext}
                            aria-label="Next page"
                            disabled={isLoading}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg transition"
                            style={{ background: `${currentTheme.text}10`, color: currentTheme.text }}
                        >
                            <span className="hidden sm:inline font-medium">Next</span>
                            <ChevronRight size={20} />
                        </button>
                    </div>
                </div>
            </div>

            {navigationError && <div className="absolute bottom-32 inset-x-4 z-[60] rounded-lg bg-amber-50 p-3 text-sm text-amber-900 shadow" role="status">{navigationError}<button className="ml-2 underline" onClick={() => setNavigationError('')}>Dismiss</button></div>}

            {/* Go to Page Modal */}
            {showGoToPage && (
                <div
                    className="fixed inset-0 flex items-center justify-center z-[100]"
                    style={{ background: 'rgba(0,0,0,0.5)' }}
                    onClick={() => setShowGoToPage(false)}
                >
                    <div
                        className="rounded-2xl p-6 w-80 shadow-2xl"
                        style={{ background: currentTheme.bg }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h3 className="text-lg font-bold mb-4" style={{ color: currentTheme.text }}>Jump to Percentage</h3>
                        <div className="flex gap-2">
                            <input
                                type="number"
                                min="0"
                                max="100"
                                value={goToPageInput}
                                onChange={(e) => setGoToPageInput(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        const pct = parseInt(goToPageInput);
                                        if (pct >= 0 && pct <= 100) {
                                            goToPercentage(pct);
                                            setShowGoToPage(false);
                                        }
                                    }
                                }}
                                className="flex-1 px-4 py-2 border rounded-lg text-center text-lg font-bold focus:ring-2 focus:outline-none"
                                style={{
                                    background: `${currentTheme.text}10`,
                                    borderColor: `${currentTheme.text}20`,
                                    color: currentTheme.text
                                }}
                                autoFocus
                            />
                            <button
                                onClick={() => {
                                    const pct = parseInt(goToPageInput);
                                    if (pct >= 0 && pct <= 100) {
                                        goToPercentage(pct);
                                        setShowGoToPage(false);
                                    }
                                }}
                                className="px-4 py-2 text-white font-bold rounded-lg transition hover:opacity-90"
                                style={{ background: currentTheme.accent }}
                            >
                                Go
                            </button>
                        </div>
                        <p className="text-xs mt-2 text-center" style={{ color: `${currentTheme.text}80` }}>
                            Enter percentage (0-100%)
                        </p>
                    </div>
                </div>
            )}

            {/* Checkpoint Prompt */}
            {showCheckpoint && !isPromptDismissed && !isActivityOpen && enablePeriodicCheckpoints && (
                <CheckpointPrompt
                    show={true}
                    page={currentPage}
                    isGenerating={isGenerating && generationMode === 'BACKGROUND'}
                    hasReadyActivities={!!activityData && !isActivityOpen && generationMode === 'BACKGROUND'}
                    onStartActivity={() => handleStartActivity('MICRO', true)}
                    onOpenActivity={() => { toggleActivity(true); setGenerationMode(null); }}
                    onSkip={() => {
                        setIsPromptDismissed(true);
                        setShowCheckpoint(false);
                    }}
                />
            )}

            {/* Activity Overlay - Added safety check to prevent showing during background generation */}
            {isActivityOpen && activityData && generationMode !== 'BACKGROUND' && (
                <ActivityOverlay
                    data={activityData}
                    bookId={activeBook?.id}
                    onClose={() => { setActivityData(null); toggleActivity(false); }}
                />
            )}

            {/* Loading Overlay for foreground generation */}
            {generationError && !showAiSettings && <div role="alert" className="fixed bottom-4 inset-x-3 mx-auto max-w-lg z-[120] rounded-xl bg-white text-gray-900 shadow-lg border p-4 max-h-[60dvh] overflow-y-auto">
        <p className="break-words">{generationError.message}</p>
        <button className="p-3 font-bold" onClick={() => handleStartActivity(generationError.triggerType, generationError.background)}>Retry generation</button>
        <button className="p-3 font-bold text-indigo-600" onClick={() => setShowAiSettings(true)}>AI settings</button>
        <button className="p-3" onClick={() => setGenerationError(null)}>Dismiss</button>
      </div>}
      {showAiSettings && <SettingsOverlay onClose={() => setShowAiSettings(false)} />}
      {isGenerating && generationMode === 'FOREGROUND' && <LoadingOverlay />}
        </div>
    );
};

export default EpubViewer;
