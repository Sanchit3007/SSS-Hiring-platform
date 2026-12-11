const minimumScreenCoverage = 0.85;

export function hasExtendedDisplay() {
  return window.screen.isExtended === true;
}

export function isExamFullscreen() {
  if (document.fullscreenElement !== document.documentElement) return false;

  const { screen, outerWidth, outerHeight, innerWidth, innerHeight } = window;
  if (!screen.width || !screen.height) return true;
  if ((outerWidth && outerWidth < screen.width * minimumScreenCoverage) ||
      (outerHeight && outerHeight < screen.height * minimumScreenCoverage)) return false;
  if (!innerWidth || !innerHeight) return true;

  // Aspect ratio catches asymmetric splits even if the outer window size is stale.
  // Comparing ratios also accounts for zoom changing the size of viewport pixels.
  const aspectRatio = (innerWidth / innerHeight) / (screen.width / screen.height);
  return aspectRatio >= minimumScreenCoverage && aspectRatio <= 1 / minimumScreenCoverage;
}
