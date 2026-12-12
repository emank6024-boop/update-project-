import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Sparkles, RefreshCw } from 'lucide-react';
import {
  BodyAnchor,
  HandPoseSpec,
  MotionType,
  PSLSignStep,
} from '../../data/pslLibrary';

export interface PSLStageSignData {
  id?: string;
  gloss?: string;
  word: string;
  urdu?: string;
  pashto?: string;
  verified?: boolean;
  isUnverifiedAiAid?: boolean;
  sourceReference?: string;
  handShape?: string;
  location?: string;
  movement?: string;
  facialExpression?: string;
  instruction?: string;
  urduInstruction?: string;
  pashtoInstruction?: string;
  culturalNote?: string;
  pose: HandPoseSpec | null;
  steps?: PSLSignStep[];
  unavailableNotice?: string | null;
}

interface PSLSignStageProps {
  sign: PSLStageSignData | null;
  isPlaying: boolean;
  playbackSpeed: number;
  activeStepIndex?: number;
  language?: string;
  onRequestAiAid?: () => void;
  aiAidLoading?: boolean;
}

const ANCHOR_COORDS: Record<BodyAnchor, { x: number; y: number }> = {
  forehead: { x: 215, y: 74 },
  temple: { x: 242, y: 84 },
  chin: { x: 212, y: 126 },
  mouth: { x: 214, y: 112 },
  chest: { x: 205, y: 186 },
  shoulder: { x: 256, y: 168 },
  neutral: { x: 258, y: 175 },
};

function getMotionOffset(motion: MotionType, phase: number): { dx: number; dy: number; rot: number } {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  switch (motion) {
    case 'outward':
      return { dx: (phase % 1) * 22 - 4, dy: (phase % 1) * -6, rot: (phase % 1) * 10 };
    case 'inward':
      return { dx: (1 - (phase % 1)) * 18 - 6, dy: 0, rot: -8 * (phase % 1) };
    case 'upward':
      return { dx: 0, dy: -(phase % 1) * 24 + 8, rot: -4 };
    case 'downward':
      return { dx: 0, dy: (phase % 1) * 24 - 8, rot: 6 };
    case 'tap':
      return { dx: -Math.abs(s) * 9, dy: Math.abs(s) * 4, rot: s * 5 };
    case 'wave':
      return { dx: s * 14, dy: -Math.abs(c) * 4, rot: s * 16 };
    case 'shake':
      return { dx: s * 11, dy: 0, rot: s * 12 };
    case 'circular':
      return { dx: c * 13, dy: s * 13, rot: s * 8 };
    case 'hold':
    default:
      return { dx: 0, dy: s * 2.5, rot: 0 };
  }
}

interface ArticulatedHandProps {
  x: number;
  y: number;
  pose: HandPoseSpec;
  rotation?: number;
  isSecondary?: boolean;
  accent?: string;
}

