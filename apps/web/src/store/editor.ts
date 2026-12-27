import { create } from "zustand";
import {
  SCHEMA_VERSION,
  STARTER_TEMPLATES,
  buildAlgorithmLoreCaption,
  type MemeDocument,
  type TextLayer,
} from "@meme/shared";

interface EditorState {
  templateId: string;
  width: number;
  height: number;
  layers: TextLayer[];
  selectedLayerId: string | null;
  customBackgroundDataUrl?: string;
  captionMode: "short" | "long-lore-drop";
  captionText: string;
  selectTemplate: (templateId: string) => void;
  updateLayer: (id: string, patch: Partial<TextLayer>) => void;
  addLayer: () => void;
  removeLayer: (id: string) => void;
  selectLayer: (id: string | null) => void;
  setCustomBackground: (dataUrl?: string) => void;
  setCaptionMode: (mode: "short" | "long-lore-drop") => void;
  setCaptionText: (text: string) => void;
  generateLoreCaption: () => void;
  toDocument: () => MemeDocument;
}

const initialTemplate = STARTER_TEMPLATES[0];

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

  selectTemplate: (templateId) => {
    const tpl =
      STARTER_TEMPLATES.find((t) => t.id === templateId) ?? STARTER_TEMPLATES[0];
    set({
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

  updateLayer: (id, patch) => {
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
  },

  addLayer: () => {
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
    set((state) => ({
      layers: [...state.layers, newLayer],
      selectedLayerId: newId,
    }));
  },

  removeLayer: (id) => {
    set((state) => {
      const next = state.layers.filter((l) => l.id !== id);
      return {
        layers: next,
        selectedLayerId:
          state.selectedLayerId === id ? next[0]?.id ?? null : state.selectedLayerId,
      };
    });
  },

  selectLayer: (id) => set({ selectedLayerId: id }),

  setCustomBackground: (dataUrl) => set({ customBackgroundDataUrl: dataUrl }),

  setCaptionMode: (mode) => set({ captionMode: mode }),

  setCaptionText: (text) => set({ captionText: text }),

  generateLoreCaption: () => {
    const state = get();
    const tpl = STARTER_TEMPLATES.find((t) => t.id === state.templateId);
    const caption = buildAlgorithmLoreCaption(
      state.layers.map((l) => l.text),
      tpl?.name ?? "Meme"
    );
    set({ captionMode: "long-lore-drop", captionText: caption });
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
      captionMode: state.captionMode,
      captionText: state.captionText,
      createdBy: "human",
    };
  },
}));
