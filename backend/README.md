# OnixPlayPlus - Anime Scraper Backend

This folder contains the automated Node.js backend scraper to fetch Anime from `animesalt.ac`, retrieve the Mega link, and unrestrict it via Real-Debrid API for zero-buffering MKV playback inside the OnixPlayPlus player.

## How to Setup

1. Open `backend/server.js`
2. Replace `'YOUR_REAL_DEBRID_API_TOKEN_HERE'` with your actual Real-Debrid API Token. You can also pass it as an environment variable `RD_TOKEN`.
   - You can get your token from: https://real-debrid.com/apitoken

## How to Run

1. Open a terminal in this `backend` folder.
2. Run the following command to start the server:
   ```bash
   node server.js
   ```
3. The server will start on `http://localhost:3000`. Keep this running in the background while using OnixPlayPlus.

## How it works
1. When you click **Play** or click an episode inside the OnixPlayPlus application, it will slugify the anime title.
2. The frontend sends a request to `http://localhost:3000/api/anime/stream` with the target URL (e.g., `https://animesalt.ac/episode/solo-leveling-2x10/`).
3. The backend scrapes the HTML from Animesalt, finds the exact Mega link for the resolution.
4. The backend connects to Real-Debrid using your API key and retrieves the unrestricted `.mkv` stream.
5. The frontend loads the direct stream into a sleek custom HTML5 video player overlay.
