// Turns on the web fonts. scripts/build.mjs writes their links as "preload", so the page
// shows at once in the system's font even when a font service is slow or down.
for (const link of document.querySelectorAll("link[data-font]")) link.rel = "stylesheet";
