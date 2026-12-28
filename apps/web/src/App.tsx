import { useEffect, useMemo, useRef, useState } from "react";
import {
  ASPECT_PRESETS,
  DEFAULT_CROP_RECT,
  DEFAULT_IMAGE_ADJUSTMENTS,
  DEFAULT_IMAGE_MASK,
  FONT_OPTIONS,
  GRADIENT_PRESETS,
  ALL_TEMPLATES as STARTER_TEMPLATES,
  TEXT_EFFECT_PRESETS,
  buildInstagramDryRunPackage,
  checkCaptionSafety,
  svgToDataUri,
  type CropRect,
  type ExportFormat,
  type ImageAdjustments,
  type ImageMask,
  type TextAlign,
} from "@meme/shared";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  Grid,
  Images,
  Keyboard,
  LayoutGrid,
  Lock,
  LogIn,
  MessageSquareText,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trash2,
  TriangleAlert,
  Undo2,
  Unlock,
  Upload,
  Wand2,
} from "lucide-react";
import { useEditorStore } from "./store/editor";
import { MemeCanvas } from "./components/MemeCanvas";
import { AuthModal, type AuthUser } from "./components/AuthModal";
import { GalleryTab } from "./components/GalleryTab";
import { ShortcutModal } from "./components/ShortcutModal";
import { CommandPalette } from "./components/CommandPalette";
import { ThemeToggle } from "./components/ThemeToggle";
import { TemplateMarquee } from "./components/TemplateMarquee";
import { SpotlightCard } from "./components/SpotlightCard";
import { ImageToolsPanel } from "./components/ImageToolsPanel";
import { TextPowerUpsPanel } from "./components/TextPowerUpsPanel";
import { MobileToolbar } from "./components/MobileToolbar";
import { AdminTab } from "./components/AdminTab";
import { DesignShowcaseTab } from "./components/DesignShowcaseTab";
import { FeedbackWidget } from "./components/FeedbackWidget";
import { ErrorBoundary, OfflineBanner } from "./components/ErrorBoundary";
import { Button } from "./components/ui/button";
import { exportCanvasToBlob } from "./lib/canvas-renderer";
import { cn } from "./lib/utils";

type TabId = "editor" | "templates" | "gallery" | "captions" | "agent" | "admin" | "design";

