import React from 'react';

interface AvittaLogoProps {
  size?: number;
  className?: string;
}

export const AvittaLogo: React.FC<AvittaLogoProps> = ({
  size = 32,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#22252B" />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        stroke="#353941"
        strokeWidth="2"
      />
      <path
        d="M32 14L17 50H24.5L27.8 41.5H36.2L39.5 50H47L32 14ZM29.8 35.5L32 29.2L34.2 35.5H29.8Z"
        fill="#D7FF3F"
      />
      <rect x="26.5" y="36.2" width="11" height="2.8" rx="1.4" fill="#D7FF3F" />
    </svg>
  );
};
