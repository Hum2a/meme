import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, ShieldAlert, ToggleLeft, ToggleRight } from "lucide-react";
import { cn } from "../lib/utils";
import { Accordion, AccordionItem } from "./ui/accordion";
import { Alert, AlertDialog } from "./ui/alert";
import { ScrollArea } from "./ui/aspect-ratio";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import {
  Breadcrumb,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

interface FeatureFlagDefinition {
  key: string;
  enabled: boolean;
  description: string;
  killSwitch: boolean;
  updatedAt: string;
}

interface AdminOverviewResponse {
  ok: boolean;
  environment: string;
  bindings: {
    d1: boolean;
    r2: boolean;
    assets: boolean;
  };
  flags: {
    flags: Record<string, boolean>;
    definitions: FeatureFlagDefinition[];
    updatedAt: string;
  };
  auditCount: number;
  telemetry: {
    total: number;
    errorCount: number;
    webVitalCount: number;
    perfMarkCount: number;
  };
  timestamp: string;
}

interface AuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  detail?: Record<string, unknown>;
}

interface AdminAuditResponse {
  ok: boolean;
  events: AuditEvent[];
  total: number;
}

export interface AdminTabProps {
  className?: string;
}

const AUDIT_PAGE_SIZE = 10;

export function AdminTab({ className }: AdminTabProps) {
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [pendingKillSwitch, setPendingKillSwitch] = useState<{
    flag: FeatureFlagDefinition;
    nextEnabled: boolean;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setForbidden(false);

    try {
      const [overviewRes, auditRes] = await Promise.all([
        fetch("/api/v1/admin/overview", { credentials: "include" }),
        fetch("/api/v1/admin/audit?limit=100", { credentials: "include" }),
      ]);

      if (overviewRes.status === 403 || auditRes.status === 403) {
        setForbidden(true);
        setOverview(null);
        setAuditEvents([]);
        setAuditTotal(0);
        return;
      }

      if (!overviewRes.ok) {
        throw new Error(`Failed to load admin overview (${overviewRes.status})`);
      }
      if (!auditRes.ok) {
        throw new Error(`Failed to load audit log (${auditRes.status})`);
      }

      const overviewData = (await overviewRes.json()) as AdminOverviewResponse;
      const auditData = (await auditRes.json()) as AdminAuditResponse;
      setOverview(overviewData);
      setAuditEvents(auditData.events ?? []);
      setAuditTotal(auditData.total ?? auditData.events?.length ?? 0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load admin telemetry."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const applyFlagToggle = async (flag: FeatureFlagDefinition, nextEnabled: boolean) => {
    setTogglingKey(flag.key);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch(`/api/v1/admin/flags/${encodeURIComponent(flag.key)}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });

      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) {
        throw new Error(`Failed to update flag "${flag.key}" (${res.status})`);
      }

      setNotice(
        `Flag "${flag.key}" is now ${nextEnabled ? "enabled" : "disabled"}.`
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update feature flag."
      );
    } finally {
      setTogglingKey(null);
      setPendingKillSwitch(null);
    }
  };

  const handleToggleRequest = (flag: FeatureFlagDefinition) => {
    const nextEnabled = !flag.enabled;
    if (flag.killSwitch) {
      setPendingKillSwitch({ flag, nextEnabled });
      return;
    }
    void applyFlagToggle(flag, nextEnabled);
  };

  const pagedEvents = useMemo(() => {
    const start = (auditPage - 1) * AUDIT_PAGE_SIZE;
    return auditEvents.slice(start, start + AUDIT_PAGE_SIZE);
  }, [auditEvents, auditPage]);

  const bindingHealthPct = useMemo(() => {
    if (!overview) return 0;
    const { d1, r2, assets } = overview.bindings;
    const ready = Number(d1) + Number(r2) + Number(assets);
    return Math.round((ready / 3) * 100);
  }, [overview]);

  const errorRatePct = useMemo(() => {
    if (!overview || overview.telemetry.total === 0) return 0;
    return Math.min(
      100,
      Math.round((overview.telemetry.errorCount / overview.telemetry.total) * 100)
    );
  }, [overview]);

  const auditQuotaPct = useMemo(() => {
    if (!overview) return 0;
    return Math.min(100, Math.round((overview.auditCount / 500) * 100));
  }, [overview]);

  return (
    <section className={cn("mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6", className)}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <Breadcrumb
            items={[
              { label: "Meme Studio" },
              { label: "Admin" },
              { label: "Observability" },
            ]}
          />
          <h1 className="text-xl font-semibold text-zinc-100">
            Admin Observability
          </h1>
          <p className="text-xs text-zinc-400">
            Runtime health, feature flag kill switches, and recent audit events.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={loading}
          onClick={() => void loadData()}
        >
          <RefreshCw
            className={cn("h-3.5 w-3.5", loading && "animate-spin")}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {forbidden && (
        <Alert tone="warning" title="Admin access required">
          Your session does not have permission to view admin observability.
          Sign in with an admin role/email or provide an API key with the{" "}
          <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px] text-amber-200">
            admin:read
          </code>{" "}
          scope (and{" "}
          <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px] text-amber-200">
            admin:write
          </code>{" "}
          to toggle flags).
        </Alert>
      )}

      {error && (
        <Alert tone="error" title="Request error">
          {error}
        </Alert>
      )}

      {notice && (
        <Alert tone="success" title="Updated">
          {notice}
        </Alert>
      )}

      {!forbidden && overview && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Environment</span>
                <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                  {overview.environment}
                </span>
              </div>
              <Progress
                value={bindingHealthPct}
                label="Edge bindings ready"
                showValue
                tone={bindingHealthPct === 100 ? "emerald" : "amber"}
              />
              <div className="flex flex-wrap gap-2 text-[11px] text-zinc-400">
                <span className={overview.bindings.d1 ? "text-emerald-400" : "text-zinc-500"}>
                  D1: {overview.bindings.d1 ? "on" : "off"}
                </span>
                <span className={overview.bindings.r2 ? "text-emerald-400" : "text-zinc-500"}>
                  R2: {overview.bindings.r2 ? "on" : "off"}
                </span>
                <span className={overview.bindings.assets ? "text-emerald-400" : "text-zinc-500"}>
                  Assets: {overview.bindings.assets ? "on" : "off"}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Client telemetry</span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {overview.telemetry.total} events
                </span>
              </div>
              <Progress
                value={errorRatePct}
                label="Client error share"
                showValue
                tone={errorRatePct > 10 ? "rose" : errorRatePct > 0 ? "amber" : "emerald"}
              />
              <p className="text-[11px] text-zinc-400 tabular-nums">
                {overview.telemetry.errorCount} errors · {overview.telemetry.webVitalCount} vitals ·{" "}
                {overview.telemetry.perfMarkCount} perf marks
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Audit buffer</span>
                <span className="font-mono text-zinc-300 tabular-nums">
                  {overview.auditCount} / 500
                </span>
              </div>
              <Progress
                value={auditQuotaPct}
                label="Ring buffer usage"
                showValue
                tone={auditQuotaPct > 85 ? "amber" : "indigo"}
              />
              <p className="text-[11px] text-zinc-500">
                Updated {new Date(overview.timestamp).toLocaleTimeString()}
              </p>
            </div>
          </div>

          <Accordion type="multiple" defaultValue={["flags", "audit"]}>
            <AccordionItem
              value="flags"
              title="Feature Flags & Kill Switches"
              description={`${overview.flags.definitions.length} configured flags`}
            >
              <ScrollArea maxHeight="320px" className="pr-1">
                <div className="divide-y divide-zinc-800/70">
                  {overview.flags.definitions.map((flag) => {
                    const isBusy = togglingKey === flag.key;
                    return (
                      <div
                        key={flag.key}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-medium text-zinc-100">
                              {flag.key}
                            </span>
                            {flag.killSwitch && (
                              <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                                Kill switch
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400">{flag.description}</p>
                        </div>

                        <Button
                          type="button"
                          variant={flag.enabled ? "primary" : "secondary"}
                          size="sm"
                          disabled={isBusy}
                          aria-pressed={flag.enabled}
                          onClick={() => handleToggleRequest(flag)}
                        >
                          {flag.enabled ? (
                            <ToggleRight className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ToggleLeft className="h-4 w-4" aria-hidden="true" />
                          )}
                          {isBusy ? "Saving..." : flag.enabled ? "Enabled" : "Disabled"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </AccordionItem>

            <AccordionItem
              value="audit"
              title="Audit Log"
              description={`${auditTotal} recorded admin actions`}
            >
              <div className="space-y-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Time</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead>Target</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedEvents.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center text-zinc-500 py-6">
                          No audit events recorded yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      pagedEvents.map((event) => (
                        <TableRow key={event.id}>
                          <TableCell className="font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                            {new Date(event.timestamp).toLocaleString()}
                          </TableCell>
                          <TableCell className="font-mono text-[11px]">
                            {event.actor}
                          </TableCell>
                          <TableCell>
                            <span className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-indigo-300">
                              {event.action}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-zinc-300">
                            {event.target}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>

                <Pagination
                  page={auditPage}
                  pageSize={AUDIT_PAGE_SIZE}
                  total={auditEvents.length}
                  onPageChange={setAuditPage}
                />
              </div>
            </AccordionItem>
          </Accordion>
        </>
      )}

      {!forbidden && !overview && loading && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-sm text-zinc-400">
          Loading admin observability data...
        </div>
      )}

      <AlertDialog
        open={pendingKillSwitch !== null}
        title={
          pendingKillSwitch
            ? `${pendingKillSwitch.nextEnabled ? "Enable" : "Disable"} kill switch?`
            : ""
        }
        description={
          pendingKillSwitch
            ? `You are about to ${pendingKillSwitch.nextEnabled ? "enable" : "disable"} "${pendingKillSwitch.flag.key}". This affects live API behavior immediately.`
            : undefined
        }
        confirmLabel={
          pendingKillSwitch?.nextEnabled ? "Enable flag" : "Disable flag"
        }
        destructive={pendingKillSwitch ? !pendingKillSwitch.nextEnabled : false}
        loading={
          pendingKillSwitch !== null &&
          togglingKey === pendingKillSwitch.flag.key
        }
        onCancel={() => setPendingKillSwitch(null)}
        onConfirm={() => {
          if (pendingKillSwitch) {
            void applyFlagToggle(
              pendingKillSwitch.flag,
              pendingKillSwitch.nextEnabled
            );
          }
        }}
      />
    </section>
  );
}
