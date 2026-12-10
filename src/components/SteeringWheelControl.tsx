import React, { useEffect, useRef, useState } from 'react';

interface SteeringWheelControlProps {
  onSteerChange: (val: number) => void; // -1 (left) to +1 (right)
  externalSteerNorm?: number; // reflects keyboard steering visually
}

const MAX_ANGLE_DEG = 165;

export const SteeringWheelControl: React.FC<SteeringWheelControlProps> = ({
  onSteerChange,
  externalSteerNorm = 0,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const prevPointerAngleRef = useRef(0);
  const angleRef = useRef(0); // -MAX_ANGLE_DEG .. +MAX_ANGLE_DEG
  const [displayAngle, setDisplayAngle] = useState(0);

  const onSteerRef = useRef(onSteerChange);
  onSteerRef.current = onSteerChange;
  const externalRef = useRef(externalSteerNorm);
  externalRef.current = externalSteerNorm;

  // One loop for the life of the control. Restarting it on every angle change
  // dropped frames on mid-range Android phones.
  useEffect(() => {
    let raf = 0;
    let lastShown = 0;
    const step = () => {
      raf = requestAnimationFrame(step);
      if (draggingRef.current) return;
      let shown = lastShown;
      if (Math.abs(angleRef.current) > 0.4) {
        angleRef.current *= 0.82;
        if (Math.abs(angleRef.current) < 0.6) angleRef.current = 0;
        shown = angleRef.current;
        onSteerRef.current(angleRef.current / MAX_ANGLE_DEG);
      } else if (Math.abs(externalRef.current) > 0.01) {
        shown = externalRef.current * MAX_ANGLE_DEG;
      } else {
        shown = 0;
      }
      if (Math.abs(shown - lastShown) > 0.4 || (shown === 0 && lastShown !== 0)) {
        lastShown = shown;
        setDisplayAngle(shown);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  const getPointerAngleDeg = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    pointerIdRef.current = e.pointerId;
    prevPointerAngleRef.current = getPointerAngleDeg(e.clientX, e.clientY);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingRef.current || pointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    const curAngle = getPointerAngleDeg(e.clientX, e.clientY);
    let delta = curAngle - prevPointerAngleRef.current;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    prevPointerAngleRef.current = curAngle;

    angleRef.current = Math.max(-MAX_ANGLE_DEG, Math.min(MAX_ANGLE_DEG, angleRef.current + delta));
    setDisplayAngle(angleRef.current);
    onSteerChange(angleRef.current / MAX_ANGLE_DEG);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (pointerIdRef.current !== e.pointerId) return;
    draggingRef.current = false;
    pointerIdRef.current = null;
  };

  return (
    <div
      ref={wheelRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="touch-control relative w-32 h-32 sm:w-40 sm:h-40 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
      aria-label="Steering Wheel"
    >
      {/* Subtle outer reference arc */}
      <div className="absolute inset-0 rounded-full border border-white/15 bg-slate-950/45 backdrop-blur-sm shadow-2xl" />

      {/* Rotating Wheel SVG */}
      <svg
        viewBox="0 0 160 160"
        className="w-full h-full drop-shadow-[0_6px_14px_rgba(0,0,0,0.75)] pointer-events-none"
        style={{ transform: `rotate(${displayAngle}deg)` }}
      >
        {/* Outer steering grip rim */}
        <circle
          cx="80"
          cy="80"
          r="64"
          fill="none"
          stroke="#1e293b"
          strokeWidth="16"
        />
        <circle
          cx="80"
          cy="80"
          r="64"
          fill="none"
          stroke="#334155"
          strokeWidth="12"
          strokeDasharray="24 6"
        />
        {/* Top Amber Center Marker */}
        <path
          d="M 73 12 L 87 12 L 85 24 L 75 24 Z"
          fill="#f59e0b"
        />
        {/* 3 Heavy-Duty Spokes */}
        <path
          d="M 22 76 L 62 76 L 62 90 L 24 88 Z"
          fill="#475569"
        />
        <path
          d="M 98 76 L 138 76 L 136 88 L 98 90 Z"
          fill="#475569"
        />
        <path
          d="M 72 98 L 88 98 L 86 140 L 74 140 Z"
          fill="#475569"
        />
        {/* Center Horn Pad */}
        <circle cx="80" cy="82" r="23" fill="#0f172a" stroke="#64748b" strokeWidth="3" />
        <circle cx="80" cy="82" r="14" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
        <text
          x="80"
          y="86"
          textAnchor="middle"
          fill="#f59e0b"
          fontSize="10"
          fontWeight="bold"
          fontFamily="Rajdhani, sans-serif"
        >
          TJ3D
        </text>
      </svg>
    </div>
  );
};
