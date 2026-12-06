import React, { useState } from 'react';

export function NLogo({
  size = 34,
  showWordmark = false,
}: {
  size?: number;
  showWordmark?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="N logo"
        className="shrink-0"
      >
        <rect
          width="64"
          height="64"
          rx="16"
          className="fill-slate-950 dark:fill-white"
        />
        <path
          d="M18 46V18H25.2L38.8 36.4V18H46V46H38.8L25.2 27.6V46H18Z"
          className="fill-white dark:fill-slate-950"
        />
        <path d="M38.8 18H46V27.6L38.8 18Z" fill="#2563EB" />
      </svg>
      {showWordmark && (
        <span className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap">
          N
        </span>
      )}
    </div>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackText,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackText?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const initials = (fallbackText || alt || 'N')
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-800 dark:to-slate-900 text-slate-700 dark:text-slate-200 font-display font-semibold select-none ${className}`}
        aria-label={alt}
      >
        <span>{initials}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
