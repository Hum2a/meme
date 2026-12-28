import { create } from "zustand";
import {
  MemeDocumentSchema,
  SCHEMA_VERSION,
  ALL_TEMPLATES as STARTER_TEMPLATES,
  buildAlgorithmLoreCaption,
  type MemeDocument,
  type TextLayer,
} from "@meme/shared";

interface Snapshot {
  templateId: string;
  width: number;
  height: number;
  layers: TextLayer[];
}

interface EditorState {
  templateId: string;
  width: number;
  height: number;
  layers: TextLayer[];
  selectedLayerId: string | null;
  customBackgroundDataUrl?: string;
  captionMode: "short" | "long-lore-drop";
  captionText: string;
  altText: string;
  history: Snapshot[];
  future: Snapshot[];
  selectTemplate: (templateId: string) => void;
  setDimensions: (width: number, height: number) => void;
  updateLayer: (id: string, patch: Partial<TextLayer>, recordHistory?: boolean) => void;
  addLayer: () => void;
  duplicateLayer: (id: string) => void;
  moveLayer: (id: string, dir: "up" | "down") => void;
  removeLayer: (id: string) => void;
  resetTemplate: () => void;
  selectLayer: (id: string | null) => void;
  setCustomBackground: (dataUrl?: string) => void;
  setCaptionMode: (mode: "short" | "long-lore-drop") => void;
  setCaptionText: (text: string) => void;
  setAltText: (text: string) => void;
  generateLoreCaption: () => void;
  loadFromJson: (raw: string) => { ok: boolean; error?: string };
  undo: () => void;
  redo: () => void;
  toDocument: () => MemeDocument;
}

const initialTemplate = STARTER_TEMPLATES[0];

