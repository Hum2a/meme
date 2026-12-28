import {
  Component,
  useEffect,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { AlertTriangle, RotateCcw, RefreshCw, WifiOff } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional custom heading displayed on the recovery screen. */
  title?: string;
  /** Optional callback fired when the user clicks "Try Again". */
  onReset?: () => void;
  /** Optional custom fallback element overriding the default recovery screen. */
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error("ErrorBoundary caught a render error:", error, errorInfo);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  private handleReload = (): void => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.fallback) {
      return this.props.fallback;
    }

    const messagePreview = this.state.error?.message?.trim() || "Unexpected rendering error.";

    return (
      <div
        role="alert"
        className="flex min-h-screen w-full items-center justify-center bg-zinc-950 p-6 text-zinc-100"
      >
        <div className="w-full max-w-md space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-2xl">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/15 text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-base font-bold tracking-tight text-zinc-100">
                {this.props.title ?? "Something went wrong"}
              </h1>
              <p className="text-xs leading-relaxed text-zinc-400">
                The editor ran into an unexpected problem. You can try
                recovering this view or reload the page.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Error details
            </div>
            <p className="break-words font-mono text-xs text-rose-300">
              {messagePreview.slice(0, 320)}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={this.handleReset}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Try Again</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={this.handleReload}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reload Editor</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

export interface OfflineBannerProps {
  /** Optional extra classes applied to the status banner. */
  className?: string;
}

export function OfflineBanner({ className }: OfflineBannerProps) {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/15 px-4 py-1.5 text-xs font-medium text-amber-200 backdrop-blur-sm",
        className
      )}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span>
        You&apos;re offline &mdash; edits stay local until your connection
        returns.
      </span>
    </div>
  );
}
