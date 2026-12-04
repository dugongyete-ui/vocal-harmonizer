"use client";

/* Knob & slider controls matching the Mashvox design system */
import { useCallback, useEffect, useRef, useState } from "react";

interface KnobProps {
  value: number; // 0..1
  onChange: (v: number) => void;
  label?: string;
  size?: number;
  ariaText?: string;
  format?: (v: number) => string;
}

export function Knob({ value, onChange, label, size = 28, ariaText }: KnobProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      drag.current = { y: e.clientY, v: value };
      setDragging(true);
    },
    [value]
  );
  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!drag.current) return;
      const dy = drag.current.y - e.clientY;
      const v = Math.max(0, Math.min(1, drag.current.v + dy / 140));
      onChange(v);
    },
    [onChange]
  );
  const end = useCallback(() => {
    drag.current = null;
    setDragging(false);
  }, []);

  // rotate: -135deg .. +135deg
  const angle = -135 + value * 270;
  const dash = `${value * 75}, 100`;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "ArrowRight") {
        onChange(Math.min(1, value + 0.05));
        e.preventDefault();
      } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
        onChange(Math.max(0, value - 0.05));
        e.preventDefault();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [onChange, value]);

  return (
    <div className="knob" style={{ width: size, height: size }}>
      <div className="knob-inner">
        <div
          ref={ref}
          role="slider"
          aria-label={label ?? "Knob"}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={Number(value.toFixed(2))}
          aria-valuetext={ariaText}
          tabIndex={0}
          className={`knob-input${dragging ? " is-dragging" : ""}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={end}
          onPointerCancel={end}
          onDoubleClick={() => onChange(0.5)}
        >
          <div className="knobwheel">
            <svg viewBox="0 0 36 36" aria-hidden="true" className="circular-chart">
              <path
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                strokeDasharray="75, 100"
                className="circle-bg"
                style={{ transformOrigin: "18px 18px", transform: "rotate(225deg)" }}
              />
              <path
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                strokeDashoffset={100}
                strokeDasharray={dash}
                className="circle primary-theme"
                style={{ transformOrigin: "18px 18px", transform: `rotate(225deg)` }}
              />
              <path
                d="M18 5.142857142857142 a 12.857142857142858 12.857142857142858 0 0 1 0 25.714285714285715 a 12.857142857142858 12.857142857142858 0 0 1 0 -25.714285714285715"
                fill="var(--background-tinted-press)"
                stroke="none"
                className="circle-inner"
              />
              <path
                d="M18 5.7857142857142865 a 12.214285714285714 12.214285714285714 0 0 1 0 24.428571428571427 a 12.214285714285714 12.214285714285714 0 0 1 0 -24.4285714285714"
                fill="var(--background-tinted-base)"
                stroke="none"
                className="circle-face"
              />
              <line
                x1="18"
                y1="18"
                x2="18"
                y2="7.2"
                className="knob-pos"
                style={{
                  transformOrigin: "18px 18px",
                  transform: `rotate(${angle}deg)`,
                }}
              />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

interface SliderProps {
  value: number; // 0..150
  max?: number;
  onChange: (v: number) => void;
  label: string;
  ariaText?: string;
}

export function VolumeSlider({ value, max = 150, onChange, label, ariaText }: SliderProps) {
  const pct = (value / max) * 100;
  return (
    <div className="trackheader__slider">
      <div className="slider-container">
        <div className="slider-input-wrapper">
          <input
            type="range"
            min={0}
            max={max}
            value={value}
            step={1}
            aria-label={label}
            aria-valuenow={value}
            aria-valuetext={ariaText ?? `Vol ${value}%`}
            aria-valuemin={0}
            aria-valuemax={max}
            className="slider audio-fader-theme slider--thin slider--expand-hit-area with-progress"
            style={
              {
                "--slider-progress": `${pct}%`,
                "--slider-progress-fraction": String(value / max),
              } as React.CSSProperties
            }
            onChange={(e) => onChange(Number(e.target.value))}
          />
        </div>
      </div>
    </div>
  );
}
