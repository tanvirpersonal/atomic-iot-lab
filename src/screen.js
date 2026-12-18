/** Full screen, landscape, and the in-app pages (diagram, builder). */
export async function enterFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch { /* not supported or refused: the rotate message still guides the user */ }
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else enterFullscreen();
}

/** Inside the app's overlay, "back" closes it, so full screen is not lost. */
export function bindBack(link) {
  link.addEventListener('click', (e) => {
    if (window.parent === window) return;
    e.preventDefault();
    window.parent.postMessage('atomic:close', location.origin);
  });
}