const ArticulatedHandSVG: React.FC<ArticulatedHandProps> = ({
  x,
  y,
  pose,
  rotation = 0,
  isSecondary = false,
  accent = '#0d9488',
}) => {
  const [thumb, index, middle, ring, pinky] = pose.fingers;
  const scale = isSecondary ? 0.88 : 1;
  const flipX = isSecondary ? -1 : 1;

  // Compute fingertip endpoints relative to palm center (0, 0)
  const fingerTip = (baseX: number, baseY: number, maxLen: number, openVal: number, angleDeg: number) => {
    const len = 8 + openVal * maxLen;
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: baseX + Math.sin(rad) * len,
      y: baseY - Math.cos(rad) * len,
    };
  };

  const idxTip = fingerTip(-12, -16, 30, index, -7);
  const midTip = fingerTip(-3, -18, 34, middle, 0);
  const rngTip = fingerTip(6, -17, 30, ring, 7);
  const pnkTip = fingerTip(14, -14, 24, pinky, 15);

  const thmTip = pose.pinchThumbIndex
    ? { x: idxTip.x - 2, y: idxTip.y + 4 }
    : fingerTip(-17, -2, 22, thumb, -46);

  const palmFill =
    pose.palmOrientation === 'inward'
      ? 'rgba(20, 184, 166, 0.24)'
      : pose.palmOrientation === 'side'
        ? 'rgba(13, 148, 136, 0.28)'
        : 'rgba(15, 118, 110, 0.18)';

  return (
    <g transform={`translate(${x}, ${y}) scale(${flipX * scale}, ${scale}) rotate(${rotation})`}>
      {/* Forearm / wrist stem */}
      <path
        d="M -9 14 L -11 40 L 11 40 L 9 14 Z"
        fill={palmFill}
        stroke={accent}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Palm body */}
      <rect
        x="-17"
        y="-18"
        width="34"
        height="34"
        rx="11"
        fill={palmFill}
        stroke={accent}
        strokeWidth="2.2"
      />

      {/* Fingers (index, middle, ring, pinky, thumb) */}
      {[
        { bx: -12, by: -15, tip: idxTip, open: index },
        { bx: -3, by: -17, tip: midTip, open: middle },
        { bx: 6, by: -16, tip: rngTip, open: ring },
        { bx: 13, by: -13, tip: pnkTip, open: pinky },
        { bx: -15, by: 2, tip: thmTip, open: thumb },
      ].map((f, i) => (
        <g key={i}>
          <line
            x1={f.bx}
            y1={f.by}
            x2={f.tip.x}
            y2={f.tip.y}
            stroke={accent}
            strokeWidth={f.open > 0.4 ? '7.5' : '6.5'}
            strokeLinecap="round"
          />
          <line
            x1={f.bx}
            y1={f.by}
            x2={f.tip.x}
            y2={f.tip.y}
            stroke="#f0fdfa"
            strokeOpacity="0.65"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle
            cx={f.tip.x}
            cy={f.tip.y}
            r="3.2"
            fill={f.open > 0.55 ? '#f59e0b' : accent}
          />
        </g>
      ))}

      {/* Optional pinch ring highlight */}
      {pose.pinchThumbIndex && (
        <circle
          cx={(idxTip.x + thmTip.x) / 2}
          cy={(idxTip.y + thmTip.y) / 2}
          r="6"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2"
          strokeDasharray="3 2"
        />
      )}
    </g>
  );
};

const MotionArrowSVG: React.FC<{ x: number; y: number; motion: MotionType }> = ({ x, y, motion }) => {
  if (motion === 'hold') return null;

  let pathD = '';
  if (motion === 'outward') pathD = `M ${x + 26} ${y - 6} L ${x + 56} ${y - 12}`;
  else if (motion === 'inward') pathD = `M ${x + 52} ${y - 6} L ${x + 24} ${y - 2}`;
  else if (motion === 'upward') pathD = `M ${x + 28} ${y + 8} L ${x + 28} ${y - 28}`;
  else if (motion === 'downward') pathD = `M ${x + 28} ${y - 24} L ${x + 28} ${y + 14}`;
  else if (motion === 'tap') pathD = `M ${x - 28} ${y - 10} L ${x - 12} ${y - 4}`;
  else if (motion === 'wave' || motion === 'shake') {
    return (
      <g stroke="#f59e0b" strokeWidth="2.5" fill="none" strokeLinecap="round">
        <path d={`M ${x - 32} ${y - 22} Q ${x - 38} ${y - 10} ${x - 32} ${y + 2}`} />
        <path d={`M ${x + 32} ${y - 22} Q ${x + 38} ${y - 10} ${x + 32} ${y + 2}`} />
      </g>
    );
  } else if (motion === 'circular') {
    return (
      <g>
        <circle
          cx={x}
          cy={y - 6}
          r="34"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2.2"
          strokeDasharray="6 5"
        />
      </g>
    );
  }

  if (!pathD) return null;
  return (
    <g>
      <defs>
        <marker id="psl-arrowhead" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
          <polygon points="0 0, 7 3.5, 0 7" fill="#f59e0b" />
        </marker>
      </defs>
      <path
        d={pathD}
        stroke="#f59e0b"
        strokeWidth="2.8"
        strokeLinecap="round"
        fill="none"
        markerEnd="url(#psl-arrowhead)"
      />
    </g>
  );
};

