import React, { useRef, useState, useEffect } from "react";
import { Camera, Image as ImageIcon, Undo2, Trash2, CheckCircle2, Sparkles, Loader2, Lightbulb, ChevronDown, ChevronUp } from "lucide-react";
import "katex/dist/katex.min.css";
import katex from "katex";

const EMPTY_STROKES = [];
const COUNT_OPTIONS = [1, 2, 3, 4, 5];
const DIFFICULTY_OPTIONS = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];

function SafeMath({ expression, fallback = "" }) {
  const safeFallback =
    typeof fallback === "string"
      ? fallback
      : fallback == null
        ? ""
        : String(fallback);

  if (typeof expression !== "string" || !expression.trim()) {
    return (
      <div style={{ whiteSpace: "pre-wrap", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
        {safeFallback || "Problem unavailable. Please try snapping the photo again."}
      </div>
    );
  }

  let html = null;
  try {
    html = katex.renderToString(expression, {
      displayMode: true,
      throwOnError: true,
    });
  } catch {
    html = null;
  }

  if (html !== null) {
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
  }

  return (
    <div style={{ whiteSpace: "pre-wrap", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
      {safeFallback || expression}
    </div>
  );
}

export default function App() {
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);

  const [count, setCount] = useState(1);
  const [difficulty, setDifficulty] = useState("medium");
  const [includeHints, setIncludeHints] = useState(true);

  const [topic, setTopic] = useState("");
  const [problems, setProblems] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [strokesByQuestion, setStrokesByQuestion] = useState({});
  const [currentStroke, setCurrentStroke] = useState([]);
  const [feedbackByQuestion, setFeedbackByQuestion] = useState({});
  const [hintOpenByQuestion, setHintOpenByQuestion] = useState({});
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");

  const currentProblem = problems[activeIndex] || null;
  const strokes = strokesByQuestion[activeIndex] || EMPTY_STROKES;
  const feedback = feedbackByQuestion[activeIndex] || null;
  const showHint = Boolean(hintOpenByQuestion[activeIndex]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, rect.width, rect.height);

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3;

    const drawPath = (points) => {
      if (points.length === 0) return;
      if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.stroke();
    };

    strokes.forEach(drawPath);
    if (currentStroke.length > 0) drawPath(currentStroke);
  }, [strokes, currentStroke]);

  const getPoint = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    setCurrentStroke([getPoint(e)]);
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current) return;
    setCurrentStroke((prev) => [...prev, getPoint(e)]);
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (currentStroke.length > 0) {
      const strokeToSave = currentStroke;
      setStrokesByQuestion((prev) => ({
        ...prev,
        [activeIndex]: [...(prev[activeIndex] || []), strokeToSave],
      }));
      setCurrentStroke([]);
    }
  };

  const compressImage = (file) =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1280;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const off = document.createElement("canvas");
          off.width = width;
          off.height = height;
          off.getContext("2d").drawImage(img, 0, 0, width, height);
          resolve(off.toDataURL("image/jpeg", 0.8));
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setFeedbackByQuestion({});
    setHintOpenByQuestion({});
    setStrokesByQuestion({});
    setCurrentStroke([]);
    setActiveIndex(0);
    setLoading(
      count === 1
        ? "Reading photo & generating new problem..."
        : `Reading photo & generating ${count} problems...`
    );

    try {
      const imageBase64 = await compressImage(file);
      const res = await fetch("/api/math", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate",
          imageBase64,
          count,
          difficulty,
          includeHints,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Failed to generate problem");

      const nextProblems = Array.isArray(data.problems)
        ? data.problems
        : data.problem_latex || data.problem_text
          ? [data]
          : [];
      if (nextProblems.length === 0) {
        throw new Error("No practice problems were returned. Please try another photo.");
      }

      setTopic(typeof data.topic === "string" ? data.topic : "");
      setProblems(nextProblems);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading("");
      e.target.value = "";
    }
  };

  const handleCheckWork = async () => {
    if (!currentProblem || strokes.length === 0) return;
    setError("");
    const questionIndex = activeIndex;
    setLoading("Checking your handwritten steps...");

    try {
      const imageBase64 = canvasRef.current.toDataURL("image/png");
      const res = await fetch("/api/math", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "check",
          imageBase64,
          problemLatex:
            typeof currentProblem.problem_latex === "string"
              ? currentProblem.problem_latex
              : String(currentProblem.problem_text || ""),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Failed to check work");
      setFeedbackByQuestion((prev) => ({
        ...prev,
        [questionIndex]: data,
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading("");
    }
  };

  const handleSelectQuestion = (idx) => {
    if (idx === activeIndex) return;
    isDrawingRef.current = false;
    setCurrentStroke([]);
    setError("");
    setActiveIndex(idx);
  };

  const handleUndo = () => {
    setStrokesByQuestion((prev) => ({
      ...prev,
      [activeIndex]: (prev[activeIndex] || []).slice(0, -1),
    }));
  };

  const handleClear = () => {
    setStrokesByQuestion((prev) => ({
      ...prev,
      [activeIndex]: [],
    }));
    setFeedbackByQuestion((prev) => {
      const next = { ...prev };
      delete next[activeIndex];
      return next;
    });
  };

  const toggleHint = () => {
    setHintOpenByQuestion((prev) => ({
      ...prev,
      [activeIndex]: !prev[activeIndex],
    }));
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "20px 16px 40px", fontFamily: "system-ui, -apple-system, sans-serif", color: "#0f172a" }}>
      <header style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: "#0f172a" }}>Math Snap</h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            onClick={() => galleryInputRef.current?.click()}
            disabled={!!loading}
            style={{
              display: "flex", alignItems: "center", gap: 6,
              background: "#fff", color: "#0f172a", border: "1px solid #cbd5e1",
              borderRadius: 12, padding: "10px 12px", fontSize: 14, fontWeight: 600,
              cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.6 : 1,
            }}
          >
            <ImageIcon size={17} /> Upload Gallery
          </button>
          <button
            onClick={() => cameraInputRef.current?.click()}
            disabled={!!loading}
            style={{
              display: "flex", alignItems: "center", gap: 6,
              background: "#0f172a", color: "#fff", border: "none",
              borderRadius: 12, padding: "10px 14px", fontSize: 14, fontWeight: 600,
              cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.6 : 1,
            }}
          >
            <Camera size={18} /> Snap Problem
          </button>
        </div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoUpload}
          style={{ display: "none" }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoUpload}
          style={{ display: "none" }}
        />
      </header>

      <section
        style={{
          background: "#fff",
          color: "#0f172a",
          border: "1px solid #e2e8f0",
          borderRadius: 16,
          padding: "12px 14px",
          marginBottom: 16,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>Questions</span>
          <div style={{ display: "flex", gap: 6 }}>
            {COUNT_OPTIONS.map((num) => {
              const selected = count === num;
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => setCount(num)}
                  disabled={!!loading}
                  aria-pressed={selected}
                  style={{
                    minWidth: 34,
                    height: 32,
                    borderRadius: 8,
                    border: selected ? "1px solid #0f172a" : "1px solid #cbd5e1",
                    background: selected ? "#0f172a" : "#fff",
                    color: selected ? "#fff" : "#0f172a",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: loading ? "not-allowed" : "pointer",
                  }}
                >
                  {num}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>Difficulty</span>
          <div style={{ display: "flex", gap: 6 }}>
            {DIFFICULTY_OPTIONS.map((opt) => {
              const selected = difficulty === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDifficulty(opt.value)}
                  disabled={!!loading}
                  aria-pressed={selected}
                  style={{
                    padding: "6px 11px",
                    borderRadius: 8,
                    border: selected ? "1px solid #2563eb" : "1px solid #cbd5e1",
                    background: selected ? "#2563eb" : "#fff",
                    color: selected ? "#fff" : "#0f172a",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: loading ? "not-allowed" : "pointer",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
            color: "#334155",
            cursor: loading ? "not-allowed" : "pointer",
            userSelect: "none",
          }}
        >
          <input
            type="checkbox"
            checked={includeHints}
            disabled={!!loading}
            onChange={(e) => setIncludeHints(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: "#0f172a", cursor: loading ? "not-allowed" : "pointer" }}
          />
          Include hints
        </label>
      </section>

      {loading && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: 12, background: "#e0f2fe", color: "#0c4a6e", borderRadius: 12, marginBottom: 16, fontSize: 14 }}>
          <Loader2 size={18} /> {loading}
        </div>
      )}

      {error && (
        <div style={{ padding: 12, background: "#fee2e2", color: "#991b1b", borderRadius: 12, marginBottom: 16, fontSize: 14 }}>
          {error}
        </div>
      )}

      {currentProblem ? (
        <div style={{ background: "#fff", color: "#0f172a", border: "1px solid #e2e8f0", borderRadius: 16, padding: 16, marginBottom: 16 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }} role="tablist" aria-label="Practice questions">
            {problems.map((_, idx) => {
              const isActive = idx === activeIndex;
              const isDone = Boolean(feedbackByQuestion[idx]?.is_correct);
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectQuestion(idx)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "6px 12px",
                    borderRadius: 999,
                    border: isActive ? "1px solid #0f172a" : "1px solid #cbd5e1",
                    background: isActive ? "#0f172a" : isDone ? "#dcfce7" : "#f8fafc",
                    color: isActive ? "#fff" : isDone ? "#166534" : "#0f172a",
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Q{idx + 1}
                  {isDone && <CheckCircle2 size={13} color={isActive ? "#86efac" : "#16a34a"} />}
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b", textTransform: "uppercase", marginBottom: 8 }}>
            {currentProblem.topic || topic}
          </div>
          <div style={{ fontSize: 18, overflowX: "auto", color: "#0f172a" }}>
            <SafeMath expression={currentProblem.problem_latex} fallback={currentProblem.problem_text} />
          </div>
          {currentProblem.hint && (
            <div style={{ marginTop: 12 }}>
              <button
                type="button"
                onClick={toggleHint}
                aria-expanded={showHint}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  background: "#f0f9ff",
                  border: "1px solid #bae6fd",
                  borderRadius: 8,
                  color: "#0369a1",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  padding: "6px 10px",
                }}
              >
                <Lightbulb size={15} />
                {showHint ? "Hide Hint" : "Show Hint"}
                {showHint ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {showHint && (
                <div
                  style={{
                    marginTop: 8,
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "#f0f9ff",
                    border: "1px solid #bae6fd",
                    color: "#0c4a6e",
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}
                >
                  {currentProblem.hint}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div style={{ background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 16, padding: 28, textAlign: "center", marginBottom: 16, color: "#64748b", fontSize: 14 }}>
          Choose your options above, then tap <strong>Snap Problem</strong> or <strong>Upload Gallery</strong> to generate practice problems.
        </div>
      )}

      <div style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>
            {currentProblem ? `Write your steps for Q${activeIndex + 1} below` : "Write your steps below"}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={handleUndo}
              disabled={strokes.length === 0}
              style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a", fontSize: 13, cursor: strokes.length === 0 ? "not-allowed" : "pointer", opacity: strokes.length === 0 ? 0.5 : 1 }}
            >
              <Undo2 size={15} /> Undo
            </button>
            <button
              onClick={handleClear}
              disabled={strokes.length === 0}
              style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a", fontSize: 13, cursor: strokes.length === 0 ? "not-allowed" : "pointer", opacity: strokes.length === 0 ? 0.5 : 1 }}
            >
              <Trash2 size={15} /> Clear
            </button>
          </div>
        </div>

        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            width: "100%",
            height: 360,
            border: "1px solid #cbd5e1",
            borderRadius: 16,
            touchAction: "none",
            background: "#fff",
            display: "block",
          }}
        />
      </div>

      <button
        onClick={handleCheckWork}
        disabled={!currentProblem || strokes.length === 0 || !!loading}
        style={{
          width: "100%",
          padding: 14,
          borderRadius: 12,
          border: "none",
          background: currentProblem && strokes.length > 0 ? "#2563eb" : "#94a3b8",
          color: "#fff",
          fontSize: 16,
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          cursor: !currentProblem || strokes.length === 0 || !!loading ? "not-allowed" : "pointer",
        }}
      >
        <Sparkles size={18} /> Check My Work
      </button>

      {feedback && (
        <div
          style={{
            marginTop: 16,
            padding: 16,
            borderRadius: 16,
            background: feedback.is_correct ? "#dcfce7" : "#fef3c7",
            border: `1px solid ${feedback.is_correct ? "#86efac" : "#fde68a"}`,
            color: "#0f172a",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, marginBottom: 6 }}>
            <CheckCircle2 size={18} color={feedback.is_correct ? "#16a34a" : "#d97706"} />
            {feedback.is_correct ? "Correct!" : "Almost there — check this step:"}
          </div>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>{feedback.feedback}</p>
        </div>
      )}
    </div>
  );
}