const MCP_TOOLS_PREVIEW = [
  {
    name: "list_templates",
    desc: "List all 52 original/CC0 meme templates with normalized text-layer slots.",
  },
  {
    name: "validate_meme_document",
    desc: "Validate a versioned MemeDocument JSON payload (human/agent parity).",
  },
  {
    name: "generate_caption",
    desc: "Deterministic long-description lore-drop caption ($0) with no-personal-names check.",
  },
  {
    name: "check_caption_safety",
    desc: "Validate caption length and @unsolicited.lore.drops safety rules.",
  },
  {
    name: "estimate_ai_cost",
    desc: "Estimate spend before any paid AI generation call ($0 default cap).",
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("editor");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [showSafeArea, setShowSafeArea] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showImageTools, setShowImageTools] = useState(false);
  const [showTextPowerUps, setShowTextPowerUps] = useState(false);
  const [spellCheck, setSpellCheck] = useState(true);
  const [imageCrop, setImageCrop] = useState<CropRect>(DEFAULT_CROP_RECT);
  const [imageMask, setImageMask] = useState<ImageMask>(DEFAULT_IMAGE_MASK);
  const [imageAdjustments, setImageAdjustments] = useState<ImageAdjustments>(DEFAULT_IMAGE_ADJUSTMENTS);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [jsonImportText, setJsonImportText] = useState("");
  const [templateQuery, setTemplateQuery] = useState("");
  const [templateCategory, setTemplateCategory] = useState<string>("all");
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
    altText,
    history,
    future,
    selectTemplate,
    setDimensions,
    updateLayer,
    addLayer,
    duplicateLayer,
    moveLayer,
    removeLayer,
    resetTemplate,
    selectLayer,
    setCustomBackground,
    setCaptionMode,
    setCaptionText,
    setAltText,
    generateLoreCaption,
    loadFromJson,
    undo,
    redo,
    toDocument,
  } = useEditorStore();

  const handleRemixBySlug = async (slug: string) => {
    const res = await fetch(`/api/v1/memes/${encodeURIComponent(slug)}`);
    if (!res.ok) {
      flash(`Could not load meme ${slug}`);
      return;
    }
    const data = (await res.json()) as { document?: unknown };
    if (!data.document) return;
    const loaded = loadFromJson(JSON.stringify(data.document));
    if (loaded.ok) {
      setActiveTab("editor");
      flash(`Loaded ${slug} into editor — ready to remix!`);
    }
  };

  useEffect(() => {
    const m = window.location.pathname.match(/^\/m\/([a-zA-Z0-9_-]+)/);
    if (m?.[1]) {
      void handleRemixBySlug(m[1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void fetch("/api/v1/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { user?: AuthUser | null } | null) => {
        if (d?.user) setAuthUser(d.user);
      })
      .catch(() => {});
  }, []);

  // Global clipboard image paste (Ctrl+V) for instant BYO background loading
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              setCustomBackground(reader.result);
              setActiveTab("editor");
              flash("Pasted BYO image from clipboard");
            }
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [setCustomBackground]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
        return;
      }
      if (
        e.key === "?" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "INPUT"
      ) {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        if (
          document.activeElement?.tagName === "TEXTAREA" ||
          document.activeElement?.tagName === "INPUT"
        ) {
          return;
        }
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "SELECT" &&
        selectedLayerId
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const cur = layers.find((l) => l.id === selectedLayerId);
        if (!cur) return;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        updateLayer(selectedLayerId, {
          x: Math.min(0.95, Math.max(0.05, Number((cur.x + dx).toFixed(3)))),
          y: Math.min(0.95, Math.max(0.05, Number((cur.y + dy).toFixed(3)))),
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, selectedLayerId, layers, updateLayer]);

  const doc = useMemo(
    () => ({
      ...toDocument(),
      imageCrop,
      imageMask,
      imageAdjustments,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      templateId,
      width,
      height,
      layers,
      customBackgroundDataUrl,
      captionMode,
      captionText,
      altText,
      imageCrop,
      imageMask,
      imageAdjustments,
    ]
  );

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0] ?? null;
  const activeTemplate = STARTER_TEMPLATES.find((t) => t.id === templateId) ?? STARTER_TEMPLATES[0];

  const captionCheck = useMemo(
    () => checkCaptionSafety(captionText, "@unsolicited.lore.drops", captionMode),
    [captionText, captionMode]
  );

  const igDryRun = useMemo(
    () => buildInstagramDryRunPackage(doc, "@unsolicited.lore.drops", altText),
    [doc, altText]
  );

  const flash = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 2800);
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

  const handleDownloadIgPack = async () => {
    setBusy(true);
    try {
      const sizes = [
        { label: "1x1", width: 1080, height: 1080 },
        { label: "4x5", width: 1080, height: 1350 },
        { label: "9x16", width: 1080, height: 1920 },
      ];
      for (const s of sizes) {
        const blob = await exportCanvasToBlob({ ...doc, width: s.width, height: s.height }, "png");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${activeTemplate.slug}-${s.label}.png`;
        a.click();
        URL.revokeObjectURL(url);
      }
      flash("Exported IG Pack: 1:1, 4:5, and 9:16 PNGs");
    } catch {
      flash("IG Pack export failed.");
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

  const handleDownloadJson = (data: unknown, filename: string) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    flash(`Downloaded ${filename}`);
  };

  const handleImportJson = () => {
    const res = loadFromJson(jsonImportText);
    if (res.ok) {
      setJsonImportText("");
      setActiveTab("editor");
      flash("Loaded MemeDocument JSON into editor");
    } else {
      flash(`Import failed: ${res.error}`);
    }
  };

  const handleSaveToCloud = async () => {
    setBusy(true);
    try {
      const cleanDoc = { ...doc, customBackgroundDataUrl: undefined };
      const res = await fetch("/api/v1/memes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cleanDoc),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        slug?: string;
        imageUploadUrl?: string;
        imageCdnUrl?: string;
      };
      if (!res.ok || !data.slug) {
        flash("Could not save meme to D1.");
        return;
      }
      const blob = await exportCanvasToBlob(doc, "png");
      await fetch(`/api/v1/memes/${data.slug}/image`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "image/png" },
        body: blob,
      });
      setSavedUrl(data.imageCdnUrl ?? null);
      flash(`Saved ${data.slug} to D1 + R2 CDN!`);
    } catch {
      flash("Cloud save failed.");
    } finally {
      setBusy(false);
    }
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
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col">
        <OfflineBanner />
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">
              <Sparkles className="h-4.5 w-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="font-bold tracking-tight text-sm sm:text-base flex items-center gap-2 truncate">
                meme.humza.website
                <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                  v0.6
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 hidden sm:block truncate">
                Single Worker · Zero login · Human + AI Agent MCP parity
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <nav className="flex items-center gap-1 bg-zinc-900/90 p-1 rounded-xl border border-zinc-800">
              {(
                [
                  { id: "editor", label: "Editor", icon: Wand2 },
                  { id: "templates", label: "Templates", icon: LayoutGrid },
                  { id: "gallery", label: "Gallery", icon: Images },
                  { id: "captions", label: "Lore Mode", icon: MessageSquareText },
                  { id: "agent", label: "Agent / MCP", icon: Bot },
                  { id: "admin", label: "Admin", icon: ShieldCheck },
                  { id: "design", label: "Design", icon: Sparkles },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer",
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

            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowShortcuts(true)}
              title="Keyboard shortcuts (?)"
              className="hidden sm:inline-flex"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowCommandPalette(true)}
              title="Command palette (Ctrl+K)"
              className="hidden md:inline-flex"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="font-mono text-[10px] opacity-70">⌘K</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowAuthModal(true)}
              className="hidden sm:inline-flex"
            >
              <LogIn className="h-3.5 w-3.5" />
              {authUser ? (authUser.name || authUser.email?.split("@")[0] || "Account") : "Sign In"}
            </Button>
          </div>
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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Templates ({STARTER_TEMPLATES.length})
                </h2>
                <button
                  onClick={() => {
                    const others = STARTER_TEMPLATES.filter((t) => t.id !== templateId);
                    const pick = others[Math.floor(Math.random() * others.length)] ?? STARTER_TEMPLATES[0];
                    selectTemplate(pick.id);
                    flash(`Surprise template: ${pick.name}`);
                  }}
                  className="text-[10px] font-mono text-indigo-300 hover:text-indigo-200 flex items-center gap-1 cursor-pointer"
                  title="Pick a random template"
                >
                  <Shuffle className="h-3 w-3" />
                  Surprise
                </button>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-2 max-h-[500px] overflow-y-auto pr-1">
                {STARTER_TEMPLATES.map((tpl) => {
                  const active = tpl.id === templateId && !customBackgroundDataUrl;
                  return (
                    <button
                      key={tpl.id}
                      onClick={() => selectTemplate(tpl.id)}
                      className={cn(
                        "group flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all cursor-pointer",
                        active
                          ? "bg-indigo-500/10 border-indigo-500/50 text-white"
                          : "bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 text-zinc-300"
                      )}
                    >
                      <img
                        src={svgToDataUri(tpl.artworkSvg)}
                        alt={tpl.name}
                        className="h-11 w-11 rounded-lg object-cover border border-zinc-800 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{tpl.name}</div>
                        <div className="text-[10px] text-zinc-500 capitalize">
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
            <section className="lg:col-span-5 flex flex-col items-center gap-3.5">
              {/* Toolbar above canvas */}
              <div className="w-full max-w-[560px] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={history.length === 0}
                    onClick={undo}
                    title="Undo (Ctrl+Z)"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={future.length === 0}
                    onClick={redo}
                    title="Redo (Ctrl+Shift+Z)"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant={showSafeArea ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setShowSafeArea((v) => !v)}
                    title="Toggle safe-area grid"
                  >
                    <Grid className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Safe Area</span>
                  </Button>
                </div>

                <div className="flex items-center gap-1">
                  {ASPECT_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setDimensions(p.width, p.height)}
                      title={p.hint}
                      className={cn(
                        "px-2 py-1 rounded-lg text-[10px] font-mono border cursor-pointer transition-colors",
                        width === p.width && height === p.height
                          ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      {p.id}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="w-full max-w-[560px]"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (!file || !file.type.startsWith("image/")) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === "string") {
                      setCustomBackground(reader.result);
                      flash(`Dropped BYO image: ${file.name}`);
                    }
                  };
                  reader.readAsDataURL(file);
                }}
              >
                <MemeCanvas
                  doc={doc}
                  selectedLayerId={selectedLayerId}
                  showSafeArea={showSafeArea}
                  onSelectLayer={(id) => selectLayer(id)}
                  onMoveLayer={(id, x, y) => updateLayer(id, { x, y }, false)}
                />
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
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleSaveToCloud} disabled={busy}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Save to CDN
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleDownloadIgPack} disabled={busy} title="Download 1:1, 4:5, and 9:16 PNGs">
                    <Download className="h-3.5 w-3.5" />
                    IG Pack
                  </Button>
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
              {savedUrl && (
                <div className="w-full max-w-[560px] px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-[11px] flex items-center justify-between gap-2">
                  <span className="font-mono text-indigo-200 truncate">{savedUrl}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(savedUrl);
                      flash("Copied CDN URL");
                    }}
                  >
                    <Copy className="h-3 w-3" />
                  </Button>
                </div>
              )}
              <p className="text-[11px] text-zinc-500 text-center">
                Drag text directly on the canvas · Free anonymous export · No watermark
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
                        updateLayer(selectedLayer.id, { text: e.target.value }, true)
                      }
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Font</label>
                      <select
                        value={selectedLayer.fontFamily}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, { fontFamily: e.target.value }, true)
                        }
                        className="w-full h-9 rounded-lg bg-zinc-950 border border-zinc-800 px-2 text-xs text-zinc-200"
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f.id} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">Align</label>
                      <div className="grid grid-cols-3 gap-1 h-9">
                        {(
                          [
                            { id: "left", Icon: AlignLeft },
                            { id: "center", Icon: AlignCenter },
                            { id: "right", Icon: AlignRight },
                          ] as Array<{ id: TextAlign; Icon: typeof AlignLeft }>
                        ).map(({ id, Icon }) => (
                          <button
                            key={id}
                            onClick={() => updateLayer(selectedLayer.id, { align: id }, true)}
                            className={cn(
                              "rounded-lg border flex items-center justify-center cursor-pointer",
                              selectedLayer.align === id
                                ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400"
                            )}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </button>
                        ))}
                      </div>
                    </div>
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
                        min={0.05}
                        max={0.95}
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
                        min={0.05}
                        max={0.95}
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
                            updateLayer(selectedLayer.id, { uppercase: e.target.checked }, true)
                          }
                          className="accent-indigo-500"
                        />
                        CAPS
                      </label>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        title={selectedLayer.hidden ? "Show layer" : "Hide layer"}
                        onClick={() => updateLayer(selectedLayer.id, { hidden: !selectedLayer.hidden }, true)}
                      >
                        {selectedLayer.hidden ? <EyeOff className="h-3.5 w-3.5 text-amber-400" /> : <Eye className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title={selectedLayer.locked ? "Unlock layer" : "Lock layer"}
                        onClick={() => updateLayer(selectedLayer.id, { locked: !selectedLayer.locked }, true)}
                      >
                        {selectedLayer.locked ? <Lock className="h-3.5 w-3.5 text-amber-400" /> : <Unlock className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>

                  {/* Opacity, Rotation, Shadow & Text Effect Presets (PRJ-4529, PRJ-4539, PRJ-4547) */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-800/70">
                    <div>
                      <label className="text-[10px] text-zinc-400 block mb-1">
                        Opacity ({Math.round((selectedLayer.opacity ?? 1) * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedLayer.opacity ?? 1}
                        onChange={(e) => updateLayer(selectedLayer.id, { opacity: parseFloat(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-zinc-400 block mb-1">
                        Rotate ({Math.round(selectedLayer.rotation ?? 0)}°)
                      </label>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        step={1}
                        value={selectedLayer.rotation ?? 0}
                        onChange={(e) => updateLayer(selectedLayer.id, { rotation: parseFloat(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-zinc-400 block mb-1">
                        Glow ({Math.round(selectedLayer.shadowBlur ?? 0)}px)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={30}
                        step={1}
                        value={selectedLayer.shadowBlur ?? 0}
                        onChange={(e) => updateLayer(selectedLayer.id, { shadowBlur: parseFloat(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                      Text Effect Preset
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {TEXT_EFFECT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          onClick={() => updateLayer(selectedLayer.id, preset.patch, true)}
                          className={cn(
                            "px-2 py-1 rounded-lg text-[10px] font-medium border cursor-pointer transition-colors",
                            (selectedLayer.effectPreset ?? "none") === preset.id
                              ? "bg-indigo-500/20 border-indigo-400/60 text-indigo-100"
                              : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                          )}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Arc / Curved Text (PRJ-4540) */}
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                        Arc Bend ({selectedLayer.arcBend ?? 0})
                      </span>
                      <label className="flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedLayer.arcFlip ?? false}
                          onChange={(e) => updateLayer(selectedLayer.id, { arcFlip: e.target.checked })}
                          className="accent-indigo-500"
                        />
                        Flip
                      </label>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={100}
                      step={5}
                      value={selectedLayer.arcBend ?? 0}
                      onChange={(e) => updateLayer(selectedLayer.id, { arcBend: parseFloat(e.target.value) })}
                      className="w-full accent-indigo-500"
                    />
                  </div>

                  {/* Gradient Text Fill (PRJ-4541) */}
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                        Gradient Fill
                      </span>
                      <label className="flex items-center gap-1 text-[10px] text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedLayer.gradientEnabled ?? false}
                          onChange={(e) => updateLayer(selectedLayer.id, { gradientEnabled: e.target.checked })}
                          className="accent-indigo-500"
                        />
                        Enable
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {GRADIENT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          onClick={() =>
                            updateLayer(
                              selectedLayer.id,
                              {
                                gradientEnabled: true,
                                gradientAngle: preset.angle,
                                gradientStops: [...preset.stops],
                              },
                              true
                            )
                          }
                          className="px-2 py-1 rounded-lg text-[10px] font-medium border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-indigo-400/50 cursor-pointer transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                    {selectedLayer.gradientEnabled && (
                      <div className="space-y-1 pt-1">
                        <label className="text-[10px] text-zinc-500 block">
                          Angle ({selectedLayer.gradientAngle ?? 90}°)
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={360}
                          step={5}
                          value={selectedLayer.gradientAngle ?? 90}
                          onChange={(e) => updateLayer(selectedLayer.id, { gradientAngle: parseFloat(e.target.value) })}
                          className="w-full accent-indigo-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-0.5 pt-1">
                    <div className="flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Send layer backward"
                        onClick={() => moveLayer(selectedLayer.id, "down")}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Bring layer forward"
                        onClick={() => moveLayer(selectedLayer.id, "up")}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Duplicate layer"
                        onClick={() => duplicateLayer(selectedLayer.id)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Reset template"
                        onClick={() => { resetTemplate(); flash("Template reset"); }}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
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
                </div>
              )}

              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <button
                  onClick={() => setShowTextPowerUps((v) => !v)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-medium text-zinc-300 hover:border-indigo-400/50 cursor-pointer transition-colors"
                >
                  <span>Text Power-Ups (Emoji · Find/Replace · Fonts)</span>
                  <span className="text-zinc-500">{showTextPowerUps ? "Hide" : "Show"}</span>
                </button>
                {showTextPowerUps && (
                  <TextPowerUpsPanel
                    layers={layers}
                    selectedLayerId={selectedLayerId}
                    spellCheck={spellCheck}
                    onSpellCheckChange={setSpellCheck}
                    onInsertEmoji={(symbol) => {
                      if (!selectedLayer) return;
                      updateLayer(selectedLayer.id, { text: `${selectedLayer.text}${symbol}` }, true);
                      flash(`Inserted ${symbol}`);
                    }}
                    onReplaceAll={(updatedLayers, totalReplacements) => {
                      if (totalReplacements === 0) {
                        flash("No matching text found");
                        return;
                      }
                      for (const updated of updatedLayers) {
                        const prev = layers.find((l) => l.id === updated.id);
                        if (prev && prev.text !== updated.text) {
                          updateLayer(updated.id, { text: updated.text }, true);
                        }
                      }
                      flash(`Replaced ${totalReplacements} occurrence${totalReplacements === 1 ? "" : "s"}`);
                    }}
                    onRegisterFont={(font) => {
                      if (selectedLayer) {
                        updateLayer(selectedLayer.id, { fontFamily: `"${font.familyName}", sans-serif` }, true);
                      }
                      flash(`Registered font: ${font.familyName}`);
                    }}
                  />
                )}
              </div>

              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <button
                  onClick={() => setShowImageTools((v) => !v)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-medium text-zinc-300 hover:border-indigo-400/50 cursor-pointer transition-colors"
                >
                  <span>Image Tools (Crop · Mask · Adjust · SVG)</span>
                  <span className="text-zinc-500">{showImageTools ? "Hide" : "Show"}</span>
                </button>
                {showImageTools && (
                  <ImageToolsPanel
                    crop={imageCrop}
                    onCropChange={setImageCrop}
                    mask={imageMask}
                    onMaskChange={setImageMask}
                    adjustments={imageAdjustments}
                    onAdjustmentsChange={setImageAdjustments}
                    srcWidth={width}
                    srcHeight={height}
                    onSvgImported={(sanitizedSvg) => {
                      const dataUri = svgToDataUri(sanitizedSvg);
                      setCustomBackground(dataUri);
                      flash("Sanitized SVG applied as canvas background");
                    }}
                  />
                )}
              </div>

              <div className="pt-3 border-t border-zinc-800 flex items-center justify-between gap-2">
                <Button variant="ghost" size="sm" onClick={handleCopyJson}>
                  <FileJson className="h-3.5 w-3.5" />
                  Copy JSON
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    handleDownloadJson(
                      { ...doc, customBackgroundDataUrl: undefined },
                      `${activeTemplate.slug}-doc.json`
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Save JSON
                </Button>
              </div>
            </aside>
          </div>
        )}

        {activeTab === "templates" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">
                  Original &amp; CC0 Template Catalogue ({STARTER_TEMPLATES.length})
                </h1>
                <p className="text-sm text-zinc-400 mt-1">
                  Zero ripped franchise stills or watermarks. Every starter template is original parametric SVG artwork with full license metadata (PRJ-4178).
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={templateQuery}
                  onChange={(e) => setTemplateQuery(e.target.value)}
                  placeholder="Search templates..."
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>
            </div>
            <TemplateMarquee
              templates={STARTER_TEMPLATES}
              onSelect={(id) => {
                selectTemplate(id);
                setActiveTab("editor");
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              {["all", "classic", "comparison", "escalation", "choice", "statement"].map((cat) => (
                <button
                  key={cat}
                  onClick={() => setTemplateCategory(cat)}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs capitalize border cursor-pointer transition-colors",
                    templateCategory === cat
                      ? "bg-indigo-500/20 border-indigo-400/50 text-indigo-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
            {(() => {
              const filtered = STARTER_TEMPLATES.filter((t) => {
                const catOk = templateCategory === "all" || t.category === templateCategory;
                const q = templateQuery.trim().toLowerCase();
                const qOk =
                  !q ||
                  t.name.toLowerCase().includes(q) ||
                  t.description.toLowerCase().includes(q) ||
                  t.tags.some((tag) => tag.toLowerCase().includes(q));
                return catOk && qOk;
              });
              if (filtered.length === 0) {
                return (
                  <div className="py-14 rounded-2xl bg-zinc-900/50 border border-dashed border-zinc-800 text-center space-y-3">
                    <p className="text-sm font-medium text-zinc-200">
                      No templates match &ldquo;{templateQuery}&rdquo;
                    </p>
                    <p className="text-xs text-zinc-500">
                      Clear your filters or jump into a random original template.
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => { setTemplateQuery(""); setTemplateCategory("all"); }}
                      >
                        Clear Filters
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          const pick = STARTER_TEMPLATES[Math.floor(Math.random() * STARTER_TEMPLATES.length)];
                          selectTemplate(pick.id);
                          setActiveTab("editor");
                        }}
                      >
                        Surprise Me
                      </Button>
                    </div>
                  </div>
                );
              }
              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {filtered.map((tpl) => (
                    <SpotlightCard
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
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold text-sm truncate">{tpl.name}</h3>
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 shrink-0">
                              {tpl.license}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-400 mt-1 line-clamp-2">{tpl.description}</p>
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
                    </SpotlightCard>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

        {activeTab === "gallery" && (
          <GalleryTab onRemix={handleRemixBySlug} onNotify={flash} />
        )}

        {activeTab === "captions" && (
          <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight">Lore Mode &amp; IG Dry-Run</h1>
                  <p className="text-sm text-zinc-400 mt-1">
                    Scoped to <span className="font-mono text-indigo-300">@unsolicited.lore.drops</span> · Draft export first (PRJ-5306).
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
                rows={9}
                value={captionText}
                onChange={(e) => setCaptionText(e.target.value)}
                className="w-full rounded-2xl bg-zinc-900/80 border border-zinc-800 p-4 text-sm text-zinc-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
              />

              <div>
                <label className="text-xs font-medium text-zinc-400 block mb-1.5">
                  Alt Text (Accessibility)
                </label>
                <input
                  type="text"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  placeholder="Describe the meme layout and text for screen readers..."
                  className="w-full rounded-xl bg-zinc-900/80 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              </div>

              <div
                className={cn(
                  "p-3.5 rounded-2xl border flex items-start gap-3 text-xs",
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
                        ? "Caption passes @unsolicited.lore.drops check"
                        : "Blocked by safety check"}
                    </span>
                    <span className="font-mono opacity-80">
                      {captionCheck.characterCount} / {captionCheck.maxCharacters}
                    </span>
                  </div>
                  {captionCheck.warnings.length > 0 && (
                    <ul className="list-disc pl-4 space-y-0.5">
                      {captionCheck.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            <aside className="lg:col-span-5 space-y-4 p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 h-fit">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Dry-Run Posting Checklist
                </h2>
                <span
                  className={cn(
                    "text-[10px] font-mono px-2 py-0.5 rounded-full border",
                    igDryRun.ok
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-rose-500/15 text-rose-300 border-rose-500/30"
                  )}
                >
                  {igDryRun.ok ? "READY" : "NEEDS FIX"}
                </span>
              </div>

              <div className="space-y-2.5">
                {igDryRun.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span>{chk.label}</span>
                      <span className={chk.pass ? "text-emerald-400" : "text-amber-400"}>
                        {chk.pass ? "PASS" : "WARN"}
                      </span>
                    </div>
                    <p className="text-zinc-400 mt-1 text-[11px]">{chk.detail}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  disabled={!igDryRun.ok}
                  onClick={() =>
                    handleDownloadJson(igDryRun, `ig-dry-run-${activeTemplate.slug}.json`)
                  }
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Dry-Run Package JSON
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  onClick={async () => {
                    await navigator.clipboard.writeText(captionText);
                    flash("Caption copied to clipboard");
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Caption Only
                </Button>
              </div>
            </aside>
          </div>
        )}

        {activeTab === "agent" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">Human / Agent Parity &amp; MCP</h1>
                <p className="text-sm text-zinc-400 mt-1">
                  Real JSON-RPC 2.0 MCP endpoint lives at{" "}
                  <code className="font-mono text-indigo-300">POST /api/v1/mcp</code>. Paid AI generation is gated at a{" "}
                  <span className="font-mono text-emerald-300">$0 default cap</span>.
                </p>
              </div>
              <div className="space-y-2">
                {MCP_TOOLS_PREVIEW.map((tool) => (
                  <div
                    key={tool.name}
                    className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800"
                  >
                    <div className="font-mono text-xs font-semibold text-indigo-300">
                      {tool.name}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">{tool.desc}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Import MemeDocument JSON into Editor
                </h2>
                <textarea
                  rows={5}
                  value={jsonImportText}
                  onChange={(e) => setJsonImportText(e.target.value)}
                  placeholder='Paste a valid v1 MemeDocument JSON payload here...'
                  className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!jsonImportText.trim()}
                  onClick={handleImportJson}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load into Editor
                </Button>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Live MemeDocument JSON (v1)
                </h2>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={handleCopyJson}>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      handleDownloadJson(
                        { ...doc, customBackgroundDataUrl: undefined },
                        `${activeTemplate.slug}-doc.json`
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </Button>
                </div>
              </div>
              <pre className="p-4 rounded-2xl bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-emerald-300 overflow-auto max-h-[540px]">
                {JSON.stringify(
                  {
                    ...doc,
                    customBackgroundDataUrl: doc.customBackgroundDataUrl
                      ? "[BYO data URL omitted]"
                      : undefined,
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          </div>
        )}

        {activeTab === "admin" && <AdminTab />}
        {activeTab === "design" && <DesignShowcaseTab />}
      </main>

      <MobileToolbar
        activeTool={
          activeTab === "templates"
            ? "templates"
            : activeTab === "captions"
            ? "lore"
            : showImageTools
            ? "image"
            : "text"
        }
        onSelectTool={(tool) => {
          if (tool === "templates") setActiveTab("templates");
          else if (tool === "lore") setActiveTab("captions");
          else if (tool === "image") {
            setActiveTab("editor");
            setShowImageTools(true);
          } else {
            setActiveTab("editor");
            setShowTextPowerUps(true);
          }
        }}
        onUndo={undo}
        onRedo={redo}
        canUndo={history.length > 0}
        canRedo={future.length > 0}
        onExport={() => void handleDownload()}
        isExporting={busy}
      />

      <AuthModal
        open={showAuthModal}
        user={authUser}
        onClose={() => setShowAuthModal(false)}
        onAuthChange={setAuthUser}
        onNotify={flash}
      />
      <ShortcutModal
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
      />
      <CommandPalette
        open={showCommandPalette}
        onClose={() => setShowCommandPalette(false)}
        templates={STARTER_TEMPLATES}
        onSelectTemplate={(id) => {
          selectTemplate(id);
          setActiveTab("editor");
        }}
        actions={[
          {
            id: "surprise",
            label: "Surprise Template",
            hint: "Random",
            onRun: () => {
              const pick = STARTER_TEMPLATES[Math.floor(Math.random() * STARTER_TEMPLATES.length)];
              selectTemplate(pick.id);
              setActiveTab("editor");
              flash(`Surprise template: ${pick.name}`);
            },
          },
          { id: "export", label: "Export PNG", hint: "Download", onRun: () => void handleDownload() },
          { id: "ig-pack", label: "Export IG Pack (3 sizes)", hint: "1:1, 4:5, 9:16", onRun: () => void handleDownloadIgPack() },
          { id: "tab-gallery", label: "Open Gallery", hint: "Browse", onRun: () => setActiveTab("gallery") },
          { id: "tab-lore", label: "Open Lore Mode", hint: "Captions", onRun: () => setActiveTab("captions") },
          { id: "tab-agent", label: "Open Agent / MCP", hint: "JSON", onRun: () => setActiveTab("agent") },
          { id: "shortcuts", label: "Keyboard Shortcuts", hint: "?", onRun: () => setShowShortcuts(true) },
        ]}
      />
      <FeedbackWidget />
      </div>
    </ErrorBoundary>
  );
}
