import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, LogOut, Trash2, X } from "lucide-react";
import { Button } from "./ui/button";

export interface AuthUser {
  id: string;
  email: string | null;
  name: string | null;
  username: string | null;
  role: string;
}

interface ApiKeyItem {
  id: string;
  name: string;
  scopes: string[];
  lastUsedAt: number | null;
  createdAt: number;
}

interface AuthModalProps {
  open: boolean;
  user: AuthUser | null;
  onClose: () => void;
  onAuthChange: (user: AuthUser | null) => void;
  onNotify: (msg: string) => void;
}

export function AuthModal({
  open,
  user,
  onClose,
  onAuthChange,
  onNotify,
}: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [newKeyName, setNewKeyName] = useState("Instagram Agent Key");
  const [mintedKey, setMintedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    void fetch("/api/v1/auth/api-keys", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { keys: [] }))
      .then((d: { keys?: ApiKeyItem[] }) => setKeys(d.keys ?? []))
      .catch(() => {});
  }, [open, user]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === "login" ? "/api/v1/auth/login" : "/api/v1/auth/register";
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "register" ? { email, password, name: name || undefined } : { email, password }
        ),
      });
      const data = (await res.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setError(data.error === "invalid_credentials" ? "Invalid email or password." : data.error ?? "Authentication failed.");
        return;
      }
      onAuthChange(data.user);
      setPassword("");
      onNotify(mode === "login" ? `Signed in as ${data.user.email}` : `Account created for ${data.user.email}`);
    } catch {
      setError("Network error — try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    onAuthChange(null);
    setKeys([]);
    setMintedKey(null);
    onNotify("Signed out");
  };

  const handleMintKey = async () => {
    const res = await fetch("/api/v1/auth/api-keys", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newKeyName }),
    });
    const data = (await res.json()) as { ok?: boolean; id?: string; apiKey?: string; name?: string; scopes?: string[] };
    if (res.ok && data.apiKey && data.id) {
      setMintedKey(data.apiKey);
      setKeys((prev) => [
        {
          id: data.id!,
          name: data.name ?? newKeyName,
          scopes: data.scopes ?? [],
          lastUsedAt: null,
          createdAt: Math.floor(Date.now() / 1000),
        },
        ...prev,
      ]);
      onNotify("Minted new agent API key");
    }
  };

  const handleDeleteKey = async (id: string) => {
    await fetch(`/api/v1/auth/api-keys/${id}`, { method: "DELETE", credentials: "include" });
    setKeys((prev) => prev.filter((k) => k.id !== id));
    onNotify("Revoked API key");
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-zinc-950 border border-zinc-800 p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight">
            {user ? "Account & Agent Keys" : mode === "login" ? "Sign in" : "Create account"}
          </h2>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!user ? (
          <>
            <p className="text-xs text-zinc-400">
              Anonymous creation and export stay <strong className="text-emerald-300">free forever</strong>. Sign in with email/password to save memes and mint MCP keys for agents.
            </p>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
              <button
                type="button"
                onClick={() => { setMode("login"); setError(null); }}
                className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${mode === "login" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode("register"); setError(null); }}
                className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${mode === "register" ? "bg-zinc-800 text-white" : "text-zinc-400"}`}
              >
                Create Account
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === "register" && (
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Display name (optional)"
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                />
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
              />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password (8+ characters)"
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
              />
              {error && (
                <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
              <Button type="submit" variant="primary" size="md" className="w-full" disabled={submitting}>
                {submitting ? "Please wait..." : mode === "login" ? "Sign In" : "Create Account"}
              </Button>
            </form>
            <p className="text-[10px] text-zinc-500 text-center">
              OAuth (GitHub / Google) &amp; magic links can be added later once provider secrets are set.
            </p>
          </>
        ) : (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{user.name || user.email}</div>
                <div className="text-[11px] text-zinc-400 truncate">{user.email}</div>
              </div>
              <Button variant="ghost" size="sm" onClick={handleLogout}>
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
                Agent MCP API Keys
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  className="flex-1 rounded-xl bg-zinc-900 border border-zinc-800 px-3 py-1.5 text-xs text-zinc-100"
                />
                <Button variant="primary" size="sm" onClick={handleMintKey}>
                  Mint Key
                </Button>
              </div>
              {mintedKey && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                  <div className="text-[11px] text-emerald-200 flex items-center gap-1.5 font-medium">
                    <Check className="h-3.5 w-3.5" /> Copy now — shown once
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-[10px] font-mono text-emerald-300 break-all">
                      {mintedKey}
                    </code>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(mintedKey);
                        onNotify("API key copied");
                      }}
                    >
                      <Copy className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              )}
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {keys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-zinc-900/70 border border-zinc-800 text-xs"
                  >
                    <span className="truncate">{k.name}</span>
                    <button
                      onClick={() => handleDeleteKey(k.id)}
                      className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      title="Revoke key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
