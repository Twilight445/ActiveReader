import React, { useState } from 'react';
import { X, Save, Key, Image as ImageIcon, Settings as SettingsIcon, ShieldCheck, Cloud, Zap } from 'lucide-react';
import useSettingsStore from '../../store/useSettingsStore';
import useCloudSyncStore from '../../store/useCloudSyncStore';
import { GEMINI_MODELS, listGeminiModels, normalizeGeminiModel, testGeminiConnection } from '../../services/geminiService';
import { configuredKey } from '../../services/providerPlan';

const SettingsOverlay = ({ onClose }) => {
    const settings = useSettingsStore();
    const { user, authReady, authPending, status, error, signIn, signOut, retry } = useCloudSyncStore();

    const [form, setForm] = useState({
        geminiApiKey: settings.geminiApiKey,
        geminiModel: normalizeGeminiModel(settings.geminiModel),
        pawanApiKey: settings.pawanApiKey,
        ocrSpaceApiKey: settings.ocrSpaceApiKey,
        freepikApiKey: settings.freepikApiKey,
        imageGenProvider: settings.imageGenProvider,
        // AI Provider
        preferredAiProvider: settings.preferredAiProvider,
        visionProvider: settings.visionProvider,
        // Context
        scannedContextLimit: settings.scannedContextLimit,
        textContextLimit: settings.textContextLimit,
        chapterContextLimit: settings.chapterContextLimit,
        manualChapterMode: settings.manualChapterMode,
        enablePeriodicCheckpoints: settings.enablePeriodicCheckpoints
    });
    const [geminiBusy, setGeminiBusy] = useState('');
    const [geminiStatus, setGeminiStatus] = useState(null);
    const [discoveredModels, setDiscoveredModels] = useState([]);
    const geminiKey = configuredKey(form.geminiApiKey, import.meta.env.VITE_GEMINI_API_KEY);
    const modelOptions = [...new Set([...GEMINI_MODELS, ...discoveredModels, ...(form.geminiModel !== 'auto' ? [form.geminiModel] : [])])];

    const checkGemini = async (action) => {
        if (geminiBusy) return;
        if (!geminiKey) { setGeminiStatus({ success: false, message: 'Enter a Gemini API key first.' }); return; }
        setGeminiBusy(action);
        setGeminiStatus(null);
        try {
            if (action === 'models') {
                const models = await listGeminiModels(geminiKey);
                setDiscoveredModels(models);
                setGeminiStatus({ success: models.length > 0, message: models.length ? `${models.length} text/vision models listed. Test connection to verify actual generation access.` : 'No compatible Flash models were listed for this key.' });
            } else {
                const model = await testGeminiConnection(geminiKey, form.geminiModel);
                setGeminiStatus({ success: true, message: `Connection verified. Gemini generated valid JSON using ${model}.` });
            }
        } catch (error) { setGeminiStatus({ success: false, message: error.message }); }
        finally { setGeminiBusy(''); }
    };

    const handleSave = () => {
        settings.setGeminiApiKey(form.geminiApiKey.trim());
        settings.setGeminiModel(form.geminiModel);
        settings.setPawanApiKey(form.pawanApiKey.trim());
        settings.setOcrSpaceApiKey(form.ocrSpaceApiKey.trim());
        settings.setFreepikApiKey(form.freepikApiKey.trim());
        settings.setImageGenProvider(form.imageGenProvider);

        settings.setPreferredAiProvider(form.preferredAiProvider);
        settings.setVisionProvider(form.visionProvider);

        settings.setScannedContextLimit(form.scannedContextLimit);
        settings.setTextContextLimit(form.textContextLimit);
        settings.setChapterContextLimit(form.chapterContextLimit);
        if (settings.manualChapterMode !== form.manualChapterMode) settings.toggleManualChapterMode();
        if (settings.enablePeriodicCheckpoints !== form.enablePeriodicCheckpoints) settings.togglePeriodicCheckpoints();

        onClose();
    };

    return (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in">
            <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">

                {/* Header */}
                <div className="bg-indigo-600 px-6 py-4 flex justify-between items-center text-white shrink-0">
                    <div className="flex items-center gap-2">
                        <SettingsIcon size={24} />
                        <h2 className="text-xl font-bold">App Settings</h2>
                    </div>
                    <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-full transition"><X size={20} /></button>
                </div>

                {/* Scrollable Content */}
                <div className="p-6 overflow-y-auto space-y-6">

                    {/* Authenticated cloud sync; the library remains on the device. */}
                    <div className="bg-gradient-to-br from-indigo-50 to-blue-50 p-4 rounded-xl space-y-3 border border-indigo-100 shadow-sm">
                        <div className="flex items-center gap-2 text-indigo-700 font-bold uppercase tracking-wide text-xs">
                            <span className="bg-indigo-600 text-white p-1 rounded-md shadow-sm"><Cloud size={14} /></span> Private Cloud Sync
                        </div>
                        <p className="text-xs text-indigo-700/80 leading-relaxed">
                            Sign in with the same Google account on your devices to sync reading progress, book metadata, highlights and activities. PDF and EPUB files remain local. Use the sync button on the library screen to upload your existing local library.
                        </p>
                        <p role="status" className="text-sm font-semibold text-indigo-900 break-words">
                            {!authReady ? 'Checking sign-in…' : status === 'ready' ? 'Connected · ' + (user?.email || 'Google account') : status === 'connecting' ? 'Checking database access…' : user ? 'Cloud sync paused' : 'Local reading · Not signed in'}
                        </p>
                        {error && <p role="alert" className="text-xs text-red-700 bg-red-50 p-2 rounded-lg">{error}</p>}
                        {settings.syncId && <p className="text-xs text-indigo-700/80">Your old sync key is no longer used for automatic access. Books already on this device are preserved; ask the database administrator to migrate any cloud-only data.</p>}
                        <div className="flex flex-wrap gap-2">
                            {!user ? <button type="button" disabled={!authReady || authPending} onClick={signIn} className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold text-sm disabled:opacity-50">{authPending ? 'Signing in…' : 'Sign in with Google'}</button> : <>
                                {status === 'error' && <button type="button" onClick={retry} className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold text-sm">Retry connection</button>}
                                <button type="button" disabled={authPending} onClick={signOut} className="px-4 py-2 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-semibold text-sm disabled:opacity-50">Sign out</button>
                            </>}
                        </div>
                    </div>

                    {/* Toggles */}
                    <div className="bg-gray-50 p-4 rounded-xl space-y-3">
                        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide">Feature Toggles</h3>
                        <div className="flex items-center justify-between">
                            <span className="font-semibold text-gray-700">Enable AI Features</span>
                            <button onClick={settings.toggleAiFeatures} className={`w-12 h-6 rounded-full transition-colors relative ${settings.enableAiFeatures ? 'bg-green-500' : 'bg-gray-300'}`}>
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.enableAiFeatures ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="font-semibold text-gray-700">Enable Smart PDF Scanning (OCR)</span>
                            <button onClick={settings.togglePdfScanning} className={`w-12 h-6 rounded-full transition-colors relative ${settings.enablePdfScanning ? 'bg-green-500' : 'bg-gray-300'}`}>
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.enablePdfScanning ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                            <div><span className="font-semibold text-gray-700">Automatic AI chapter detection</span><p className="text-xs text-gray-500">Optional extra AI request on opening a PDF. Built-in outlines work without it.</p></div>
                            <button aria-label="Automatic AI chapter detection" aria-pressed={settings.enableAutoChapterAnalysis} onClick={settings.toggleAutoChapterAnalysis} className={`w-12 h-6 shrink-0 rounded-full transition-colors relative ${settings.enableAutoChapterAnalysis ? 'bg-green-500' : 'bg-gray-300'}`}>
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.enableAutoChapterAnalysis ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="font-semibold text-gray-700">Enable Timeline Activity</span>
                            <button onClick={settings.toggleTimeline} className={`w-12 h-6 rounded-full transition-colors relative ${settings.enableTimeline ? 'bg-green-500' : 'bg-gray-300'}`}>
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.enableTimeline ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="font-semibold text-gray-700">Enable Image Generation (Freepik)</span>
                            <button
                                onClick={() => setForm(f => ({ ...f, imageGenProvider: f.imageGenProvider === 'FREEPIK' ? 'NONE' : 'FREEPIK' }))}
                                className={`w-12 h-6 rounded-full transition-colors relative ${form.imageGenProvider === 'FREEPIK' ? 'bg-green-500' : 'bg-gray-300'}`}
                            >
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${form.imageGenProvider === 'FREEPIK' ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                    </div>

                    {/* Zen Reader Settings */}
                    <div className="bg-gradient-to-br from-emerald-50 to-teal-50 p-4 rounded-xl space-y-4 border border-emerald-100 shadow-sm">
                        <div className="flex items-center gap-2 text-emerald-700 font-bold uppercase tracking-wide text-xs">
                            <span className="bg-emerald-600 text-white p-1 rounded-md shadow-sm">📖</span> Zen Reader Settings
                        </div>

                        {/* Zen Mode Toggle */}
                        <div className="flex items-center justify-between">
                            <div>
                                <span className="font-semibold text-gray-700 text-sm">Zen Mode (Kindle-style)</span>
                                <p className="text-xs text-gray-500 mt-0.5">Hide controls, tap to navigate</p>
                            </div>
                            <button
                                onClick={settings.toggleZenMode}
                                className={`w-12 h-6 rounded-full transition-colors relative ${settings.zenMode ? 'bg-emerald-500' : 'bg-gray-300'}`}
                            >
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.zenMode ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>

                        {/* Theme Selection */}
                        <div className="space-y-2">
                            <label className="text-xs font-semibold text-gray-600">Reader Theme</label>
                            <div className="grid grid-cols-4 gap-2">
                                {[
                                    { id: 'paper', label: 'Paper', bg: '#FAFAF8', text: '#1A1A1A' },
                                    { id: 'sepia', label: 'Sepia', bg: '#F4ECD8', text: '#3D3222' },
                                    { id: 'dark', label: 'Dark', bg: '#1C1C1E', text: '#E5E5E5' },
                                    { id: 'night', label: 'Night', bg: '#1A1612', text: '#D4C4A8' },
                                ].map(t => (
                                    <button
                                        key={t.id}
                                        onClick={() => settings.setReaderTheme(t.id)}
                                        className={`flex flex-col items-center gap-1 p-2 rounded-lg transition-all ${settings.readerTheme === t.id
                                                ? 'ring-2 ring-emerald-500 ring-offset-1'
                                                : 'hover:scale-105'
                                            }`}
                                        style={{ backgroundColor: t.bg }}
                                    >
                                        <span className="text-xs font-medium" style={{ color: t.text }}>{t.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Font Selection */}
                        <div className="space-y-2">
                            <label className="text-xs font-semibold text-gray-600">Reading Font</label>
                            <div className="grid grid-cols-4 gap-2">
                                {[
                                    { id: 'Literata', label: 'Literata' },
                                    { id: 'Georgia', label: 'Georgia' },
                                    { id: 'OpenDyslexic', label: 'Dyslexic' },
                                    { id: 'System', label: 'System' },
                                ].map(f => (
                                    <button
                                        key={f.id}
                                        onClick={() => settings.setReaderFont(f.id)}
                                        className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-all ${settings.readerFont === f.id
                                                ? 'bg-emerald-500 text-white shadow'
                                                : 'bg-white text-gray-700 border border-gray-200 hover:border-emerald-300'
                                            }`}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Font Size Slider */}
                        <div className="space-y-2">
                            <div className="flex justify-between text-xs font-semibold text-gray-600">
                                <span>Font Size: {settings.fontSize}px</span>
                            </div>
                            <input
                                type="range" min="14" max="28" step="2"
                                value={settings.fontSize}
                                onChange={(e) => settings.setFontSize(parseInt(e.target.value))}
                                className="w-full h-2 bg-emerald-200 rounded-lg appearance-none cursor-pointer accent-emerald-600"
                            />
                        </div>
                    </div>

                    {/* AI Provider Configuration */}
                    <div className="bg-gradient-to-br from-purple-50 to-indigo-50 p-4 rounded-xl space-y-4 border border-purple-100 shadow-sm">
                        <div className="flex items-center gap-2 text-purple-700 font-bold uppercase tracking-wide text-xs">
                            <span className="bg-purple-600 text-white p-1 rounded-md shadow-sm"><Zap size={14} /></span> AI Provider Configuration
                        </div>

                        {/* Preferred AI Provider */}
                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600">Preferred AI Provider</label>
                            <select
                                value={form.preferredAiProvider}
                                onChange={(e) => setForm({ ...form, preferredAiProvider: e.target.value })}
                                className="w-full border border-purple-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-purple-500 outline-none bg-white"
                            >
                                <option value="GEMINI">Gemini (Google)</option>
                                <option value="COSMOSRP_2_5">CosmosRP-2.5 (Pawan - Vision)</option>
                                <option value="COSMOSRP_2_1">CosmosRP-2.1 (Pawan - Vision)</option>
                                <option value="GPT_OSS">GPT-OSS 20B (Pawan)</option>
                            </select>
                            <p className="text-xs text-purple-600 mt-1">Primary AI model for generating activities</p>
                        </div>

                        {/* Vision Provider for Scanned PDFs */}
                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600">Vision Model (Scanned PDFs)</label>
                            <select
                                value={form.visionProvider}
                                onChange={(e) => setForm({ ...form, visionProvider: e.target.value })}
                                className="w-full border border-purple-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-purple-500 outline-none bg-white"
                            >
                                <option value="AUTO">Auto (Try Gemini first)</option>
                                <option value="GEMINI">Gemini Only</option>
                                <option value="COSMOSRP">CosmosRP Only</option>
                            </select>
                            <p className="text-xs text-purple-600 mt-1">Analyzes scanned PDF pages as images</p>
                        </div>

                        {/* Auto-Fallback Toggle */}
                        <div className="flex items-center justify-between pt-2">
                            <div>
                                <span className="font-semibold text-gray-700 text-sm">Auto-Fallback</span>
                                <p className="text-xs text-gray-500 mt-0.5">Switch to another configured AI provider if needed. Gemini Auto switches models with the same key.</p>
                            </div>
                            <button
                                onClick={settings.toggleAutoFallback}
                                className={`w-12 h-6 rounded-full transition-colors relative ${settings.enableAutoFallback ? 'bg-purple-500' : 'bg-gray-300'}`}
                            >
                                <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings.enableAutoFallback ? 'left-7' : 'left-1'}`} />
                            </button>
                        </div>
                    </div>

                    {/* Context & Network Strategy */}
                    <div className="bg-orange-50 p-4 rounded-xl space-y-4 border border-orange-100">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-orange-600 uppercase tracking-wide flex items-center gap-2">
                                <ShieldCheck size={16} /> Context Strategy
                            </h3>
                            <div className="flex flex-col items-end gap-3 md:gap-2">
                                {/* Toggle: Manual Chapter Mode */}
                                <div className="flex items-center gap-3">
                                    <span className="text-xs font-semibold text-gray-600">Manual Chapter Mode</span>
                                    <button
                                        onClick={() => setForm(f => ({ ...f, manualChapterMode: !f.manualChapterMode }))}
                                        className={`w-11 h-6 rounded-full transition-colors relative ${form.manualChapterMode ? 'bg-orange-500' : 'bg-gray-300'}`}
                                    >
                                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${form.manualChapterMode ? 'left-6' : 'left-1'}`} />
                                    </button>
                                </div>
                                {/* Toggle: Periodic Checkpoints */}
                                <div className="flex items-center gap-3">
                                    <span className="text-xs font-semibold text-gray-600">Auto-Checkpoints (5pg)</span>
                                    <button
                                        onClick={() => setForm(f => ({ ...f, enablePeriodicCheckpoints: !f.enablePeriodicCheckpoints }))}
                                        className={`w-11 h-6 rounded-full transition-colors relative ${form.enablePeriodicCheckpoints ? 'bg-orange-500' : 'bg-gray-300'}`}
                                    >
                                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${form.enablePeriodicCheckpoints ? 'left-6' : 'left-1'}`} />
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Sliders */}
                        <div className="space-y-4 md:space-y-3">
                            <div className="py-1">
                                <div className="flex justify-between text-xs font-semibold text-gray-600 mb-2">
                                    <span>Scanned PDF Checkpoint (Pages: {form.scannedContextLimit})</span>
                                </div>
                                <input
                                    type="range" min="1" max="10" step="1"
                                    value={form.scannedContextLimit}
                                    onChange={(e) => setForm({ ...form, scannedContextLimit: parseInt(e.target.value) })}
                                    className="w-full h-2 bg-orange-200 rounded-lg appearance-none cursor-pointer accent-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                                />
                            </div>

                            <div className="py-1">
                                <div className="flex justify-between text-xs font-semibold text-gray-600 mb-2">
                                    <span>Text PDF Checkpoint (Pages: {form.textContextLimit})</span>
                                </div>
                                <input
                                    type="range" min="1" max="15" step="1"
                                    value={form.textContextLimit}
                                    onChange={(e) => setForm({ ...form, textContextLimit: parseInt(e.target.value) })}
                                    className="w-full h-2 bg-orange-200 rounded-lg appearance-none cursor-pointer accent-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                                />
                            </div>

                            <div className="py-1">
                                <div className="flex justify-between text-xs font-semibold text-gray-600 mb-2">
                                    <span>Chapter End Analysis (Pages: {form.chapterContextLimit})</span>
                                </div>
                                <input
                                    type="range" min="5" max="30" step="1"
                                    value={form.chapterContextLimit}
                                    onChange={(e) => setForm({ ...form, chapterContextLimit: parseInt(e.target.value) })}
                                    className="w-full h-2 bg-orange-200 rounded-lg appearance-none cursor-pointer accent-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                                />
                            </div>
                        </div>
                    </div>

                    {/* API Keys */}
                    <div className="space-y-4">
                        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wide flex items-center gap-2">
                            <Key size={16} /> API Keys
                        </h3>
                        <div className="space-y-1">
                            <label htmlFor="gemini-api-key" className="text-xs font-semibold text-gray-600">Gemini API Key</label>
                            <input
                                id="gemini-api-key"
                                type="password"
                                value={form.geminiApiKey}
                                disabled={!!geminiBusy}
                                onChange={(e) => { setForm({ ...form, geminiApiKey: e.target.value }); setGeminiStatus(null); setDiscoveredModels([]); }}
                                placeholder="Enter Gemini API Key..."
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                            <label htmlFor="gemini-model" className="text-xs font-semibold text-gray-600 block mt-3">Gemini model</label>
                            <select id="gemini-model" value={form.geminiModel} disabled={!!geminiBusy} onChange={e => { setForm({ ...form, geminiModel: e.target.value }); setGeminiStatus(null); }} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
                                <option value="auto">Auto (recommended — Flash/Flash-Lite)</option>
                                {modelOptions.map(model => <option key={model} value={model}>{model}</option>)}
                            </select>
                            <p className="text-xs text-gray-500">Auto starts with Gemini 3.5 Flash-Lite and switches models on overload. A specific model stays pinned.</p>
                            <div className="flex flex-wrap gap-2 pt-2">
                                <button type="button" onClick={() => checkGemini('test')} disabled={!!geminiBusy || !geminiKey} className="rounded-lg bg-indigo-600 text-white px-3 py-2 text-xs font-semibold disabled:opacity-50">{geminiBusy === 'test' ? 'Testing Gemini…' : 'Test Gemini connection'}</button>
                                <button type="button" onClick={() => checkGemini('models')} disabled={!!geminiBusy || !geminiKey} className="rounded-lg border border-indigo-200 bg-white text-indigo-700 px-3 py-2 text-xs font-semibold disabled:opacity-50">{geminiBusy === 'models' ? 'Loading models…' : 'Load available models'}</button>
                            </div>
                            {geminiStatus && <p role="status" className={`rounded-lg p-2 text-xs break-words ${geminiStatus.success ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{geminiStatus.message}</p>}
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600">Pawan API Key <span className="text-purple-500">(Optional)</span></label>
                            <input
                                type="password"
                                value={form.pawanApiKey}
                                onChange={(e) => setForm({ ...form, pawanApiKey: e.target.value })}
                                placeholder="Enter Pawan API Key..."
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600">OCR.space API Key</label>
                            <input
                                type="password"
                                value={form.ocrSpaceApiKey}
                                onChange={(e) => setForm({ ...form, ocrSpaceApiKey: e.target.value })}
                                placeholder="Enter OCR.space Key..."
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-gray-600">Freepik API Key</label>
                            <input
                                type="password"
                                value={form.freepikApiKey}
                                onChange={(e) => setForm({ ...form, freepikApiKey: e.target.value })}
                                placeholder="Enter Freepik API Key..."
                                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                        </div>
                    </div>

                </div>

                {/* Footer */}
                <div className="border-t border-gray-100 p-4 shrink-0 flex justify-end gap-2 bg-gray-50">
                    <button onClick={onClose} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-lg text-sm font-semibold">Cancel</button>
                    <button onClick={handleSave} className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold shadow-sm flex items-center gap-2">
                        <Save size={16} /> Save Changes
                    </button>
                </div>

            </div>
        </div>
    );
};

export default SettingsOverlay;
