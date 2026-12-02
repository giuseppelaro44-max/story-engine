/**
 * Tolerant JSON parser for LLM turn outputs (PLAN.md §6.5).
 */

/**
 * Strips outer or embedded markdown code fences.
 * @param {string} text
 * @returns {string}
 */
function stripCodeFences(text) {
  const fullFence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fullFence) return fullFence[1].trim();

  const innerFence = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (innerFence) return innerFence[1].trim();

  return text;
}

/**
 * Extracts the first balanced {...} object, ignoring braces inside strings.
 * @param {string} text
 * @returns {string|null}
 */
function extractBalancedObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

/**
 * Repairs common LLM JSON formatting glitches:
 * optional smart-quote conversion, literal newlines/tabs inside strings, and trailing commas.
 * @param {string} jsonStr
 * @param {boolean} [normalizeQuotes]
 * @returns {string}
 */
function repairJsonText(jsonStr, normalizeQuotes = false) {
  const src = normalizeQuotes
    ? jsonStr.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'")
    : jsonStr;

  // Step A: Escape literal control characters inside string literals.
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\r') {
        // Normalize \r\n or lone \r to escaped \n inside strings
        if (src[i + 1] === '\n') i += 1;
        out += '\\n';
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }

  // Step B: Remove trailing commas before } or ] outside strings.
  let noTrailing = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < out.length; i += 1) {
    const ch = out[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      noTrailing += ch;
    } else {
      if (ch === '"') {
        inString = true;
        noTrailing += ch;
      } else if (ch === ',') {
        let j = i + 1;
        while (j < out.length && /\s/.test(out[j])) j += 1;
        if (out[j] === '}' || out[j] === ']') {
          continue;
        }
        noTrailing += ch;
      } else {
        noTrailing += ch;
      }
    }
  }

  return noTrailing;
}

function tryParseObject(text) {
  try {
    const parsed = JSON.parse(text);
    return { ok: true, value: parsed };
  } catch (err) {
    return { ok: false, error: err };
  }
}

function normalizeText(str) {
  return String(str ?? '').replace(/\r\n/g, '\n').trim();
}

function normalizeSuggestedActions(rawActions) {
  if (Array.isArray(rawActions)) {
    return rawActions
      .map((item) => normalizeText(item))
      .filter(Boolean)
      .slice(0, 3);
  }
  if (typeof rawActions === 'string') {
    return rawActions
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 3);
  }
  return [];
}

/**
 * Parses and validates an LLM response into normalized story turn fields.
 * @param {string} raw
 * @returns {{ok:true, data:{narrative:string, image_prompt:string, suggested_actions:string[]}} | {ok:false, error:string, raw:string}}
 */
export function parseLlmJson(raw) {
  const rawStr = String(raw ?? '');

  // 1. Trim and strip BOM
  const trimmed = rawStr.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Empty response', raw: rawStr };
  }

  // 2. Strip markdown code fences
  const unfenced = stripCodeFences(trimmed);

  // 3. Direct JSON.parse
  let parsed = null;
  const direct = tryParseObject(unfenced);
  if (direct.ok) {
    if (!direct.value || typeof direct.value !== 'object' || Array.isArray(direct.value)) {
      return { ok: false, error: 'Root JSON value must be an object', raw: rawStr };
    }
    parsed = direct.value;
  } else {
    // 4 & 5. Extract balanced {...} object and apply light repair if needed
    const normalizedQuotesFirst = unfenced.replace(/[\u201C\u201D]/g, '"');
    const candidates = [extractBalancedObject(unfenced)];
    if (normalizedQuotesFirst !== unfenced) {
      const alt = extractBalancedObject(normalizedQuotesFirst);
      if (alt && alt !== candidates[0]) candidates.push(alt);
    }

    const validCandidates = candidates.filter(Boolean);
    if (!validCandidates.length) {
      return { ok: false, error: 'No complete JSON object found', raw: rawStr };
    }

    let lastError = null;
    for (const extracted of validCandidates) {
      const fromExtracted = tryParseObject(extracted);
      if (fromExtracted.ok) {
        parsed = fromExtracted.value;
        break;
      }
      const repaired1 = tryParseObject(repairJsonText(extracted, false));
      if (repaired1.ok) {
        parsed = repaired1.value;
        break;
      }
      const repaired2 = tryParseObject(repairJsonText(extracted, true));
      if (repaired2.ok) {
        parsed = repaired2.value;
        break;
      }
      lastError = repaired2.error;
    }

    if (!parsed) {
      return {
        ok: false,
        error: lastError?.message || 'Invalid JSON',
        raw: rawStr,
      };
    }
  }

  // 6 & 7. Validate and normalize fields
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Root JSON value must be an object', raw: rawStr };
  }

  if (typeof parsed.narrative !== 'string') {
    return { ok: false, error: 'Missing narrative string', raw: rawStr };
  }
  const narrative = normalizeText(parsed.narrative);
  if (!narrative) {
    return { ok: false, error: 'Empty narrative', raw: rawStr };
  }

  const rawImagePrompt = parsed.image_prompt ?? parsed.imagePrompt ?? parsed.image;
  const image_prompt = typeof rawImagePrompt === 'string' ? normalizeText(rawImagePrompt) : '';

  const rawActions = parsed.suggested_actions ?? parsed.suggestions ?? parsed.actions;
  const suggested_actions = normalizeSuggestedActions(rawActions);

  return {
    ok: true,
    data: {
      narrative,
      image_prompt,
      suggested_actions,
    },
  };
}
