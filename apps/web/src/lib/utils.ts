import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merges conditional class names and resolves conflicting Tailwind utilities. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Formats an ISO timestamp as an uppercase Indian locale date (e.g. `15 JUN 2025`). */
export function formatMatchDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
      .format(new Date(iso))
      .toUpperCase();
  } catch {
    return 'LIVE NOW';
  }
}

/** Formats an ISO timestamp in IST (`Asia/Kolkata`) with a trailing `IST` suffix. */
export function formatMatchTime(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      })
        .format(new Date(iso))
        .toUpperCase() + ' IST'
    );
  } catch {
    return '7:30 PM IST';
  }
}

/** Formats a chat message timestamp as a compact `HH:MM` string. */
export function formatChatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

