function toCleanLatex(value) {
  if (value == null) return "";

  let raw = "";
  if (typeof value === "string") {
    raw = value;
  } else if (typeof value === "number" || typeof value === "boolean") {
    raw = String(value);
  } else if (Array.isArray(value)) {
    raw = value.map(toCleanLatex).filter(Boolean).join(" \\\\ ");
  } else if (typeof value === "object") {
    raw = toCleanLatex(value.latex ?? value.equation ?? value.expression ?? value.text);
  }

  let cleaned = raw.trim();

  // Strip wrapping markdown code fences if present inside the field
  cleaned = cleaned
    .replace(/^```(?:latex|tex|math)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  // Strip common wrapping math delimiters so KaTeX displayMode renders cleanly
  if (cleaned.startsWith("$$") && cleaned.endsWith("$$") && cleaned.length > 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (cleaned.startsWith("\\[") && cleaned.endsWith("\\]") && cleaned.length > 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (cleaned.startsWith("\\(") && cleaned.endsWith("\\)") && cleaned.length > 4) {
    cleaned = cleaned.slice(2, -2).trim();
  } else if (
    cleaned.startsWith("$") &&
    cleaned.endsWith("$") &&
    cleaned.length > 2 &&
    !cleaned.slice(1, -1).includes("$")
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  return cleaned;
}

function toPlainText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(toPlainText).filter(Boolean).join("\n");
  if (typeof value === "object") {
    return toPlainText(value.text ?? value.problem_text ?? value.equation ?? value.latex);
  }
  return "";
}

function parseModelJson(rawText) {
  if (typeof rawText !== "string") return {};

  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const candidates = [stripped];
  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(stripped.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Try next candidate
    }
  }

  return {};
}

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "line",
  "rect",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "text",
  "tspan",
]);

const ALLOWED_SVG_ATTRS = new Set([
  "viewbox",
  "width",
  "height",
  "xmlns",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "d",
  "points",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "font-size",
  "font-family",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "transform",
  "dx",
  "dy",
  "rotate",
]);

const UNSAFE_SVG_VALUE_RE = /(?:javascript:|vbscript:|data:|expression\s*\(|@import|url\s*\(|https?:\/\/)/i;
const VALID_VIEWBOX_RE = /^-?\d+(?:\.\d+)?(?:\s+|,)-?\d+(?:\.\d+)?(?:\s+|,)\d+(?:\.\d+)?(?:\s+|,)\d+(?:\.\d+)?$/;

function sanitizeSvg(rawSvg) {
  if (typeof rawSvg !== "string") return "";
  let svg = rawSvg
    .trim()
    .replace(/^```(?:svg|xml|html)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const match = svg.match(/<svg\b[\s\S]*?<\/svg>/i);
  if (!match) return "";
  svg = match[0];

  // Strip comments, XML processing instructions, and unsafe block tags
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<(script|foreignObject|style|iframe|object|embed|link|meta|title|desc|defs|image|a|use|animate|animateTransform|set|feImage)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|foreignObject|style|iframe|object|embed|link|meta|image|use|animate|animateTransform|set|feImage)\b[^>]*\/?>/gi, "");

  let hasValidViewBox = false;
  const sanitizedTags = [];
  const tokenRe = /<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  let tok;
  while ((tok = tokenRe.exec(svg)) !== null) {
    if (tok[5] !== undefined) {
      // Escape any stray angle brackets in text nodes
      const text = tok[5].replace(/[<>]/g, "");
      if (text) sanitizedTags.push(text);
      continue;
    }

    const isClose = tok[1] === "/";
    const tag = tok[2].toLowerCase();
    const rawAttrs = tok[3] || "";
    const isSelfClose = tok[4] === "/";

    if (!ALLOWED_SVG_TAGS.has(tag)) continue;

    if (isClose) {
      sanitizedTags.push(`</${tag}>`);
      continue;
    }

    const cleanAttrs = [];
    const attrRe = /([a-zA-Z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let attr;
    while ((attr = attrRe.exec(rawAttrs)) !== null) {
      const name = attr[1].toLowerCase();
      const val = (attr[2] ?? attr[3] ?? attr[4] ?? "").trim();
      if (name.startsWith("on")) continue;
      if (!ALLOWED_SVG_ATTRS.has(name)) continue;
      if (UNSAFE_SVG_VALUE_RE.test(val)) continue;
      if (name === "viewbox") {
        if (!VALID_VIEWBOX_RE.test(val)) continue;
        hasValidViewBox = true;
        cleanAttrs.push(`viewBox="${val}"`);
        continue;
      }
      if (name === "xmlns") continue; // set canonically on <svg>
      const safeVal = val.replace(/"/g, "&quot;");
      cleanAttrs.push(`${name}="${safeVal}"`);
    }

    if (tag === "svg") {
      cleanAttrs.unshift('xmlns="http://www.w3.org/2000/svg"');
    }

    const attrStr = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(" ")}` : "";
    sanitizedTags.push(`<${tag}${attrStr}${isSelfClose ? " />" : ">"}`);
  }

  if (!hasValidViewBox) return "";
  const out = sanitizedTags.join("").trim();
  if (!out.startsWith("<svg") || !out.endsWith("</svg>")) return "";
  return out;
}

function normalizeStepBreakdown(raw) {
  if (!Array.isArray(raw)) return [];
  const allowedStatuses = new Set(["correct", "error", "tip"]);

  return raw
    .map((entry) => {
      if (typeof entry === "string") {
        const text = entry.trim();
        return text ? { step: text, status: "tip", note: "" } : null;
      }
      if (!entry || typeof entry !== "object") return null;
      const step = toPlainText(entry.step ?? entry.line ?? entry.expression ?? entry.work);
      const note = toPlainText(entry.note ?? entry.explanation ?? entry.detail ?? entry.reason);
      if (!step && !note) return null;
      const rawStatus = toPlainText(entry.status ?? entry.result).toLowerCase();
      const status = allowedStatuses.has(rawStatus) ? rawStatus : "tip";
      return { step: step || "Step", status, note };
    })
    .filter(Boolean)
    .slice(0, 20);
}

function normalizeProblem(item, fallbackTopic, includeHints, includeDiagrams) {
  if (!item || typeof item !== "object") return null;
  const rawEquation = item.problem_latex ?? item.equation ?? item.problem_text ?? "";
  const cleanLatex = toCleanLatex(rawEquation);
  const plainText = toPlainText(item.problem_text) || cleanLatex || toPlainText(rawEquation);
  if (!cleanLatex && !plainText) return null;

  return {
    topic: toPlainText(item.topic) || fallbackTopic,
    description: toPlainText(item.description),
    problem_latex: cleanLatex,
    problem_text: plainText,
    hint: includeHints ? toPlainText(item.hint) : "",
    diagram_svg: includeDiagrams ? sanitizeSvg(item.diagram_svg) : "",
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const {
      mode,
      imageBase64,
      problemLatex,
      problemDescription,
      count,
      extractAll,
      difficulty,
      includeHints,
      includeDiagrams,
    } = req.body || {};
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

    if (typeof imageBase64 !== "string" || !imageBase64.includes(",")) {
      return res.status(400).json({ error: "Invalid image data" });
    }

    const safeExtractAll = Boolean(extractAll);
    const parsedCount = Number.parseInt(count, 10);
    const safeCount = Number.isFinite(parsedCount) ? Math.min(20, Math.max(1, parsedCount)) : 1;
    const maxProblems = safeExtractAll ? 40 : safeCount;

    const allowedDifficulties = new Set(["easy", "medium", "hard"]);
    const rawDifficulty = typeof difficulty === "string" ? difficulty.trim().toLowerCase() : "medium";
    const safeDifficulty = allowedDifficulties.has(rawDifficulty) ? rawDifficulty : "medium";
    const safeIncludeHints = includeHints !== false;
    const safeIncludeDiagrams = Boolean(includeDiagrams);

    const difficultyGuide = {
      easy: "simpler numbers and fewer steps than the original problem",
      medium: "similar complexity and steps to the original problem",
      hard: "more challenging numbers or an extra step beyond the original problem",
    }[safeDifficulty];

    const hintInstruction = safeIncludeHints
      ? 'Include a concise, helpful "hint" string for each problem that guides the first step without giving away the answer.'
      : 'Set "hint" to an empty string "" for every problem.';

    const diagramInstruction = safeIncludeDiagrams
      ? 'When a problem involves geometry, graphs, shapes, triangles, angles, coordinate planes, or visual layout, include a clean minimal inline SVG string in "diagram_svg" using ONLY <svg viewBox="0 0 240 160"> with pure vector tags (g, path, line, rect, circle, ellipse, polygon, polyline, text, tspan), clear labels, dark strokes (#0f172a), and NO scripts, styles, images, links, or external URLs. Otherwise set "diagram_svg" to "".'
      : 'Set "diagram_svg" to an empty string "" for every problem.';

    const countInstruction = safeExtractAll
      ? `Extract EVERY distinct math problem visible on the worksheet image in reading order (up to ${maxProblems}), and for each one generate one parallel original practice problem testing the exact same concept with different numbers at "${safeDifficulty}" difficulty (${difficultyGuide}).`
      : `Read the math problem(s) in this image. Identify the topic and generate ${safeCount} new, distinct, original practice problem${safeCount === 1 ? "" : "s"} testing the exact same concept with different numbers at "${safeDifficulty}" difficulty (${difficultyGuide}). Include exactly ${safeCount} item${safeCount === 1 ? "" : "s"} in "problems".`;

    const prompt =
      mode === "generate"
        ? `${countInstruction} For every problem include a short plain-English "description" explaining what the student needs to find or do. ${hintInstruction} ${diagramInstruction} Keep strings concise so the full JSON is valid and complete. Return ONLY valid JSON matching: {"topic": "...", "problems": [{"topic": "...", "description": "...", "problem_latex": "...", "problem_text": "...", "hint": "...", "diagram_svg": ""}]}.`
        : `The student is solving: ${toPlainText(problemDescription) ? `${toPlainText(problemDescription)} — ` : ""}${toPlainText(problemLatex)}. Look carefully at their handwritten steps in the image. Find the FIRST line where an error occurs, if any. Do NOT just give a bare final answer—explain the mistake and give a clear coaching message, a complete final explanation, and a concise step-by-step breakdown. Return ONLY valid JSON matching: {"is_correct": true, "feedback": "...", "final_explanation": "...", "step_breakdown": [{"step": "...", "status": "correct", "note": "..."}]}. Allowed status values are "correct", "error", or "tip".`;

    const base64Data = imageBase64.split(",")[1];
    const mimeMatch = imageBase64.match(/data:(.*?);base64/);
    const mimeType = mimeMatch?.[1] || "image/jpeg";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: {
            response_mime_type: "application/json",
            maxOutputTokens: 8192,
          },
        }),
      }
    );

    const data = await response.json();
    if (!response.ok || data.error) {
      const apiError = data.error?.message || `Gemini API error (${response.status})`;
      return res.status(response.ok ? 500 : response.status).json({ error: apiError });
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = parseModelJson(text);

    if (mode === "generate") {
      const topic = toPlainText(parsed.topic) || "Practice Problem";
      const rawProblems = Array.isArray(parsed.problems)
        ? parsed.problems
        : parsed.problem_latex || parsed.equation || parsed.problem_text
          ? [parsed]
          : [];

      const problems = rawProblems
        .map((item) => normalizeProblem(item, topic, safeIncludeHints, safeIncludeDiagrams))
        .filter(Boolean)
        .slice(0, maxProblems);

      if (problems.length === 0) {
        return res.status(502).json({
          error: "Could not read a valid problem from the model response. Please try another photo.",
        });
      }

      return res.status(200).json({
        topic,
        difficulty: safeDifficulty,
        includeHints: safeIncludeHints,
        includeDiagrams: safeIncludeDiagrams,
        extractAll: safeExtractAll,
        problems,
      });
    }

    return res.status(200).json({
      is_correct: Boolean(parsed.is_correct),
      feedback: toPlainText(parsed.feedback) || "Could not generate feedback. Please try again.",
      final_explanation: toPlainText(parsed.final_explanation),
      step_breakdown: normalizeStepBreakdown(parsed.step_breakdown),
    });
  } catch (err) {
    res.status(500).json({ error: err.message || "Something went wrong." });
  }
}
