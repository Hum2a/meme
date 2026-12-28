import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MobileInspectorSheet,
  SNAP_HEIGHT_CLASSES,
  SNAP_ORDER,
  nextSnapPoint,
  type SnapPoint,
} from "./MobileInspectorSheet";

describe("nextSnapPoint", () => {
  it("steps upward across snap points and clamps at full", () => {
    expect(nextSnapPoint("collapsed", "up")).toBe("half");
    expect(nextSnapPoint("half", "up")).toBe("full");
    expect(nextSnapPoint("full", "up")).toBe("full");
  });

  it("steps downward across snap points and clamps at collapsed", () => {
    expect(nextSnapPoint("full", "down")).toBe("half");
    expect(nextSnapPoint("half", "down")).toBe("collapsed");
    expect(nextSnapPoint("collapsed", "down")).toBe("collapsed");
  });

  it("matches SNAP_ORDER progression cleanly", () => {
    expect(SNAP_ORDER).toEqual(["collapsed", "half", "full"]);
  });
});

describe("SNAP_HEIGHT_CLASSES", () => {
  it("defines distinct non-empty height classes for every snap point", () => {
    const snaps: SnapPoint[] = ["collapsed", "half", "full"];
    const values = new Set<string>();
    for (const snap of snaps) {
      expect(typeof SNAP_HEIGHT_CLASSES[snap]).toBe("string");
      expect(SNAP_HEIGHT_CLASSES[snap].trim().length).toBeGreaterThan(0);
      values.add(SNAP_HEIGHT_CLASSES[snap]);
    }
    expect(values.size).toBe(3);
  });
});

describe("MobileInspectorSheet SSR and compliance checks", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      createElement(MobileInspectorSheet, {
        open: false,
        onClose: () => {},
        title: "Text Inspector",
        snap: "half",
        children: createElement("p", null, "Inspector body"),
      })
    );
    expect(html).toBe("");
  });

  it("renders collapsed state with dialog role, accessible labels, reduced motion, and >= 44px targets", () => {
    const html = renderToStaticMarkup(
      createElement(MobileInspectorSheet, {
        open: true,
        onClose: () => {},
        title: "Text Inspector",
        snap: "collapsed",
        children: createElement("p", null, "Hidden body when collapsed"),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Text Inspector"');
    expect(html).toContain('data-snap="collapsed"');
    expect(html).toContain(SNAP_HEIGHT_CLASSES.collapsed);
    expect(html).toContain("motion-reduce:transition-none");
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain("min-w-[44px]");
    expect(html).toContain('aria-label="Expand inspector sheet"');
    expect(html).toContain('aria-label="Collapse inspector sheet"');
    expect(html).toContain('aria-label="Close inspector sheet"');
    expect(html).not.toContain("Hidden body when collapsed");
  });

  it("renders half state with content, tool rail, and snap controls", () => {
    const html = renderToStaticMarkup(
      createElement(MobileInspectorSheet, {
        open: true,
        onClose: () => {},
        title: "Image Tools",
        snap: "half",
        toolRail: createElement(
          "button",
          { type: "button", className: "min-h-[44px] px-3" },
          "Crop"
        ),
        children: createElement("div", null, "Brightness slider"),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="Image Tools"');
    expect(html).toContain('data-snap="half"');
    expect(html).toContain(SNAP_HEIGHT_CLASSES.half);
    expect(html).toContain('role="toolbar"');
    expect(html).toContain('aria-label="Image Tools tools"');
    expect(html).toContain("Crop");
    expect(html).toContain("Brightness slider");
    expect(html).toContain("motion-reduce:transition-none");
    expect(html).toContain("min-h-[44px]");
  });

  it("renders full state as modal dialog with content and custom ariaLabel", () => {
    const html = renderToStaticMarkup(
      createElement(MobileInspectorSheet, {
        open: true,
        onClose: () => {},
        title: "Export Presets",
        ariaLabel: "Mobile export presets sheet",
        snap: "full",
        children: createElement("div", null, "Preset list"),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Mobile export presets sheet"');
    expect(html).toContain('data-snap="full"');
    expect(html).toContain(SNAP_HEIGHT_CLASSES.full);
    expect(html).toContain("Preset list");
    expect(html).toContain("motion-reduce:transition-none");
    expect(html).toContain("min-h-[44px]");
  });
});
