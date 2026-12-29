import { contrastRatio, meetsWcagAa, meetsWcagUi } from "./a11y";
import type { PwaStorageLike } from "./pwa";

/* -------------------------------------------------------------------------- */
/* 1. Focus Trap Order & Visible Focus Helper (WCAG 2.2 SC 2.4.3, 2.4.11/13)  */
/* -------------------------------------------------------------------------- */

export interface Rect2D {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FocusableCandidate {
  readonly id: string;
  readonly tabIndex?: number;
  readonly disabled?: boolean;
  readonly hidden?: boolean;
  readonly inert?: boolean;
  readonly ariaHidden?: boolean;
}

export interface FocusTrapStepResult {
  readonly targetId: string | null;
  readonly index: number;
  readonly wrapped: boolean;
}

export interface FocusIndicatorInput {
  readonly outlineWidthPx: number;
  readonly outlineColor: string;
  readonly backgroundColor: string;
  readonly targetRect?: Rect2D;
  readonly viewportHeight?: number;
  readonly stickyTopInsetPx?: number;
  readonly stickyBottomInsetPx?: number;
}

export interface VisibleFocusResult {
  readonly pass: boolean;
  readonly meetsAppearance: boolean;
  readonly notObscured: boolean;
  readonly contrast: number;
  readonly reasons: readonly string[];
}

export const MIN_FOCUS_OUTLINE_WIDTH_PX = 2;
export const MIN_FOCUS_CONTRAST_RATIO = 3;

/**
 * Compute deterministic keyboard focus trap order following HTML tabindex rules:
 * positive `tabIndex` values ascending first, then `tabIndex === 0` in DOM order.
 * Excludes disabled, hidden, inert, `aria-hidden`, and negative `tabIndex` elements.
 */
export function computeFocusTrapOrder(
  candidates: readonly FocusableCandidate[],
): string[] {
  const eligible: Array<{ id: string; tabIndex: number; order: number }> = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    if (!item || !item.id.trim()) continue;
    if (item.disabled || item.hidden || item.inert || item.ariaHidden) continue;

    const rawTab = item.tabIndex ?? 0;
    if (!Number.isFinite(rawTab) || rawTab < 0) continue;

    eligible.push({ id: item.id, tabIndex: Math.floor(rawTab), order: i });
  }

  eligible.sort((a, b) => {
    const aPos = a.tabIndex > 0;
    const bPos = b.tabIndex > 0;
    if (aPos && bPos) {
      return a.tabIndex !== b.tabIndex ? a.tabIndex - b.tabIndex : a.order - b.order;
    }
    if (aPos) return -1;
    if (bPos) return 1;
    return a.order - b.order;
  });

  return eligible.map((entry) => entry.id);
}

/**
 * Resolve the next or previous focusable element id inside a focus trap,
 * wrapping cleanly at either boundary.
 */
export function resolveFocusTrapNextIndex(
  orderedIds: readonly string[],
  currentId: string | null,
  direction: "forward" | "backward" = "forward",
): FocusTrapStepResult {
  if (orderedIds.length === 0) {
    return { targetId: null, index: -1, wrapped: false };
  }

  const currentIdx = currentId !== null ? orderedIds.indexOf(currentId) : -1;

  if (currentIdx === -1) {
    const idx = direction === "forward" ? 0 : orderedIds.length - 1;
    return { targetId: orderedIds[idx], index: idx, wrapped: false };
  }

  if (direction === "forward") {
    const isLast = currentIdx === orderedIds.length - 1;
    const nextIdx = isLast ? 0 : currentIdx + 1;
    return { targetId: orderedIds[nextIdx], index: nextIdx, wrapped: isLast };
  }

  const isFirst = currentIdx === 0;
  const prevIdx = isFirst ? orderedIds.length - 1 : currentIdx - 1;
  return { targetId: orderedIds[prevIdx], index: prevIdx, wrapped: isFirst };
}

/**
 * Evaluate a focus ring against WCAG 2.2 SC 2.4.13 (thickness >= 2px, contrast >= 3:1)
 * and SC 2.4.11 (target not obscured by fixed/sticky chrome).
 */
