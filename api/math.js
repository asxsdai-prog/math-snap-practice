export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const { mode, imageBase64, problemLatex } = req.body;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

    const prompt =
      mode === "generate"
        ? `Read the math problem in this image. Identify the topic and generate ONE new, original practice problem testing the exact same concept with different numbers. Return ONLY valid JSON: {"topic": "...", "problem_latex": "...", "hint": "..."}`
        : `The student is solving: ${problemLatex}. Look carefully at their handwritten steps in the image. Find the FIRST line where an error occurs, if any. Do NOT just give the final answer—explain the mistake and give a clear hint so they can fix it, or confirm if the entire solution is correct. Return ONLY valid JSON: {"is_correct": true, "feedback": "..."}`;

    const base64Data = imageBase64.split(",")[1];
    const mimeType = imageBase64.match(/data:(.*?);base64/)[1];

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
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
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    res.status(200).json(JSON.parse(text));
  } catch (err) {
    res.status(500).json({ error: err.message || "Something went wrong." });
  }
}