function snapshotOf(state: Pick<EditorState, "templateId" | "width" | "height" | "layers">): Snapshot {
  return {
    templateId: state.templateId,
    width: state.width,
    height: state.height,
    layers: structuredClone(state.layers),
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  templateId: initialTemplate.id,
  width: initialTemplate.width,
  height: initialTemplate.height,
  layers: structuredClone(initialTemplate.defaultLayers),
  selectedLayerId: initialTemplate.defaultLayers[0]?.id ?? null,
  customBackgroundDataUrl: undefined,
  captionMode: "long-lore-drop",
  captionText: buildAlgorithmLoreCaption(
    initialTemplate.defaultLayers.map((l) => l.text),
    initialTemplate.name
  ),
  altText: "",
  history: [],
  future: [],

  selectTemplate: (templateId) => {
    const state = get();
    const tpl =
      STARTER_TEMPLATES.find((t) => t.id === templateId) ?? STARTER_TEMPLATES[0];
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      templateId: tpl.id,
      width: tpl.width,
      height: tpl.height,
      layers: structuredClone(tpl.defaultLayers),
      selectedLayerId: tpl.defaultLayers[0]?.id ?? null,
      customBackgroundDataUrl: undefined,
      captionText: buildAlgorithmLoreCaption(
        tpl.defaultLayers.map((l) => l.text),
        tpl.name
      ),
    });
  },

  setDimensions: (width, height) => {
    const state = get();
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      width,
      height,
    });
  },

  updateLayer: (id, patch, recordHistory = false) => {
    set((state) => ({
      history: recordHistory
        ? [...state.history.slice(-24), snapshotOf(state)]
        : state.history,
      future: recordHistory ? [] : state.future,
      layers: state.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
  },

  addLayer: () => {
    const state = get();
    const newId = `layer-${Date.now().toString(36)}`;
    const newLayer: TextLayer = {
      id: newId,
      text: "NEW CAPTION",
      x: 0.5,
      y: 0.5,
      maxWidth: 0.85,
      fontSize: 0.065,
      fontFamily: "Impact, 'Arial Black', sans-serif",
      fill: "#FFFFFF",
      stroke: "#000000",
      strokeWidth: 6,
      uppercase: true,
      align: "center",
    };
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      layers: [...state.layers, newLayer],
      selectedLayerId: newId,
    });
  },

  removeLayer: (id) => {
    const state = get();
    const next = state.layers.filter((l) => l.id !== id);
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      layers: next,
      selectedLayerId:
        state.selectedLayerId === id ? next[0]?.id ?? null : state.selectedLayerId,
    });
  },

  duplicateLayer: (id) => {
    const state = get();
    const target = state.layers.find((l) => l.id === id);
    if (!target) return;
    const newId = `layer-${Date.now().toString(36)}`;
    const copy: TextLayer = {
      ...structuredClone(target),
      id: newId,
      y: Math.min(0.94, Number((target.y + 0.08).toFixed(3))),
    };
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      layers: [...state.layers, copy],
      selectedLayerId: newId,
    });
  },

  moveLayer: (id, dir) => {
    const state = get();
    const idx = state.layers.findIndex((l) => l.id === id);
    if (idx === -1) return;
    const swapIdx = dir === "up" ? idx + 1 : idx - 1;
    if (swapIdx < 0 || swapIdx >= state.layers.length) return;
    const next = [...state.layers];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      layers: next,
    });
  },

  resetTemplate: () => {
    const state = get();
    const tpl = STARTER_TEMPLATES.find((t) => t.id === state.templateId) ?? STARTER_TEMPLATES[0];
    set({
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: [],
      width: tpl.width,
      height: tpl.height,
      layers: structuredClone(tpl.defaultLayers),
      selectedLayerId: tpl.defaultLayers[0]?.id ?? null,
      customBackgroundDataUrl: undefined,
    });
  },

  selectLayer: (id) => set({ selectedLayerId: id }),

  setCustomBackground: (dataUrl) => set({ customBackgroundDataUrl: dataUrl }),

  setCaptionMode: (mode) => set({ captionMode: mode }),

  setCaptionText: (text) => set({ captionText: text }),

  setAltText: (text) => set({ altText: text }),

  generateLoreCaption: () => {
    const state = get();
    const tpl = STARTER_TEMPLATES.find((t) => t.id === state.templateId);
    const caption = buildAlgorithmLoreCaption(
      state.layers.map((l) => l.text),
      tpl?.name ?? "Meme"
    );
    set({ captionMode: "long-lore-drop", captionText: caption });
  },

  loadFromJson: (raw) => {
    try {
      const json = JSON.parse(raw);
      const parsed = MemeDocumentSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid schema" };
      }
      const state = get();
      set({
        history: [...state.history.slice(-24), snapshotOf(state)],
        future: [],
        templateId: parsed.data.templateId,
        width: parsed.data.width,
        height: parsed.data.height,
        layers: structuredClone(parsed.data.layers),
        selectedLayerId: parsed.data.layers[0]?.id ?? null,
        captionMode: parsed.data.captionMode,
        captionText: parsed.data.captionText ?? state.captionText,
        altText: parsed.data.altText ?? "",
      });
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not parse JSON." };
    }
  },

  undo: () => {
    const state = get();
    const prev = state.history[state.history.length - 1];
    if (!prev) return;
    set({
      ...prev,
      history: state.history.slice(0, -1),
      future: [snapshotOf(state), ...state.future.slice(0, 24)],
      selectedLayerId: prev.layers[0]?.id ?? null,
    });
  },

  redo: () => {
    const state = get();
    const next = state.future[0];
    if (!next) return;
    set({
      ...next,
      history: [...state.history.slice(-24), snapshotOf(state)],
      future: state.future.slice(1),
      selectedLayerId: next.layers[0]?.id ?? null,
    });
  },

  toDocument: () => {
    const state = get();
    return {
      schemaVersion: SCHEMA_VERSION,
      templateId: state.templateId,
      width: state.width,
      height: state.height,
      layers: state.layers,
      customBackgroundDataUrl: state.customBackgroundDataUrl,
      altText: state.altText,
      captionMode: state.captionMode,
      captionText: state.captionText,
      createdBy: "human",
    };
  },
}));
