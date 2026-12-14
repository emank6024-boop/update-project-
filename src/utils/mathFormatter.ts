/**
 * Math and Chemical Formula Formatter & Clipboard Sanitizer
 * Converts LaTeX formulas, subscripts, superscripts, fractions, and symbols
 * into clean, universally readable Unicode text for copying, and normalizes
 * markdown so KaTeX renders all equations, fractions, powers, roots, and chemical formulas properly.
 */

import katex from 'katex';

// Subscript and superscript Unicode conversion maps
const SUBSCRIPTS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
  'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ',
  'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
  'v': 'ᵥ', 'x': 'ₓ',
};

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ', 'y': 'ʸ', 't': 'ᵗ',
};

const GREEK_AND_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\Gamma': 'Γ',
  '\\delta': 'δ',
  '\\Delta': 'Δ',
  '\\epsilon': 'ε',
  '\\varepsilon': 'ε',
  '\\zeta': 'ζ',
  '\\eta': 'η',
  '\\theta': 'θ',
  '\\Theta': 'Θ',
  '\\lambda': 'λ',
  '\\Lambda': 'Λ',
  '\\mu': 'μ',
  '\\nu': 'ν',
  '\\xi': 'ξ',
  '\\pi': 'π',
  '\\Pi': 'Π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\Sigma': 'Σ',
  '\\tau': 'τ',
  '\\phi': 'φ',
  '\\Phi': 'Φ',
  '\\psi': 'ψ',
  '\\omega': 'ω',
  '\\Omega': 'Ω',
  '\\pm': '±',
  '\\mp': '∓',
  '\\times': '×',
  '\\cdot': '·',
  '\\div': '÷',
  '\\approx': '≈',
  '\\neq': '≠',
  '\\ne': '≠',
  '\\leq': '≤',
  '\\le': '≤',
  '\\geq': '≥',
  '\\ge': '≥',
  '\\infty': '∞',
  '\\to': '→',
  '\\rightarrow': '→',
  '\\longrightarrow': '→',
  '\\leftarrow': '←',
  '\\longleftarrow': '←',
  '\\Rightarrow': '⇒',
  '\\Leftarrow': '⇐',
  '\\leftrightarrow': '↔',
  '\\rightleftharpoons': '⇌',
  '\\degree': '°',
  '\\circ': '°',
  '\\partial': '∂',
  '\\nabla': '∇',
  '\\in': '∈',
  '\\notin': '∉',
  '\\subset': '⊂',
  '\\cup': '∪',
  '\\cap': '∩',
  '\\forall': '∀',
  '\\exists': '∃',
  '\\int': '∫',
  '\\sum': '∑',
  '\\prod': '∏',
};

function toSubscript(digits: string): string {
  return digits
    .split('')
    .map((ch) => SUBSCRIPTS[ch] || ch)
    .join('');
}