export const PSLSignStage: React.FC<PSLSignStageProps> = ({
  sign,
  isPlaying,
  playbackSpeed,
  activeStepIndex = 0,
  language = 'en',
  onRequestAiAid,
  aiAidLoading = false,
}) => {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!isPlaying || !sign?.pose) {
      setPhase(0.25);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      setPhase((prev) => (prev + dt * 0.65 * Math.max(0.25, playbackSpeed)) % 1);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, sign]);

  if (!sign) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-secondary)] p-8 text-center">
        <p className="text-sm font-medium text-[var(--text-secondary)]">
          Enter a word or phrase, or pick an authentic PSL phrase above to preview its sign demonstration.
        </p>
      </div>
    );
  }

  const activeStep =
    sign.steps && sign.steps.length > 0
      ? sign.steps[Math.min(activeStepIndex, sign.steps.length - 1)]
      : null;

  const activePose: HandPoseSpec | null = activeStep?.handPose || sign.pose;

  if (!activePose) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-[var(--surface-secondary)] p-6 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <h4 className="text-sm font-bold text-[var(--text-primary)]">
              {sign.word} {sign.urdu ? `(${sign.urdu})` : ''} — Verified PSL Asset Unavailable
            </h4>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {sign.unavailableNotice ||
                sign.instruction ||
                'This specific concept is not yet in our verified FESF / Deaf Reach PSL asset library. PakLingo will not invent a fake hand gesture.'}
            </p>
          </div>
        </div>

        {onRequestAiAid && (
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onRequestAiAid}
              disabled={aiAidLoading}
              className="px-4 py-2 rounded-xl bg-[var(--surface)] hover:bg-[var(--accent-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {aiAidLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>Generate Unverified AI Visual Guide</span>
            </button>
            <span className="text-[11px] text-[var(--text-secondary)]">
              Clearly labeled as an AI visual aid, not an official PSL asset.
            </span>
          </div>
        )}
      </div>
    );
  }

  const anchor = ANCHOR_COORDS[activePose.bodyAnchor] || ANCHOR_COORDS.chest;
  const offset = getMotionOffset(activePose.motion, phase);
  const primaryX = anchor.x + offset.dx;
  const primaryY = anchor.y + offset.dy;

  const isQuestion = activePose.expression === 'question';
  const isWarm = activePose.expression === 'warm';
  const isUrgent = activePose.expression === 'urgent';

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-secondary)] overflow-hidden">
      {/* Top Status Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {sign.verified && !sign.isUnverifiedAiAid ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                Verified PSL Sign
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                Unverified AI Instructional Illustration
              </span>
            </>
          )}
          <span className="text-xs text-[var(--text-secondary)]">·</span>
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {sign.sourceReference || 'FESF / Deaf Reach PSL'}
          </span>
        </div>

        <span className="text-xs font-mono font-bold text-[var(--text-primary)]">
          [{sign.gloss || sign.word.toUpperCase()}]
        </span>
      </div>

      {/* Interactive SVG Signer Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
        <div className="lg:col-span-7 p-4 flex items-center justify-center bg-gradient-to-b from-teal-500/5 to-transparent">
          <svg
            viewBox="0 0 360 280"
            className="w-full max-w-[360px] h-auto select-none"
            role="img"
            aria-label={`Pakistan Sign Language visual demonstration for ${sign.word}`}
          >
            {/* Subtle signing frame ring */}
            <circle
              cx="180"
              cy="145"
              r="118"
              fill="none"
              stroke="currentColor"
              className="text-teal-600/15 dark:text-teal-400/15"
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />

            {/* Torso & Shoulders */}
            <path
              d="M 98 270 C 98 205, 118 166, 152 156 L 208 156 C 242 166, 262 205, 262 270 Z"
              fill="currentColor"
              className="text-slate-200 dark:text-slate-800"
              stroke="currentColor"
              strokeWidth="2"
            />
            {/* Neck */}
            <rect
              x="166"
              y="128"
              width="28"
              height="32"
              rx="10"
              fill="currentColor"
              className="text-slate-200 dark:text-slate-700"
            />
            {/* Head */}
            <ellipse
              cx="180"
              cy="90"
              rx="38"
              ry="46"
              fill="currentColor"
              className="text-slate-100 dark:text-slate-800"
              stroke="#0d9488"
              strokeOpacity="0.45"
              strokeWidth="2"
            />

            {/* Eyebrows (expressive non-manual markers) */}
            <path
              d={
                isQuestion
                  ? 'M 157 70 Q 165 62 173 69'
                  : isUrgent
                    ? 'M 157 74 L 173 78'
                    : 'M 157 73 Q 165 70 173 73'
              }
              fill="none"
              stroke="#0f766e"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d={
                isQuestion
                  ? 'M 187 69 Q 195 62 203 70'
                  : isUrgent
                    ? 'M 187 78 L 203 74'
                    : 'M 187 73 Q 195 70 203 73'
              }
              fill="none"
              stroke="#0f766e"
              strokeWidth="2.4"
              strokeLinecap="round"
            />

            {/* Eyes */}
            <circle cx="165" cy="83" r="3.2" fill="#0f766e" />
            <circle cx="195" cy="83" r="3.2" fill="#0f766e" />

            {/* Mouth expression */}
            <path
              d={
                isWarm
                  ? 'M 168 108 Q 180 119 192 108'
                  : isUrgent
                    ? 'M 171 112 Q 180 107 189 112'
                    : isQuestion
                      ? 'M 172 110 Q 180 112 188 110'
                      : 'M 170 109 Q 180 113 190 109'
              }
              fill="none"
              stroke="#0f766e"
              strokeWidth="2.4"
              strokeLinecap="round"
            />

            {/* Anchor marker dot */}
            <circle
              cx={anchor.x}
              cy={anchor.y}
              r="5"
              fill="#f59e0b"
              fillOpacity="0.28"
              stroke="#f59e0b"
              strokeWidth="1.2"
            />

            {/* Secondary Hand (for two-handed PSL signs) */}
            {activePose.twoHanded && (
              <ArticulatedHandSVG
                x={140 - offset.dx * 0.45}
                y={Math.min(220, anchor.y + 18) - offset.dy * 0.3}
                pose={{ ...activePose, motion: 'hold', palmOrientation: 'up' }}
                rotation={-offset.rot * 0.4}
                isSecondary
                accent="#0f766e"
              />
            )}

            {/* Motion Arrow Cue */}
            <MotionArrowSVG x={anchor.x} y={anchor.y} motion={activePose.motion} />

            {/* Primary Articulated Signing Hand */}
            <ArticulatedHandSVG
              x={primaryX}
              y={primaryY}
              pose={activePose}
              rotation={offset.rot}
              accent="#0d9488"
            />
          </svg>
        </div>

        {/* Right Breakdown Column */}
        <div className="lg:col-span-5 p-5 border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--surface)] space-y-3">
          <div>
            <h3 className="text-lg font-bold text-[var(--text-primary)]" dir="auto">
              {sign.word}
            </h3>
            {(sign.urdu || sign.pashto) && (
              <p className="text-sm font-semibold text-teal-700 dark:text-teal-300 mt-0.5" dir="rtl">
                {sign.urdu} {sign.pashto && sign.pashto !== sign.urdu ? `· ${sign.pashto}` : ''}
              </p>
            )}
          </div>

          {activeStep && (
            <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/20 text-xs space-y-1">
              <div className="font-bold text-teal-800 dark:text-teal-300">
                Step {activeStepIndex + 1} of {sign.steps?.length}: {activeStep.title}
              </div>
              <p className="text-[var(--text-primary)]" dir="auto">
                {activeStep.detail}
              </p>
            </div>
          )}

          <div className="space-y-2 text-xs text-[var(--text-primary)]">
            {sign.handShape && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">Handshape: </span>
                {sign.handShape}
              </p>
            )}
            {sign.location && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">Location: </span>
                {sign.location}
              </p>
            )}
            {sign.movement && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">Movement: </span>
                {sign.movement}
              </p>
            )}
            {sign.facialExpression && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">Facial Cue: </span>
                {sign.facialExpression}
              </p>
            )}
          </div>

          <div className="pt-2 border-t border-[var(--border)] text-xs leading-relaxed text-[var(--text-primary)]" dir="auto">
            {language === 'ur' && sign.urduInstruction
              ? sign.urduInstruction
              : language === 'ps' && sign.pashtoInstruction
                ? sign.pashtoInstruction
                : sign.instruction}
          </div>
        </div>
      </div>
    </div>
  );
};
