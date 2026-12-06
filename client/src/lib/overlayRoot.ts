/** Use the host page for dialogs opened from an embedded side-drawer page. */
export function getOverlayRoot(): HTMLElement {
  try {
    if (document.documentElement.classList.contains('embed') && window.parent !== window) return window.parent.document.body;
  } catch { /* cross-origin parent: keep the dialog inside this document */ }
  return document.body;
}
