interface SidebarToggleIconProps {
  direction: 'collapse' | 'expand';
  className?: string;
}

/**
 * Custom rounded sidebar toggle icon matching the clean split-pane design:
 * rounded outer frame, left rail divider with two indicator dots, and a
 * directional chevron (< to collapse, > to expand).
 */
export function SidebarToggleIcon({ direction, className = 'size-5' }: SidebarToggleIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Rounded outer frame */}
      <rect
        x="2.25"
        y="4.25"
        width="19.5"
        height="15.5"
        rx="4.75"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      {/* Left rail vertical divider */}
      <line
        x1="8.75"
        y1="4.75"
        x2="8.75"
        y2="19.25"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      {/* Two subtle rail dots */}
      <circle cx="5.5" cy="9.25" r="0.9" fill="currentColor" />
      <circle cx="5.5" cy="12.75" r="0.9" fill="currentColor" />
      {/* Directional chevron */}
      {direction === 'collapse' ? (
        <path
          d="M16.25 9.75L13.75 12L16.25 14.25"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M14.25 9.75L16.75 12L14.25 14.25"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
