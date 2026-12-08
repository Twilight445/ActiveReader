import { extractTextFromRange, getOrLoadPdf } from './pdfHelper';
import { generateStudyResponse } from './aiFactory';

/**
 * Checks for Built-in PDF Outline (Bookmarks).
 * If found, returns { startPage, chapters: [{ title, page }] }
 */
export const getPdfOutline = async (fileBlob, openedPdf = null) => {
    try {
        const pdf = openedPdf || await getOrLoadPdf(fileBlob);
        const outline = await pdf.getOutline();

        if (!outline || outline.length === 0) return null;

        // Map outline to a flat chapter list
        // Note: Outline items usually have `dest`. parsing dest to page number is complex in pdf.js
        // We need to resolve `dest`. 

        const chapters = [];
        for (const item of outline) {
            try {
                // Determine Page Number from Dest
                let dest = item.dest;
                if (typeof dest === 'string') {
                    dest = await pdf.getDestination(dest);
                }

                if (dest && Array.isArray(dest)) {
                    const ref = dest[0]; // Object Ref
                    const pageIndex = await pdf.getPageIndex(ref);
                    chapters.push({ title: item.title, page: pageIndex + 1 });
                }
            } catch (e) {
                console.warn("Skipping outline item:", item.title, e);
            }
        }

        if (chapters.length > 0) {
            // Assume 1st Chapter is the Content Start
            return {
                startPage: chapters[0].page,
                chapters: chapters
            };
        }
        return null;

    } catch (error) {
        console.error('PDF Outline Check Failed:', error);
        return null;
    }
};

/**
 * Analyzes Index/TOC using AI (Fallback) with multi-provider support.
 * Extracts first 10 pages text -> AI -> JSON Structure.
 */
export const analyzeTextStructure = async (fileBlob) => {
    // 2. Extract first 10 pages
    const text = await extractTextFromRange(fileBlob, 1, 10);
    if (!text || text.length < 100) return null; // Scanned or empty

    // 3. AI Analysis with fallback
    const prompt = `
    Analyze this book text (first 10 pages).
    Find the "Table of Contents" or identify where the actual chapters begin.
    Ignore Preface, Acknowledgements, Introduction, etc.
    Return JSON:
    {
        "startPage": number (The page number where Chapter 1 starts in the PDF, accounting for offset if possible),
        "chapters": [ {"title": "Chapter 1...", "page": number} ]
    }
    If unknown, return null.
    `;

    try {
        return await generateStudyResponse('TEXT', text, prompt + '\nReturn only valid JSON.', raw => JSON.parse(raw.replace(/```json|```/g, '').trim()));
    } catch { return null; } // Optional structure analysis never interrupts reading.
};
