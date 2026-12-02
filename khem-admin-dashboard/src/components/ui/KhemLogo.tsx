import khemLogoSrc from '../../assets/khem-logo.png';

interface KhemLogoProps {
  className?: string;
  /** 'brand' uses theme header color (--logo-fg); 'ask-button' uses Ask KHEM button logo color (--ask-btn-fg). */
  variant?: 'brand' | 'ask-button';
  /** Force pure white logo regardless of active light/dark theme (e.g. on always-dark surfaces). */
  forceWhite?: boolean;
  /** Force pure black logo regardless of active light/dark theme. */
  forceBlack?: boolean;
}

/**
 * KHEM AI — Official geometric K. brand mark.
 * Uses CSS alpha-masking over the exact khem-logo.png silhouette so the mark
 * renders in crisp solid theme ink (white, black, emerald, cobalt, copper, crimson)
 * with zero filter artifacts.
 */
export function KhemLogo({
  className = 'h-6',
  variant = 'brand',
  forceWhite = false,
  forceBlack = false,
}: KhemLogoProps) {
  const color = forceBlack
    ? '#09090b'
    : forceWhite
      ? '#ffffff'
      : variant === 'ask-button'
        ? 'var(--ask-btn-fg)'
        : 'var(--logo-fg)';

  return (
    <span
      role="img"
      aria-label="KHEM"
      className={`inline-block shrink-0 select-none transition-colors duration-200 ${className}`}
      style={{
        aspectRatio: '287 / 156',
        backgroundColor: color,
        WebkitMaskImage: `url(${khemLogoSrc})`,
        maskImage: `url(${khemLogoSrc})`,
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
      }}
    />
  );
}
