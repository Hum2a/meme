import { useMemo, useRef, useState } from "react";
import {
  STARTER_TEMPLATES,
  checkCaptionSafety,
  svgToDataUri,
  type ExportFormat,
} from "@meme/shared";
import {
  Bot,
  Check,
  Copy,
  Download,
  FileJson,
  LayoutGrid,
  MessageSquareText,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  Wand2,
} from "lucide-react";
import { useEditorStore } from "./store/editor";
import { MemeCanvas } from "./components/MemeCanvas";
import { Button } from "./components/ui/button";
import { exportCanvasToBlob } from "./lib/canvas-renderer";
import { cn } from "./lib/utils";

type TabId = "editor" | "templates" | "captions" | "agent";

const MCP_TOOLS_PREVIEW = [
  {
    name: "list_templates",
    desc: "List original/CC0 meme templates with normalized text-layer slots.",
  },
  {
    name: "validate_meme_document",
    desc: "Validate a versioned MemeDocument JSON payload (human/agent parity).",
  },
  {
    name: "generate_caption",
    desc: "Deterministic long-description lore-drop caption with no-personal-names check.",
  },
  {
    name: "estimate_ai_cost",
    desc: "Estimate spend before any paid AI generation call ($0 for deterministic).",
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("editor");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    templateId,
    width,
    height,
    layers,
    selectedLayerId,
    customBackgroundDataUrl,
    captionMode,
    captionText,
    selectTemplate,
    updateLayer,
    addLayer,
    removeLayer,
    selectLayer,
    setCustomBackground,
    setCaptionMode,
    setCaptionText,
    generateLoreCaption,
    toDocument,
  } = useEditorStore();

  const doc = useMemo(
    () => toDocument(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [templateId, width, height, layers, customBackgroundDataUrl, captionMode, captionText]
  );

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0] ?? null;
  const activeTemplate = STARTER_TEMPLATES.find((t) => t.id === templateId) ?? STARTER_TEMPLATES[0];

  const captionCheck = useMemo(
    () => checkCaptionSafety(captionText, "@unsolicited.lore.drops", captionMode),
    [captionText, captionMode]
  );

  const flash = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleDownload = async () => {
    setBusy(true);
    try {
      const blob = await exportCanvasToBlob(doc, exportFormat);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${activeTemplate.slug}-${Date.now()}.${exportFormat}`;
      a.click();
      URL.revokeObjectURL(url);
      flash(`Exported ${exportFormat.toUpperCase()} (${Math.round(blob.size / 1024)} KB)`);
    } catch {
      flash("Export failed — check image format.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyImage = async () => {
    setBusy(true);
    try {
      const blob = await exportCanvasToBlob(doc, "png");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      flash("Copied PNG to clipboard");
    } catch {
      flash("Clipboard image copy unavailable in this browser — use Export.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyJson = async () => {
    const cleanDoc = { ...doc, customBackgroundDataUrl: undefined };
    await navigator.clipboard.writeText(JSON.stringify(cleanDoc, null, 2));
    flash("Copied MemeDocument JSON");
  };

  const handleUploadBg = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setCustomBackground(reader.result);
        flash(`Loaded BYO image: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <Sparkles className="h-4.5 w-4.5 text-white" />
            </div>
            <div>
              <div className="font-bold tracking-tight text-sm sm:text-base flex items-center gap-2">
                meme.humza.website
                <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                  MVP
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block">
                30-second meme studio · Zero login · Human + AI Agent parity
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-xl border border-zinc-800">
            {(
              [
                { id: "editor", label: "Editor", icon: Wand2 },
                { id: "templates", label: "Templates", icon: LayoutGrid },
                { id: "captions", label: "Lore Mode", icon: MessageSquareText },
                { id: "agent", label: "Agent / MCP", icon: Bot },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer",
                  activeTab === id
                    ? "bg-zinc-800 text-white shadow-sm"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {statusMsg && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs font-medium flex items-center gap-2">
            <Check className="h-4 w-4 text-emerald-400" />
            {statusMsg}
          </div>
        )}

        {activeTab === "editor" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Template Rail */}
            <aside className="lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Original Templates
                </h2>
                <span className="text-[10px] font-mono text-emerald-400">CC0 / Original</span>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-2.5">
                {STARTER_TEMPLATES.map((tpl) => {
                  const active = tpl.id === templateId && !customBackgroundDataUrl;
                  return (
                    <button
                      key={tpl.id}
                      onClick={() => selectTemplate(tpl.id)}
                      className={cn(
                        "group flex items-center gap-3 p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                        active
                          ? "bg-indigo-500/10 border-indigo-500/50 text-white"
                          : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 text-zinc-300"
                      )}
                    >
                      <img
                        src={svgToDataUri(tpl.artworkSvg)}
                        alt={tpl.name}
                        className="h-12 w-12 rounded-lg object-cover border border-zinc-800 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{tpl.name}</div>
                        <div className="text-[11px] text-zinc-500 capitalize">
                          {tpl.category} · {tpl.width}×{tpl.height}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadBg}
                  className="hidden"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload BYO Image (Local Only)
                </Button>
                {customBackgroundDataUrl && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full text-rose-300"
                    onClick={() => setCustomBackground(undefined)}
                  >
                    Clear custom image
                  </Button>
                )}
              </div>
            </aside>

            {/* Center Canvas Preview */}
            <section className="lg:col-span-5 flex flex-col items-center gap-4">
              <div className="w-full max-w-[560px]">
                <MemeCanvas doc={doc} />
              </div>

              {/* Export Bar */}
              <div className="w-full max-w-[560px] flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800">
                <div className="flex items-center gap-1.5">
                  {(["png", "jpeg", "webp"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => setExportFormat(fmt)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-mono uppercase cursor-pointer transition-colors",
                        exportFormat === fmt
                          ? "bg-indigo-600 text-white"
                          : "bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800"
                      )}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleCopyImage} disabled={busy}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                  <Button variant="primary" size="sm" onClick={handleDownload} disabled={busy}>
                    <Download className="h-3.5 w-3.5" />
                    Export {exportFormat.toUpperCase()}
                  </Button>
                </div>
              </div>
              <p className="text-[11px] text-zinc-500 text-center">
                No account required · No watermark · Rendered locally in your browser ($0 server cost)
              </p>
            </section>

            {/* Right Layer Inspector */}
            <aside className="lg:col-span-4 space-y-4 p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Text Layers ({layers.length})
                </h2>
                <Button variant="secondary" size="sm" onClick={addLayer}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Layer
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {layers.map((l, idx) => (
                  <button
                    key={l.id}
                    onClick={() => selectLayer(l.id)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs border cursor-pointer transition-colors",
                      selectedLayer?.id === l.id
                        ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-100"
                        : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    Layer {idx + 1}
                  </button>
                ))}
              </div>

              {selectedLayer && (
                <div className="space-y-3.5 pt-2 border-t border-zinc-800">
                  <div>
                    <label className="text-[11px] font-medium text-zinc-400 block mb-1.5">
                      Caption Text
                    </label>
                    <textarea
                      rows={3}
                      value={selectedLayer.text}
                      onChange={(e) =>
                        updateLayer(selectedLayer.id, { text: e.target.value })
                      }
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">
                        Font Size ({Math.round(selectedLayer.fontSize * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0.02}
                        max={0.14}
                        step={0.005}
                        value={selectedLayer.fontSize}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            fontSize: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">
                        Outline ({selectedLayer.strokeWidth}px)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={12}
                        step={1}
                        value={selectedLayer.strokeWidth}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            strokeWidth: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">
                        Horizontal ({Math.round(selectedLayer.x * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={0.9}
                        step={0.01}
                        value={selectedLayer.x}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            x: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">
                        Vertical ({Math.round(selectedLayer.y * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0.06}
                        max={0.94}
                        step={0.01}
                        value={selectedLayer.y}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, {
                            y: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                        <input
                          type="color"
                          value={selectedLayer.fill}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { fill: e.target.value })
                          }
                          className="h-6 w-6 rounded bg-transparent border border-zinc-700 cursor-pointer"
                        />
                        Fill
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                        <input
                          type="color"
                          value={selectedLayer.stroke}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { stroke: e.target.value })
                          }
                          className="h-6 w-6 rounded bg-transparent border border-zinc-700 cursor-pointer"
                        />
                        Stroke
                      </label>
                      <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedLayer.uppercase}
                          onChange={(e) =>
                            updateLayer(selectedLayer.id, { uppercase: e.target.checked })
                          }
                          className="accent-indigo-500"
                        />
                        CAPS
                      </label>
                    </div>
                    {layers.length > 1 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-400 hover:text-rose-300"
                        onClick={() => removeLayer(selectedLayer.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-zinc-800 flex items-center justify-between">
                <span className="text-[11px] text-zinc-500">Same schema for humans &amp; agents</span>
                <Button variant="ghost" size="sm" onClick={handleCopyJson}>
                  <FileJson className="h-3.5 w-3.5" />
                  Copy JSON
                </Button>
              </div>
            </aside>
          </div>
        )}

        {activeTab === "templates" && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Original &amp; CC0 Template Catalogue</h1>
              <p className="text-sm text-zinc-400 mt-1">
                Zero ripped franchise stills or watermarks. Every starter template is original parametric SVG artwork with full license metadata (PRJ-4178).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {STARTER_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-2xl overflow-hidden bg-zinc-900/70 border border-zinc-800 flex flex-col"
                >
                  <div className="aspect-square bg-zinc-950 p-3 flex items-center justify-center">
                    <img
                      src={svgToDataUri(tpl.artworkSvg)}
                      alt={tpl.name}
                      className="max-h-full max-w-full rounded-xl"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-sm">{tpl.name}</h3>
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                          {tpl.license}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1">{tpl.description}</p>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      className="w-full"
                      onClick={() => {
                        selectTemplate(tpl.id);
                        setActiveTab("editor");
                      }}
                    >
                      Use Template
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === "captions" && (
          <div className="max-w-3xl mx-auto space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">
                  Long-Description Algorithm Mode
                </h1>
                <p className="text-sm text-zinc-400 mt-1">
                  Built for <span className="font-mono text-indigo-300">@unsolicited.lore.drops</span> — free deterministic draft + no-personal-names guardrail (PRJ-5306).
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={generateLoreCaption}>
                <Sparkles className="h-3.5 w-3.5" />
                Draft from Meme ($0)
              </Button>
            </div>

            <div className="flex items-center gap-2">
              {(["short", "long-lore-drop"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setCaptionMode(m)}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer",
                    captionMode === m
                      ? "bg-indigo-500/15 border-indigo-400/50 text-indigo-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400"
                  )}
                >
                  {m === "short" ? "Short Caption" : "Long Lore Drop (Algorithm Mode)"}
                </button>
              ))}
            </div>

            <textarea
              rows={10}
              value={captionText}
              onChange={(e) => setCaptionText(e.target.value)}
              className="w-full rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 text-sm text-zinc-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
            />

            <div
              className={cn(
                "p-4 rounded-2xl border flex items-start gap-3 text-xs",
                captionCheck.ok
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                  : "bg-rose-500/10 border-rose-500/30 text-rose-200"
              )}
            >
              {captionCheck.ok ? (
                <ShieldCheck className="h-5 w-5 text-emerald-400 shrink-0" />
              ) : (
                <TriangleAlert className="h-5 w-5 text-rose-400 shrink-0" />
              )}
              <div className="space-y-1 flex-1">
                <div className="font-semibold flex items-center justify-between">
                  <span>
                    {captionCheck.ok
                      ? "Ready for @unsolicited.lore.drops"
                      : "Blocked by safety check"}
                  </span>
                  <span className="font-mono opacity-80">
                    {captionCheck.characterCount} / {captionCheck.maxCharacters} chars
                  </span>
                </div>
                {captionCheck.warnings.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-0.5">
                    {captionCheck.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="opacity-85">No personal names detected. Within Instagram caption limits.</p>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(captionText);
                  flash("Caption copied to clipboard");
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Caption
              </Button>
            </div>
          </div>
        )}

        {activeTab === "agent" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Human / Agent Parity &amp; MCP</h1>
                <p className="text-sm text-zinc-400 mt-1">
                  Every meme in the web editor is represented by the exact same versioned JSON schema accepted by <code className="font-mono text-indigo-300">POST /api/v1/memes/validate</code>.
                </p>
              </div>
              <div className="space-y-2.5">
                {MCP_TOOLS_PREVIEW.map((tool) => (
                  <div
                    key={tool.name}
                    className="p-3.5 rounded-xl bg-zinc-900/70 border border-zinc-800"
                  >
                    <div className="font-mono text-xs font-semibold text-indigo-300">
                      {tool.name}
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">{tool.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Live MemeDocument JSON (v1)
                </h2>
                <Button variant="secondary" size="sm" onClick={handleCopyJson}>
                  <Copy className="h-3.5 w-3.5" />
                  Copy JSON
                </Button>
              </div>
              <pre className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-emerald-300 overflow-auto max-h-[520px]">
                {JSON.stringify(
                  { ...doc, customBackgroundDataUrl: doc.customBackgroundDataUrl ? "[BYO data URL omitted]" : undefined },
                  null,
                  2
                )}
              </pre>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
