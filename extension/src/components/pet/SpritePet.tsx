import React, { useRef, useEffect, useState, useCallback } from "react";
import type { CharacterManifest } from "@shared/types";

export type PetState =
  | "idle" | "idle_flick" | "idle_tap" | "idle_watch"
  | "listening" | "thinking" | "speaking"
  | "confused" | "celebrate" | "wave" | "hop" | "sleepy" | "panic"
  | "aha" | "dive" | "dragged" | "land" | "settle"
  | "hole_open" | "hole_only" | "hole_wait"
  | "from_confused" | "from_listening" | "from_sleepy"
  | "to_confused" | "to_listening" | "to_sleepy" | "to_thinking";

interface SpritePetProps {
  state: PetState;
  manifest: CharacterManifest | null;
  size?: number;
  audioLevel?: number;
  reducedMotion?: boolean;
  onClick?: () => void;
  onDragEnd?: (x: number, y: number) => void;
}

export function SpritePet({ state, manifest, size = 96, audioLevel = 0, reducedMotion = false, onClick, onDragEnd }: SpritePetProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const posRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number>(0);
  const lastTimeRef = useRef(0);

  const stateDef = manifest?.states.find((s) => s.name === state);
  const frameCount = stateDef?.frames || 1;
  const frameDuration = stateDef?.frameDuration || 120;

  useEffect(() => {
    setFrame(0);
  }, [state]);

  useEffect(() => {
    if (reducedMotion) return;
    let last = performance.now();
    const tick = (now: number) => {
      if (now - last >= frameDuration) {
        last = now;
        setFrame((f) => {
          const next = f + 1;
          if (next >= frameCount) {
            return stateDef?.loop ? 0 : frameCount - 1;
          }
          return next;
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [frameCount, frameDuration, stateDef?.loop, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!manifest) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = `${size * 0.6}px serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🐰", canvas.width / 2, canvas.height / 2);
      return;
    }

    const img = new Image();
    const src = chrome.runtime.getURL(`characters/rabbit/rabbit_${state}.png`);
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      const fw = manifest.frameWidth;
      const fh = manifest.frameHeight;
      const sx = (frame % Math.max(1, Math.floor(img.width / fw))) * fw;
      const sy = Math.floor(frame / Math.max(1, Math.floor(img.width / fw))) * fh;
      ctx.drawImage(img, sx, sy, fw, fh, 0, 0, canvas.width, canvas.height);

      // Mouth overlay while speaking
      if (state === "speaking" && audioLevel > 0.05) {
        const mouthImg = new Image();
        mouthImg.onload = () => {
          ctx.drawImage(mouthImg, 0, 0, canvas.width, canvas.height);
        };
        mouthImg.src = chrome.runtime.getURL("characters/rabbit/rabbit_overlay_mouth.png");
      }
    };
    img.onerror = () => {
      // Fallback: draw a simple placeholder
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = `${size * 0.6}px serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("🐰", canvas.width / 2, canvas.height / 2);
    };
    img.src = src;
  }, [state, frame, manifest, size, audioLevel]);

  const handleMouseDown = (e: React.MouseEvent) => {
    setDragging(true);
    dragStart.current = { x: e.clientX, y: e.clientY };
    posRef.current = { x: 0, y: 0 };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return;
    posRef.current = { x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y };
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    const wasDragging = dragging && (Math.abs(posRef.current.x) > 5 || Math.abs(posRef.current.y) > 5);
    setDragging(false);
    if (wasDragging) {
      onDragEnd?.(posRef.current.x, posRef.current.y);
    } else {
      onClick?.();
    }
  };

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{
        width: size,
        height: size,
        imageRendering: "pixelated",
        cursor: dragging ? "grabbing" : "grab",
        transform: dragging ? `translate(${posRef.current.x}px, ${posRef.current.y}px)` : undefined,
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    />
  );
}
