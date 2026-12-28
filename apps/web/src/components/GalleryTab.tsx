import { useEffect, useState } from "react";
import { Copy, ExternalLink, RefreshCw, Sparkles, Wand2 } from "lucide-react";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";

interface GalleryMemeItem {
  id: string;
  slug: string;
  templateId: string;
  captionMode: string;
  captionText: string | null;
  createdBy: string;
  createdAt: number;
  imageCdnUrl: string;
}

interface GalleryTabProps {
  onRemix: (slug: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export function GalleryTab({ onRemix, onNotify }: GalleryTabProps) {
  const [items, setItems] = useState<GalleryMemeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<{
    templates: number;
    mcpTools: number;
    savedMemes: number;
    users: number;
  } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [memesRes, statsRes] = await Promise.all([
        fetch("/api/v1/memes?limit=24"),
        fetch("/api/v1/stats"),
      ]);
      if (memesRes.ok) {
        const d = (await memesRes.json()) as { memes?: GalleryMemeItem[] };
        setItems(d.memes ?? []);
      }
      if (statsRes.ok) {
        setStats(await statsRes.json());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Live Gallery &amp; Remix Feed</h1>
          <p className="text-sm text-zinc-400 mt-1">
            Memes saved to D1 &amp; R2 by humans and AI agents. Open any card to remix it in the editor.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Original Templates", value: stats.templates },
            { label: "Saved Memes (D1)", value: stats.savedMemes },
            { label: "Live MCP Tools", value: stats.mcpTools },
            { label: "Registered Users", value: stats.users },
          ].map((s) => (
            <div
              key={s.label}
              className="p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800"
            >
              <div className="text-2xl font-bold font-mono text-indigo-300">{s.value}</div>
              <div className="text-[11px] text-zinc-400 mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-label="Loading saved memes">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-2xl overflow-hidden bg-zinc-900/70 border border-zinc-800">
              <Skeleton className="aspect-square w-full rounded-none" />
              <div className="p-3.5 space-y-2.5">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-8 w-full rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 rounded-2xl bg-zinc-900/40 border border-dashed border-zinc-800 text-center space-y-2">
          <Sparkles className="h-6 w-6 text-indigo-400 mx-auto" />
          <p className="text-sm font-medium text-zinc-200">No saved memes yet</p>
          <p className="text-xs text-zinc-500">
            Click <strong>Save to CDN</strong> in the editor (or call MCP <code className="font-mono">create_meme</code>) to publish the first one!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl overflow-hidden bg-zinc-900/70 border border-zinc-800 flex flex-col"
            >
              <div className="aspect-square bg-zinc-950 flex items-center justify-center overflow-hidden">
                <img
                  src={m.imageCdnUrl}
                  alt={m.slug}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </div>
              <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-indigo-300 truncate">{m.slug}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                      {m.createdBy}
                    </span>
                  </div>
                  {m.captionText && (
                    <p className="text-xs text-zinc-400 line-clamp-2 mt-1">{m.captionText}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="primary"
                    size="sm"
                    className="flex-1"
                    onClick={() => void onRemix(m.slug)}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Remix
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    title="Copy share link"
                    onClick={async () => {
                      await navigator.clipboard.writeText(`${window.location.origin}/m/${m.slug}`);
                      onNotify(`Copied share link for ${m.slug}`);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <a
                    href={`/m/${m.slug}`}
                    className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800"
                    title="Open permalink"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
