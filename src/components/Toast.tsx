import React from 'react';

export const Toast: React.FC<{ message: string }> = ({ message }) => (
  <div className="fixed left-1/2 -translate-x-1/2 bottom-6 z-[70] pointer-events-none animate-pop-in">
    <div className="hud-panel rounded-full px-4 py-2 text-xs font-semibold text-white shadow-xl">{message}</div>
  </div>
);
