import React, { useRef, useState } from 'react';
import { Eraser, PenTool } from 'lucide-react';
import { BLUEPRINT_LIMITS } from '../lib/validation';

interface SignaturePadProps {
  value: string;
  onChange: (svgPath: string) => void;
}

export const SignaturePad: React.FC<SignaturePadProps> = ({ value, onChange }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [currentStroke, setCurrentStroke] = useState<string>('');

  const getPoint = (e: React.PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / Math.max(1, rect.width)) * 320);
    const y = Math.round(((e.clientY - rect.top) / Math.max(1, rect.height)) * 100);
    return {
      x: Math.max(0, Math.min(320, x)),
      y: Math.max(0, Math.min(100, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    setDrawing(true);
    setCurrentStroke(`M${pt.x},${pt.y}`);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing) return;
    const pt = getPoint(e);
    setCurrentStroke((prev) => `${prev} L${pt.x},${pt.y}`);
  };

  const finishStroke = () => {
    if (!drawing) return;
    setDrawing(false);
    if (currentStroke) {
      const combined = value ? `${value} ${currentStroke}` : currentStroke;
      if (combined.length <= BLUEPRINT_LIMITS.SIGNATURE_PATH_MAX) {
        onChange(combined);
      }
      setCurrentStroke('');
    }
  };

  const combinedPreview = currentStroke ? (value ? `${value} ${currentStroke}` : currentStroke) : value;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-slate-500" />
          Draw Authorized Signature (Touch or Mouse)
        </span>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-xs font-medium text-slate-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      <div className="relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden touch-none">
        <svg
          ref={svgRef}
          viewBox="0 0 320 100"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="w-full h-28 cursor-crosshair select-none"
        >
          <line x1="20" y1="80" x2="300" y2="80" stroke="#CBD5E1" strokeWidth="1" strokeDasharray="3 3" />
          {combinedPreview && (
            <path
              d={combinedPreview}
              fill="none"
              stroke="#0F172A"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
        {!combinedPreview && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
            Sign here for receipts &amp; invoices
          </span>
        )}
      </div>
    </div>
  );
};
