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

function normalizeProblem(item, fallbackTopic, includeHints) {
  if (!item || typeof item !== "object") return null;
  const rawEquation = item.problem_latex ?? item.equation ?? item.problem_text ?? "";
  const cleanLatex = toCleanLatex(rawEquation);
  const plainText = toPlainText(item.problem_text) || cleanLatex || toPlainText(rawEquation);
  if (!cleanLatex && !plainText) return null;

  return {
    topic: toPlainText(item.topic) || fallbackTopic,
    problem_latex: cleanLatex,
    problem_text: plainText,
    hint: includeHints ? toPlainText(item.hint) : "",
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { mode, imageBase64, problemLatex, count, difficulty, includeHints } = req.body || {};
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

    if (typeof imageBase64 !== "string" || !imageBase64.includes(",")) {
      return res.status(400).json({ error: "Invalid image data" });
    }

    const parsedCount = Number.parseInt(count, 10);
    const safeCount = Number.isFinite(parsedCount) ? Math.min(5, Math.max(1, parsedCount)) : 1;
    const allowedDifficulties = new Set(["easy", "medium", "hard"]);
    const rawDifficulty = typeof difficulty === "string" ? difficulty.trim().toLowerCase() : "medium";
    const safeDifficulty = allowedDifficulties.has(rawDifficulty) ? rawDifficulty : "medium";
    const safeIncludeHints = includeHints !== false;

    const difficultyGuide = {
      easy: "simpler numbers and fewer steps than the original problem",
      medium: "similar complexity and steps to the original problem",
      hard: "more challenging numbers or an extra step beyond the original problem",
    }[safeDifficulty];

    const hintInstruction = safeIncludeHints
      ? 'Include a concise, helpful "hint" string for each problem that guides the first step without giving away the answer.'
      : 'Set "hint" to an empty string "" for every problem.';

    const prompt =
      mode === "generate"
        ? `Read the math problem in this image. Identify the topic and generate ${safeCount} new, distinct, original practice problem${safeCount === 1 ? "" : "s"} testing the exact same concept with different numbers at "${safeDifficulty}" difficulty (${difficultyGuide}). ${hintInstruction} Return ONLY valid JSON with string values matching: {"topic": "...", "problems": [{"problem_latex": "...", "problem_text": "...", "hint": "..."}]}. Include exactly ${safeCount} item${safeCount === 1 ? "" : "s"} in "problems".`
        : `The student is solving: ${toPlainText(problemLatex)}. Look carefully at their handwritten steps in the image. Find the FIRST line where an error occurs, if any. Do NOT just give the final answer—explain the mistake and give a clear hint so they can fix it, or confirm if the entire solution is correct. Return ONLY valid JSON: {"is_correct": true, "feedback": "..."}`;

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
          generationConfig: { response_mime_type: "application/json" },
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
        .map((item) => normalizeProblem(item, topic, safeIncludeHints))
        .filter(Boolean)
        .slice(0, safeCount);

      if (problems.length === 0) {
        return res.status(502).json({
          error: "Could not read a valid problem from the model response. Please try another photo.",
        });
      }

      return res.status(200).json({
        topic,
        difficulty: safeDifficulty,
        includeHints: safeIncludeHints,
        problems,
      });
    }

    return res.status(200).json({
      is_correct: Boolean(parsed.is_correct),
      feedback: toPlainText(parsed.feedback) || "Could not generate feedback. Please try again.",
    });
  } catch (err) {
    res.status(500).json({ error: err.message || "Something went wrong." });
  }
}
