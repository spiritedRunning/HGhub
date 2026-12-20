export const APP_VERSION = __APP_VERSION__;
const ua = navigator.userAgent;
export const platform = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) || /Macintosh/i.test(ua) && navigator.maxTouchPoints > 1 ? "ios" : /Macintosh|Mac OS X/i.test(ua) ? "macos" : /Linux/i.test(ua) ? "linux" : "windows";
export const isMobile = platform === "android" || platform === "ios";
const minScreenSide = typeof window !== "undefined" && window.screen ? Math.min(window.screen.width, window.screen.height) : 0;
export const isTablet = isMobile && (
  /iPad/i.test(ua) ||
  (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ||
  minScreenSide >= 600
);
