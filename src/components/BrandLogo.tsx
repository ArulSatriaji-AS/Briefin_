import React from 'react';

export const BRIEFIN_LOGO_PATH = '/assets/aistudio/Gemini_Generated_Image_8dcb212044bec693_59a6bb35.png';

interface BrandLogoProps {
  variant?: 'light-surface' | 'dark-surface' | 'compact';
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ variant = 'light-surface', className = '' }) => {
  const sizeClass =
    variant === 'compact'
      ? 'h-7 w-auto max-w-[110px]'
      : variant === 'dark-surface'
      ? 'h-10 w-auto max-w-[170px]'
      : 'h-11 w-auto max-w-[190px]';

  return (
    <img
      src={BRIEFIN_LOGO_PATH}
      alt="Briefin — Rekam Jernih, Paham Cepat"
      referrerPolicy="no-referrer"
      className={`object-contain select-none shrink-0 bg-transparent ${sizeClass} ${className}`}
    />
  );
};
