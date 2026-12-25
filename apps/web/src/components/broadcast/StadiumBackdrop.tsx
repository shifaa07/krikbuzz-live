import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StadiumBackdrop({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#040812]">
      {/* Base stadium photograph (with graceful dark radial fallback) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: `
            radial-gradient(ellipse 65% 42% at 10% 14%, rgba(219, 234, 254, 0.34), rgba(56, 189, 248, 0.08) 42%, transparent 72%),
            radial-gradient(ellipse 65% 42% at 90% 14%, rgba(219, 234, 254, 0.34), rgba(56, 189, 248, 0.08) 42%, transparent 72%),
            radial-gradient(ellipse 100% 35% at 50% 100%, rgba(22, 101, 52, 0.50), transparent 72%),
            linear-gradient(180deg, rgba(4, 8, 18, 0.72) 0%, rgba(4, 9, 22, 0.58) 42%, rgba(4, 14, 10, 0.78) 100%),
            url('/assets/stadium-bg.jpg')
          `,
        }}
      />

      {/* Cinematic top & bottom broadcast vignette + floodlight glow accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 8% 12%, rgba(255,255,255,0.22) 0%, transparent 18%), radial-gradient(circle at 92% 12%, rgba(255,255,255,0.22) 0%, transparent 18%), linear-gradient(180deg, rgba(2,6,16,0.55) 0%, transparent 25%, transparent 72%, rgba(2,8,12,0.88) 100%)',
        }}
      />

      <div className="relative z-10">{children}</div>
    </div>
  );
}

export function FlagIcon({ code, className }: { code: string; className?: string }) {
  const upper = code.toUpperCase();
  if (upper === 'IN') {
    return (
      <svg
        viewBox="0 0 36 24"
        aria-label="India flag"
        className={cn('rounded-[3px] shadow-md ring-1 ring-white/25', className)}
      >
        <rect width="36" height="8" fill="#FF9933" />
        <rect y="8" width="36" height="8" fill="#FFFFFF" />
        <rect y="16" width="36" height="8" fill="#138808" />
        <circle cx="18" cy="12" r="3" fill="none" stroke="#000080" strokeWidth="0.9" />
        <circle cx="18" cy="12" r="0.8" fill="#000080" />
      </svg>
    );
  }
  if (upper === 'AU') {
    return (
      <svg
        viewBox="0 0 36 24"
        aria-label="Australia flag"
        className={cn('rounded-[3px] shadow-md ring-1 ring-white/25', className)}
      >
        <rect width="36" height="24" fill="#012169" />
        <rect x="6.5" width="3" height="12" fill="#FFFFFF" />
        <rect y="4.5" width="16" height="3" fill="#FFFFFF" />
        <path d="M0 0 L16 12 M16 0 L0 12" stroke="#FFFFFF" strokeWidth="1.8" />
        <path d="M0 0 L16 12 M16 0 L0 12" stroke="#C8102E" strokeWidth="0.8" />
        <rect x="7.2" width="1.6" height="12" fill="#C8102E" />
        <rect y="5.2" width="16" height="1.6" fill="#C8102E" />
        <circle cx="8" cy="18" r="1.9" fill="#FFFFFF" />
        <circle cx="27" cy="6" r="1" fill="#FFFFFF" />
        <circle cx="31" cy="11" r="1" fill="#FFFFFF" />
        <circle cx="26" cy="13" r="1" fill="#FFFFFF" />
        <circle cx="28" cy="18.5" r="1.1" fill="#FFFFFF" />
      </svg>
    );
  }
  return (
    <div
      className={cn(
        'flex items-center justify-center rounded-[3px] bg-slate-800 text-[10px] font-bold text-white ring-1 ring-white/25',
        className
      )}
    >
      {upper}
    </div>
  );
}

export function TeamCrest({ code, className }: { code: string; className?: string }) {
  const upper = code.toUpperCase();
  if (upper === 'IND') {
    return (
      <svg viewBox="0 0 48 48" className={cn('drop-shadow-md', className)} aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="#0B3B8C" stroke="#FACC15" strokeWidth="2.5" />
        <circle cx="24" cy="24" r="15" fill="none" stroke="#38BDF8" strokeWidth="1.2" strokeDasharray="3 2" />
        <polygon points="24,10 27.2,19 36.8,19 29.1,24.6 32,33.8 24,28.2 16,33.8 18.9,24.6 11.2,19 20.8,19" fill="#FACC15" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className={cn('drop-shadow-md', className)} aria-hidden="true">
      <path
        d="M24 4 L40 10 V24 C40 34 32 41 24 44 C16 41 8 34 8 24 V10 Z"
        fill="#1D5C10"
        stroke="#FACC15"
        strokeWidth="2.5"
      />
      <path d="M16 29 L24 14 L32 29 L24 25 Z" fill="#FACC15" />
      <circle cx="24" cy="34" r="2.2" fill="#A3E635" />
    </svg>
  );
}

