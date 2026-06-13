import { Immutable, PanelExtensionContext, Topic } from "@foxglove/extension";
import { ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

// ─── DATA MODEL ────────────────────────────────────────────────────────────
type Annotation = {
  id: number;             // Unique ID for the checkbox system
  eventName: string;
  topic: string;
  startTime: number;      
  startTimeISO: string;   
  endTime: number;        
  endTimeISO: string;     
};

function timeToNanos(t: { sec: number; nsec: number }): number {
  return t.sec * 1_000_000_000 + t.nsec;
}

function padLeft(value: string, length: number, char = "0"): string {
  return value.length >= length ? value : char.repeat(length - value.length) + value;
}

function formatRelative(ns: number, base: number): string {
  const totalSec = (ns - base) / 1_000_000_000;
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec - minutes * 60;
  return `${minutes}:${padLeft(seconds.toFixed(3), 6, "0")}`;
}

// ─── PANEL COMPONENT ───────────────────────────────────────────────────────
function ExamplePanel({ context }: { context: PanelExtensionContext }): ReactElement {
  
  const [topics, setTopics] = useState<undefined | Immutable<Topic[]>>();
  const [renderDone, setRenderDone] = useState<(() => void) | undefined>();
  const [selectedTopic, setSelectedTopic] = useState<string>("");
  const [eventName, setEventName] = useState<string>("");
  
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set()); // Checkbox State

  // Timeline State
  const [recStart, setRecStart] = useState<number | undefined>();
  const [recEnd, setRecEnd] = useState<number | undefined>();
  const [currentTime, setCurrentTime] = useState<number | undefined>();
  const [startTime, setStartTime] = useState<number | undefined>();
  const [endTime, setEndTime] = useState<number | undefined>();

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<null | "start" | "end">(null);

  // ── FOXGLOVE SETUP ──
  useLayoutEffect(() => {
    context.onRender = (renderState, done) => {
      setRenderDone(() => done);
      setTopics(renderState.topics);

      if (renderState.startTime != undefined) setRecStart(timeToNanos(renderState.startTime));
      if (renderState.endTime != undefined) setRecEnd(timeToNanos(renderState.endTime));
      if (renderState.currentTime != undefined) setCurrentTime(timeToNanos(renderState.currentTime));
    };

    context.watch("topics");
    context.watch("currentFrame");
    context.watch("currentTime");
    context.watch("startTime");
    context.watch("endTime");
    context.subscribe([]);
  }, [context]);

  useEffect(() => { renderDone?.(); }, [renderDone]);

  useEffect(() => {
    if (recStart != undefined && recEnd != undefined && recEnd > recStart) {
      if (startTime == undefined) setStartTime(recStart + (recEnd - recStart) * 0.25);
      if (endTime == undefined) setEndTime(recStart + (recEnd - recStart) * 0.75);
    }
  }, [recStart, recEnd]);

  // ── DRAG MECHANISM ──
  useEffect(() => {
    function handlePointerMove(e: PointerEvent) {
      const which = dragRef.current;
      if (which == null) return;
      const track = trackRef.current;
      if (track == null || recStart == undefined || recEnd == undefined) return;

      const rect = track.getBoundingClientRect();
      let frac = (e.clientX - rect.left) / rect.width;
      frac = Math.min(1, Math.max(0, frac));

      const t = recStart + frac * (recEnd - recStart);

      if (which === "start") {
        setStartTime(endTime != undefined ? Math.min(t, endTime) : t);
      } else {
        setEndTime(startTime != undefined ? Math.max(t, startTime) : t);
      }
    }
    function handlePointerUp() { dragRef.current = null; }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [recStart, recEnd, startTime, endTime]);

  function startDrag(which: "start" | "end") {
    return (e: React.PointerEvent) => {
      e.preventDefault();
      dragRef.current = which;
    };
  }

  function timeToPercent(t: number | undefined): number {
    if (t == undefined || recStart == undefined || recEnd == undefined || recEnd <= recStart) return 0;
    const pct = ((t - recStart) / (recEnd - recStart)) * 100;
    return Math.min(100, Math.max(0, pct));
  }

  // ── BUTTON LOGIC ──
  function handleSetStart() {
    if (currentTime == undefined) return;
    setStartTime(currentTime);
  }

  function handleSetEnd() {
    if (currentTime == undefined) return;
    setEndTime(currentTime);
  }

  function handleSaveAnnotation() {
    if (selectedTopic === "" || startTime == undefined || endTime == undefined) {
      alert("Please select a topic and set a start/end span on the timeline.");
      return;
    }
    
    const finalName = eventName !== "" ? eventName : `event_${annotations.length}/${selectedTopic.replace(/^\//, "")}`;
    const newId = Date.now();

    const newAnnotation: Annotation = {
      id: newId,
      eventName: finalName,
      topic: selectedTopic,
      startTime,
      startTimeISO: new Date(startTime / 1_000_000).toISOString(),
      endTime,
      endTimeISO: new Date(endTime / 1_000_000).toISOString(),
    };

    setAnnotations([...annotations, newAnnotation]);
    setSelectedIds(new Set(selectedIds).add(newId)); // Auto-check the box!
    setEventName("");
  }

  function toggleSelection(id: number) {
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  }

  // ── EXPORT LOGIC ──
  function triggerDownload(filename: string, data: object) {
    const jsonString = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleExportJSON() {
    const selected = annotations.filter(a => selectedIds.has(a.id));
    if (selected.length === 0) return alert("Select at least one annotation.");
    triggerDownload(`annotations_standard_${Date.now()}.json`, {
      exportedAt: new Date().toISOString(),
      totalAnnotations: selected.length,
      annotations: selected,
    });
  }

  function handleExportMCAPConfig() {
    const selected = annotations.filter(a => selectedIds.has(a.id));
    if (selected.length === 0) return alert("Select at least one annotation.");
    triggerDownload(`mcap_slicer_config_${Date.now()}.json`, {
      instructions: "Run this JSON through the Python MCAP Slicer script.",
      input_mcap: "YOUR_INPUT_FILE.mcap",
      output_mcap: "sliced_output.mcap",
      slice_windows: selected.map(ann => ({
        event_name: ann.eventName,
        target_topic: ann.topic,
        start_time_ns: ann.startTime,
        end_time_ns: ann.endTime
      }))
    });
  }

  const haveRange = recStart != undefined && recEnd != undefined && recEnd > recStart;
  const startPct = timeToPercent(startTime);
  const endPct = timeToPercent(endTime);
  const currentPct = timeToPercent(currentTime);

  // ── UI (JSX) ─────────────────────────────────────────────────────────────
  return (
    <div style={{ padding: "1rem", fontFamily: "sans-serif", height: "100%", boxSizing: "border-box", overflowY: "auto", display: "flex", flexDirection: "column", userSelect: "none" }}>
      <h2 style={{ marginBottom: "1rem" }}>Ultimate Annotator — Timeline & MCAP</h2>

      <div style={{ marginBottom: "1rem" }}>
        <label style={{ display: "block", marginBottom: "0.3rem", fontWeight: "bold" }}>Select Topic</label>
        <select value={selectedTopic} onChange={(e) => { setSelectedTopic(e.target.value); setEventName(""); }} style={{ width: "100%", padding: "0.3rem" }}>
          <option value="">-- Select a topic --</option>
          {(topics ?? []).map((topic) => (
            <option key={topic.name} value={topic.name}>{topic.name} ({topic.schemaName})</option>
          ))}
        </select>
      </div>

      <div style={{ marginBottom: "0.5rem", fontWeight: "bold" }}>Event span</div>
      {!haveRange ? (
        <div style={{ padding: "1.5rem", textAlign: "center", color: "#888", border: "1px dashed #555", borderRadius: "6px", marginBottom: "1rem" }}>
          No recording loaded — open an MCAP file to see the timeline.
        </div>
      ) : (
        <>
          <div ref={trackRef} style={{ position: "relative", width: "100%", height: "56px", backgroundColor: "#2a2a2a", border: "1px solid #444", borderRadius: "6px", marginBottom: "0.4rem" }}>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%`, backgroundColor: "rgba(51, 136, 255, 0.25)", borderLeft: "1px solid rgba(51,136,255,0.6)", borderRight: "1px solid rgba(51,136,255,0.6)" }} />
            
            {currentTime != undefined && (
              <div style={{ position: "absolute", top: 0, bottom: 0, left: `${currentPct}%`, width: "2px", backgroundColor: "#ffd54a", transform: "translateX(-1px)", pointerEvents: "none" }}>
                <div style={{ position: "absolute", top: "-6px", left: "-4px", width: 0, height: 0, borderLeft: "5px solid transparent", borderRight: "5px solid transparent", borderTop: "6px solid #ffd54a" }} />
              </div>
            )}

            <div onPointerDown={startDrag("start")} style={{ position: "absolute", top: 0, bottom: 0, left: `${startPct}%`, width: "12px", transform: "translateX(-6px)", backgroundColor: "#2a7", borderRadius: "3px", cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ width: "2px", height: "40%", backgroundColor: "rgba(255,255,255,0.7)" }} />
            </div>

            <div onPointerDown={startDrag("end")} style={{ position: "absolute", top: 0, bottom: 0, left: `${endPct}%`, width: "12px", transform: "translateX(-6px)", backgroundColor: "#e74", borderRadius: "3px", cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ width: "2px", height: "40%", backgroundColor: "rgba(255,255,255,0.7)" }} />
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "#888", marginBottom: "1rem" }}>
            <span>0:00.000</span>
            <span>{formatRelative(recEnd, recStart)}</span>
          </div>
        </>
      )}

      <div style={{ marginBottom: "1rem", fontSize: "0.85rem" }}>
        <div>Start: <span style={{ color: "#2a7" }}>{startTime != undefined && haveRange ? `${formatRelative(startTime, recStart)} (${new Date(startTime / 1_000_000).toISOString()})` : "not set"}</span></div>
        <div>End: <span style={{ color: "#e74" }}>{endTime != undefined && haveRange ? `${formatRelative(endTime, recStart)} (${new Date(endTime / 1_000_000).toISOString()})` : "not set"}</span></div>
        <div style={{ color: "#888" }}>Playhead: {currentTime != undefined && haveRange ? formatRelative(currentTime, recStart) : "—"}</div>
      </div>

      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        <button onClick={handleSetStart} style={{ flex: 1, padding: "0.5rem", backgroundColor: "#2a7", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}>Set Start to Playhead</button>
        <button onClick={handleSetEnd} style={{ flex: 1, padding: "0.5rem", backgroundColor: "#e74", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}>Set End to Playhead</button>
      </div>

      <div style={{ marginBottom: "1rem" }}>
        <label style={{ display: "block", marginBottom: "0.3rem", fontWeight: "bold" }}>Event Name (Use identical names to link sensors)</label>
        <input type="text" value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="auto-named on save if left blank" style={{ width: "100%", padding: "0.3rem", boxSizing: "border-box" }} />
      </div>

      <button onClick={handleSaveAnnotation} style={{ width: "100%", padding: "0.5rem", backgroundColor: "#338", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", marginBottom: "0.5rem", fontWeight: "bold" }}>
        Save Annotation
      </button>

      {/* CHECKBOX LIST */}
      <div style={{ flex: 1, overflowY: "auto", borderTop: "1px solid #444", paddingTop: "1rem" }}>
        <h3 style={{ marginBottom: "0.5rem" }}>Saved Annotations ({annotations.length})</h3>
        {annotations.length === 0 ? (
          <p style={{ color: "#888", fontSize: "0.85rem" }}>No annotations yet. Drag the timeline and click Save!</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {annotations.map((ann) => (
              <div key={ann.id} style={{ display: "flex", alignItems: "center", gap: "0.8rem", padding: "0.5rem", backgroundColor: "#1e1e1e", border: "1px solid #444", borderRadius: "4px", fontSize: "0.85rem" }}>
                <input 
                  type="checkbox" 
                  checked={selectedIds.has(ann.id)} 
                  onChange={() => toggleSelection(ann.id)} 
                  style={{ transform: "scale(1.3)", cursor: "pointer", margin: "0 0.5rem" }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: "bold", fontSize: "0.9rem" }}>{ann.eventName}</div>
                  <div style={{ color: "#aaa", marginBottom: "0.2rem" }}>Topic: {ann.topic}</div>
                  <div><span style={{ color: "#2a7", fontWeight: "bold" }}>Start:</span> {ann.startTimeISO.split('T')[1]}</div>
                  <div><span style={{ color: "#e74", fontWeight: "bold" }}>End:</span> {ann.endTimeISO.split('T')[1]}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* DUAL EXPORT BUTTONS */}
      <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid #444" }}>
        <button onClick={handleExportJSON} style={{ flex: 1, padding: "0.6rem", backgroundColor: "#555", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}>
          Export Standard JSON
        </button>
        <button onClick={handleExportMCAPConfig} style={{ flex: 1, padding: "0.6rem", backgroundColor: "#822", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}>
          Export MCAP Config
        </button>
      </div>
    </div>
  );
}

export function initExamplePanel(context: PanelExtensionContext): () => void {
  const root = createRoot(context.panelElement);
  root.render(<ExamplePanel context={context} />);
  return () => { root.unmount(); };
}