export function evaluateVisibleFocus(input: FocusIndicatorInput): VisibleFocusResult {
  const reasons: string[] = [];
  const widthOk =
    Number.isFinite(input.outlineWidthPx) && input.outlineWidthPx >= MIN_FOCUS_OUTLINE_WIDTH_PX;
  if (!widthOk) {
    reasons.push(
      `Focus outline width ${input.outlineWidthPx}px is below ${MIN_FOCUS_OUTLINE_WIDTH_PX}px minimum.`,
    );
  }

  let contrast = 0;
  let contrastOk = false;
  try {
    contrast = contrastRatio(input.outlineColor, input.backgroundColor);
    contrastOk = meetsWcagUi(input.outlineColor, input.backgroundColor);
    if (!contrastOk) {
      reasons.push(
        `Focus outline contrast ${contrast.toFixed(2)}:1 is below ${MIN_FOCUS_CONTRAST_RATIO}:1 minimum.`,
      );
    }
  } catch {
    reasons.push("Invalid focus outline or background color.");
  }

  let notObscured = true;
  if (input.targetRect && Number.isFinite(input.viewportHeight) && (input.viewportHeight ?? 0) > 0) {
    const topInset = Math.max(0, input.stickyTopInsetPx ?? 0);
    const bottomInset = Math.max(0, input.stickyBottomInsetPx ?? 0);
    const visibleTop = topInset;
    const visibleBottom = (input.viewportHeight as number) - bottomInset;
    const rectTop = input.targetRect.y;
    const rectBottom = input.targetRect.y + input.targetRect.height;

    if (rectBottom <= visibleTop || rectTop >= visibleBottom) {
      notObscured = false;
      reasons.push("Focused element is fully obscured by sticky header or footer chrome.");
    } else if (rectTop < visibleTop || rectBottom > visibleBottom) {
      notObscured = false;
      reasons.push("Focused element is partially obscured by sticky header or footer chrome.");
    }
  }

  const meetsAppearance = widthOk && contrastOk;
  return {
    pass: meetsAppearance && notObscured,
    meetsAppearance,
    notObscured,
    contrast,
    reasons,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Screen-Reader Landmark & Live-Region Validator (WCAG 1.3.1, 4.1.3)      */
/* -------------------------------------------------------------------------- */

export type LandmarkRole =
  | "banner"
  | "navigation"
  | "main"
  | "complementary"
  | "contentinfo"
  | "region"
  | "search"
  | "form";

export interface LandmarkNode {
  readonly role: LandmarkRole;
  readonly label?: string | null;
  readonly id?: string;
}

export interface LiveRegionNode {
  readonly id: string;
  readonly ariaLive?: "polite" | "assertive" | "off";
  readonly role?: "status" | "alert" | "log" | "timer" | "marquee";
  readonly ariaAtomic?: boolean;
  readonly ariaRelevant?: string;
  readonly isUrgentError?: boolean;
}

export interface A11yValidationIssue {
  readonly severity: "error" | "warning";
  readonly code: string;
  readonly message: string;
  readonly targetId?: string;
}

export interface A11yValidationReport {
  readonly valid: boolean;
  readonly errors: readonly A11yValidationIssue[];
  readonly warnings: readonly A11yValidationIssue[];
}

/**
 * Validate page landmark structure for screen-reader navigation:
 * requires exactly one `main`, recommends `banner`/`navigation`/`contentinfo`,
 * and requires unique accessible names for repeated landmark roles.
 */
export function validateLandmarks(landmarks: readonly LandmarkNode[]): A11yValidationReport {
  const errors: A11yValidationIssue[] = [];
  const warnings: A11yValidationIssue[] = [];
  const byRole = new Map<LandmarkRole, LandmarkNode[]>();

  for (const node of landmarks) {
    const list = byRole.get(node.role) ?? [];
    list.push(node);
    byRole.set(node.role, list);
  }

  const mainNodes = byRole.get("main") ?? [];
  if (mainNodes.length === 0) {
    errors.push({
      severity: "error",
      code: "landmark-main-missing",
      message: "Page must define exactly one 'main' landmark.",
    });
  } else if (mainNodes.length > 1) {
    errors.push({
      severity: "error",
      code: "landmark-main-duplicate",
      message: `Found ${mainNodes.length} 'main' landmarks; only one is permitted.`,
    });
  }

  for (const [role, nodes] of byRole.entries()) {
    if (role === "region") {
      for (const node of nodes) {
        if (!node.label || !node.label.trim()) {
          errors.push({
            severity: "error",
            code: "landmark-region-unlabeled",
            message: "A 'region' landmark must have a non-empty accessible label.",
            targetId: node.id,
          });
        }
      }
    }

    if (nodes.length > 1) {
      const seenLabels = new Set<string>();
      for (const node of nodes) {
        const normalized = (node.label ?? "").trim().toLowerCase();
        if (!normalized) {
          errors.push({
            severity: "error",
            code: "landmark-duplicate-unlabeled",
            message: `Multiple '${role}' landmarks must each have a unique label.`,
            targetId: node.id,
          });
        } else if (seenLabels.has(normalized)) {
          errors.push({
            severity: "error",
            code: "landmark-duplicate-label",
            message: `Duplicate label '${node.label?.trim()}' on '${role}' landmark.`,
            targetId: node.id,
          });
        } else {
          seenLabels.add(normalized);
        }
      }
    }
  }

  if (!byRole.has("banner")) {
    warnings.push({
      severity: "warning",
      code: "landmark-banner-missing",
      message: "Consider including a 'banner' (header) landmark.",
    });
  }
  if (!byRole.has("navigation")) {
    warnings.push({
      severity: "warning",
      code: "landmark-nav-missing",
      message: "Consider including a 'navigation' landmark.",
    });
  }
  if (!byRole.has("contentinfo")) {
    warnings.push({
      severity: "warning",
      code: "landmark-contentinfo-missing",
      message: "Consider including a 'contentinfo' (footer) landmark.",
    });
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Validate ARIA live regions for duplicate IDs, missing semantics, and
 * unnecessary `assertive` interruptions.
 */
export function validateLiveRegions(regions: readonly LiveRegionNode[]): A11yValidationReport {
  const errors: A11yValidationIssue[] = [];
  const warnings: A11yValidationIssue[] = [];
  const seenIds = new Set<string>();

  for (const region of regions) {
    const trimmedId = region.id.trim();
    if (!trimmedId) {
      errors.push({
        severity: "error",
        code: "live-region-id-missing",
        message: "Live region must declare a stable non-empty id.",
      });
      continue;
    }

    if (seenIds.has(trimmedId)) {
      errors.push({
        severity: "error",
        code: "live-region-id-duplicate",
        message: `Duplicate live region id '${trimmedId}'.`,
        targetId: trimmedId,
      });
    } else {
      seenIds.add(trimmedId);
    }

    const effectiveLive =
      region.ariaLive ??
      (region.role === "alert"
        ? "assertive"
        : region.role === "status" || region.role === "log"
          ? "polite"
          : "off");

    if (effectiveLive === "off") {
      warnings.push({
        severity: "warning",
        code: "live-region-silent",
        message: `Live region '${trimmedId}' resolves to aria-live="off" and will not announce updates.`,
        targetId: trimmedId,
      });
    }

    if (effectiveLive === "assertive" && !region.isUrgentError) {
      warnings.push({
        severity: "warning",
        code: "live-region-assertive-non-urgent",
        message: `Live region '${trimmedId}' uses 'assertive' for a non-urgent update; prefer 'polite'.`,
        targetId: trimmedId,
      });
    }

    if (region.ariaAtomic === undefined && (region.role === "status" || region.role === "alert")) {
      warnings.push({
        severity: "warning",
        code: "live-region-atomic-unspecified",
        message: `Live region '${trimmedId}' should explicitly set aria-atomic for predictable announcements.`,
        targetId: trimmedId,
      });
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

/* -------------------------------------------------------------------------- */
/* 3. Reduced-Motion Helper (WCAG 2.2 SC 2.3.3)                               */
/* -------------------------------------------------------------------------- */

export interface MatchMediaLike {
  (query: string): { readonly matches: boolean };
}

export interface MotionPreferences {
  readonly reducedMotion?: boolean;
  readonly matchMedia?: MatchMediaLike | null;
}

export interface MotionConfigOptions {
  readonly allowOpacityFade?: boolean;
  readonly fastMs?: number;
  readonly normalMs?: number;
  readonly slowMs?: number;
}

export interface MotionConfig {
  readonly reduced: boolean;
  readonly fastMs: number;
  readonly normalMs: number;
  readonly slowMs: number;
  readonly opacityFadeMs: number;
  readonly allowParallax: boolean;
  readonly allowAutoplay: boolean;
  readonly allowSpringBounce: boolean;
  readonly easing: string;
}

export interface MotionCssVars {
  readonly "--motion-duration-fast": string;
  readonly "--motion-duration-normal": string;
  readonly "--motion-duration-slow": string;
  readonly "--motion-duration-fade": string;
  readonly "--motion-scale": string;
}

/**
 * Detect whether the user prefers reduced motion without hard DOM dependencies.
 */
export function prefersReducedMotion(env: MotionPreferences = {}): boolean {
  if (typeof env.reducedMotion === "boolean") {
    return env.reducedMotion;
  }

  const mm =
    env.matchMedia !== undefined
      ? env.matchMedia
      : typeof globalThis !== "undefined" &&
          typeof (globalThis as { matchMedia?: MatchMediaLike }).matchMedia === "function"
        ? (globalThis as { matchMedia: MatchMediaLike }).matchMedia
        : null;

  if (!mm) {
    return false;
  }

  try {
    return Boolean(mm("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

/**
 * Resolve safe animation durations and capabilities given reduced-motion state.
 */
export function resolveMotionConfig(
  reduced: boolean,
  options: MotionConfigOptions = {},
): MotionConfig {
  const fastMs = Math.max(0, options.fastMs ?? 120);
  const normalMs = Math.max(0, options.normalMs ?? 180);
  const slowMs = Math.max(0, options.slowMs ?? 300);
  const allowOpacityFade = options.allowOpacityFade ?? true;

  if (reduced) {
    return {
      reduced: true,
      fastMs: 0,
      normalMs: 0,
      slowMs: 0,
      opacityFadeMs: allowOpacityFade ? 90 : 0,
      allowParallax: false,
      allowAutoplay: false,
      allowSpringBounce: false,
      easing: "linear",
    };
  }

  return {
    reduced: false,
    fastMs,
    normalMs,
    slowMs,
    opacityFadeMs: normalMs,
    allowParallax: true,
    allowAutoplay: true,
    allowSpringBounce: true,
    easing: "cubic-bezier(0.2, 0, 0, 1)",
  };
}

/**
 * Build CSS custom properties for motion durations matching `index.css`.
 */
export function buildMotionCssVars(
  reduced: boolean,
  options: MotionConfigOptions = {},
): MotionCssVars {
  const config = resolveMotionConfig(reduced, options);
  return {
    "--motion-duration-fast": `${config.fastMs}ms`,
    "--motion-duration-normal": `${config.normalMs}ms`,
    "--motion-duration-slow": `${config.slowMs}ms`,
    "--motion-duration-fade": `${config.opacityFadeMs}ms`,
    "--motion-scale": config.reduced ? "0" : "1",
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 44px Touch Target & Spacing Checker (WCAG 2.2 SC 2.5.8 + Mobile HIG)    */
/* -------------------------------------------------------------------------- */

export const MIN_WCAG_TARGET_PX = 24;
export const ERGONOMIC_TARGET_PX = 44;
export const MIN_TARGET_GAP_PX = 8;

export interface TouchTargetRect extends Rect2D {
  readonly id: string;
  readonly inlineException?: boolean;
}

export interface TargetCheckResult {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly wcagAaPass: boolean;
  readonly ergonomic44Pass: boolean;
  readonly inlineException: boolean;
  readonly shortfallWidthPx: number;
  readonly shortfallHeightPx: number;
}

export interface TargetOverlapPair {
  readonly firstId: string;
  readonly secondId: string;
  readonly gapPx: number;
}

export interface TouchTargetAuditResult {
  readonly allWcagAaPass: boolean;
  readonly allErgonomic44Pass: boolean;
  readonly spacingPass: boolean;
  readonly targets: readonly TargetCheckResult[];
  readonly spacingViolations: readonly TargetOverlapPair[];
}

function rectEdgeGap(a: Rect2D, b: Rect2D): number {
  const dx = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
  const dy = Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height));
  return Math.hypot(dx, dy);
}

/**
 * Audit interactive targets for WCAG 2.2 SC 2.5.8 (24x24px minimum),
 * mobile ergonomic sizing (44x44px recommended), and inter-target spacing.
 */
export function evaluateTouchTargets(
  targets: readonly TouchTargetRect[],
  options: { readonly minGapPx?: number; readonly ergonomicMinPx?: number } = {},
): TouchTargetAuditResult {
  const minGapPx = Math.max(0, options.minGapPx ?? MIN_TARGET_GAP_PX);
  const ergonomicMinPx = Math.max(MIN_WCAG_TARGET_PX, options.ergonomicMinPx ?? ERGONOMIC_TARGET_PX);

  const results: TargetCheckResult[] = targets.map((t) => {
    const inlineException = Boolean(t.inlineException);
    const wcagAaPass =
      inlineException || (t.width >= MIN_WCAG_TARGET_PX && t.height >= MIN_WCAG_TARGET_PX);
    const ergonomic44Pass =
      inlineException || (t.width >= ergonomicMinPx && t.height >= ergonomicMinPx);
    return {
      id: t.id,
      width: t.width,
      height: t.height,
      wcagAaPass,
      ergonomic44Pass,
      inlineException,
      shortfallWidthPx: inlineException ? 0 : Math.max(0, ergonomicMinPx - t.width),
      shortfallHeightPx: inlineException ? 0 : Math.max(0, ergonomicMinPx - t.height),
    };
  });

  const spacingViolations: TargetOverlapPair[] = [];
  for (let i = 0; i < targets.length; i += 1) {
    for (let j = i + 1; j < targets.length; j += 1) {
      const a = targets[i];
      const b = targets[j];
      if (a.inlineException || b.inlineException) continue;
      const gapPx = rectEdgeGap(a, b);
      if (gapPx < minGapPx) {
        spacingViolations.push({
          firstId: a.id,
          secondId: b.id,
          gapPx: Number(gapPx.toFixed(2)),
        });
      }
    }
  }

  return {
    allWcagAaPass: results.every((r) => r.wcagAaPass),
    allErgonomic44Pass: results.every((r) => r.ergonomic44Pass),
    spacingPass: spacingViolations.length === 0,
    targets: results,
    spacingViolations,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. 200% Zoom / 320px Reflow Checker (WCAG 2.2 SC 1.4.4, 1.4.10)            */
/* -------------------------------------------------------------------------- */

export const REFLOW_VIEWPORT_WIDTH_PX = 320;
export const REFLOW_VIEWPORT_HEIGHT_PX = 256;
export const ZOOM_200_FONT_SCALE = 2;

export interface ReflowBoxInput {
  readonly id: string;
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly exemptTwoDimensional?: boolean;
  readonly fontClippedAt200?: boolean;
}

export interface ReflowAuditOptions {
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly stickyChromeHeightPx?: number;
  readonly maxChromeRatio?: number;
}

export interface ReflowIssue {
  readonly id: string;
  readonly code: "horizontal-overflow" | "zoom-200-clipping" | "sticky-chrome-excess";
  readonly overflowPx?: number;
  readonly message: string;
}

export interface ReflowAuditResult {
  readonly pass: boolean;
  readonly viewportWidth: number;
  readonly availableContentHeightPx: number;
  readonly issues: readonly ReflowIssue[];
}

/**
 * Evaluate layout boxes against WCAG 2.2 SC 1.4.10 (320px CSS reflow without
 * horizontal scrolling) and SC 1.4.4 (200% text resize without clipping).
 */
export function evaluateReflow(
  boxes: readonly ReflowBoxInput[],
  options: ReflowAuditOptions = {},
): ReflowAuditResult {
  const viewportWidth = Math.max(1, options.viewportWidth ?? REFLOW_VIEWPORT_WIDTH_PX);
  const viewportHeight = Math.max(1, options.viewportHeight ?? REFLOW_VIEWPORT_HEIGHT_PX);
  const stickyChromeHeightPx = Math.max(0, options.stickyChromeHeightPx ?? 0);
  const maxChromeRatio = Math.min(0.8, Math.max(0.1, options.maxChromeRatio ?? 0.35));

  const issues: ReflowIssue[] = [];

  for (const box of boxes) {
    if (!box.exemptTwoDimensional && box.scrollWidth > box.clientWidth) {
      const overflowPx = Number((box.scrollWidth - box.clientWidth).toFixed(2));
      issues.push({
        id: box.id,
        code: "horizontal-overflow",
        overflowPx,
        message: `Element '${box.id}' overflows horizontally by ${overflowPx}px at ${viewportWidth}px viewport.`,
      });
    }

    if (box.fontClippedAt200) {
      issues.push({
        id: box.id,
        code: "zoom-200-clipping",
        message: `Element '${box.id}' clips text when scaled to 200% zoom.`,
      });
    }
  }

  const availableContentHeightPx = Math.max(0, viewportHeight - stickyChromeHeightPx);
  if (stickyChromeHeightPx / viewportHeight > maxChromeRatio) {
    issues.push({
      id: "viewport-chrome",
      code: "sticky-chrome-excess",
      message: `Sticky chrome (${stickyChromeHeightPx}px) consumes over ${Math.round(maxChromeRatio * 100)}% of ${viewportHeight}px viewport height.`,
    });
  }

  return {
    pass: issues.length === 0,
    viewportWidth,
    availableContentHeightPx,
    issues,
  };
}

/* -------------------------------------------------------------------------- */
/* 6. Form A11y Label / Error / Autocomplete Descriptor Builder (SC 1.3.5,3.3)*/
/* -------------------------------------------------------------------------- */

export const VALID_AUTOCOMPLETE_TOKENS = new Set<string>([
  "off",
  "on",
  "name",
  "given-name",
  "family-name",
  "email",
  "username",
  "new-password",
  "current-password",
  "one-time-code",
  "organization",
  "street-address",
  "postal-code",
  "country",
  "tel",
  "url",
  "search",
]);

export interface FormFieldDescriptorInput {
  readonly id: string;
  readonly label: string;
  readonly hint?: string | null;
  readonly error?: string | null;
  readonly required?: boolean;
  readonly autocomplete?: string | null;
  readonly inputMode?: "none" | "text" | "decimal" | "numeric" | "tel" | "search" | "email" | "url";
  readonly showError?: boolean;
}

export interface FormFieldA11yDescriptor {
  readonly id: string;
  readonly labelFor: string;
  readonly labelId: string;
  readonly hintId: string | null;
  readonly errorId: string | null;
  readonly autoComplete: string | undefined;
  readonly autoCompleteValid: boolean;
  readonly inputProps: {
    readonly id: string;
    readonly "aria-labelledby": string;
    readonly "aria-describedby": string | undefined;
    readonly "aria-invalid": boolean;
    readonly "aria-required": boolean;
    readonly "aria-errormessage": string | undefined;
    readonly required: boolean;
    readonly autoComplete: string | undefined;
    readonly inputMode: FormFieldDescriptorInput["inputMode"];
  };
  readonly errorProps: {
    readonly id: string;
    readonly role: "alert";
    readonly "aria-live": "polite";
  } | null;
}

/**
 * Build consistent ARIA attributes for form controls including linked label,
 * hint/error `aria-describedby`, validation state, and validated `autoComplete`.
 */
export function buildFormFieldA11yDescriptor(
  input: FormFieldDescriptorInput,
): FormFieldA11yDescriptor {
  const id = input.id.trim();
  if (!id) {
    throw new RangeError("Form field id must be a non-empty string.");
  }

  const labelId = `${id}-label`;
  const hasHint = typeof input.hint === "string" && input.hint.trim().length > 0;
  const hasError =
    typeof input.error === "string" &&
    input.error.trim().length > 0 &&
    (input.showError ?? true);

  const hintId = hasHint ? `${id}-hint` : null;
  const errorId = hasError ? `${id}-error` : null;

  const describedByIds = [hintId, errorId].filter((v): v is string => v !== null);
  const describedBy = describedByIds.length > 0 ? describedByIds.join(" ") : undefined;

  const rawAuto = typeof input.autocomplete === "string" ? input.autocomplete.trim().toLowerCase() : "";
  const autoCompleteValid = rawAuto.length === 0 || VALID_AUTOCOMPLETE_TOKENS.has(rawAuto);
  const autoComplete = rawAuto.length > 0 && autoCompleteValid ? rawAuto : undefined;

  const required = Boolean(input.required);

  return {
    id,
    labelFor: id,
    labelId,
    hintId,
    errorId,
    autoComplete,
    autoCompleteValid,
    inputProps: {
      id,
      "aria-labelledby": labelId,
      "aria-describedby": describedBy,
      "aria-invalid": hasError,
      "aria-required": required,
      "aria-errormessage": errorId ?? undefined,
      required,
      autoComplete,
      inputMode: input.inputMode,
    },
    errorProps: errorId
      ? {
          id: errorId,
          role: "alert",
          "aria-live": "polite",
        }
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. WebVTT Caption / Transcript Parser & Serializer (SC 1.2.2, 1.2.3)       */
/* -------------------------------------------------------------------------- */

export interface VttCue {
  readonly id?: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly settings?: string;
}

export interface VttParseIssue {
  readonly line: number;
  readonly message: string;
}

export interface VttParseResult {
  readonly valid: boolean;
  readonly cues: readonly VttCue[];
  readonly issues: readonly VttParseIssue[];
}

export interface VttReadabilityStats {
  readonly cueCount: number;
  readonly maxCharsPerSecond: number;
  readonly avgCharsPerSecond: number;
  readonly overlappingCues: number;
  readonly issues: readonly string[];
}

const VTT_TIMESTAMP_RE = /^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/;

/**
 * Parse a WebVTT timestamp (`HH:MM:SS.mmm` or `MM:SS.mmm`) into milliseconds.
 */
export function parseVttTimestamp(raw: string): number | null {
  const match = VTT_TIMESTAMP_RE.exec(raw.trim());
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);

  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1_000 + millis;
}

/**
 * Format milliseconds into canonical WebVTT `HH:MM:SS.mmm` format.
 */
export function formatVttTimestamp(ms: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(ms) ? ms : 0));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const millis = safe % 1_000;

  return (
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}:` +
    `${String(seconds).padStart(2, "0")}.` +
    `${String(millis).padStart(3, "0")}`
  );
}

/**
 * Parse a WebVTT string into structured cues and report structural issues.
 */
export function parseWebVtt(input: string): VttParseResult {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const issues: VttParseIssue[] = [];
  const cues: VttCue[] = [];

  if (lines.length === 0 || !lines[0].trim().startsWith("WEBVTT")) {
    issues.push({ line: 1, message: "Missing WEBVTT header signature." });
  }

  let i = 1;
  while (i < lines.length) {
    if (lines[i].trim() === "") {
      i += 1;
      continue;
    }

    if (lines[i].trim().startsWith("NOTE")) {
      while (i < lines.length && lines[i].trim() !== "") {
        i += 1;
      }
      continue;
    }

    const blockStartLine = i + 1;
    let id: string | undefined;
    let timingLine = lines[i].trim();

    if (!timingLine.includes("-->")) {
      id = timingLine;
      i += 1;
      if (i >= lines.length) {
        issues.push({ line: blockStartLine, message: `Cue '${id}' missing timing line.` });
        break;
      }
      timingLine = lines[i].trim();
    }

    const arrowIdx = timingLine.indexOf("-->");
    if (arrowIdx === -1) {
      issues.push({ line: i + 1, message: `Invalid cue timing line: "${timingLine}".` });
      while (i < lines.length && lines[i].trim() !== "") i += 1;
      continue;
    }

    const startRaw = timingLine.slice(0, arrowIdx).trim();
    const afterArrow = timingLine.slice(arrowIdx + 3).trim();
    const spaceIdx = afterArrow.search(/\s/);
    const endRaw = spaceIdx === -1 ? afterArrow : afterArrow.slice(0, spaceIdx);
    const settings = spaceIdx === -1 ? undefined : afterArrow.slice(spaceIdx).trim() || undefined;

    const startMs = parseVttTimestamp(startRaw);
    const endMs = parseVttTimestamp(endRaw);

    if (startMs === null || endMs === null) {
      issues.push({ line: i + 1, message: `Unparseable timestamp in "${timingLine}".` });
      while (i < lines.length && lines[i].trim() !== "") i += 1;
      continue;
    }

    if (endMs <= startMs) {
      issues.push({
        line: i + 1,
        message: `Cue end (${endRaw}) must be after start (${startRaw}).`,
      });
    }

    i += 1;
    const textLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== "") {
      textLines.push(lines[i]);
      i += 1;
    }

    const text = textLines.join("\n").trim();
    if (!text) {
      issues.push({ line: blockStartLine, message: "Cue has empty caption text." });
    }

    cues.push({
      ...(id ? { id } : {}),
      startMs,
      endMs,
      text,
      ...(settings ? { settings } : {}),
    });
  }

  return {
    valid: issues.length === 0,
    cues,
    issues,
  };
}

/**
 * Serialize cues back to a valid WebVTT document.
 */
export function serializeWebVtt(cues: readonly VttCue[]): string {
  const blocks = cues.map((cue) => {
    const header = cue.id ? `${cue.id}\n` : "";
    const settingsSuffix = cue.settings ? ` ${cue.settings.trim()}` : "";
    const timing = `${formatVttTimestamp(cue.startMs)} --> ${formatVttTimestamp(cue.endMs)}${settingsSuffix}`;
    return `${header}${timing}\n${cue.text}`;
  });
  return blocks.length > 0 ? `WEBVTT\n\n${blocks.join("\n\n")}\n` : "WEBVTT\n";
}

/**
 * Generate a plain-text transcript from parsed WebVTT cues.
 */
export function formatTranscript(
  cues: readonly VttCue[],
  options: { readonly includeTimestamps?: boolean } = {},
): string {
  const includeTimestamps = options.includeTimestamps ?? false;
  return cues
    .map((cue) => {
      const cleaned = cue.text.replace(/\s+/g, " ").trim();
      if (!includeTimestamps) return cleaned;
      return `[${formatVttTimestamp(cue.startMs)}] ${cleaned}`;
    })
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Return all cues active at a given playback timestamp (inclusive start, exclusive end).
 */
export function getActiveVttCues(cues: readonly VttCue[], timeMs: number): VttCue[] {
  if (!Number.isFinite(timeMs)) return [];
  return cues.filter((cue) => timeMs >= cue.startMs && timeMs < cue.endMs);
}

/**
 * Check caption readability metrics (characters per second and overlaps).
 */
export function evaluateVttReadability(
  cues: readonly VttCue[],
  options: { readonly maxCps?: number } = {},
): VttReadabilityStats {
  const maxCpsLimit = options.maxCps ?? 21;
  const issues: string[] = [];
  let maxCps = 0;
  let totalCps = 0;
  let overlappingCues = 0;

  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    const durationSec = Math.max(0.001, (cue.endMs - cue.startMs) / 1000);
    const charCount = cue.text.replace(/\s+/g, " ").trim().length;
    const cps = charCount / durationSec;
    totalCps += cps;
    if (cps > maxCps) maxCps = cps;

    if (cps > maxCpsLimit) {
      issues.push(
        `Cue ${cue.id ?? i + 1} reads at ${cps.toFixed(1)} chars/s (recommended <= ${maxCpsLimit}).`,
      );
    }

    if (i > 0 && cue.startMs < cues[i - 1].endMs) {
      overlappingCues += 1;
      issues.push(`Cue ${cue.id ?? i + 1} overlaps with the previous cue.`);
    }
  }

  return {
    cueCount: cues.length,
    maxCharsPerSecond: Number(maxCps.toFixed(2)),
    avgCharsPerSecond: cues.length > 0 ? Number((totalCps / cues.length).toFixed(2)) : 0,
    overlappingCues,
    issues,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. Forced-Colors / High-Contrast Token Map (SC 1.4.3, 1.4.11)              */
/* -------------------------------------------------------------------------- */

export type ContrastMode =
  | "default-dark"
  | "default-light"
  | "high-contrast-dark"
  | "high-contrast-light"
  | "forced-colors";

export interface ContrastTokenSet {
  readonly mode: ContrastMode;
  readonly bg: string;
  readonly surface: string;
  readonly text: string;
  readonly mutedText: string;
  readonly link: string;
  readonly accent: string;
  readonly accentText: string;
  readonly border: string;
  readonly focusRing: string;
  readonly danger: string;
  readonly success: string;
}

export interface ContrastPreferenceInput {
  readonly forcedColors?: boolean;
  readonly prefersContrastMore?: boolean;
  readonly colorScheme?: "dark" | "light";
}

export const CONTRAST_TOKEN_MAP: Readonly<Record<ContrastMode, ContrastTokenSet>> = {
  "default-dark": {
    mode: "default-dark",
    bg: "#09090b",
    surface: "#18181b",
    text: "#fafafa",
    mutedText: "#a1a1aa",
    link: "#a5b4fc",
    accent: "#4f46e5",
    accentText: "#ffffff",
    border: "#71717a",
    focusRing: "#818cf8",
    danger: "#f87171",
    success: "#34d399",
  },
  "default-light": {
    mode: "default-light",
    bg: "#f8fafc",
    surface: "#ffffff",
    text: "#09090b",
    mutedText: "#52525b",
    link: "#4338ca",
    accent: "#4f46e5",
    accentText: "#ffffff",
    border: "#71717a",
    focusRing: "#4338ca",
    danger: "#b91c1c",
    success: "#047857",
  },
  "high-contrast-dark": {
    mode: "high-contrast-dark",
    bg: "#000000",
    surface: "#0a0a0a",
    text: "#ffffff",
    mutedText: "#e4e4e7",
    link: "#93c5fd",
    accent: "#fde047",
    accentText: "#000000",
    border: "#ffffff",
    focusRing: "#fde047",
    danger: "#fca5a5",
    success: "#86efac",
  },
  "high-contrast-light": {
    mode: "high-contrast-light",
    bg: "#ffffff",
    surface: "#f4f4f5",
    text: "#000000",
    mutedText: "#18181b",
    link: "#0000ee",
    accent: "#000000",
    accentText: "#ffffff",
    border: "#000000",
    focusRing: "#0000ee",
    danger: "#7f1d1d",
    success: "#14532d",
  },
  "forced-colors": {
    mode: "forced-colors",
    bg: "Canvas",
    surface: "Canvas",
    text: "CanvasText",
    mutedText: "GrayText",
    link: "LinkText",
    accent: "Highlight",
    accentText: "HighlightText",
    border: "ButtonBorder",
    focusRing: "Highlight",
    danger: "Mark",
    success: "CanvasText",
  },
};

/**
 * Select the active contrast token map from OS/user media preferences.
 */
export function resolveContrastTokens(
  prefs: ContrastPreferenceInput = {},
): ContrastTokenSet {
  if (prefs.forcedColors) {
    return CONTRAST_TOKEN_MAP["forced-colors"];
  }
  const scheme = prefs.colorScheme ?? "dark";
  if (prefs.prefersContrastMore) {
    return scheme === "light"
      ? CONTRAST_TOKEN_MAP["high-contrast-light"]
      : CONTRAST_TOKEN_MAP["high-contrast-dark"];
  }
  return scheme === "light"
    ? CONTRAST_TOKEN_MAP["default-light"]
    : CONTRAST_TOKEN_MAP["default-dark"];
}

/**
 * Verify WCAG 2.2 AA contrast compliance for any non-system hex token palette.
 */
export function auditContrastTokenPalette(mode: Exclude<ContrastMode, "forced-colors">): {
  readonly pass: boolean;
  readonly failures: readonly string[];
} {
  const tokens = CONTRAST_TOKEN_MAP[mode];
  const failures: string[] = [];

  if (!meetsWcagAa(tokens.text, tokens.bg)) failures.push(`${mode}: text on bg`);
  if (!meetsWcagAa(tokens.text, tokens.surface)) failures.push(`${mode}: text on surface`);
  if (!meetsWcagAa(tokens.mutedText, tokens.bg)) failures.push(`${mode}: mutedText on bg`);
  if (!meetsWcagAa(tokens.mutedText, tokens.surface)) failures.push(`${mode}: mutedText on surface`);
  if (!meetsWcagAa(tokens.link, tokens.bg)) failures.push(`${mode}: link on bg`);
  if (!meetsWcagAa(tokens.accentText, tokens.accent)) failures.push(`${mode}: accentText on accent`);
  if (!meetsWcagAa(tokens.danger, tokens.bg)) failures.push(`${mode}: danger on bg`);
  if (!meetsWcagAa(tokens.success, tokens.bg)) failures.push(`${mode}: success on bg`);
  if (!meetsWcagUi(tokens.border, tokens.bg)) failures.push(`${mode}: border on bg`);
  if (!meetsWcagUi(tokens.focusRing, tokens.bg)) failures.push(`${mode}: focusRing on bg`);
  if (!meetsWcagUi(tokens.focusRing, tokens.surface)) failures.push(`${mode}: focusRing on surface`);

  return { pass: failures.length === 0, failures };
}

/* -------------------------------------------------------------------------- */
/* 9. Mobile Thumb-Zone & Safe-Area Inset Helper                              */
/* -------------------------------------------------------------------------- */

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export type Handedness = "right" | "left" | "either";
export type ThumbZoneClass = "easy" | "stretch" | "hard";

export interface ThumbZoneClassification {
  readonly zone: ThumbZoneClass;
  readonly normalizedX: number;
  readonly normalizedY: number;
}

export interface BottomBarLayout {
  readonly totalHeightPx: number;
  readonly paddingTopPx: number;
  readonly paddingRightPx: number;
  readonly paddingBottomPx: number;
  readonly paddingLeftPx: number;
}

function clampInset(value: number | undefined, minPadding: number): number {
  const numeric = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.max(minPadding, Math.max(0, numeric));
}

/**
 * Normalize device safe-area insets (notch, Dynamic Island, home indicator)
 * against a minimum ergonomic padding floor.
 */
export function computeSafeAreaInsets(
  raw: Partial<SafeAreaInsets> = {},
  minPadding = 0,
): SafeAreaInsets {
  const floor = Math.max(0, Number.isFinite(minPadding) ? minPadding : 0);
  return {
    top: clampInset(raw.top, floor),
    right: clampInset(raw.right, floor),
    bottom: clampInset(raw.bottom, floor),
    left: clampInset(raw.left, floor),
  };
}

/**
 * Emit CSS `padding` shorthand using `env(safe-area-inset-*)` with pixel fallbacks.
 */
export function buildSafeAreaCssPadding(
  insets: Partial<SafeAreaInsets> = {},
  extraPaddingPx = 12,
): string {
  const safe = computeSafeAreaInsets(insets, 0);
  const extra = Math.max(0, extraPaddingPx);
  return [
    `max(${extra}px, env(safe-area-inset-top, ${safe.top}px))`,
    `max(${extra}px, env(safe-area-inset-right, ${safe.right}px))`,
    `max(${extra}px, env(safe-area-inset-bottom, ${safe.bottom}px))`,
    `max(${extra}px, env(safe-area-inset-left, ${safe.left}px))`,
  ].join(" ");
}

/**
 * Classify a viewport point into mobile one-handed thumb reachability zones.
 */
export function classifyThumbZone(
  point: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
  handedness: Handedness = "right",
): ThumbZoneClassification {
  const width = Math.max(1, viewport.width);
  const height = Math.max(1, viewport.height);
  const nx = Math.min(1, Math.max(0, point.x / width));
  const ny = Math.min(1, Math.max(0, point.y / height));

  if (ny < 0.35) {
    return { zone: "hard", normalizedX: Number(nx.toFixed(3)), normalizedY: Number(ny.toFixed(3)) };
  }

  // Distance from preferred thumb anchor near bottom corner.
  const anchorX = handedness === "left" ? 0.15 : handedness === "right" ? 0.85 : 0.5;
  const anchorY = 0.88;
  const distance = Math.hypot((nx - anchorX) * 0.9, ny - anchorY);

  const easyThreshold = handedness === "either" ? 0.38 : 0.42;
  const stretchThreshold = 0.66;

  const zone: ThumbZoneClass =
    distance <= easyThreshold ? "easy" : distance <= stretchThreshold ? "stretch" : "hard";

  return {
    zone,
    normalizedX: Number(nx.toFixed(3)),
    normalizedY: Number(ny.toFixed(3)),
  };
}

/**
 * Compute bottom-docked action bar geometry respecting safe-area home indicators.
 */
export function resolveBottomBarLayout(
  rawInsets: Partial<SafeAreaInsets> = {},
  options: { readonly barHeightPx?: number; readonly horizontalPaddingPx?: number } = {},
): BottomBarLayout {
  const barHeightPx = Math.max(ERGONOMIC_TARGET_PX, options.barHeightPx ?? 56);
  const horizontal = Math.max(0, options.horizontalPaddingPx ?? 16);
  const safe = computeSafeAreaInsets(rawInsets, 0);

  return {
    totalHeightPx: barHeightPx + safe.bottom,
    paddingTopPx: 8,
    paddingRightPx: Math.max(horizontal, safe.right),
    paddingBottomPx: Math.max(8, safe.bottom),
    paddingLeftPx: Math.max(horizontal, safe.left),
  };
}

/* -------------------------------------------------------------------------- */
/* 10. Tablet / Foldable Breakpoint Layout Resolver                           */
/* -------------------------------------------------------------------------- */

export type BreakpointName =
  | "compact-phone"
  | "large-phone"
  | "tablet-portrait"
  | "tablet-landscape"
  | "desktop";

export type DevicePosture = "flat" | "folded" | "half-opened";

export type LayoutMode =
  | "single-column"
  | "split-pane"
  | "dual-screen-vertical"
  | "dual-screen-horizontal"
  | "three-pane-studio";

export type InspectorPlacement = "bottom-sheet" | "side-drawer" | "docked-rail";

export interface FoldableViewportInput {
  readonly width: number;
  readonly height: number;
  readonly posture?: DevicePosture;
  readonly viewportSegments?: readonly Rect2D[];
  readonly hingeWidthPx?: number;
}

export interface ResponsiveLayoutPlan {
  readonly breakpoint: BreakpointName;
  readonly layoutMode: LayoutMode;
  readonly inspectorPlacement: InspectorPlacement;
  readonly toolbarPosition: "bottom" | "side" | "top";
  readonly hingeGutterPx: number;
  readonly columns: 1 | 2 | 3;
}

export const BREAKPOINTS_PX = {
  largePhone: 600,
  tabletPortrait: 768,
  tabletLandscape: 1024,
  desktop: 1280,
} as const;

/**
 * Resolve responsive studio layout for phones, tablets, desktops, and
 * dual-screen / foldable postures.
 */
export function resolveResponsiveLayout(input: FoldableViewportInput): ResponsiveLayoutPlan {
  const width = Math.max(1, input.width);
  const height = Math.max(1, input.height);
  const posture = input.posture ?? "flat";
  const segments = input.viewportSegments ?? [];

  const breakpoint: BreakpointName =
    width >= BREAKPOINTS_PX.desktop
      ? "desktop"
      : width >= BREAKPOINTS_PX.tabletLandscape
        ? "tablet-landscape"
        : width >= BREAKPOINTS_PX.tabletPortrait
          ? "tablet-portrait"
          : width >= BREAKPOINTS_PX.largePhone
            ? "large-phone"
            : "compact-phone";

  if (segments.length >= 2) {
    const first = segments[0];
    const second = segments[1];
    const sideBySide = Math.abs(second.x - first.x) >= Math.abs(second.y - first.y);

    if (sideBySide) {
      const gap = Math.max(0, second.x - (first.x + first.width));
      return {
        breakpoint,
        layoutMode: "dual-screen-vertical",
        inspectorPlacement: "docked-rail",
        toolbarPosition: "top",
        hingeGutterPx: Math.max(gap, input.hingeWidthPx ?? 0),
        columns: 2,
      };
    }

    const gap = Math.max(0, second.y - (first.y + first.height));
    return {
      breakpoint,
      layoutMode: "dual-screen-horizontal",
      inspectorPlacement: "bottom-sheet",
      toolbarPosition: "bottom",
      hingeGutterPx: Math.max(gap, input.hingeWidthPx ?? 0),
      columns: 1,
    };
  }

  if (posture === "half-opened") {
    const isLandscape = width >= height;
    return {
      breakpoint,
      layoutMode: isLandscape ? "dual-screen-vertical" : "dual-screen-horizontal",
      inspectorPlacement: isLandscape ? "docked-rail" : "bottom-sheet",
      toolbarPosition: isLandscape ? "top" : "bottom",
      hingeGutterPx: Math.max(16, input.hingeWidthPx ?? 24),
      columns: isLandscape ? 2 : 1,
    };
  }

  switch (breakpoint) {
    case "desktop":
      return {
        breakpoint,
        layoutMode: "three-pane-studio",
        inspectorPlacement: "docked-rail",
        toolbarPosition: "top",
        hingeGutterPx: 0,
        columns: 3,
      };
    case "tablet-landscape":
      return {
        breakpoint,
        layoutMode: "split-pane",
        inspectorPlacement: "docked-rail",
        toolbarPosition: "top",
        hingeGutterPx: 0,
        columns: 2,
      };
    case "tablet-portrait":
      return {
        breakpoint,
        layoutMode: "split-pane",
        inspectorPlacement: "side-drawer",
        toolbarPosition: "bottom",
        hingeGutterPx: 0,
        columns: 2,
      };
    case "large-phone":
      return {
        breakpoint,
        layoutMode: "single-column",
        inspectorPlacement: "bottom-sheet",
        toolbarPosition: "bottom",
        hingeGutterPx: 0,
        columns: 1,
      };
    case "compact-phone":
    default:
      return {
        breakpoint,
        layoutMode: "single-column",
        inspectorPlacement: "bottom-sheet",
        toolbarPosition: "bottom",
        hingeGutterPx: 0,
        columns: 1,
      };
  }
}

/* -------------------------------------------------------------------------- */
/* 11. Reduced-Motion-Safe Haptics Trigger                                    */
/* -------------------------------------------------------------------------- */

export type HapticPatternName =
  | "selection"
  | "impact-light"
  | "impact-medium"
  | "success"
  | "warning"
  | "error";

export const HAPTIC_PATTERNS: Readonly<Record<HapticPatternName, readonly number[]>> = {
  selection: [8],
  "impact-light": [12],
  "impact-medium": [22],
  success: [12, 40, 18],
  warning: [24, 30, 24],
  error: [35, 30, 35, 30, 50],
};

export interface HapticEnv {
  readonly reducedMotion?: boolean;
  readonly userEnabled?: boolean;
  readonly hasUserActivation?: boolean;
  readonly vibrate?: ((pattern: number | number[]) => boolean) | null;
}

export interface HapticTriggerResult {
  readonly triggered: boolean;
  readonly reason:
    | "ok"
    | "reduced-motion"
    | "disabled-by-user"
    | "no-user-activation"
    | "unsupported"
    | "rejected";
  readonly pattern: readonly number[];
}

/**
 * Trigger a subtle haptic vibration pattern only when reduced-motion is off,
 * user preference allows haptics, user activation is present, and `vibrate` exists.
 */
export function triggerSafeHaptic(
  name: HapticPatternName,
  env: HapticEnv = {},
): HapticTriggerResult {
  const pattern = HAPTIC_PATTERNS[name];

  if (env.userEnabled === false) {
    return { triggered: false, reason: "disabled-by-user", pattern };
  }

  if (prefersReducedMotion({ reducedMotion: env.reducedMotion })) {
    return { triggered: false, reason: "reduced-motion", pattern };
  }

  if (env.hasUserActivation === false) {
    return { triggered: false, reason: "no-user-activation", pattern };
  }

  const vibrateFn =
    env.vibrate !== undefined
      ? env.vibrate
      : typeof globalThis !== "undefined" &&
          "navigator" in globalThis &&
          typeof (globalThis.navigator as { vibrate?: (p: number | number[]) => boolean }).vibrate ===
            "function"
        ? (p: number | number[]) =>
            (globalThis.navigator as { vibrate: (p: number | number[]) => boolean }).vibrate(p)
        : null;

  if (!vibrateFn) {
    return { triggered: false, reason: "unsupported", pattern };
  }

  try {
    const ok = Boolean(vibrateFn([...pattern]));
    return {
      triggered: ok,
      reason: ok ? "ok" : "rejected",
      pattern,
    };
  } catch {
    return { triggered: false, reason: "rejected", pattern };
  }
}

/* -------------------------------------------------------------------------- */
/* 12. Respectful App-Badge & Notification Opt-In Gate                        */
/* -------------------------------------------------------------------------- */

export const NOTIFICATION_OPT_IN_STORAGE_KEY = "meme-notification-opt-in-v1";
export const DEFAULT_NOTIFICATION_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;
export const DEFAULT_NOTIFICATION_MAX_PROMPTS = 3;
export const DEFAULT_NOTIFICATION_MIN_ACTIONS = 2;

export type NotificationPermissionState = "default" | "granted" | "denied" | "unsupported";

export interface NotificationOptInState {
  readonly promptCount: number;
  readonly lastDismissedAt: number | null;
  readonly optedOut: boolean;
}

export interface NotificationOptInInput {
  readonly permission: NotificationPermissionState;
  readonly userInitiated: boolean;
  readonly completedActions: number;
  readonly storage?: PwaStorageLike | null;
  readonly now?: number;
  readonly cooldownMs?: number;
  readonly maxPrompts?: number;
  readonly minCompletedActions?: number;
}

export interface NotificationOptInDecision {
  readonly canPrompt: boolean;
  readonly reason:
    | "eligible"
    | "unsupported"
    | "already-granted"
    | "denied"
    | "not-user-initiated"
    | "insufficient-engagement"
    | "opted-out"
    | "max-prompts-reached"
    | "cooldown-active";
  readonly nextRetryAt: number | null;
}

function readNotificationState(storage?: PwaStorageLike | null): NotificationOptInState {
  const empty: NotificationOptInState = { promptCount: 0, lastDismissedAt: null, optedOut: false };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(NOTIFICATION_OPT_IN_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<NotificationOptInState>;
    return {
      promptCount:
        typeof parsed.promptCount === "number" && Number.isFinite(parsed.promptCount)
          ? Math.max(0, Math.floor(parsed.promptCount))
          : 0,
      lastDismissedAt:
        typeof parsed.lastDismissedAt === "number" && Number.isFinite(parsed.lastDismissedAt)
          ? parsed.lastDismissedAt
          : null,
      optedOut: Boolean(parsed.optedOut),
    };
  } catch {
    return empty;
  }
}

/**
 * Calm, non-nagging notification permission prompt gate.
 */
export function evaluateNotificationOptIn(
  input: NotificationOptInInput,
): NotificationOptInDecision {
  if (input.permission === "unsupported") {
    return { canPrompt: false, reason: "unsupported", nextRetryAt: null };
  }
  if (input.permission === "granted") {
    return { canPrompt: false, reason: "already-granted", nextRetryAt: null };
  }
  if (input.permission === "denied") {
    return { canPrompt: false, reason: "denied", nextRetryAt: null };
  }
  if (!input.userInitiated) {
    return { canPrompt: false, reason: "not-user-initiated", nextRetryAt: null };
  }

  const minActions = Math.max(0, input.minCompletedActions ?? DEFAULT_NOTIFICATION_MIN_ACTIONS);
  if (input.completedActions < minActions) {
    return { canPrompt: false, reason: "insufficient-engagement", nextRetryAt: null };
  }

  const state = readNotificationState(input.storage);
  if (state.optedOut) {
    return { canPrompt: false, reason: "opted-out", nextRetryAt: null };
  }

  const maxPrompts = Math.max(1, input.maxPrompts ?? DEFAULT_NOTIFICATION_MAX_PROMPTS);
  if (state.promptCount >= maxPrompts) {
    return { canPrompt: false, reason: "max-prompts-reached", nextRetryAt: null };
  }

  const now = input.now ?? Date.now();
  const cooldownMs = Math.max(0, input.cooldownMs ?? DEFAULT_NOTIFICATION_COOLDOWN_MS);
  if (state.lastDismissedAt !== null && now - state.lastDismissedAt < cooldownMs) {
    return {
      canPrompt: false,
      reason: "cooldown-active",
      nextRetryAt: state.lastDismissedAt + cooldownMs,
    };
  }

  return { canPrompt: true, reason: "eligible", nextRetryAt: null };
}

/**
 * Persist user response to the notification opt-in prompt.
 */
export function recordNotificationPromptOutcome(
  storage: PwaStorageLike | null | undefined,
  outcome: "dismissed" | "opt-out" | "granted",
  now: number = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const current = readNotificationState(storage);
    const next: NotificationOptInState = {
      promptCount: current.promptCount + 1,
      lastDismissedAt: outcome === "dismissed" ? Math.floor(now) : current.lastDismissedAt,
      optedOut: outcome === "opt-out" ? true : current.optedOut,
    };
    storage.setItem(NOTIFICATION_OPT_IN_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export interface AppBadgeOptions {
  readonly enabled?: boolean;
  readonly muted?: boolean;
  readonly maxBadgeCount?: number;
  readonly setAppBadge?: ((count: number) => Promise<void> | void) | null;
  readonly clearAppBadge?: (() => Promise<void> | void) | null;
}

/**
 * Clamp and normalize an unread count for respectful PWA app badging.
 * Returns `0` when disabled, muted, invalid, or non-positive.
 */
export function resolveAppBadgeCount(
  rawCount: number,
  options: Pick<AppBadgeOptions, "enabled" | "muted" | "maxBadgeCount"> = {},
): number {
  if (options.enabled === false || options.muted) return 0;
  if (!Number.isFinite(rawCount) || rawCount <= 0) return 0;
  const maxCount = Math.max(1, Math.floor(options.maxBadgeCount ?? 99));
  return Math.min(maxCount, Math.floor(rawCount));
}

/**
 * Safely apply or clear the PWA app badge without throwing on unsupported browsers.
 */
export async function applyAppBadge(
  rawCount: number,
  options: AppBadgeOptions = {},
): Promise<{ readonly applied: boolean; readonly count: number }> {
  const count = resolveAppBadgeCount(rawCount, options);
  const nav =
    typeof globalThis !== "undefined" && "navigator" in globalThis
      ? (globalThis.navigator as {
          setAppBadge?: (contents?: number) => Promise<void>;
          clearAppBadge?: () => Promise<void>;
        })
      : undefined;

  const setFn = options.setAppBadge !== undefined ? options.setAppBadge : nav?.setAppBadge ?? null;
  const clearFn =
    options.clearAppBadge !== undefined ? options.clearAppBadge : nav?.clearAppBadge ?? null;

  try {
    if (count === 0) {
      if (!clearFn) return { applied: false, count: 0 };
      await clearFn();
      return { applied: true, count: 0 };
    }
    if (!setFn) return { applied: false, count };
    await setFn(count);
    return { applied: true, count };
  } catch {
    return { applied: false, count };
  }
}

/* -------------------------------------------------------------------------- */
/* 13. Low-End Android Performance Budget Config                              */
/* -------------------------------------------------------------------------- */

export type PerformanceTier = "low" | "standard" | "high";

export interface PerformanceBudgetConfig {
  readonly tier: PerformanceTier;
  readonly lcpMs: number;
  readonly inpMs: number;
  readonly cls: number;
  readonly fcpMs: number;
  readonly ttfbMs: number;
  readonly initialJsGzipKb: number;
  readonly initialCssGzipKb: number;
  readonly initialImageKb: number;
  readonly maxConcurrentLayers: number;
  readonly maxTextureDimensionPx: number;
  readonly maxExportDimensionPx: number;
  readonly frameBudgetMs: number;
  readonly allowPrefetch: boolean;
  readonly allowBackdropBlur: boolean;
}

export interface PerformanceDeviceHints {
  readonly deviceMemoryGb?: number;
  readonly hardwareConcurrency?: number;
  readonly saveData?: boolean;
  readonly effectiveType?: "slow-2g" | "2g" | "3g" | "4g";
}

export interface PerformanceMetricsSample {
  readonly lcpMs?: number;
  readonly inpMs?: number;
  readonly cls?: number;
  readonly fcpMs?: number;
  readonly ttfbMs?: number;
  readonly initialJsGzipKb?: number;
  readonly initialCssGzipKb?: number;
  readonly initialImageKb?: number;
}

export interface PerformanceBudgetCheck {
  readonly metric: keyof PerformanceMetricsSample;
  readonly actual: number;
  readonly budget: number;
  readonly pass: boolean;
}

export interface PerformanceBudgetReport {
  readonly tier: PerformanceTier;
  readonly pass: boolean;
  readonly checks: readonly PerformanceBudgetCheck[];
  readonly violations: readonly PerformanceBudgetCheck[];
}

export const PERFORMANCE_BUDGETS: Readonly<Record<PerformanceTier, PerformanceBudgetConfig>> = {
  low: {
    tier: "low",
    lcpMs: 2500,
    inpMs: 200,
    cls: 0.1,
    fcpMs: 1800,
    ttfbMs: 800,
    initialJsGzipKb: 170,
    initialCssGzipKb: 35,
    initialImageKb: 250,
    maxConcurrentLayers: 12,
    maxTextureDimensionPx: 2048,
    maxExportDimensionPx: 1280,
    frameBudgetMs: 16.6,
    allowPrefetch: false,
    allowBackdropBlur: false,
  },
  standard: {
    tier: "standard",
    lcpMs: 2200,
    inpMs: 180,
    cls: 0.1,
    fcpMs: 1500,
    ttfbMs: 600,
    initialJsGzipKb: 250,
    initialCssGzipKb: 50,
    initialImageKb: 450,
    maxConcurrentLayers: 24,
    maxTextureDimensionPx: 4096,
    maxExportDimensionPx: 2048,
    frameBudgetMs: 16.6,
    allowPrefetch: true,
    allowBackdropBlur: true,
  },
  high: {
    tier: "high",
    lcpMs: 1800,
    inpMs: 120,
    cls: 0.05,
    fcpMs: 1200,
    ttfbMs: 400,
    initialJsGzipKb: 350,
    initialCssGzipKb: 70,
    initialImageKb: 750,
    maxConcurrentLayers: 48,
    maxTextureDimensionPx: 4096,
    maxExportDimensionPx: 4096,
    frameBudgetMs: 8.3,
    allowPrefetch: true,
    allowBackdropBlur: true,
  },
};

export const LOW_END_ANDROID_PERF_BUDGET: PerformanceBudgetConfig = PERFORMANCE_BUDGETS.low;

/**
 * Classify runtime device capability into a performance budget tier.
 */
export function detectPerformanceTier(hints: PerformanceDeviceHints = {}): PerformanceTier {
  if (hints.saveData) return "low";
  if (hints.effectiveType === "slow-2g" || hints.effectiveType === "2g" || hints.effectiveType === "3g") {
    return "low";
  }

  const memory = hints.deviceMemoryGb;
  const cores = hints.hardwareConcurrency;

  if ((typeof memory === "number" && memory <= 2) || (typeof cores === "number" && cores <= 4)) {
    return "low";
  }

  if (typeof memory === "number" && memory >= 8 && typeof cores === "number" && cores >= 8) {
    return "high";
  }

  return "standard";
}

/**
 * Evaluate measured Web Vitals and asset weights against the selected tier budget.
 */
export function checkPerformanceBudget(
  metrics: PerformanceMetricsSample,
  tier: PerformanceTier = "low",
): PerformanceBudgetReport {
  const budget = PERFORMANCE_BUDGETS[tier];
  const keys = Object.keys(metrics) as Array<keyof PerformanceMetricsSample>;
  const checks: PerformanceBudgetCheck[] = [];

  for (const key of keys) {
    const actual = metrics[key];
    if (typeof actual !== "number" || !Number.isFinite(actual)) continue;
    const limit = budget[key];
    checks.push({
      metric: key,
      actual,
      budget: limit,
      pass: actual <= limit,
    });
  }

  const violations = checks.filter((c) => !c.pass);
  return {
    tier,
    pass: violations.length === 0,
    checks,
    violations,
  };
}
