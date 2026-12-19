import React, { useRef, useState, useEffect } from "react";
import { Camera, Undo2, Trash2, CheckCircle2, Sparkles, Loader2, Lightbulb } from "lucide-react";
import "katex/dist/katex.min.css";
import katex from "katex";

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
  const fileInputRef = useRef(null);
  const canvasRef = useRef(null);
  const isDrawingRef = useRef(false);

  const [strokes, setStrokes] = useState([]);
  const [currentStroke, setCurrentStroke] = useState([]);
  const [problem, setProblem] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [showHint, setShowHint] = useState(false);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");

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
      setStrokes((prev) => [...prev, currentStroke]);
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
    setFeedback(null);
    setShowHint(false);
    setStrokes([]);
    setLoading("Reading photo & generating new problem...");

    try {
      const imageBase64 = await compressImage(file);
      const res = await fetch("/api/math", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "generate", imageBase64 }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Failed to generate problem");
      setProblem(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading("");
      e.target.value = "";
    }
  };

  const handleCheckWork = async () => {
    if (!problem || strokes.length === 0) return;
    setError("");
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
            typeof problem.problem_latex === "string"
              ? problem.problem_latex
              : String(problem.problem_text || ""),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "Failed to check work");
      setFeedback(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading("");
    }
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", padding: "20px 16px 40px", fontFamily: "system-ui, -apple-system, sans-serif", color: "#0f172a" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: "#0f172a" }}>Math Snap</h1>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={!!loading}
          style={{
            display: "flex", alignItems: "center", gap: 6,
            background: "#0f172a", color: "#fff", border: "none",
            borderRadius: 12, padding: "10px 14px", fontSize: 14, fontWeight: 600, cursor: "pointer"
          }}
        >
          <Camera size={18} /> Snap Problem
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoUpload}
          style={{ display: "none" }}
        />
      </header>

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

      {problem ? (
        <div style={{ background: "#fff", color: "#0f172a", border: "1px solid #e2e8f0", borderRadius: 16, padding: 16, marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#64748b", textTransform: "uppercase", marginBottom: 8 }}>
            {problem.topic}
          </div>
          <div style={{ fontSize: 18, overflowX: "auto" }}>
            <SafeMath expression={problem.problem_latex} fallback={problem.problem_text} />
          </div>
          {problem.hint && (
            <div style={{ marginTop: 10 }}>
              <button
                onClick={() => setShowHint(!showHint)}
                style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "none", border: "none", color: "#0284c7", fontSize: 13, fontWeight: 600, cursor: "pointer", padding: 0 }}
              >
                <Lightbulb size={15} /> {showHint ? "Hide Hint" : "Show Hint"}
              </button>
              {showHint && <p style={{ fontSize: 13, color: "#334155", marginTop: 6 }}>{problem.hint}</p>}
            </div>
          )}
        </div>
      ) : (
        <div style={{ background: "#fff", border: "1px dashed #cbd5e1", borderRadius: 16, padding: 28, textAlign: "center", marginBottom: 16, color: "#64748b", fontSize: 14 }}>
          Tap <strong>Snap Problem</strong> to take a photo of a worksheet equation and generate a new practice problem.
        </div>
      )}

      <div style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "#475569" }}>Write your steps below</span>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => setStrokes((prev) => prev.slice(0, -1))}
              disabled={strokes.length === 0}
              style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 10px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a", fontSize: 13, cursor: strokes.length === 0 ? "not-allowed" : "pointer", opacity: strokes.length === 0 ? 0.5 : 1 }}
            >
              <Undo2 size={15} /> Undo
            </button>
            <button
              onClick={() => { setStrokes([]); setFeedback(null); }}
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
        disabled={!problem || strokes.length === 0 || !!loading}
        style={{
          width: "100%",
          padding: 14,
          borderRadius: 12,
          border: "none",
          background: problem && strokes.length > 0 ? "#2563eb" : "#94a3b8",
          color: "#fff",
          fontSize: 16,
          fontWeight: 600,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          cursor: "pointer",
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