function toSuperscript(digits: string): string {
  return digits
    .split('')
    .map((ch) => SUPERSCRIPTS[ch] || ch)
    .join('');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely renders a LaTeX mathematical string directly to KaTeX HTML.
 * Includes graceful error handling so no crash or raw error breaks the UI.
 */
function sanitizeMathExpression(raw: string): string {
  if (!raw) return '';
  let expr = raw.trim();

  // Remove accidental outer delimiters if passed directly
  expr = expr
    .replace(/^\\{1,2}\[([\s\S]*)\\{1,2}\]$/, '$1')
    .replace(/^\\{1,2}\(([\s\S]*)\\{1,2}\)$/, '$1')
    .replace(/^\${1,3}([\s\S]*?)\${1,3}$/, '$1')
    .trim();

  // Strip any rogue unescaped inner $ signs (e.g. from nested "$$\text{LHS} =$\frac{...}$$$")
  expr = expr.replace(/(?<!\\)\$/g, ' ').replace(/\s{2,}/g, ' ').trim();

  // Decode stray HTML entities inside math formulas
  expr = expr
    .replace(/&minus;|&#8722;|&#x2212;/gi, '-')
    .replace(/&plus;|&#43;/gi, '+')
    .replace(/&times;|&#215;/gi, '\\times ')
    .replace(/&divide;|&div;|&#247;/gi, '\\div ')
    .replace(/&plusmn;|&#177;/gi, '\\pm ')
    .replace(/&le;|&#8804;/gi, '\\le ')
    .replace(/&ge;|&#8805;/gi, '\\ge ')
    .replace(/&ne;|&#8800;/gi, '\\ne ')
    .replace(/&approx;|&#8776;/gi, '\\approx ')
    .replace(/&theta;|&#952;/gi, '\\theta ')
    .replace(/&alpha;|&#945;/gi, '\\alpha ')
    .replace(/&beta;|&#946;/gi, '\\beta ')
    .replace(/&gamma;|&#947;/gi, '\\gamma ')
    .replace(/&pi;|&#960;/gi, '\\pi ')
    .replace(/&infin;|&#8734;/gi, '\\infty ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');

  // Normalize Unicode math operators/superscripts inside LaTeX formulas
  expr = expr
    .replace(/\u2212/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/¹/g, '^1')
    .replace(/⁰/g, '^0')
    .replace(/×/g, '\\times ')
    .replace(/÷/g, '\\div ')
    .replace(/±/g, '\\pm ')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(/≠/g, '\\ne ')
    .replace(/≈/g, '\\approx ')
    .replace(/∞/g, '\\infty ');

  return expr.trim();
}

export function renderKaTeXSafely(expr: string, isBlock = false): string {
  if (!expr) return '';
  try {
    const clean = sanitizeMathExpression(expr);
    if (!clean) return '';
    return katex.renderToString(clean, {
      displayMode: isBlock,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch (err) {
    console.warn('KaTeX render fallback:', err);
    return escapeHtml(expr);
  }
}

/**
 * Helper to find matching closing bracket or brace handling nesting
 */
function findBalancedClosing(str: string, startIndex: number, openChar = '{', closeChar = '}'): number {
  if (str[startIndex] !== openChar) return -1;
  let depth = 0;
  for (let i = startIndex; i < str.length; i++) {
    if (str[i] === openChar) depth++;
    else if (str[i] === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

type MarkdownSegment =
  | { type: 'code'; raw: string }
  | { type: 'displayMath'; content: string }
  | { type: 'inlineMath'; content: string }
  | { type: 'text'; raw: string };

const LATEX_INLINE_CODE_REGEX =
  /\\(frac|sqrt|pm|times|cdot|approx|ne|neq|leq|le|geq|ge|sum|int|partial|alpha|beta|gamma|theta|pi|infty|mu|sigma|to|rightarrow|longrightarrow|right|left|mathbf|mathrm|text|sin|cos|tan|log|lim|begin)/;

function isLikelyCurrencyPair(betweenDollars: string, afterClosingIndex: number, source: string): boolean {
  if (!/^\s*\d/.test(betweenDollars)) return false;
  if (/[\^_{}\\]|=/.test(betweenDollars)) return false;
  const charAfterClosing = source[afterClosingIndex] || '';
  if (/[\d,]/.test(charAfterClosing) && /\s/.test(betweenDollars)) return true;
  if (/\b(?:to|and|or|for|per|from|between|vs)\b/i.test(betweenDollars)) return true;
  return false;
}

/**
 * Splits markdown into non-overlapping tokens: fenced/inline code, display math,
 * inline math, and plain text. This guarantees auto-wrapping rules never run
 * inside existing math or code blocks and never create nested $ delimiters.
 */
function tokenizeMarkdown(input: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      segments.push({ type: 'text', raw: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // 1. Fenced code block (``` or ~~~) at start of line or string
    if (
      (i === 0 || input[i - 1] === '\n') &&
      (input.startsWith('```', i) || input.startsWith('~~~', i))
    ) {
      const fence = input.startsWith('```', i) ? '```' : '~~~';
      const firstNewline = input.indexOf('\n', i);
      if (firstNewline !== -1) {
        const langTag = input.slice(i + 3, firstNewline).trim().toLowerCase();
        const closeRegex = new RegExp(`\\n[ \\t]*${fence}[ \\t]*(?:\\n|$)`);
        const rest = input.slice(firstNewline);
        const closeMatch = closeRegex.exec(rest);
        if (closeMatch) {
          const endIdx = firstNewline + closeMatch.index + closeMatch[0].length;
          if (langTag === 'math' || langTag === 'latex' || langTag === 'katex') {
            flushText();
            const body = input.slice(firstNewline + 1, firstNewline + closeMatch.index).trim();
            segments.push({ type: 'displayMath', content: sanitizeMathExpression(body) });
            i = endIdx;
            continue;
          }
          flushText();
          segments.push({ type: 'code', raw: input.slice(i, endIdx) });
          i = endIdx;
          continue;
        }
      }
    }

    // 2. Inline code (`...`)
    if (input[i] === '`') {
      const closeTick = input.indexOf('`', i + 1);
      const nextNewline = input.indexOf('\n', i + 1);
      if (closeTick !== -1 && (nextNewline === -1 || closeTick < nextNewline)) {
        const inner = input.slice(i + 1, closeTick);
        const trimmedInner = inner.trim();
        if (LATEX_INLINE_CODE_REGEX.test(trimmedInner)) {
          flushText();
          segments.push({ type: 'inlineMath', content: sanitizeMathExpression(trimmedInner) });
          i = closeTick + 1;
          continue;
        }
        if (/[²³\^][^`\n]*=/.test(trimmedInner) || /(?:LCM|HCF|GCD|\\times|×)[^`\n]*=/i.test(trimmedInner)) {
          flushText();
          segments.push({ type: 'inlineMath', content: sanitizeMathExpression(trimmedInner) });
          i = closeTick + 1;
          continue;
        }
        flushText();
        segments.push({ type: 'code', raw: input.slice(i, closeTick + 1) });
        i = closeTick + 1;
        continue;
      }
    }

    // 3. Display LaTeX brackets: \[ ... \] or \\[ ... \\]
    if (input[i] === '\\' && (input.startsWith('\\[', i) || input.startsWith('\\\\[', i))) {
      const openLen = input.startsWith('\\\\[', i) ? 3 : 2;
      const closeDouble = input.indexOf('\\\\]', i + openLen);
      const closeSingle = input.indexOf('\\]', i + openLen);
      const closeIdx =
        closeDouble !== -1 && (closeSingle === -1 || closeDouble <= closeSingle)
          ? closeDouble
          : closeSingle;
      const closeLen = closeIdx === closeDouble && closeDouble !== -1 ? 3 : 2;
      if (closeIdx !== -1) {
        flushText();
        segments.push({
          type: 'displayMath',
          content: sanitizeMathExpression(input.slice(i + openLen, closeIdx)),
        });
        i = closeIdx + closeLen;
        continue;
      }
    }

    // 4. Inline LaTeX parens: \( ... \) or \\( ... \\)
    if (input[i] === '\\' && (input.startsWith('\\(', i) || input.startsWith('\\\\(', i))) {
      const openLen = input.startsWith('\\\\(', i) ? 3 : 2;
      const closeDouble = input.indexOf('\\\\)', i + openLen);
      const closeSingle = input.indexOf('\\)', i + openLen);
      const closeIdx =
        closeDouble !== -1 && (closeSingle === -1 || closeDouble <= closeSingle)
          ? closeDouble
          : closeSingle;
      const closeLen = closeIdx === closeDouble && closeDouble !== -1 ? 3 : 2;
      if (closeIdx !== -1 && !input.slice(i + openLen, closeIdx).includes('\n\n')) {
        flushText();
        segments.push({
          type: 'inlineMath',
          content: sanitizeMathExpression(input.slice(i + openLen, closeIdx)),
        });
        i = closeIdx + closeLen;
        continue;
      }
    }

    // 5. LaTeX environment blocks: \begin{equation}...\end{equation}, matrix, align, cases, etc.
    if (input.startsWith('\\begin{', i)) {
      const envMatch = input
        .slice(i)
        .match(
          /^\\begin\{(equation|align|gather|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix|cases|split|array)\*?\}([\s\S]*?)\\end\{\1\*?\}/
        );
      if (envMatch) {
        flushText();
        segments.push({
          type: 'displayMath',
          content: sanitizeMathExpression(envMatch[0]),
        });
        i += envMatch[0].length;
        continue;
      }
    }

    // 6. Display math $$ ... $$ (also gracefully repairs $$$ closing delimiters caused by nested $)
    if (input[i] === '$' && (i === 0 || input[i - 1] !== '\\') && input[i + 1] === '$') {
      let openCount = 2;
      if (input[i + 2] === '$') openCount = 3;
      const bodyStart = i + openCount;
      // Search for matching $$ or $$$
      let searchIdx = bodyStart;
      let matchedCloseStart = -1;
      let matchedCloseEnd = -1;
      while (searchIdx < input.length - 1) {
        if (input[searchIdx] === '\\') {
          searchIdx += 2;
          continue;
        }
        if (input[searchIdx] === '$' && input[searchIdx + 1] === '$') {
          let closeCount = 2;
          while (input[searchIdx + closeCount] === '$' && closeCount < 4) {
            closeCount++;
          }
          matchedCloseStart = searchIdx;
          matchedCloseEnd = searchIdx + closeCount;
          break;
        }
        searchIdx++;
      }

      if (matchedCloseStart !== -1) {
        flushText();
        const rawBody = input.slice(bodyStart, matchedCloseStart);
        segments.push({
          type: 'displayMath',
          content: sanitizeMathExpression(rawBody),
        });
        i = matchedCloseEnd;
        continue;
      }
    }

    // 7. Inline math $ ... $ (single dollar, same paragraph, not currency)
    if (input[i] === '$' && (i === 0 || input[i - 1] !== '\\') && input[i + 1] !== '$') {
      let searchIdx = i + 1;
      let closeIdx = -1;
      while (searchIdx < input.length) {
        if (input[searchIdx] === '\\') {
          searchIdx += 2;
          continue;
        }
        if (input[searchIdx] === '\n' && input[searchIdx + 1] === '\n') {
          break;
        }
        if (input[searchIdx] === '$') {
          if (input[searchIdx + 1] === '$') {
            // Reached a display delimiter before finding a closing single $: stop so display block parses cleanly
            break;
          }
          closeIdx = searchIdx;
          break;
        }
        searchIdx++;
      }

      if (closeIdx !== -1 && closeIdx > i + 1) {
        const inner = input.slice(i + 1, closeIdx);
        if (!isLikelyCurrencyPair(inner, closeIdx + 1, input)) {
          flushText();
          segments.push({
            type: 'inlineMath',
            content: sanitizeMathExpression(inner),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return segments;
}

/**
 * Auto-wraps bare un-delimited LaTeX, chemical equations/formulas, and algebraic
 * power expressions ONLY within plain-text segments (never inside existing math or code).
 */
function transformPlainTextSegment(segmentText: string): string {
  let text = segmentText;

  // 1. Wrap bare \frac{...}{...} using balanced brace parser
  let fracProcessed = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('\\frac{', i)) {
      const numEnd = findBalancedClosing(text, i + 5);
      if (numEnd !== -1 && text[numEnd + 1] === '{') {
        const denEnd = findBalancedClosing(text, numEnd + 1);
        if (denEnd !== -1) {
          const fracBody = text.slice(i, denEnd + 1);
          const prefixMatch = fracProcessed.match(/([a-zA-Z](?:\([a-zA-Z0-9]\))?\s*=\s*)$/);
          if (prefixMatch) {
            const prefix = prefixMatch[1];
            fracProcessed = fracProcessed.slice(0, fracProcessed.length - prefix.length);
            fracProcessed += `$${sanitizeMathExpression(`${prefix.trim()} ${fracBody}`)}$`;
          } else {
            fracProcessed += `$${sanitizeMathExpression(fracBody)}$`;
          }
          i = denEnd + 1;
          continue;
        }
      }
    }
    fracProcessed += text[i];
    i++;
  }
  text = fracProcessed;

  // Helper to apply plain-text transforms ONLY to segments tokenizeMarkdown marks as plain text
  const wrapNonMathPlain = (src: string, fn: (plain: string) => string): string => {
    const segs = tokenizeMarkdown(src);
    return segs
      .map((seg) => {
        if (seg.type === 'code') return seg.raw;
        if (seg.type === 'displayMath') return `\n\n$$\n${seg.content}\n$$\n\n`;
        if (seg.type === 'inlineMath') return `$${seg.content}$`;
        return fn(seg.raw);
      })
      .join('');
  };

  // 2. Wrap bare \sqrt{...} or \sqrt[n]{...}
  text = wrapNonMathPlain(text, (plain) => {
    let out = '';
    let idx = 0;
    while (idx < plain.length) {
      if (plain.startsWith('\\sqrt', idx)) {
        let argStart = idx + 5;
        if (plain[argStart] === '[') {
          const optEnd = findBalancedClosing(plain, argStart, '[', ']');
          if (optEnd !== -1) argStart = optEnd + 1;
        }
        if (plain[argStart] === '{') {
          const argEnd = findBalancedClosing(plain, argStart, '{', '}');
          if (argEnd !== -1) {
            out += `$${sanitizeMathExpression(plain.slice(idx, argEnd + 1))}$`;
            idx = argEnd + 1;
            continue;
          }
        }
      }
      out += plain[idx];
      idx++;
    }
    return out;
  });

  // 3. Chemical reaction equations with arrows: e.g. 6CO2 + 6H2O -> C6H12O6 + 6O2
  text = wrapNonMathPlain(text, (plain) =>
    plain.replace(
      /((?:\d*\s*[A-Z][a-zA-Z0-9()]+\s*[+-]\s*)+[\d\s]*[A-Z][a-zA-Z0-9()]+\s*(?:⟶|->|→|\\longrightarrow)\s*(?:[\d\s]*[A-Z][a-zA-Z0-9()]+(?:\s*[+-]\s*[\d\s]*[A-Z][a-zA-Z0-9()]+)*))/g,
      (match) => {
        const clean = match
          .replace(/(?:⟶|->|→)/g, ' \\longrightarrow ')
          .replace(/([A-Z][a-z]?)(\d+)/g, '$1_{$2}');
        return `\n\n$$\n\\mathrm{${clean.trim()}}\n$$\n\n`;
      }
    )
  );

  // 4. Individual chemical formulas in prose: H2O, CO2, C6H12O6, H2SO4, NaCl, etc.
  text = wrapNonMathPlain(text, (plain) =>
    plain.replace(
      /(^|[^\w$])(H_?2O|CO_?2|C_?6H_?12O_?6|C_?6H_?\{12\}O_?6|O_?2|N_?2|H_?2|Cl_?2|NaCl|CaCO_?3|H_?2SO_?4|Ca\(OH\)_?2|NH_?3|CH_?4|HCl|NaOH|CaCl_?2|KMnO_?4|Fe_?2O_?3|HNO_?3)(?=[^\w$]|$)/g,
      (_m, prefix, chem) => {
        const latexChem = chem.replace(/_?\{?(\d+)\}?/g, '_$1').replace(/_(\d+)/g, '_{$1}');
        return `${prefix}$\\mathrm{${latexChem}}$`;
      }
    )
  );

  // 5. Algebraic/exponent equations in plain text: e.g. a^2 - b^2 = (a - b)(a + b), c² = a² + b², y = x^2 - 4, E = mc^2
  text = wrapNonMathPlain(text, (plain) =>
    plain.replace(
      /(^|[\s(:;,])((?:[a-zA-Z0-9()+\-−*/²³^]|sin|cos|tan|log|ln){1,}(?:\s*[+\-−*/=]\s*(?:[a-zA-Z0-9()+\-−*/²³^]|sin|cos|tan|log|ln)+)*)(?=[\s.,;:!?)]|$)/g,
      (full, prefix, candidate) => {
        const trimmed = candidate.trim();
        if (trimmed.length < 5 || !trimmed.includes('=') || !/[²³^]/.test(trimmed)) {
          return full;
        }
        // Reject if any standalone word in candidate is 4+ plain letters (excluding trig/log functions)
        const words = trimmed.match(/[a-zA-Z]{4,}/g) || [];
        if (words.some((w) => !/^(?:sin|cos|tan|csc|sec|cot|log|sqrt|frac|left|right)$/i.test(w))) {
          return full;
        }
        return `${prefix}$${sanitizeMathExpression(trimmed)}$`;
      }
    )
  );

  return text;
}

/**
 * Pre-processes markdown text so that all mathematical formulas, fractions,
 * equations, roots, powers, LaTeX expressions, and chemical formulas are properly
 * converted into standard delimiters ($...$ and $$...$$) for KaTeX rendering.
 * Never nests $ inside $$, never leaks raw LaTeX delimiters, and never corrupts formulas with "Rs.".
 */
export function normalizeMathInMarkdown(content: string): string {
  if (!content || typeof content !== 'string') return '';

  const segments = tokenizeMarkdown(content.replace(/\r\n/g, '\n'));
  const rebuilt: string[] = [];

  for (const seg of segments) {
    if (seg.type === 'code') {
      rebuilt.push(seg.raw);
    } else if (seg.type === 'displayMath') {
      let body = seg.content;
      if (!body) continue;
      // Separate accidental prose step labels like "Step 1:" out of equation boxes
      let prefix = '';
      const stepMatch = body.match(/^((?:\\text\{)?Step\s+\d+\s*:?\}?\s*[:\-]?\s*)/i);
      if (stepMatch) {
        const cleanLabel = stepMatch[1].replace(/\\text\{([^}]+)\}/g, '$1').trim();
        body = body.slice(stepMatch[0].length).trim();
        prefix = `${cleanLabel}\n\n`;
      }
      if (body) {
        rebuilt.push(`${prefix}\n\n$$\n${body}\n$$\n\n`);
      } else if (prefix) {
        rebuilt.push(prefix);
      }
    } else if (seg.type === 'inlineMath') {
      if (seg.content) {
        rebuilt.push(`$${seg.content}$`);
      }
    } else {
      rebuilt.push(transformPlainTextSegment(seg.raw));
    }
  }

  let text = rebuilt.join('');

  // Text formatting, paragraph spacing, and divider cleanup:
  // Remove horizontal divider lines (---, ***, ___) between paragraphs
  text = text.replace(/^[ \t]*[-*_]{3,}[ \t]*$/gm, '');

  // Ensure headings have a proper blank line before and after
  text = text.replace(/([^\n])\n(#{1,6}\s+)/g, '$1\n\n$2');
  text = text.replace(/(^#{1,6}\s+[^\n]+)\n([^\n#\s])/gm, '$1\n\n$2');

  // Ensure bullet points and numbered lists start on a new block
  text = text.replace(/(^[^\n\-*+\d].*)\n([ \t]*[-*+]\s+)/gm, '$1\n\n$2');
  text = text.replace(/(^[^\n\-*+\d].*)\n([ \t]*\d+\.\s+)/gm, '$1\n\n$2');

  // Collapse 3+ newlines to 2 newlines
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

/**
 * Transforms a single math/chemistry LaTeX formula into clean, readable Unicode text
 */
export function formatLatexFormula(expr: string): string {
  if (!expr) return '';
  let out = sanitizeMathExpression(expr);

  // Subscripts & superscripts first so nested braces inside \mathrm/\frac simplify cleanly
  out = out.replace(/_\{([0-9a-zA-Z+-]+)\}/g, (_m, sub) => toSubscript(sub));
  out = out.replace(/_([0-9a-zA-Z+-])/g, (_m, sub) => toSubscript(sub));
  out = out.replace(/\^\{([0-9a-zA-Z+-]+)\}/g, (_m, sup) => toSuperscript(sup));
  out = out.replace(/\^([0-9a-zA-Z+-])/g, (_m, sup) => toSuperscript(sup));

  // Iterative pass for \text/\mathrm wrappers, \sqrt, and nested \frac
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/\\(text|mathrm|mathbf|mathit|textbf|textrm)\{([^{}]+)\}/g, '$2');
    out = out.replace(/\\sqrt\[([0-9]+)\]\{([^{}]+)\}/g, (_m, n, rad) => `${toSuperscript(n)}√(${rad.trim()})`);
    out = out.replace(/\\sqrt\{([^{}]+)\}/g, (_m, rad) => `√(${rad.trim()})`);
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, num, den) => {
      const cleanNum = num.trim();
      const cleanDen = den.trim();
      const wrapNum = cleanNum.includes(' ') || cleanNum.includes('+') || cleanNum.includes('-');
      const wrapDen = cleanDen.includes(' ') || cleanDen.includes('+') || cleanDen.includes('-');
      return `${wrapNum ? `(${cleanNum})` : cleanNum} / ${wrapDen ? `(${cleanDen})` : cleanDen}`;
    });
  }

  // Replace LaTeX symbols and Greek characters
  for (const [cmd, unicode] of Object.entries(GREEK_AND_SYMBOLS)) {
    const regex = new RegExp(cmd.replace(/\\/g, '\\\\') + '(?![a-zA-Z])', 'g');
    out = out.replace(regex, unicode);
  }

  // Clean up trig / log / limit commands
  out = out.replace(/\\(sin|cos|tan|csc|sec|cot|log|ln|lim|exp)(?![a-zA-Z])/g, '$1');

  // Clean up standard sizing & spacing commands
  out = out.replace(/\\left\(|\\right\)/g, '');
  out = out.replace(/\\left\[|\\right\]/g, '');
  out = out.replace(/\\left\{|\\right\}/g, '');
  out = out.replace(/\\,/g, ' ');
  out = out.replace(/\\;/g, ' ');
  out = out.replace(/\\quad/g, '  ');
  out = out.replace(/\\qquad/g, '   ');
  out = out.replace(/\\!/g, '');
  out = out.replace(/\\phantom\{[^{}]+\}/g, '');

  // Normalize spaces
  out = out.replace(/\s+/g, ' ').trim();

  return out;
}

/**
 * Prepares full markdown text for user clipboard copying:
 * Converts all embedded math LaTeX formulas into clean Unicode math,
 * ensuring no raw LaTeX delimiters remain, while preserving currency and formatting.
 */
export function formatTextForClipboard(text: string): string {
  if (!text) return '';

  const normalized = normalizeMathInMarkdown(text);
  const segments = tokenizeMarkdown(normalized);

  let cleaned = segments
    .map((seg) => {
      if (seg.type === 'displayMath') return `\n${formatLatexFormula(seg.content)}\n`;
      if (seg.type === 'inlineMath') return formatLatexFormula(seg.content);
      return seg.raw;
    })
    .join('');

  // Convert any remaining chemical formulas written with raw underscores:
  cleaned = cleaned.replace(/([A-Z][a-z]?)_\{?([0-9]+)\}?/g, (_m, elem, num) => {
    return `${elem}${toSubscript(num)}`;
  });

  return cleaned.replace(/\n{3,}/g, '\n\n').trim();
}
