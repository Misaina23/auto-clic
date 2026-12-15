import { useId } from 'react';
import { motion } from 'motion/react';

interface AfreeLogoProps {
  size?: number;
  className?: string;
  active?: boolean;
}

export function AfreeLogo({ size = 56, className = '', active = false }: AfreeLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bgId = `misaina-bg-${uid}`;
  const borderId = `misaina-border-${uid}`;
  const thumbId = `misaina-thumb-${uid}`;
  const arcId = `misaina-arc-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Logo MISAINA Auto Like MLIKE"
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="4" x2="72" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3150" />
          <stop offset="55%" stopColor="#17253D" />
          <stop offset="100%" stopColor="#0D1626" />
        </linearGradient>
        <linearGradient id={borderId} x1="4" y1="4" x2="76" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF944D" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#F25C2A" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={thumbId} x1="24" y1="22" x2="57" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF4F6D" />
          <stop offset="55%" stopColor="#F25C2A" />
          <stop offset="100%" stopColor="#D91B3E" />
        </linearGradient>
        <linearGradient id={arcId} x1="14" y1="14" x2="66" y2="66" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9F43" />
          <stop offset="100%" stopColor="#F25C2A" />
        </linearGradient>
      </defs>

      {/* Dark Navy rounded app badge with subtle warm rim */}
      <rect x="2" y="2" width="76" height="76" rx="22" fill={`url(#${bgId})`} />
      <rect
        x="2.75"
        y="2.75"
        width="74.5"
        height="74.5"
        rx="21.25"
        stroke={`url(#${borderId})`}
        strokeWidth="1.5"
      />

      {/* Subtle inner ring */}
      <circle cx="40" cy="40" r="28" stroke="#FFFFFF" strokeOpacity="0.07" strokeWidth="1" />

      {/* Dual orbital automation arcs */}
      <motion.g
        style={{ transformOrigin: '40px 40px' }}
        animate={active ? { rotate: 360 } : { rotate: 0 }}
        transition={
          active
            ? { repeat: Infinity, duration: 2.1, ease: 'linear' }
            : { duration: 0.35 }
        }
      >
        <path
          d="M17.5 34.5C19.8 23.6 29.4 16 40.5 16C48.8 16 56.1 20.2 60.4 26.7"
          stroke={`url(#${arcId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="61.5" cy="28.5" r="2.6" fill="#FF9F43" />

        <path
          d="M62.5 45.5C60.2 56.4 50.6 64 39.5 64C31.2 64 23.9 59.8 19.6 53.3"
          stroke="#FFFFFF"
          strokeOpacity="0.92"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M16.2 55.6L18.4 49.5L24.2 52.3"
          stroke="#FFFFFF"
          strokeOpacity="0.92"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.g>

      {/* Thumbs-Up (Pouce Like) cuff + hand in the exact same gradient & colors */}
      <rect
        x="23"
        y="36.5"
        width="6"
        height="17.5"
        rx="2.2"
        fill={`url(#${thumbId})`}
        stroke="#FFFFFF"
        strokeOpacity="0.9"
        strokeWidth="1.7"
      />
      <path
        d="M31 37.2L37.4 24.4C38.1 23 39.7 22.3 41.2 22.8C42.9 23.3 43.9 25.1 43.4 26.9L41.6 34.5H52.2C54.9 34.5 56.9 37 56.3 39.6L54 49.8C53.4 52.3 51.2 54 48.6 54H33C31.9 54 31 53.1 31 52V37.2Z"
        fill={`url(#${thumbId})`}
        stroke="#FFFFFF"
        strokeOpacity="0.92"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />

      {/* Subtle glossy highlight along the thumb */}
      <path
        d="M38.2 27.2L39.6 24.8"
        stroke="#FFFFFF"
        strokeOpacity="0.5"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      <text
        x="43"
        y="46.8"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="7.4"
        fontWeight="800"
        letterSpacing="0.4"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
      >
        MLIKE
      </text>
    </svg>
  );
}
