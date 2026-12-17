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
      viewBox="0 0 512 512"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="512" height="512" rx="112" fill="#111111" />
      <rect
        x="24"
        y="24"
        width="464"
        height="464"
        rx="96"
        fill="#1C1E22"
        stroke="#353941"
        strokeWidth="8"
      />
      <path
        d="M256 106L134 396H196L222 330H290L316 396H378L256 106ZM239 278L256 226L273 278H239Z"
        fill="#D7FF3F"
      />
      <rect x="210" y="286" width="92" height="22" rx="11" fill="#D7FF3F" />
    </svg>
  );
};
