const mobileUserAgent = /\b(?:Android|iPhone|iPad|iPod|Mobile|BlackBerry|BB10|webOS|Kindle|Silk)\b/i;

export function isMobileBrowser(browser = navigator) {
  return browser.userAgentData?.mobile === true ||
    /^(?:Android|iOS)$/i.test(browser.userAgentData?.platform || '') ||
    mobileUserAgent.test(browser.userAgent || '') ||
    // iPadOS can present itself as desktop Safari even when mobile mode is off.
    (browser.maxTouchPoints > 1 && (browser.platform === 'MacIntel' || /\bMacintosh\b/i.test(browser.userAgent || '')));
}
