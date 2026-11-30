// Countdown to December 25th 00:00:00 local time.
// Supports optional ?now=ISO_STRING URL query param for previewing any date.

function parseNowOverride() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('now');
    if (!raw) return null;
    const ms = Date.parse(raw);
    if (Number.isNaN(ms)) return null;
    return ms - Date.now();
  } catch {
    return null;
  }
}

const timeOffsetMs = parseNowOverride();

let cachedSecond = -1;
let cachedCountdown = null;

export function getNow() {
  return timeOffsetMs === null ? new Date() : new Date(Date.now() + timeOffsetMs);
}

export function getChristmasCountdown() {
  const nowMs = timeOffsetMs === null ? Date.now() : Date.now() + timeOffsetMs;
  const curSec = Math.floor(nowMs / 1000);
  if (curSec === cachedSecond && cachedCountdown) {
    return cachedCountdown;
  }

  const now = new Date(nowMs);
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed, Dec is 11
  const day = now.getDate();

  if (month === 11 && day === 25) {
    cachedSecond = curSec;
    cachedCountdown = {
      isChristmas: true,
      year,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
    };
    return cachedCountdown;
  }

  let targetYear = year;
  if (month === 11 && day > 25) {
    targetYear = year + 1;
  }

  const target = new Date(targetYear, 11, 25, 0, 0, 0, 0);
  const diff = Math.max(0, target.getTime() - nowMs);
  const totalSeconds = Math.floor(diff / 1000);

  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  cachedSecond = curSec;
  cachedCountdown = {
    isChristmas: false,
    year: targetYear,
    days,
    hours,
    minutes,
    seconds,
    totalMs: diff,
  };
  return cachedCountdown;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}
