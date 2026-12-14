import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Sparkles, RefreshCw } from 'lucide-react';
import {
  BodyAnchor,
  HandPoseSpec,
  MotionType,
  PSLSignStep,
} from '../../data/pslLibrary';
import { useLanguage } from '../../context/LanguageContext';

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
  forehead: { x: 218, y: 74 },
  temple: { x: 244, y: 84 },
  chin: { x: 214, y: 126 },
  mouth: { x: 216, y: 112 },
  chest: { x: 205, y: 192 },
  shoulder: { x: 256, y: 170 },
  neutral: { x: 262, y: 180 },
};

function getMotionOffset(motion: MotionType, phase: number): { dx: number; dy: number; rot: number } {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  switch (motion) {
    case 'outward':
      return { dx: (phase % 1) * 24 - 4, dy: (phase % 1) * -7, rot: (phase % 1) * 11 };
    case 'inward':
      return { dx: (1 - (phase % 1)) * 20 - 6, dy: 0, rot: -9 * (phase % 1) };
    case 'upward':
      return { dx: 0, dy: -(phase % 1) * 26 + 8, rot: -5 };
    case 'downward':
      return { dx: 0, dy: (phase % 1) * 26 - 8, rot: 7 };
    case 'tap':
      return { dx: -Math.abs(s) * 10, dy: Math.abs(s) * 4, rot: s * 6 };
    case 'wave':
      return { dx: s * 15, dy: -Math.abs(c) * 5, rot: s * 17 };
    case 'shake':
      return { dx: s * 12, dy: 0, rot: s * 13 };
    case 'circular':
      return { dx: c * 14, dy: s * 14, rot: s * 9 };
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
  accent = '#059669',
}) => {
  const [thumb, index, middle, ring, pinky] = pose.fingers;
  const scale = isSecondary ? 0.88 : 1;
  const flipX = isSecondary ? -1 : 1;

  const fingerJoints = (baseX: number, baseY: number, maxLen: number, openVal: number, angleDeg: number) => {
    const len = 8 + openVal * maxLen;
    const rad = (angleDeg * Math.PI) / 180;
    const midLen = len * 0.54;
    return {
      mid: {
        x: baseX + Math.sin(rad) * midLen,
        y: baseY - Math.cos(rad) * midLen,
      },
      tip: {
        x: baseX + Math.sin(rad * 1.04) * len,
        y: baseY - Math.cos(rad * 1.04) * len,
      },
    };
  };

  const idx = fingerJoints(-12, -16, 31, index, -7);
  const mid = fingerJoints(-3, -18, 35, middle, 0);
  const rng = fingerJoints(6, -17, 31, ring, 7);
  const pnk = fingerJoints(14, -14, 24, pinky, 15);

  const thm = pose.pinchThumbIndex
    ? {
        mid: { x: -16, y: -6 },
        tip: { x: idx.tip.x - 2, y: idx.tip.y + 4 },
      }
    : fingerJoints(-17, -2, 23, thumb, -46);

  const palmFill =
    pose.palmOrientation === 'inward'
      ? 'url(#psl-palm-inward)'
      : pose.palmOrientation === 'side'
        ? 'url(#psl-palm-side)'
        : 'url(#psl-palm-forward)';

  return (
    <g transform={`translate(${x}, ${y}) scale(${flipX * scale}, ${scale}) rotate(${rotation})`}>
      {/* Depth drop shadow */}
      <ellipse cx="2" cy="4" rx="20" ry="20" fill="#071324" fillOpacity="0.14" />
      {/* Forearm wrist */}
      <path
        d="M -9 14 L -12 42 L 12 42 L 9 14 Z"
        fill={palmFill}
        stroke={accent}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Sculpted Palm */}
      <rect
        x="-17"
        y="-18"
        width="34"
        height="34"
        rx="12"
        fill={palmFill}
        stroke={accent}
        strokeWidth="2.2"
      />
      {/* Palm highlight crease */}
      <path d="M -9 -2 Q 0 4 9 -3" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.4" fill="none" />

      {/* Articulated Two-Segment Fingers with Knuckles */}
      {[
        { bx: -12, by: -15, joints: idx, open: index },
        { bx: -3, by: -17, joints: mid, open: middle },
        { bx: 6, by: -16, joints: rng, open: ring },
        { bx: 13, by: -13, joints: pnk, open: pinky },
        { bx: -15, by: 2, joints: thm, open: thumb },
      ].map((f, i) => (
        <g key={i}>
          <path
            d={`M ${f.bx} ${f.by} L ${f.joints.mid.x} ${f.joints.mid.y} L ${f.joints.tip.x} ${f.joints.tip.y}`}
            fill="none"
            stroke={accent}
            strokeWidth={f.open > 0.4 ? '7.5' : '6.4'}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={`M ${f.bx} ${f.by} L ${f.joints.mid.x} ${f.joints.mid.y} L ${f.joints.tip.x} ${f.joints.tip.y}`}
            fill="none"
            stroke="#ecfdf5"
            strokeOpacity="0.72"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={f.joints.mid.x} cy={f.joints.mid.y} r="1.8" fill="#065f46" fillOpacity="0.45" />
          <circle
            cx={f.joints.tip.x}
            cy={f.joints.tip.y}
            r="3.2"
            fill={f.open > 0.55 ? '#f59e0b' : accent}
          />
        </g>
      ))}

      {pose.pinchThumbIndex && (
        <circle
          cx={(idx.tip.x + thm.tip.x) / 2}
          cy={(idx.tip.y + thm.tip.y) / 2}
          r="6.5"
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2.1"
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
  const { t } = useLanguage();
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
          {t(
            'psl.stageEmptyPrompt',
            'Enter a word or phrase, or pick an authentic PSL phrase above to preview its sign demonstration.'
          )}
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
            <h4 className="text-sm font-bold text-[var(--text-primary)]" dir="auto">
              {sign.word} {sign.urdu ? `(${sign.urdu})` : ''} — {t('psl.verifiedAssetUnavailable', 'Verified PSL Asset Unavailable')}
            </h4>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]" dir="auto">
              {sign.unavailableNotice ||
                sign.instruction ||
                t(
                  'psl.unverifiedDefaultNote',
                  'This specific concept is not yet in our verified FESF / Deaf Reach PSL asset library. PakLingo will not invent a fake hand gesture.'
                )}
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
              <span>{t('psl.generateAiVisualGuide', 'Generate Unverified AI Visual Guide')}</span>
            </button>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {t('psl.unverifiedAidDisclaimer', 'Clearly labeled as an AI visual aid, not an official PSL asset.')}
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
  const secondaryX = 136 - offset.dx * 0.45;
  const secondaryY = Math.min(222, anchor.y + 18) - offset.dy * 0.3;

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
                {t('psl.verifiedBadge', 'Verified PSL Sign')}
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                {t('psl.unverifiedBadge', 'Unverified AI Instructional Guide')}
              </span>
            </>
          )}
          <span className="text-xs text-[var(--text-secondary)]">·</span>
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {sign.sourceReference || 'FESF / Deaf Reach PSL'}
          </span>
        </div>

        <span className="text-xs font-mono font-bold text-[var(--text-primary)]" dir="ltr">
          [{sign.gloss || sign.word.toUpperCase()}]
        </span>
      </div>

      {/* Expressive 3D-Shaded Interactive SVG Signer Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
        <div className="lg:col-span-7 p-4 flex items-center justify-center bg-gradient-to-b from-emerald-500/8 via-slate-900/5 to-transparent">
          <svg
            viewBox="0 0 360 290"
            className="w-full max-w-[380px] h-auto select-none"
            role="img"
            aria-label={`Pakistan Sign Language visual demonstration for ${sign.word}`}
          >
            <defs>
              <radialGradient id="psl-stage-glow" cx="50%" cy="45%" r="55%">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#071324" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="psl-torso-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f2942" />
                <stop offset="100%" stopColor="#071324" />
              </linearGradient>
              <linearGradient id="psl-head-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#f8fafc" />
                <stop offset="100%" stopColor="#cbd5e1" />
              </linearGradient>
              <linearGradient id="psl-palm-forward" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#059669" stopOpacity="0.28" />
              </linearGradient>
              <linearGradient id="psl-palm-inward" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.56" />
                <stop offset="100%" stopColor="#047857" stopOpacity="0.35" />
              </linearGradient>
              <linearGradient id="psl-palm-side" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.5" />
                <stop offset="100%" stopColor="#0f766e" stopOpacity="0.34" />
              </linearGradient>
            </defs>

            {/* Studio ambient ring */}
            <circle cx="180" cy="145" r="126" fill="url(#psl-stage-glow)" />
            <circle
              cx="180"
              cy="145"
              r="118"
              fill="none"
              stroke="#10b981"
              strokeOpacity="0.22"
              strokeWidth="1.5"
              strokeDasharray="6 6"
            />

            {/* Torso & Deep Navy Tunic */}
            <path
              d="M 94 278 C 94 205, 116 164, 152 155 L 208 155 C 244 164, 266 205, 266 278 Z"
              fill="url(#psl-torso-grad)"
              stroke="#10b981"
              strokeOpacity="0.45"
              strokeWidth="2"
            />
            {/* Emerald collar trim */}
            <path
              d="M 155 157 Q 180 176 205 157"
              fill="none"
              stroke="#34d399"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {/* Connecting Arm Silhouettes */}
            <path
              d={`M 244 185 Q 256 226 ${primaryX} ${primaryY + 38}`}
              fill="none"
              stroke="#0f2942"
              strokeWidth="18"
              strokeLinecap="round"
            />
            {activePose.twoHanded && (
              <path
                d={`M 116 185 Q 104 226 ${secondaryX} ${secondaryY + 38}`}
                fill="none"
                stroke="#0f2942"
                strokeWidth="16"
                strokeLinecap="round"
              />
            )}

            {/* Neck */}
            <rect x="166" y="128" width="28" height="32" rx="10" fill="#cbd5e1" />
            {/* Head */}
            <ellipse
              cx="180"
              cy="90"
              rx="38"
              ry="46"
              fill="url(#psl-head-grad)"
              stroke="#059669"
              strokeOpacity="0.5"
              strokeWidth="2.2"
            />
            {/* Top hair accent */}
            <path
              d="M 143 82 C 145 46, 215 46, 217 82 C 206 60, 154 60, 143 82 Z"
              fill="#071324"
            />

            {/* Expressive Eyebrows */}
            <path
              d={
                isQuestion
                  ? 'M 157 71 Q 165 62 173 70'
                  : isUrgent
                    ? 'M 157 74 L 173 79'
                    : 'M 157 74 Q 165 70 173 74'
              }
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d={
                isQuestion
                  ? 'M 187 70 Q 195 62 203 71'
                  : isUrgent
                    ? 'M 187 79 L 203 74'
                    : 'M 187 74 Q 195 70 203 74'
              }
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.6"
              strokeLinecap="round"
            />

            {/* Eyes */}
            <circle cx="165" cy="84" r="3.4" fill="#0f172a" />
            <circle cx="195" cy="84" r="3.4" fill="#0f172a" />
            <circle cx="166" cy="83" r="1" fill="#ffffff" />
            <circle cx="196" cy="83" r="1" fill="#ffffff" />

            {/* Mouth Expression */}
            <path
              d={
                isWarm
                  ? 'M 167 108 Q 180 120 193 108'
                  : isUrgent
                    ? 'M 171 113 Q 180 107 189 113'
                    : isQuestion
                      ? 'M 172 110 Q 180 112 188 110'
                      : 'M 169 109 Q 180 114 191 109'
              }
              fill="none"
              stroke="#0f172a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* Body Anchor Target Ring */}
            <circle
              cx={anchor.x}
              cy={anchor.y}
              r="7"
              fill="#f59e0b"
              fillOpacity="0.22"
              stroke="#f59e0b"
              strokeWidth="1.4"
            />

            {/* Secondary Hand */}
            {activePose.twoHanded && (
              <ArticulatedHandSVG
                x={secondaryX}
                y={secondaryY}
                pose={{ ...activePose, motion: 'hold', palmOrientation: 'up' }}
                rotation={-offset.rot * 0.4}
                isSecondary
                accent="#047857"
              />
            )}

            {/* Motion Arrow Cue */}
            <MotionArrowSVG x={anchor.x} y={anchor.y} motion={activePose.motion} />

            {/* Primary Signing Hand */}
            <ArticulatedHandSVG
              x={primaryX}
              y={primaryY}
              pose={activePose}
              rotation={offset.rot}
              accent="#059669"
            />
          </svg>
        </div>

        {/* Right Breakdown Column */}
        <div className="lg:col-span-5 p-5 border-t lg:border-t-0 lg:border-s border-[var(--border)] bg-[var(--surface)] space-y-3">
          <div>
            <h3 className="text-lg font-bold text-[var(--text-primary)]" dir="auto">
              {sign.word}
            </h3>
            {(sign.urdu || sign.pashto) && (
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300 mt-0.5" dir="rtl">
                {sign.urdu} {sign.pashto && sign.pashto !== sign.urdu ? `· ${sign.pashto}` : ''}
              </p>
            )}
          </div>

          {activeStep && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs space-y-1">
              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                {t('psl.stepOf', 'Step {current} of {total}', {
                  current: activeStepIndex + 1,
                  total: sign.steps?.length || 1,
                })}
                : {activeStep.title}
              </div>
              <p className="text-[var(--text-primary)]" dir="auto">
                {activeStep.detail}
              </p>
            </div>
          )}

          <div className="space-y-2 text-xs text-[var(--text-primary)]">
            {sign.handShape && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {t('psl.handshapeLabel', 'Handshape')}:{' '}
                </span>
                {sign.handShape}
              </p>
            )}
            {sign.location && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {t('psl.locationLabel', 'Location')}:{' '}
                </span>
                {sign.location}
              </p>
            )}
            {sign.movement && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {t('psl.movementLabel', 'Movement')}:{' '}
                </span>
                {sign.movement}
              </p>
            )}
            {sign.facialExpression && (
              <p dir="auto">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {t('psl.facialCueLabel', 'Facial Cue')}:{' '}
                </span>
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
