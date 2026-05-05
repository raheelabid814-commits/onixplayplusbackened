const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const { createClient } = require('@supabase/supabase-js');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 3000;
const REAL_DEBRID_TOKEN = process.env.RD_TOKEN || 'UYPLEPN5KJPMLI6RRRJ4HOE3H75J34SCQYYPAGHO7AFHMVOD2EEQ';

// Supabase Configuration
const SUPABASE_URL = 'https://qbbbeoyjtertliwmnidv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_C7CI4Bp1hK2dxRv2R97sLg_iTVoeg-l';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Simple In-Memory Cache (Short-term)
const streamCache = new Map();

// Scrape animesalt and unrestrict mega link using real-debrid
app.post('/api/anime/stream', async (req, res) => {
    try {
        const { url, quality = '720p' } = req.body;
        
        if (!url) {
            return res.status(400).json({ error: 'URL is required' });
        }

        // Check Cache First
        const cacheKey = `${url}_${quality}`;
        if (streamCache.has(cacheKey)) {
            const cachedData = streamCache.get(cacheKey);
            console.log(`[Cache Hit] Serving cached stream for: ${url}`);
            return res.json({
                ...cachedData,
                cached: true
            });
        }

        // 2. Check Supabase Permanent Cache
        try {
            const { data: dbData, error } = await supabase
                .from('stream_cache')
                .select('*')
                .eq('episode_url', url)
                .eq('quality', quality)
                .single();
            
            if (dbData && !error) {
                console.log(`[Supabase Hit] Serving permanent cached stream for: ${url}`);
                const responseData = {
                    success: true,
                    streamUrl: dbData.stream_url,
                    quality: dbData.quality,
                    animeUrl: url,
                    cached: true,
                    fromSupabase: true
                };
                streamCache.set(cacheKey, responseData);
                return res.json(responseData);
            }
        } catch (dbError) {
            console.warn('[Supabase Warning] Cache lookup failed or table missing:', dbError.message);
        }

        console.log(`[Scraper] Fetching Animesalt page: ${url}`);
        
        // 1. Fetch AnimeSalt Page
        const saltRes = await fetch(url);
        const saltHtml = await saltRes.text();
        
        // 2. Extract Download Modal Links
        const modalStartIndex = saltHtml.indexOf('id="mdl-download"');
        if (modalStartIndex === -1) {
            return res.status(404).json({ error: 'Download modal not found on this page' });
        }
        
        const modalHtml = saltHtml.substring(modalStartIndex, modalStartIndex + 8000);
        
        const trRegex = /<tr>([\s\S]*?)<\/tr>/g;
        let match;
        const links = [];
        
        while ((match = trRegex.exec(modalHtml)) !== null) {
            const rowHtml = match[1];
            if (rowHtml.toLowerCase().includes('mega')) {
                const qualityMatch = rowHtml.match(/<span>(.*?)<\/span>/);
                const q = qualityMatch ? qualityMatch[1] : 'Unknown';
                
                const hrefMatch = rowHtml.match(/href=["']?([^"'\s>]+)/);
                if (hrefMatch) {
                    const link = hrefMatch[1].replace(/&#038;/g, '&');
                    links.push({ quality: q, link });
                }
            }
        }
        
        if (links.length === 0) {
            return res.status(404).json({ error: 'No Mega links found for this episode' });
        }
        
        // 3. Find the requested quality, or default to highest/first
        let selectedLinkObj = links.find(l => l.quality.includes(quality));
        if (!selectedLinkObj) {
            // Fallback
            selectedLinkObj = links[0];
        }
        
        console.log(`[Scraper] Selected Animesalt link: ${selectedLinkObj.link} (${selectedLinkObj.quality})`);
        
        // 4. Resolve actual Mega link (follow 302 redirect)
        const redirectRes = await fetch(selectedLinkObj.link, { redirect: 'manual' });
        const megaLink = redirectRes.headers.get('location');
        
        if (!megaLink || !megaLink.includes('mega.nz')) {
            return res.status(500).json({ error: 'Failed to resolve Mega link', details: megaLink });
        }
        
        console.log(`[Scraper] Resolved Mega link: ${megaLink}`);
        
        // 5. Check Real-Debrid History First (to avoid redundant unrestricts)
        console.log(`[Real-Debrid] Checking history for: ${megaLink}`);
        const historyRes = await fetch('https://api.real-debrid.com/rest/1.0/downloads?limit=50', {
            headers: { 'Authorization': `Bearer ${REAL_DEBRID_TOKEN}` }
        });
        const historyData = await historyRes.json();
        
        if (Array.isArray(historyData)) {
            const existing = historyData.find(item => item.link === megaLink || item.original_link === megaLink);
            if (existing && existing.download) {
                console.log(`[History Hit] Found existing stream in RD history!`);
                const responseData = {
                    success: true,
                    streamUrl: existing.download,
                    quality: selectedLinkObj.quality,
                    animeUrl: url,
                    fromHistory: true
                };
                streamCache.set(cacheKey, responseData);

                // Save to Supabase for future use
                await supabase.from('stream_cache').upsert({
                    episode_url: url,
                    quality: quality,
                    mega_link: megaLink,
                    stream_url: existing.download
                }).catch(e => console.warn('[Supabase] Failed to save history hit:', e.message));

                return res.json(responseData);
            }
        }

        // 6. Send to Real-Debrid if not in history
        if (REAL_DEBRID_TOKEN === 'YOUR_REAL_DEBRID_API_TOKEN_HERE') {
            return res.status(500).json({ 
                error: 'Real-Debrid API Token not configured. Please add it to backend/server.js',
                megaLink // return mega link anyway so they can see it works
            });
        }
        
        console.log(`[Real-Debrid] Unrestricting link...`);
        const rdForm = new URLSearchParams();
        rdForm.append('link', megaLink);
        
        const rdRes = await fetch('https://api.real-debrid.com/rest/1.0/unrestrict/link', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${REAL_DEBRID_TOKEN}`
            },
            body: rdForm
        });
        
        const rdData = await rdRes.json();
        
        if (!rdRes.ok || rdData.error) {
            console.error('[Real-Debrid Error]', rdData);
            return res.status(500).json({ error: 'Real-Debrid Unrestrict failed', details: rdData });
        }
        
        console.log(`[Success] Unrestricted stream URL: ${rdData.download}`);
        
        const responseData = {
            success: true,
            streamUrl: rdData.download,
            quality: selectedLinkObj.quality,
            animeUrl: url
        };

        // Save to Cache
        streamCache.set(cacheKey, responseData);

        // Save to Supabase (Permanent Cache)
        await supabase.from('stream_cache').upsert({
            episode_url: url,
            quality: quality,
            mega_link: megaLink,
            stream_url: rdData.download
        }).catch(e => console.warn('[Supabase] Failed to save new unrestrict:', e.message));
        
        return res.json(responseData);

    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Internal Server Error', details: e.message });
    }
});

app.listen(PORT, () => {
    console.log(`Anime Scraper Backend running on http://localhost:${PORT}`);
    console.log(`Please make sure REAL_DEBRID_TOKEN is set inside server.js`);
});
