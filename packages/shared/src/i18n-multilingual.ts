/**
 * Edge-safe internationalisation (i18n) and multilingual canvas utilities.
 *
 * Zero Node-only dependencies — safe for Cloudflare Workers, browsers, and tests.
 *
 * Covers slice-i tickets:
 * - PRJ-5137: Tier-1 launch locale bundles (`en`, `es`, `pt-BR`, `hi`, `id`) & parity checks
 * - PRJ-5140: Multilingual script detection, font fallback stacks, grapheme-safe wrapping
 * - PRJ-5141: Translated template metadata & locale-aware search synonyms
 * - PRJ-5143: Localised legal/consent summaries & moderation-note bundles (draft pending native review)
 */

import type { Template } from "./schemas";

// ---------------------------------------------------------------------------
// 0. Slice Metadata & Launch Locales
// ---------------------------------------------------------------------------

export const I18N_SLICE_TICKETS = Object.freeze([
  "PRJ-5137",
  "PRJ-5140",
  "PRJ-5141",
  "PRJ-5143",
] as const);

export const LAUNCH_LOCALES = Object.freeze([
  "en",
  "es",
  "pt-BR",
  "hi",
  "id",
] as const);

export type LaunchLocale = (typeof LAUNCH_LOCALES)[number];

export const DEFAULT_LAUNCH_LOCALE: LaunchLocale = "en";

export const TRANSLATION_REVIEW_STATUSES = Object.freeze([
  "source-en",
  "draft-pending-native-review",
  "native-reviewed",
] as const);

export type TranslationReviewStatus =
  (typeof TRANSLATION_REVIEW_STATUSES)[number];

export type TextDirection = "ltr" | "rtl";

export type ScriptKind =
  | "latin"
  | "devanagari"
  | "cjk"
  | "arabic"
  | "emoji"
  | "cyrillic"
  | "other";

export type TemplateCategory = Template["category"];

export const CORE_TEMPLATE_CATEGORIES = Object.freeze([
  "classic",
  "comparison",
  "choice",
  "escalation",
  "statement",
] as const satisfies readonly TemplateCategory[]);

export interface LocaleMetadata {
  readonly locale: LaunchLocale;
  readonly bcp47: string;
  readonly nativeName: string;
  readonly englishName: string;
  readonly direction: TextDirection;
  readonly primaryScript: ScriptKind;
  readonly reviewStatus: TranslationReviewStatus;
  readonly draftPendingNativeReview: boolean;
}

export const LOCALE_METADATA: Readonly<Record<LaunchLocale, LocaleMetadata>> =
  Object.freeze({
    en: Object.freeze({
      locale: "en",
      bcp47: "en-US",
      nativeName: "English",
      englishName: "English",
      direction: "ltr",
      primaryScript: "latin",
      reviewStatus: "source-en",
      draftPendingNativeReview: false,
    }),
    es: Object.freeze({
      locale: "es",
      bcp47: "es-419",
      nativeName: "Español",
      englishName: "Spanish",
      direction: "ltr",
      primaryScript: "latin",
      reviewStatus: "draft-pending-native-review",
      draftPendingNativeReview: true,
    }),
    "pt-BR": Object.freeze({
      locale: "pt-BR",
      bcp47: "pt-BR",
      nativeName: "Português (Brasil)",
      englishName: "Portuguese (Brazil)",
      direction: "ltr",
      primaryScript: "latin",
      reviewStatus: "draft-pending-native-review",
      draftPendingNativeReview: true,
    }),
    hi: Object.freeze({
      locale: "hi",
      bcp47: "hi-IN",
      nativeName: "हिन्दी",
      englishName: "Hindi",
      direction: "ltr",
      primaryScript: "devanagari",
      reviewStatus: "draft-pending-native-review",
      draftPendingNativeReview: true,
    }),
    id: Object.freeze({
      locale: "id",
      bcp47: "id-ID",
      nativeName: "Bahasa Indonesia",
      englishName: "Indonesian",
      direction: "ltr",
      primaryScript: "latin",
      reviewStatus: "draft-pending-native-review",
      draftPendingNativeReview: true,
    }),
  });

const LAUNCH_LOCALE_SET: ReadonlySet<string> = new Set(LAUNCH_LOCALES);

export function isLaunchLocale(value: string): value is LaunchLocale {
  return LAUNCH_LOCALE_SET.has(value);
}

/**
 * Resolves an arbitrary BCP-47 locale tag (e.g. `es-MX`, `pt_BR`, `hi-IN`, `in-ID`)
 * to the closest supported launch locale, falling back to `en`.
 */
export function resolveLaunchLocale(input?: string | null): LaunchLocale {
  if (!input) return DEFAULT_LAUNCH_LOCALE;
  const normalized = input.trim().replace(/_/g, "-");
  if (!normalized) return DEFAULT_LAUNCH_LOCALE;

  if (isLaunchLocale(normalized)) return normalized;

  const lower = normalized.toLowerCase();
  if (lower === "pt" || lower.startsWith("pt-")) return "pt-BR";
  if (lower === "es" || lower.startsWith("es-")) return "es";
  if (lower === "hi" || lower.startsWith("hi-")) return "hi";
  // Legacy Java/Android locale tag `in` maps to Indonesian (`id`).
  if (
    lower === "id" ||
    lower.startsWith("id-") ||
    lower === "in" ||
    lower.startsWith("in-")
  ) {
    return "id";
  }
  if (lower === "en" || lower.startsWith("en-")) return "en";

  return DEFAULT_LAUNCH_LOCALE;
}

// ---------------------------------------------------------------------------
// 1. Core UI Flow Translation Dictionary & Strict Key Parity (PRJ-5137)
// ---------------------------------------------------------------------------

const EN_MESSAGES = Object.freeze({
  // Common
  "common.appName": "Meme Studio",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.confirm": "Confirm",
  "common.delete": "Delete",
  "common.reset": "Reset",
  "common.retry": "Try again",
  "common.loading": "Loading…",
  "common.copy": "Copy",
  "common.copied": "Copied",
  "common.back": "Back",
  "common.next": "Next",
  "common.done": "Done",
  "common.draftNotice": "Draft translation pending native review.",

  // Navigation
  "nav.home": "Home",
  "nav.studio": "Create",
  "nav.templates": "Templates",
  "nav.feed": "Feed",
  "nav.saved": "Saved",
  "nav.settings": "Settings",
  "nav.language": "Language",
  "nav.legal": "Legal & Privacy",

  // Landing / Home
  "home.heroTitle": "Make sharp memes in seconds.",
  "home.heroSubtitle": "Free anonymous export, zero watermarks, multilingual canvas support.",
  "home.primaryCta": "Open Studio",
  "home.secondaryCta": "Browse Templates",
  "home.anonBadge": "No account required to export",

  // Editor / Studio
  "editor.title": "Studio",
  "editor.canvasLabel": "Meme canvas",
  "editor.uploadImage": "Upload image",
  "editor.replaceImage": "Replace image",
  "editor.layersTitle": "Text layers",
  "editor.addLayer": "Add text layer",
  "editor.removeLayer": "Remove layer",
  "editor.layerPlaceholder": "Type meme text…",
  "editor.fontLabel": "Font",
  "editor.fontSizeLabel": "Size",
  "editor.colorLabel": "Text color",
  "editor.strokeLabel": "Outline",
  "editor.strokeWidthLabel": "Outline width",
  "editor.alignLeft": "Align left",
  "editor.alignCenter": "Align center",
  "editor.alignRight": "Align right",
  "editor.uppercaseToggle": "ALL CAPS",
  "editor.aspectRatioLabel": "Aspect ratio",
  "editor.undo": "Undo",
  "editor.redo": "Redo",
  "editor.zoomIn": "Zoom in",
  "editor.zoomOut": "Zoom out",
  "editor.scriptDetected": "Script detected: {{script}}",
  "editor.rtlBadge": "RTL active",
  "editor.charactersCount": "{{count}}/{{max}} characters",

  // Export & Share
  "export.title": "Export & Share",
  "export.formatLabel": "Format",
  "export.qualityLabel": "Quality",
  "export.downloadBtn": "Download {{format}}",
  "export.exporting": "Rendering image…",
  "export.success": "Ready! Downloaded {{filename}}",
  "export.copyLink": "Copy share link",
  "export.watermarkFreeNote": "Exported without watermarks.",
  "export.altTextLabel": "Alt text (accessibility)",
  "export.altTextPlaceholder": "Describe the meme for screen readers…",

  // Templates & Search
  "templates.title": "Template Gallery",
  "templates.searchPlaceholder": "Search templates, formats, or tags…",
  "templates.allCategories": "All",
  "templates.useTemplate": "Use template",
  "templates.remixTemplate": "Remix",
  "templates.emptyTitle": "No templates matched \"{{query}}\".",
  "templates.emptyHint": "Try a broader keyword or clear the category filter.",
  "templates.resultsCount": "{{count}} templates",

  // Caption & AI Controls
  "caption.title": "Caption",
  "caption.modeShort": "Short",
  "caption.modeLoreDrop": "Lore Drop",
  "caption.generateFree": "Generate free draft",
  "caption.aiDisabledNote": "AI generation is off by default ($0 spend cap).",
  "caption.safetyPass": "Caption passed safety checks.",
  "caption.safetyWarning": "Caption needs review: {{reason}}",

  // Legal & Consent Summary
  "legal.title": "Legal & Privacy Summary",
  "legal.termsLabel": "Terms of Service",
  "legal.privacyLabel": "Privacy Policy",
  "legal.dmcaLabel": "Copyright / Takedown",
  "legal.ageGateLabel": "I confirm I am {{age}} years old or older.",
  "legal.consentAccept": "Agree & Continue",
  "legal.consentDecline": "Not now",
  "legal.aiDisclosure": "Generated captions or images may be labeled as AI-assisted.",

  // Moderation & Reporting
  "moderation.reportAction": "Report",
  "moderation.reportTitle": "Report this meme",
  "moderation.reportReasonLabel": "Reason",
  "moderation.reportSubmit": "Submit report",
  "moderation.reportSubmitted": "Report received. Our team will review it.",
  "moderation.underReview": "This item is currently under moderation review.",
  "moderation.removedNotice": "Removed for violating community rules ({{reason}}).",
  "moderation.appealAction": "Request appeal",

  // Errors & Validation
  "errors.generic": "Something went wrong. Please try again.",
  "errors.network": "Network error. Check your connection and retry.",
  "errors.fileTooLarge": "Image exceeds the {{maxMb}} MB upload limit.",
  "errors.invalidFileType": "Unsupported file type. Use PNG, JPEG, or WebP.",
  "errors.textTooLong": "Text exceeds the {{max}} character limit.",
  "errors.rateLimited": "Too many requests. Wait {{seconds}}s and try again.",
});

export type LocaleMessageKey = keyof typeof EN_MESSAGES;
export type LocaleBundle = Readonly<Record<LocaleMessageKey, string>>;

const ES_MESSAGES: LocaleBundle = Object.freeze({
  // Common
  "common.appName": "Meme Studio",
  "common.save": "Guardar",
  "common.cancel": "Cancelar",
  "common.close": "Cerrar",
  "common.confirm": "Confirmar",
  "common.delete": "Eliminar",
  "common.reset": "Restablecer",
  "common.retry": "Intentar de nuevo",
  "common.loading": "Cargando…",
  "common.copy": "Copiar",
  "common.copied": "Copiado",
  "common.back": "Atrás",
  "common.next": "Siguiente",
  "common.done": "Listo",
  "common.draftNotice": "Traducción borrador pendiente de revisión nativa.",

  // Navigation
  "nav.home": "Inicio",
  "nav.studio": "Crear",
  "nav.templates": "Plantillas",
  "nav.feed": "Explorar",
  "nav.saved": "Guardados",
  "nav.settings": "Ajustes",
  "nav.language": "Idioma",
  "nav.legal": "Legal y privacidad",

  // Landing / Home
  "home.heroTitle": "Crea memes geniales en segundos.",
  "home.heroSubtitle": "Exportación anónima gratuita, sin marcas de agua y con soporte multilingüe.",
  "home.primaryCta": "Abrir estudio",
  "home.secondaryCta": "Ver plantillas",
  "home.anonBadge": "No necesitas cuenta para exportar",

  // Editor / Studio
  "editor.title": "Estudio",
  "editor.canvasLabel": "Lienzo del meme",
  "editor.uploadImage": "Subir imagen",
  "editor.replaceImage": "Reemplazar imagen",
  "editor.layersTitle": "Capas de texto",
  "editor.addLayer": "Añadir texto",
  "editor.removeLayer": "Quitar capa",
  "editor.layerPlaceholder": "Escribe el texto del meme…",
  "editor.fontLabel": "Fuente",
  "editor.fontSizeLabel": "Tamaño",
  "editor.colorLabel": "Color de texto",
  "editor.strokeLabel": "Contorno",
  "editor.strokeWidthLabel": "Grosor del contorno",
  "editor.alignLeft": "Alinear a la izquierda",
  "editor.alignCenter": "Centrar",
  "editor.alignRight": "Alinear a la derecha",
  "editor.uppercaseToggle": "MAYÚSCULAS",
  "editor.aspectRatioLabel": "Relación de aspecto",
  "editor.undo": "Deshacer",
  "editor.redo": "Rehacer",
  "editor.zoomIn": "Acercar",
  "editor.zoomOut": "Alejar",
  "editor.scriptDetected": "Escritura detectada: {{script}}",
  "editor.rtlBadge": "RTL activo",
  "editor.charactersCount": "{{count}}/{{max}} caracteres",

  // Export & Share
  "export.title": "Exportar y compartir",
  "export.formatLabel": "Formato",
  "export.qualityLabel": "Calidad",
  "export.downloadBtn": "Descargar {{format}}",
  "export.exporting": "Generando imagen…",
  "export.success": "¡Listo! Se descargó {{filename}}",
  "export.copyLink": "Copiar enlace",
  "export.watermarkFreeNote": "Exportado sin marcas de agua.",
  "export.altTextLabel": "Texto alternativo (accesibilidad)",
  "export.altTextPlaceholder": "Describe el meme para lectores de pantalla…",

  // Templates & Search
  "templates.title": "Galería de plantillas",
  "templates.searchPlaceholder": "Buscar plantillas, formatos o etiquetas…",
  "templates.allCategories": "Todas",
  "templates.useTemplate": "Usar plantilla",
  "templates.remixTemplate": "Remezclar",
  "templates.emptyTitle": "No hay plantillas para \"{{query}}\".",
  "templates.emptyHint": "Prueba con una palabra más general o borra el filtro de categoría.",
  "templates.resultsCount": "{{count}} plantillas",

  // Caption & AI Controls
  "caption.title": "Descripción",
  "caption.modeShort": "Corta",
  "caption.modeLoreDrop": "Historia larga",
  "caption.generateFree": "Generar borrador gratis",
  "caption.aiDisabledNote": "La IA está desactivada por defecto (límite de gasto $0).",
  "caption.safetyPass": "La descripción pasó la revisión de seguridad.",
  "caption.safetyWarning": "La descripción requiere revisión: {{reason}}",

  // Legal & Consent Summary
  "legal.title": "Resumen legal y de privacidad",
  "legal.termsLabel": "Términos del servicio",
  "legal.privacyLabel": "Política de privacidad",
  "legal.dmcaLabel": "Derechos de autor / Retiro",
  "legal.ageGateLabel": "Confirmo que tengo {{age}} años o más.",
  "legal.consentAccept": "Aceptar y continuar",
  "legal.consentDecline": "Ahora no",
  "legal.aiDisclosure": "Los textos o imágenes generados pueden marcarse como asistidos por IA.",

  // Moderation & Reporting
  "moderation.reportAction": "Reportar",
  "moderation.reportTitle": "Reportar este meme",
  "moderation.reportReasonLabel": "Motivo",
  "moderation.reportSubmit": "Enviar reporte",
  "moderation.reportSubmitted": "Reporte recibido. Nuestro equipo lo revisará.",
  "moderation.underReview": "Este elemento está en revisión de moderación.",
  "moderation.removedNotice": "Eliminado por incumplir las normas ({{reason}}).",
  "moderation.appealAction": "Solicitar apelación",

  // Errors & Validation
  "errors.generic": "Algo salió mal. Inténtalo de nuevo.",
  "errors.network": "Error de red. Revisa tu conexión e inténtalo otra vez.",
  "errors.fileTooLarge": "La imagen supera el límite de {{maxMb}} MB.",
  "errors.invalidFileType": "Tipo de archivo no compatible. Usa PNG, JPEG o WebP.",
  "errors.textTooLong": "El texto supera el límite de {{max}} caracteres.",
  "errors.rateLimited": "Demasiadas solicitudes. Espera {{seconds}}s e inténtalo de nuevo.",
});

const PT_BR_MESSAGES: LocaleBundle = Object.freeze({
  // Common
  "common.appName": "Meme Studio",
  "common.save": "Salvar",
  "common.cancel": "Cancelar",
  "common.close": "Fechar",
  "common.confirm": "Confirmar",
  "common.delete": "Excluir",
  "common.reset": "Redefinir",
  "common.retry": "Tentar novamente",
  "common.loading": "Carregando…",
  "common.copy": "Copiar",
  "common.copied": "Copiado",
  "common.back": "Voltar",
  "common.next": "Próximo",
  "common.done": "Concluído",
  "common.draftNotice": "Tradução em rascunho pendente de revisão nativa.",

  // Navigation
  "nav.home": "Início",
  "nav.studio": "Criar",
  "nav.templates": "Modelos",
  "nav.feed": "Feed",
  "nav.saved": "Salvos",
  "nav.settings": "Configurações",
  "nav.language": "Idioma",
  "nav.legal": "Jurídico e privacidade",

  // Landing / Home
  "home.heroTitle": "Crie memes incríveis em segundos.",
  "home.heroSubtitle": "Exportação anônima grátis, sem marca d'água e com suporte multilíngue.",
  "home.primaryCta": "Abrir estúdio",
  "home.secondaryCta": "Ver modelos",
  "home.anonBadge": "Sem precisar criar conta para exportar",

  // Editor / Studio
  "editor.title": "Estúdio",
  "editor.canvasLabel": "Tela do meme",
  "editor.uploadImage": "Enviar imagem",
  "editor.replaceImage": "Substituir imagem",
  "editor.layersTitle": "Camadas de texto",
  "editor.addLayer": "Adicionar texto",
  "editor.removeLayer": "Remover camada",
  "editor.layerPlaceholder": "Digite o texto do meme…",
  "editor.fontLabel": "Fonte",
  "editor.fontSizeLabel": "Tamanho",
  "editor.colorLabel": "Cor do texto",
  "editor.strokeLabel": "Contorno",
  "editor.strokeWidthLabel": "Espessura do contorno",
  "editor.alignLeft": "Alinhar à esquerda",
  "editor.alignCenter": "Centralizar",
  "editor.alignRight": "Alinhar à direita",
  "editor.uppercaseToggle": "MAIÚSCULAS",
  "editor.aspectRatioLabel": "Proporção",
  "editor.undo": "Desfazer",
  "editor.redo": "Refazer",
  "editor.zoomIn": "Aumentar zoom",
  "editor.zoomOut": "Diminuir zoom",
  "editor.scriptDetected": "Escrita detectada: {{script}}",
  "editor.rtlBadge": "RTL ativo",
  "editor.charactersCount": "{{count}}/{{max}} caracteres",

  // Export & Share
  "export.title": "Exportar e compartilhar",
  "export.formatLabel": "Formato",
  "export.qualityLabel": "Qualidade",
  "export.downloadBtn": "Baixar {{format}}",
  "export.exporting": "Renderizando imagem…",
  "export.success": "Pronto! {{filename}} baixado",
  "export.copyLink": "Copiar link",
  "export.watermarkFreeNote": "Exportado sem marcas d'água.",
  "export.altTextLabel": "Texto alternativo (acessibilidade)",
  "export.altTextPlaceholder": "Descreva o meme para leitores de tela…",

  // Templates & Search
  "templates.title": "Galeria de modelos",
  "templates.searchPlaceholder": "Buscar modelos, formatos ou tags…",
  "templates.allCategories": "Todos",
  "templates.useTemplate": "Usar modelo",
  "templates.remixTemplate": "Remixar",
  "templates.emptyTitle": "Nenhum modelo encontrado para \"{{query}}\".",
  "templates.emptyHint": "Tente uma palavra mais ampla ou limpe o filtro de categoria.",
  "templates.resultsCount": "{{count}} modelos",

  // Caption & AI Controls
  "caption.title": "Legenda",
  "caption.modeShort": "Curta",
  "caption.modeLoreDrop": "História longa",
  "caption.generateFree": "Gerar rascunho grátis",
  "caption.aiDisabledNote": "A geração por IA fica desligada por padrão (limite de gasto $0).",
  "caption.safetyPass": "A legenda passou na verificação de segurança.",
  "caption.safetyWarning": "A legenda precisa de revisão: {{reason}}",

  // Legal & Consent Summary
  "legal.title": "Resumo jurídico e de privacidade",
  "legal.termsLabel": "Termos de Uso",
  "legal.privacyLabel": "Política de Privacidade",
  "legal.dmcaLabel": "Direitos autorais / Remoção",
  "legal.ageGateLabel": "Confirmo que tenho {{age}} anos ou mais.",
  "legal.consentAccept": "Concordar e continuar",
  "legal.consentDecline": "Agora não",
  "legal.aiDisclosure": "Legendas ou imagens geradas podem ser marcadas como assistidas por IA.",

  // Moderation & Reporting
  "moderation.reportAction": "Denunciar",
  "moderation.reportTitle": "Denunciar este meme",
  "moderation.reportReasonLabel": "Motivo",
  "moderation.reportSubmit": "Enviar denúncia",
  "moderation.reportSubmitted": "Denúncia recebida. Nossa equipe fará a análise.",
  "moderation.underReview": "Este item está em análise pela moderação.",
  "moderation.removedNotice": "Removido por violar as regras da comunidade ({{reason}}).",
  "moderation.appealAction": "Solicitar recurso",

  // Errors & Validation
  "errors.generic": "Algo deu errado. Tente novamente.",
  "errors.network": "Erro de rede. Verifique sua conexão e tente de novo.",
  "errors.fileTooLarge": "A imagem ultrapassa o limite de {{maxMb}} MB.",
  "errors.invalidFileType": "Tipo de arquivo não suportado. Use PNG, JPEG ou WebP.",
  "errors.textTooLong": "O texto ultrapassa o limite de {{max}} caracteres.",
  "errors.rateLimited": "Muitas solicitações. Aguarde {{seconds}}s e tente novamente.",
});

const HI_MESSAGES: LocaleBundle = Object.freeze({
  // Common
  "common.appName": "मीम स्टूडियो",
  "common.save": "सहेजें",
  "common.cancel": "रद्द करें",
  "common.close": "बंद करें",
  "common.confirm": "पुष्टि करें",
  "common.delete": "हटाएँ",
  "common.reset": "रीसेट करें",
  "common.retry": "फिर से कोशिश करें",
  "common.loading": "लोड हो रहा है…",
  "common.copy": "कॉपी करें",
  "common.copied": "कॉपी किया गया",
  "common.back": "पीछे",
  "common.next": "आगे",
  "common.done": "हो गया",
  "common.draftNotice": "मसौदा अनुवाद — मूल भाषा समीक्षक की पुष्टि शेष है।",

  // Navigation
  "nav.home": "होम",
  "nav.studio": "बनाएँ",
  "nav.templates": "टेम्पलेट्स",
  "nav.feed": "फ़ीड",
  "nav.saved": "सहेजे गए",
  "nav.settings": "सेटिंग्स",
  "nav.language": "भाषा",
  "nav.legal": "कानूनी और गोपनीयता",

  // Landing / Home
  "home.heroTitle": "सेकंडों में दमदार मीम बनाएँ।",
  "home.heroSubtitle": "मुफ़्त गुमनाम एक्सपोर्ट, बिना वॉटरमार्क और बहुभाषी कैनवास सपोर्ट।",
  "home.primaryCta": "स्टूडियो खोलें",
  "home.secondaryCta": "टेम्पलेट देखें",
  "home.anonBadge": "एक्सपोर्ट के लिए अकाउंट ज़रूरी नहीं",

  // Editor / Studio
  "editor.title": "स्टूडियो",
  "editor.canvasLabel": "मीम कैनवास",
  "editor.uploadImage": "इमेज अपलोड करें",
  "editor.replaceImage": "इमेज बदलें",
  "editor.layersTitle": "टेक्स्ट लेयर्स",
  "editor.addLayer": "टेक्स्ट जोड़ें",
  "editor.removeLayer": "लेयर हटाएँ",
  "editor.layerPlaceholder": "मीम टेक्स्ट लिखें…",
  "editor.fontLabel": "फ़ॉन्ट",
  "editor.fontSizeLabel": "आकार",
  "editor.colorLabel": "टेक्स्ट रंग",
  "editor.strokeLabel": "आउटलाइन",
  "editor.strokeWidthLabel": "आउटलाइन मोटाई",
  "editor.alignLeft": "बाएँ संरेखित करें",
  "editor.alignCenter": "केंद्र में रखें",
  "editor.alignRight": "दाएँ संरेखित करें",
  "editor.uppercaseToggle": "बड़े अक्षर",
  "editor.aspectRatioLabel": "आस्पेक्ट रेशियो",
  "editor.undo": "पूर्ववत करें",
  "editor.redo": "फिर से करें",
  "editor.zoomIn": "ज़ूम इन",
  "editor.zoomOut": "ज़ूम आउट",
  "editor.scriptDetected": "पहचानी गई लिपि: {{script}}",
  "editor.rtlBadge": "RTL सक्रिय",
  "editor.charactersCount": "{{count}}/{{max}} अक्षर",

  // Export & Share
  "export.title": "एक्सपोर्ट और शेयर",
  "export.formatLabel": "फ़ॉर्मेट",
  "export.qualityLabel": "गुणवत्ता",
  "export.downloadBtn": "{{format}} डाउनलोड करें",
  "export.exporting": "इमेज तैयार हो रही है…",
  "export.success": "तैयार! {{filename}} डाउनलोड हो गया",
  "export.copyLink": "शेयर लिंक कॉपी करें",
  "export.watermarkFreeNote": "बिना वॉटरमार्क के एक्सपोर्ट किया गया।",
  "export.altTextLabel": "ऑल्ट टेक्स्ट (सुगम्यता)",
  "export.altTextPlaceholder": "स्क्रीन रीडर के लिए मीम का वर्णन लिखें…",

  // Templates & Search
  "templates.title": "टेम्पलेट गैलरी",
  "templates.searchPlaceholder": "टेम्पलेट, फ़ॉर्मेट या टैग खोजें…",
  "templates.allCategories": "सभी",
  "templates.useTemplate": "टेम्पलेट इस्तेमाल करें",
  "templates.remixTemplate": "रीमिक्स करें",
  "templates.emptyTitle": "\"{{query}}\" के लिए कोई टेम्पलेट नहीं मिला।",
  "templates.emptyHint": "कोई दूसरा शब्द आज़माएँ या श्रेणी फ़िल्टर हटाएँ।",
  "templates.resultsCount": "{{count}} टेम्पलेट्स",

  // Caption & AI Controls
  "caption.title": "कैप्शन",
  "caption.modeShort": "छोटा",
  "caption.modeLoreDrop": "विस्तृत कहानी",
  "caption.generateFree": "मुफ़्त ड्राफ़्ट बनाएँ",
  "caption.aiDisabledNote": "AI जेनरेशन डिफ़ॉल्ट रूप से बंद है ($0 खर्च सीमा)।",
  "caption.safetyPass": "कैप्शन सुरक्षा जाँच में पास हो गया।",
  "caption.safetyWarning": "कैप्शन की समीक्षा ज़रूरी है: {{reason}}",

  // Legal & Consent Summary
  "legal.title": "कानूनी और गोपनीयता सारांश",
  "legal.termsLabel": "सेवा की शर्तें",
  "legal.privacyLabel": "गोपनीयता नीति",
  "legal.dmcaLabel": "कॉपीराइट / हटाने का अनुरोध",
  "legal.ageGateLabel": "मैं पुष्टि करता/करती हूँ कि मेरी उम्र {{age}} वर्ष या उससे अधिक है।",
  "legal.consentAccept": "सहमत हों और जारी रखें",
  "legal.consentDecline": "अभी नहीं",
  "legal.aiDisclosure": "बनाए गए कैप्शन या इमेज पर AI-सहायता प्राप्त लेबल दिख सकता है।",

  // Moderation & Reporting
  "moderation.reportAction": "रिपोर्ट करें",
  "moderation.reportTitle": "इस मीम की रिपोर्ट करें",
  "moderation.reportReasonLabel": "कारण",
  "moderation.reportSubmit": "रिपोर्ट भेजें",
  "moderation.reportSubmitted": "रिपोर्ट मिल गई है। हमारी टीम इसकी समीक्षा करेगी।",
  "moderation.underReview": "यह सामग्री अभी मॉडरेशन समीक्षा में है।",
  "moderation.removedNotice": "समुदाय नियमों के उल्लंघन के कारण हटाया गया ({{reason}})।",
  "moderation.appealAction": "अपील करें",

  // Errors & Validation
  "errors.generic": "कुछ गलत हो गया। कृपया फिर से कोशिश करें।",
  "errors.network": "नेटवर्क त्रुटि। अपना कनेक्शन जाँचें और दोबारा कोशिश करें।",
  "errors.fileTooLarge": "इमेज {{maxMb}} MB की अपलोड सीमा से बड़ी है।",
  "errors.invalidFileType": "यह फ़ाइल प्रकार समर्थित नहीं है। PNG, JPEG या WebP का उपयोग करें।",
  "errors.textTooLong": "टेक्स्ट {{max}} अक्षरों की सीमा से अधिक है।",
  "errors.rateLimited": "बहुत अधिक अनुरोध। {{seconds}} सेकंड प्रतीक्षा करें और पुनः प्रयास करें।",
});

const ID_MESSAGES: LocaleBundle = Object.freeze({
  // Common
  "common.appName": "Meme Studio",
  "common.save": "Simpan",
  "common.cancel": "Batal",
  "common.close": "Tutup",
  "common.confirm": "Konfirmasi",
  "common.delete": "Hapus",
  "common.reset": "Reset",
  "common.retry": "Coba lagi",
  "common.loading": "Memuat…",
  "common.copy": "Salin",
  "common.copied": "Tersalin",
  "common.back": "Kembali",
  "common.next": "Lanjut",
  "common.done": "Selesai",
  "common.draftNotice": "Terjemahan draf menunggu tinjauan penutur asli.",

  // Navigation
  "nav.home": "Beranda",
  "nav.studio": "Buat",
  "nav.templates": "Templat",
  "nav.feed": "Beranda Feed",
  "nav.saved": "Tersimpan",
  "nav.settings": "Pengaturan",
  "nav.language": "Bahasa",
  "nav.legal": "Hukum & Privasi",

  // Landing / Home
  "home.heroTitle": "Buat meme keren dalam hitungan detik.",
  "home.heroSubtitle": "Ekspor anonim gratis, tanpa tanda air, dan dukungan kanvas multibahasa.",
  "home.primaryCta": "Buka Studio",
  "home.secondaryCta": "Lihat Templat",
  "home.anonBadge": "Tidak perlu akun untuk ekspor",

  // Editor / Studio
  "editor.title": "Studio",
  "editor.canvasLabel": "Kanvas meme",
  "editor.uploadImage": "Unggah gambar",
  "editor.replaceImage": "Ganti gambar",
  "editor.layersTitle": "Lapisan teks",
  "editor.addLayer": "Tambah teks",
  "editor.removeLayer": "Hapus lapisan",
  "editor.layerPlaceholder": "Tulis teks meme…",
  "editor.fontLabel": "Font",
  "editor.fontSizeLabel": "Ukuran",
  "editor.colorLabel": "Warna teks",
  "editor.strokeLabel": "Garis tepi",
  "editor.strokeWidthLabel": "Tebal garis tepi",
  "editor.alignLeft": "Rata kiri",
  "editor.alignCenter": "Rata tengah",
  "editor.alignRight": "Rata kanan",
  "editor.uppercaseToggle": "HURUF BESAR",
  "editor.aspectRatioLabel": "Rasio aspek",
  "editor.undo": "Urungkan",
  "editor.redo": "Ulangi",
  "editor.zoomIn": "Perbesar",
  "editor.zoomOut": "Perkecil",
  "editor.scriptDetected": "Aksara terdeteksi: {{script}}",
  "editor.rtlBadge": "RTL aktif",
  "editor.charactersCount": "{{count}}/{{max}} karakter",

  // Export & Share
  "export.title": "Ekspor & Bagikan",
  "export.formatLabel": "Format",
  "export.qualityLabel": "Kualitas",
  "export.downloadBtn": "Unduh {{format}}",
  "export.exporting": "Merender gambar…",
  "export.success": "Siap! {{filename}} berhasil diunduh",
  "export.copyLink": "Salin tautan",
  "export.watermarkFreeNote": "Diekspor tanpa tanda air.",
  "export.altTextLabel": "Teks alternatif (aksesibilitas)",
  "export.altTextPlaceholder": "Jelaskan meme untuk pembaca layar…",

  // Templates & Search
  "templates.title": "Galeri Templat",
  "templates.searchPlaceholder": "Cari templat, format, atau tag…",
  "templates.allCategories": "Semua",
  "templates.useTemplate": "Gunakan templat",
  "templates.remixTemplate": "Remix",
  "templates.emptyTitle": "Tidak ada templat untuk \"{{query}}\".",
  "templates.emptyHint": "Coba kata kunci yang lebih umum atau hapus filter kategori.",
  "templates.resultsCount": "{{count}} templat",

  // Caption & AI Controls
  "caption.title": "Keterangan",
  "caption.modeShort": "Singkat",
  "caption.modeLoreDrop": "Cerita panjang",
  "caption.generateFree": "Buat draf gratis",
  "caption.aiDisabledNote": "Generasi AI nonaktif secara bawaan (batas biaya $0).",
  "caption.safetyPass": "Keterangan lolos pemeriksaan keamanan.",
  "caption.safetyWarning": "Keterangan perlu ditinjau: {{reason}}",

  // Legal & Consent Summary
  "legal.title": "Ringkasan Hukum & Privasi",
  "legal.termsLabel": "Ketentuan Layanan",
  "legal.privacyLabel": "Kebijakan Privasi",
  "legal.dmcaLabel": "Hak Cipta / Penghapusan",
  "legal.ageGateLabel": "Saya menyatakan berusia {{age}} tahun ke atas.",
  "legal.consentAccept": "Setuju & Lanjutkan",
  "legal.consentDecline": "Nanti saja",
  "legal.aiDisclosure": "Keterangan atau gambar yang dihasilkan dapat diberi label berbantuan AI.",

  // Moderation & Reporting
  "moderation.reportAction": "Laporkan",
  "moderation.reportTitle": "Laporkan meme ini",
  "moderation.reportReasonLabel": "Alasan",
  "moderation.reportSubmit": "Kirim laporan",
  "moderation.reportSubmitted": "Laporan diterima. Tim kami akan meninjaunya.",
  "moderation.underReview": "Konten ini sedang ditinjau oleh moderasi.",
  "moderation.removedNotice": "Dihapus karena melanggar aturan komunitas ({{reason}}).",
  "moderation.appealAction": "Ajukan banding",

  // Errors & Validation
  "errors.generic": "Terjadi kesalahan. Silakan coba lagi.",
  "errors.network": "Kesalahan jaringan. Periksa koneksi Anda lalu coba lagi.",
  "errors.fileTooLarge": "Gambar melebihi batas unggahan {{maxMb}} MB.",
  "errors.invalidFileType": "Jenis file tidak didukung. Gunakan PNG, JPEG, atau WebP.",
  "errors.textTooLong": "Teks melebihi batas {{max}} karakter.",
  "errors.rateLimited": "Terlalu banyak permintaan. Tunggu {{seconds}} dtk lalu coba lagi.",
});

export const LAUNCH_LOCALE_BUNDLES: Readonly<Record<LaunchLocale, LocaleBundle>> =
  Object.freeze({
    en: EN_MESSAGES,
    es: ES_MESSAGES,
    "pt-BR": PT_BR_MESSAGES,
    hi: HI_MESSAGES,
    id: ID_MESSAGES,
  });

const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  let match: RegExpExecArray | null;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((match = PLACEHOLDER_RE.exec(template)) !== null) {
    names.add(match[1]);
  }
  return [...names].sort();
}

export interface LocaleParityReport {
  readonly ok: boolean;
  readonly referenceLocale: LaunchLocale;
  readonly totalKeys: number;
  readonly missingKeysByLocale: Readonly<Record<LaunchLocale, readonly string[]>>;
  readonly extraKeysByLocale: Readonly<Record<LaunchLocale, readonly string[]>>;
  readonly emptyValueKeysByLocale: Readonly<
    Record<LaunchLocale, readonly string[]>
  >;
  readonly mismatchedPlaceholderKeysByLocale: Readonly<
    Record<LaunchLocale, readonly string[]>
  >;
}

/**
 * Verifies strict key parity, non-empty values, and matching `{{var}}` placeholders
 * across all tier-1 launch locales relative to `en`.
 */
export function checkLocaleKeyParity(
  bundles: Readonly<Record<string, Readonly<Record<string, string>>>> = LAUNCH_LOCALE_BUNDLES,
  referenceLocale: LaunchLocale = DEFAULT_LAUNCH_LOCALE
): LocaleParityReport {
  const refBundle = bundles[referenceLocale] ?? {};
  const refKeys = Object.keys(refBundle).sort();
  const refKeySet = new Set(refKeys);

  const missingKeysByLocale = {} as Record<LaunchLocale, string[]>;
  const extraKeysByLocale = {} as Record<LaunchLocale, string[]>;
  const emptyValueKeysByLocale = {} as Record<LaunchLocale, string[]>;
  const mismatchedPlaceholderKeysByLocale = {} as Record<LaunchLocale, string[]>;

  let ok = true;

  for (const locale of LAUNCH_LOCALES) {
    const bundle = bundles[locale] ?? {};
    const bundleKeys = Object.keys(bundle).sort();
    const bundleKeySet = new Set(bundleKeys);

    const missing: string[] = [];
    const extra: string[] = [];
    const empty: string[] = [];
    const mismatched: string[] = [];

    for (const key of refKeys) {
      if (!bundleKeySet.has(key)) {
        missing.push(key);
        continue;
      }
      const value = bundle[key];
      if (typeof value !== "string" || value.trim().length === 0) {
        empty.push(key);
      } else {
        const expectedVars = extractPlaceholders(refBundle[key] ?? "").join(",");
        const actualVars = extractPlaceholders(value).join(",");
        if (expectedVars !== actualVars) {
          mismatched.push(key);
        }
      }
    }

    for (const key of bundleKeys) {
      if (!refKeySet.has(key)) {
        extra.push(key);
      }
    }

    missingKeysByLocale[locale] = missing;
    extraKeysByLocale[locale] = extra;
    emptyValueKeysByLocale[locale] = empty;
    mismatchedPlaceholderKeysByLocale[locale] = mismatched;

    if (
      missing.length > 0 ||
      extra.length > 0 ||
      empty.length > 0 ||
      mismatched.length > 0
    ) {
      ok = false;
    }
  }

  return Object.freeze({
    ok,
    referenceLocale,
    totalKeys: refKeys.length,
    missingKeysByLocale: Object.freeze(missingKeysByLocale),
    extraKeysByLocale: Object.freeze(extraKeysByLocale),
    emptyValueKeysByLocale: Object.freeze(emptyValueKeysByLocale),
    mismatchedPlaceholderKeysByLocale: Object.freeze(
      mismatchedPlaceholderKeysByLocale
    ),
  });
}

/**
 * Throws if any launch locale bundle breaks strict key, value, or placeholder parity.
 */
export function assertLocaleKeyParity(
  bundles: Readonly<Record<string, Readonly<Record<string, string>>>> = LAUNCH_LOCALE_BUNDLES
): LocaleParityReport {
  const report = checkLocaleKeyParity(bundles);
  if (!report.ok) {
    throw new Error(
      `Locale bundle parity check failed: ${JSON.stringify({
        missing: report.missingKeysByLocale,
        extra: report.extraKeysByLocale,
        empty: report.emptyValueKeysByLocale,
        placeholders: report.mismatchedPlaceholderKeysByLocale,
      })}`
    );
  }
  return report;
}

export type TranslationVars = Readonly<Record<string, string | number>>;

/**
 * Translates a UI message key for the given locale (or BCP-47 tag),
 * interpolating `{{var}}` placeholders and falling back to English when needed.
 */
export function tLocale(
  locale: LaunchLocale | string | undefined | null,
  key: LocaleMessageKey,
  vars?: TranslationVars
): string {
  const resolved = resolveLaunchLocale(locale);
  const template =
    LAUNCH_LOCALE_BUNDLES[resolved][key] ??
    LAUNCH_LOCALE_BUNDLES[DEFAULT_LAUNCH_LOCALE][key] ??
    key;

  if (!vars) return template;

  return template.replace(PLACEHOLDER_RE, (full, name: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) {
      return String(vars[name]);
    }
    return full;
  });
}

// ---------------------------------------------------------------------------
// 2. Multilingual Script Detection, Font Fallback & Grapheme Wrapping (PRJ-5140)
// ---------------------------------------------------------------------------

const RE_LATIN = /\p{Script=Latin}/u;
const RE_DEVANAGARI = /\p{Script=Devanagari}/u;
const RE_CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const RE_ARABIC = /\p{Script=Arabic}/u;
const RE_CYRILLIC = /\p{Script=Cyrillic}/u;
const RE_EMOJI = /\p{Extended_Pictographic}/u;
const RE_COMBINING_MARK = /\p{M}/u;
const RE_REGIONAL_INDICATOR = /[\u{1F1E6}-\u{1F1FF}]/u;
const RE_EMOJI_MODIFIER = /[\u{1F3FB}-\u{1F3FF}]/u;
const RE_VARIATION_SELECTOR = /[\uFE0E\uFE0F]/u;
const RE_KEYCAP = /\u20E3/u;
const RE_ZWJ = /\u200D/u;

export const SCRIPT_FONT_FALLBACKS: Readonly<
  Record<ScriptKind, readonly string[]>
> = Object.freeze({
  latin: Object.freeze([
    "'Archivo Black'",
    "Anton",
    "Impact",
    "'Arial Black'",
    "'Inter'",
    "system-ui",
    "sans-serif",
  ]),
  devanagari: Object.freeze([
    "'Noto Sans Devanagari'",
    "'Kohinoor Devanagari'",
    "'Nirmala UI'",
    "'Mangal'",
    "sans-serif",
  ]),
  cjk: Object.freeze([
    "'Noto Sans SC'",
    "'Noto Sans TC'",
    "'Noto Sans JP'",
    "'Noto Sans KR'",
    "'PingFang SC'",
    "'Hiragino Sans'",
    "'Microsoft YaHei'",
    "sans-serif",
  ]),
  arabic: Object.freeze([
    "'Noto Sans Arabic'",
    "'Geeza Pro'",
    "'Segoe UI'",
    "'Tahoma'",
    "sans-serif",
  ]),
  emoji: Object.freeze([
    "'Apple Color Emoji'",
    "'Segoe UI Emoji'",
    "'Noto Color Emoji'",
    "sans-serif",
  ]),
  cyrillic: Object.freeze([
    "'Inter'",
    "'Noto Sans'",
    "'Arial'",
    "system-ui",
    "sans-serif",
  ]),
  other: Object.freeze([
    "'Noto Sans'",
    "system-ui",
    "-apple-system",
    "sans-serif",
  ]),
});

const SCRIPT_PRIORITY_ORDER: readonly ScriptKind[] = [
  "latin",
  "devanagari",
  "cjk",
  "arabic",
  "cyrillic",
  "emoji",
  "other",
];

function classifyCodePoint(cpChar: string): ScriptKind | "neutral" {
  if (RE_DEVANAGARI.test(cpChar)) return "devanagari";
  if (RE_CJK.test(cpChar)) return "cjk";
  if (RE_ARABIC.test(cpChar)) return "arabic";
  if (RE_EMOJI.test(cpChar)) return "emoji";
  if (RE_LATIN.test(cpChar)) return "latin";
  if (RE_CYRILLIC.test(cpChar)) return "cyrillic";
  if (/\p{L}/u.test(cpChar)) return "other";
  return "neutral";
}

export interface ScriptDetectionResult {
  readonly scripts: readonly ScriptKind[];
  readonly primaryScript: ScriptKind;
  readonly direction: TextDirection;
  readonly hasLatin: boolean;
  readonly hasDevanagari: boolean;
  readonly hasCjk: boolean;
  readonly hasArabic: boolean;
  readonly hasEmoji: boolean;
  readonly hasRtl: boolean;
  readonly requiresComplexShaping: boolean;
  readonly isMixedScript: boolean;
  readonly scriptCounts: Readonly<Record<ScriptKind, number>>;
}

/**
 * Detects scripts present in meme text (Latin, Devanagari, CJK, Arabic, Cyrillic,
 * Emoji, and other Unicode letters) along with base reading direction and shaping flags.
 */
export function detectTextScripts(text: string): ScriptDetectionResult {
  const counts: Record<ScriptKind, number> = {
    latin: 0,
    devanagari: 0,
    cjk: 0,
    arabic: 0,
    emoji: 0,
    cyrillic: 0,
    other: 0,
  };

  for (const ch of text) {
    const kind = classifyCodePoint(ch);
    if (kind !== "neutral") {
      counts[kind] += 1;
    }
  }

  const detected = SCRIPT_PRIORITY_ORDER.filter((s) => counts[s] > 0);
  // Sort by descending frequency; break ties using SCRIPT_PRIORITY_ORDER.
  const scripts = [...detected].sort(
    (a, b) =>
      counts[b] - counts[a] ||
      SCRIPT_PRIORITY_ORDER.indexOf(a) - SCRIPT_PRIORITY_ORDER.indexOf(b)
  );

  // Pick non-emoji script as primary when text combines words with emoji.
  const textScripts = scripts.filter((s) => s !== "emoji");
  const primaryScript: ScriptKind =
    textScripts[0] ?? scripts[0] ?? "latin";

  const hasLatin = counts.latin > 0;
  const hasDevanagari = counts.devanagari > 0;
  const hasCjk = counts.cjk > 0;
  const hasArabic = counts.arabic > 0;
  const hasEmoji = counts.emoji > 0;
  const hasRtl = hasArabic;
  const direction: TextDirection = primaryScript === "arabic" ? "rtl" : "ltr";
  const requiresComplexShaping = hasDevanagari || hasArabic;
  const isMixedScript = textScripts.length > 1;

  const finalScripts: ScriptKind[] =
    scripts.length > 0 ? scripts : ["latin"];

  return Object.freeze({
    scripts: Object.freeze(finalScripts),
    primaryScript,
    direction,
    hasLatin,
    hasDevanagari,
    hasCjk,
    hasArabic,
    hasEmoji,
    hasRtl,
    requiresComplexShaping,
    isMixedScript,
    scriptCounts: Object.freeze(counts),
  });
}

export interface FontFallbackOptions {
  /** Optional preferred base font family (e.g. `"Anton"` or `"'Inter', sans-serif"`). */
  baseFont?: string;
  /** Optional locale hint so empty/punctuation inputs still load the right script font. */
  locale?: LaunchLocale | string;
}

export interface ResolvedFontStack {
  readonly stack: readonly string[];
  readonly cssFontFamily: string;
  readonly primaryScript: ScriptKind;
  readonly scripts: readonly ScriptKind[];
  readonly direction: TextDirection;
  readonly requiresComplexShaping: boolean;
  readonly recommendedLineHeightMultiplier: number;
}

function splitCssFontList(fontFamily: string): string[] {
  return fontFamily
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Resolves a deduplicated CSS font fallback stack for multilingual meme rendering
 * across Latin, Devanagari, CJK, Arabic, Cyrillic, and Emoji scripts.
 */
export function resolveFontFallbackStack(
  text: string,
  options: FontFallbackOptions = {}
): ResolvedFontStack {
  const detection = detectTextScripts(text);
  const stack: string[] = [];
  const seen = new Set<string>();

  const pushFont = (font: string): void => {
    const key = font.replace(/['"]/g, "").trim().toLowerCase();
    if (!key || seen.has(key) || key === "sans-serif") return;
    seen.add(key);
    stack.push(font);
  };

  if (options.baseFont) {
    for (const part of splitCssFontList(options.baseFont)) {
      pushFont(part);
    }
  }

  // Primary script fonts first
  for (const font of SCRIPT_FONT_FALLBACKS[detection.primaryScript]) {
    pushFont(font);
  }

  // Locale hint when text has no script-specific characters yet (e.g. Hindi UI with numbers)
  if (options.locale) {
    const resolvedLocale = resolveLaunchLocale(options.locale);
    const localeScript = LOCALE_METADATA[resolvedLocale].primaryScript;
    if (localeScript !== detection.primaryScript) {
      for (const font of SCRIPT_FONT_FALLBACKS[localeScript]) {
        pushFont(font);
      }
    }
  }

  // Secondary detected scripts (excluding emoji which we always append near the end)
  for (const script of detection.scripts) {
    if (script === detection.primaryScript || script === "emoji") continue;
    for (const font of SCRIPT_FONT_FALLBACKS[script]) {
      pushFont(font);
    }
  }

  // Always include color emoji fallback so emoji glyphs render consistently
  for (const font of SCRIPT_FONT_FALLBACKS.emoji) {
    pushFont(font);
  }

  stack.push("sans-serif");

  let recommendedLineHeightMultiplier = 1.15;
  if (detection.hasArabic) {
    recommendedLineHeightMultiplier = 1.4;
  } else if (detection.hasDevanagari) {
    recommendedLineHeightMultiplier = 1.35;
  } else if (detection.hasCjk) {
    recommendedLineHeightMultiplier = 1.25;
  } else if (detection.hasEmoji) {
    recommendedLineHeightMultiplier = 1.22;
  }

  return Object.freeze({
    stack: Object.freeze(stack),
    cssFontFamily: stack.join(", "),
    primaryScript: detection.primaryScript,
    scripts: detection.scripts,
    direction: detection.direction,
    requiresComplexShaping: detection.requiresComplexShaping,
    recommendedLineHeightMultiplier,
  });
}

function isExtendedGraphemeAttachment(ch: string): boolean {
  return (
    RE_COMBINING_MARK.test(ch) ||
    RE_EMOJI_MODIFIER.test(ch) ||
    RE_VARIATION_SELECTOR.test(ch) ||
    RE_KEYCAP.test(ch)
  );
}

/**
 * Pure edge-safe fallback grapheme splitter preserving combining marks, variation
 * selectors, emoji skin-tone modifiers, keycap sequences, flag regional indicator
 * pairs, and ZWJ emoji sequences.
 */
function fallbackSegmentGraphemes(text: string): string[] {
  const codePoints = Array.from(text);
  const clusters: string[] = [];

  for (let i = 0; i < codePoints.length; i += 1) {
    const ch = codePoints[i];
    if (clusters.length === 0) {
      clusters.push(ch);
      continue;
    }

    const prevCluster = clusters[clusters.length - 1];
    const prevCodePoints = Array.from(prevCluster);
    const lastPrev = prevCodePoints[prevCodePoints.length - 1];

    // Join CRLF as a single grapheme cluster
    if (lastPrev === "\r" && ch === "\n") {
      clusters[clusters.length - 1] = prevCluster + ch;
      continue;
    }

    // Never split ZWJ sequences
    if (RE_ZWJ.test(ch) || RE_ZWJ.test(lastPrev)) {
      clusters[clusters.length - 1] = prevCluster + ch;
      continue;
    }

    // Keep combining marks, modifiers, VS15/VS16, and keycaps attached
    if (isExtendedGraphemeAttachment(ch)) {
      clusters[clusters.length - 1] = prevCluster + ch;
      continue;
    }

    // Pair consecutive Regional Indicator symbols into a single flag emoji
    if (RE_REGIONAL_INDICATOR.test(ch)) {
      const trailingRI =
        prevCodePoints.length % 2 === 1 &&
        prevCodePoints.every((cp) => RE_REGIONAL_INDICATOR.test(cp));
      if (trailingRI) {
        clusters[clusters.length - 1] = prevCluster + ch;
        continue;
      }
    }

    clusters.push(ch);
  }

  return clusters;
}

type IntlSegmenterCtor = new (
  locale?: string,
  options?: { granularity: "grapheme" | "word" | "sentence" }
) => {
  segment(input: string): Iterable<{ segment: string }>;
};

/**
 * Splits a string into user-perceived Unicode grapheme clusters.
 * Uses `Intl.Segmenter` when available, with a pure Unicode fallback.
 */
export function segmentGraphemes(text: string, locale?: string): string[] {
  if (!text) return [];
  const maybeSegmenter = (
    globalThis.Intl as unknown as { Segmenter?: IntlSegmenterCtor } | undefined
  )?.Segmenter;

  if (typeof maybeSegmenter === "function") {
    try {
      const segmenter = new maybeSegmenter(locale, {
        granularity: "grapheme",
      });
      const out: string[] = [];
      for (const item of segmenter.segment(text)) {
        out.push(item.segment);
      }
      return out;
    } catch {
      // Fall through to pure JS splitter on unsupported locale tags.
    }
  }

  return fallbackSegmentGraphemes(text);
}

/**
 * Deterministic fallback width estimator for a text segment when a real Canvas
 * `measureText` function is not supplied. Measures grapheme-safely in em-like units
 * (ASCII ≈ 1, CJK/Emoji ≈ 2, whitespace ≈ 0.5, combining marks absorbed into base).
 */
export function estimateGraphemeTextWidth(
  text: string,
  locale?: string
): number {
  let width = 0;
  for (const cluster of segmentGraphemes(text, locale)) {
    if (RE_EMOJI.test(cluster) || RE_REGIONAL_INDICATOR.test(cluster)) {
      width += 2;
    } else if (RE_CJK.test(cluster)) {
      width += 2;
    } else if (/\s/u.test(cluster)) {
      width += 0.5;
    } else {
      width += 1;
    }
  }
  return width;
}

export interface WrapGraphemeSafeOptions {
  /** Custom measurer (e.g. `(s) => ctx.measureText(s).width`). Defaults to `estimateGraphemeTextWidth`. */
  measureText?: (segment: string) => number;
  /** Optional BCP-47 locale for `Intl.Segmenter`. */
  locale?: string;
  /** Preserve explicit `\n` line breaks. Defaults to `true`. */
  preserveNewlines?: boolean;
  /** Break oversized words at grapheme boundaries (never mid-cluster). Defaults to `true`. */
  breakLongWords?: boolean;
  /** Optional maximum number of output lines. */
  maxLines?: number;
}

export interface WrappedTextResult {
  readonly lines: readonly string[];
  readonly lineWidths: readonly number[];
  readonly maxObservedWidth: number;
  readonly graphemeCount: number;
  readonly truncated: boolean;
  readonly direction: TextDirection;
  readonly scripts: readonly ScriptKind[];
}

function isCjkCluster(cluster: string): boolean {
  return RE_CJK.test(cluster);
}

/**
 * Breaks a single unbroken word into grapheme-cluster-safe chunks so combining
 * marks (Devanagari matras, Latin accents), flag pairs, and emoji ZWJ sequences
 * are never split across lines.
 */
function breakWordByGraphemes(
  word: string,
  maxWidth: number,
  measure: (segment: string) => number,
  locale?: string
): string[] {
  const clusters = segmentGraphemes(word, locale);
  if (clusters.length === 0) return [];

  const chunks: string[] = [];
  let current = "";

  for (const cluster of clusters) {
    const candidate = current + cluster;
    if (current.length > 0 && measure(candidate) > maxWidth) {
      chunks.push(current);
      current = cluster;
    } else {
      current = candidate;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Tokenizes a paragraph into breakable runs: whitespace runs, individual CJK
 * clusters (which may wrap without spaces), and unbroken non-CJK word runs.
 */
function tokenizeForWrap(paragraph: string, locale?: string): string[] {
  const tokens: string[] = [];
  const clusters = segmentGraphemes(paragraph, locale);
  let buf = "";
  let bufKind: "ws" | "word" | null = null;

  const flush = (): void => {
    if (buf.length > 0) {
      tokens.push(buf);
      buf = "";
      bufKind = null;
    }
  };

  for (const cluster of clusters) {
    if (/\s/u.test(cluster)) {
      if (bufKind !== "ws") flush();
      buf += cluster;
      bufKind = "ws";
    } else if (isCjkCluster(cluster)) {
      flush();
      tokens.push(cluster);
    } else {
      if (bufKind !== "word") flush();
      buf += cluster;
      bufKind = "word";
    }
  }
  flush();
  return tokens;
}

/**
 * Wraps multilingual meme text for canvas rendering without splitting Unicode
 * grapheme clusters (combining marks, Devanagari matras, flag pairs, or emoji ZWJ sequences).
 */
export function wrapGraphemeSafeText(
  text: string,
  maxWidth: number,
  options: WrapGraphemeSafeOptions = {}
): WrappedTextResult {
  const locale = options.locale;
  const preserveNewlines = options.preserveNewlines ?? true;
  const breakLongWords = options.breakLongWords ?? true;
  const measure =
    options.measureText ??
    ((segment: string) => estimateGraphemeTextWidth(segment, locale));
  const safeMaxWidth =
    Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : Number.POSITIVE_INFINITY;
  const maxLines =
    typeof options.maxLines === "number" && Number.isFinite(options.maxLines)
      ? Math.max(0, Math.floor(options.maxLines))
      : undefined;

  const detection = detectTextScripts(text);
  const normalizedInput = text.replace(/\r\n?/g, "\n");
  const paragraphs = preserveNewlines
    ? normalizedInput.split("\n")
    : [normalizedInput.replace(/\n+/g, " ")];

  const allLines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmedParagraph = paragraph.trim();
    if (trimmedParagraph.length === 0) {
      allLines.push("");
      continue;
    }

    const tokens = tokenizeForWrap(trimmedParagraph, locale);
    let currentLine = "";

    const pushLine = (): void => {
      allLines.push(currentLine.trimEnd());
      currentLine = "";
    };

    for (const token of tokens) {
      const isWhitespace = /^\s+$/u.test(token);
      if (isWhitespace) {
        if (currentLine.length === 0) continue;
        const candidate = currentLine + " ";
        if (measure(candidate) <= safeMaxWidth) {
          currentLine = candidate;
        } else {
          pushLine();
        }
        continue;
      }

      const candidate = currentLine + token;
      if (measure(candidate) <= safeMaxWidth) {
        currentLine = candidate;
        continue;
      }

      // Doesn't fit on current line — flush current line if non-empty.
      if (currentLine.trim().length > 0) {
        pushLine();
      }

      if (measure(token) <= safeMaxWidth || !breakLongWords) {
        currentLine = token;
      } else {
        const chunks = breakWordByGraphemes(
          token,
          safeMaxWidth,
          measure,
          locale
        );
        for (let i = 0; i < chunks.length - 1; i += 1) {
          allLines.push(chunks[i]);
        }
        currentLine = chunks[chunks.length - 1] ?? "";
      }
    }

    if (currentLine.trim().length > 0) {
      pushLine();
    }
  }

  let truncated = false;
  let finalLines = allLines;
  if (maxLines !== undefined && allLines.length > maxLines) {
    finalLines = allLines.slice(0, maxLines);
    truncated = true;
  }

  const lineWidths = finalLines.map((line) => measure(line));
  const maxObservedWidth = lineWidths.reduce((m, w) => (w > m ? w : m), 0);
  const graphemeCount = segmentGraphemes(normalizedInput, locale).length;

  return Object.freeze({
    lines: Object.freeze(finalLines),
    lineWidths: Object.freeze(lineWidths),
    maxObservedWidth,
    graphemeCount,
    truncated,
    direction: detection.direction,
    scripts: detection.scripts,
  });
}

// ---------------------------------------------------------------------------
// 3. Translated Template Metadata & Locale-Aware Search Synonyms (PRJ-5141)
// ---------------------------------------------------------------------------

export interface LocalizedCategoryMetadata {
  readonly label: string;
  readonly description: string;
  readonly searchSynonyms: readonly string[];
}

export const TEMPLATE_CATEGORY_METADATA: Readonly<
  Record<TemplateCategory, Readonly<Record<LaunchLocale, LocalizedCategoryMetadata>>>
> = Object.freeze({
  classic: Object.freeze({
    en: Object.freeze({
      label: "Classic",
      description: "Timeless image macros, reaction frames, and starter packs.",
      searchSynonyms: Object.freeze([
        "classic",
        "macro",
        "top bottom",
        "impact",
        "reaction",
        "old school",
        "starter pack",
      ]),
    }),
    es: Object.freeze({
      label: "Clásico",
      description: "Macros de imagen clásicos, reacciones y paquetes de inicio.",
      searchSynonyms: Object.freeze([
        "clásico",
        "clasico",
        "macro",
        "arriba abajo",
        "reacción",
        "reaccion",
        "tradicional",
        "pack inicial",
      ]),
    }),
    "pt-BR": Object.freeze({
      label: "Clássico",
      description: "Macros de imagem clássicos, reações e kits iniciais.",
      searchSynonyms: Object.freeze([
        "clássico",
        "classico",
        "macro",
        "topo rodapé",
        "reação",
        "reacao",
        "raiz",
        "kit inicial",
      ]),
    }),
    hi: Object.freeze({
      label: "क्लासिक",
      description: "सदाबहार इमेज मैक्रो, रिएक्शन फ़्रेम और स्टार्टर पैक।",
      searchSynonyms: Object.freeze([
        "क्लासिक",
        "मैक्रो",
        "रिएक्शन",
        "पुराना",
        "ऊपर नीचे",
        "स्टार्टर पैक",
      ]),
    }),
    id: Object.freeze({
      label: "Klasik",
      description: "Macro gambar abadi, bingkai reaksi, dan starter pack.",
      searchSynonyms: Object.freeze([
        "klasik",
        "macro",
        "atas bawah",
        "reaksi",
        "jadul",
        "starter pack",
      ]),
    }),
  }),
  comparison: Object.freeze({
    en: Object.freeze({
      label: "Comparison",
      description: "Two-panel, versus, tier lists, matrices, and Venn diagrams.",
      searchSynonyms: Object.freeze([
        "comparison",
        "compare",
        "versus",
        "vs",
        "two panel",
        "tier list",
        "matrix",
        "venn",
        "expectation reality",
      ]),
    }),
    es: Object.freeze({
      label: "Comparación",
      description: "Dos paneles, versus, listas de niveles, matrices y diagramas de Venn.",
      searchSynonyms: Object.freeze([
        "comparación",
        "comparacion",
        "comparar",
        "versus",
        "vs",
        "dos paneles",
        "ranking",
        "expectativa realidad",
        "tabla",
      ]),
    }),
    "pt-BR": Object.freeze({
      label: "Comparação",
      description: "Dois painéis, versus, tier lists, matrizes e diagramas de Venn.",
      searchSynonyms: Object.freeze([
        "comparação",
        "comparacao",
        "comparar",
        "versus",
        "vs",
        "dois painéis",
        "ranking",
        "expectativa realidade",
        "tabela",
      ]),
    }),
    hi: Object.freeze({
      label: "तुलना",
      description: "दो-पैनल, बनाम, टियर लिस्ट, मैट्रिक्स और वेन आरेख।",
      searchSynonyms: Object.freeze([
        "तुलना",
        "बनाम",
        "अंतर",
        "टियर लिस्ट",
        "उम्मीद बनाम हकीकत",
        "दो पैनल",
      ]),
    }),
    id: Object.freeze({
      label: "Perbandingan",
      description: "Dua panel, versus, tier list, matriks, dan diagram Venn.",
      searchSynonyms: Object.freeze([
        "perbandingan",
        "banding",
        "versus",
        "vs",
        "dua panel",
        "tier list",
        "ekspektasi realita",
      ]),
    }),
  }),
  choice: Object.freeze({
    en: Object.freeze({
      label: "Choice",
      description: "Dilemmas, trade-offs, triangles, and distracted attention formats.",
      searchSynonyms: Object.freeze([
        "choice",
        "dilemma",
        "decision",
        "buttons",
        "pick two",
        "tradeoff",
        "distracted",
      ]),
    }),
    es: Object.freeze({
      label: "Elección",
      description: "Dilemas, decisiones difíciles, triángulos y atención distraída.",
      searchSynonyms: Object.freeze([
        "elección",
        "eleccion",
        "dilema",
        "decisión",
        "decision",
        "botones",
        "opción",
        "opcion",
        "elige dos",
      ]),
    }),
    "pt-BR": Object.freeze({
      label: "Escolha",
      description: "Dilemas, decisões difíceis, triângulos e atenção distraída.",
      searchSynonyms: Object.freeze([
        "escolha",
        "dilema",
        "decisão",
        "decisao",
        "botões",
        "botoes",
        "opção",
        "opcao",
        "escolha dois",
      ]),
    }),
    hi: Object.freeze({
      label: "चुनाव",
      description: "दुविधाएँ, कठिन निर्णय, त्रिकोण और ध्यान भटकने वाले फ़ॉर्मेट।",
      searchSynonyms: Object.freeze([
        "चुनाव",
        "दुविधा",
        "निर्णय",
        "विकल्प",
        "दो बटन",
        "पसंद",
      ]),
    }),
    id: Object.freeze({
      label: "Pilihan",
      description: "Dilema, keputusan sulit, segitiga pilihan, dan perhatian teralih.",
      searchSynonyms: Object.freeze([
        "pilihan",
        "dilema",
        "keputusan",
        "tombol",
        "pilih dua",
        "bingung",
      ]),
    }),
  }),
  escalation: Object.freeze({
    en: Object.freeze({
      label: "Escalation",
      description: "Multi-panel arcs, ascending tiers, icebergs, comics, and curves.",
      searchSynonyms: Object.freeze([
        "escalation",
        "expanding brain",
        "ascending",
        "four panel",
        "iceberg",
        "comic",
        "bell curve",
        "levels",
      ]),
    }),
    es: Object.freeze({
      label: "Escalada",
      description: "Arcos de varios paneles, niveles ascendentes, icebergs y cómics.",
      searchSynonyms: Object.freeze([
        "escalada",
        "niveles",
        "cerebro galaxia",
        "cuatro paneles",
        "iceberg",
        "cómic",
        "comic",
        "progresión",
      ]),
    }),
    "pt-BR": Object.freeze({
      label: "Escalada",
      description: "Arcos em vários painéis, níveis crescentes, icebergs e tirinhas.",
      searchSynonyms: Object.freeze([
        "escalada",
        "níveis",
        "niveis",
        "cérebro galáxia",
        "quatro painéis",
        "iceberg",
        "tirinha",
        "evolução",
      ]),
    }),
    hi: Object.freeze({
      label: "बढ़ता क्रम",
      description: "बहु-पैनल सीक्वेंस, बढ़ते स्तर, आइसबर्ग, कॉमिक और ग्राफ़।",
      searchSynonyms: Object.freeze([
        "बढ़ता क्रम",
        "स्तर",
        "आइसबर्ग",
        "कॉमिक",
        "चार पैनल",
        "ब्रेन मीम",
      ]),
    }),
    id: Object.freeze({
      label: "Eskalasi",
      description: "Alur multipanel, level naik, iceberg, komik, dan kurva.",
      searchSynonyms: Object.freeze([
        "eskalasi",
        "level",
        "otak galaksi",
        "empat panel",
        "iceberg",
        "komik",
        "bertahap",
      ]),
    }),
  }),
  statement: Object.freeze({
    en: Object.freeze({
      label: "Statement",
      description: "Hot takes, breaking alerts, news cards, and thumbnail headlines.",
      searchSynonyms: Object.freeze([
        "statement",
        "hot take",
        "breaking news",
        "headline",
        "opinion",
        "thumbnail",
        "announcement",
      ]),
    }),
    es: Object.freeze({
      label: "Declaración",
      description: "Opiniones polémicas, noticias de última hora y portadas.",
      searchSynonyms: Object.freeze([
        "declaración",
        "declaracion",
        "opinión",
        "opinion",
        "última hora",
        "ultima hora",
        "noticia",
        "titular",
        "miniatura",
      ]),
    }),
    "pt-BR": Object.freeze({
      label: "Declaração",
      description: "Opiniões quentes, plantão de notícias, manchetes e thumbnails.",
      searchSynonyms: Object.freeze([
        "declaração",
        "declaracao",
        "opinião",
        "opiniao",
        "plantão",
        "plantao",
        "notícia",
        "manchete",
        "thumbnail",
      ]),
    }),
    hi: Object.freeze({
      label: "बयान",
      description: "तीखी राय, ब्रेकिंग न्यूज़, हेडलाइन कार्ड और थंबनेल।",
      searchSynonyms: Object.freeze([
        "बयान",
        "राय",
        "ब्रेकिंग न्यूज़",
        "समाचार",
        "हेडलाइन",
        "थंबनेल",
      ]),
    }),
    id: Object.freeze({
      label: "Pernyataan",
      description: "Opini panas, berita breaking, kartu judul, dan thumbnail.",
      searchSynonyms: Object.freeze([
        "pernyataan",
        "opini",
        "breaking news",
        "berita",
        "judul",
        "thumbnail",
      ]),
    }),
  }),
});

export interface LocalizedTemplateEntry {
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
}

export const TRANSLATED_TEMPLATE_METADATA: Readonly<
  Record<string, Readonly<Record<LaunchLocale, LocalizedTemplateEntry>>>
> = Object.freeze({
  "classic-macro": {
    en: { name: "Classic Image Macro", description: "Bold top and bottom text over a dark gradient canvas.", tags: ["classic", "top-bottom", "square"] },
    es: { name: "Macro de imagen clásico", description: "Texto superior e inferior sobre fondo degradado oscuro.", tags: ["clásico", "arriba-abajo", "cuadrado"] },
    "pt-BR": { name: "Macro de imagem clássico", description: "Texto superior e inferior em fundo degradê escuro.", tags: ["clássico", "topo-rodapé", "quadrado"] },
    hi: { name: "क्लासिक इमेज मैक्रो", description: "गहरे ग्रेडिएंट कैनवास पर ऊपर और नीचे बोल्ड टेक्स्ट।", tags: ["क्लासिक", "ऊपर-नीचे", "वर्गाकार"] },
    id: { name: "Macro Gambar Klasik", description: "Teks atas dan bawah tebal di atas kanvas gradien gelap.", tags: ["klasik", "atas-bawah", "persegi"] },
  },
  "approve-reject": {
    en: { name: "Nah / Yeah (Two-Panel)", description: "Two-panel rejection and approval comparison.", tags: ["two-panel", "comparison", "approval"] },
    es: { name: "No / Sí (Dos paneles)", description: "Comparación de rechazo y aprobación en dos paneles.", tags: ["dos-paneles", "comparación", "aprobación"] },
    "pt-BR": { name: "Não / Sim (Dois painéis)", description: "Comparação de rejeição e aprovação em dois painéis.", tags: ["dois-painéis", "comparação", "aprovação"] },
    hi: { name: "नहीं / हाँ (दो-पैनल)", description: "अस्वीकृति और स्वीकृति की दो-पैनल तुलना।", tags: ["दो-पैनल", "तुलना", "मंज़ूरी"] },
    id: { name: "Nggak / Gas (Dua Panel)", description: "Perbandingan menolak dan setuju dalam dua panel.", tags: ["dua-panel", "perbandingan", "setuju"] },
  },
  "two-buttons": {
    en: { name: "Two Buttons Dilemma", description: "Two glowing red buttons and an impossible decision.", tags: ["choice", "dilemma", "buttons"] },
    es: { name: "Dilema de dos botones", description: "Dos botones rojos brillantes y una decisión imposible.", tags: ["elección", "dilema", "botones"] },
    "pt-BR": { name: "Dilema dos dois botões", description: "Dois botões vermelhos brilhantes e uma decisão impossível.", tags: ["escolha", "dilema", "botões"] },
    hi: { name: "दो बटन की दुविधा", description: "दो चमकते लाल बटन और एक कठिन फ़ैसला।", tags: ["चुनाव", "दुविधा", "बटन"] },
    id: { name: "Dilema Dua Tombol", description: "Dua tombol merah menyala dan keputusan yang mustahil.", tags: ["pilihan", "dilema", "tombol"] },
  },
  "expanding-galaxy": {
    en: { name: "Ascending Mind (4-Panel)", description: "Four escalating tiers of cosmic enlightenment.", tags: ["4-panel", "escalation", "cosmic"] },
    es: { name: "Mente ascendente (4 paneles)", description: "Cuatro niveles crecientes de iluminación cósmica.", tags: ["4-paneles", "escalada", "cósmico"] },
    "pt-BR": { name: "Mente em ascensão (4 painéis)", description: "Quatro níveis crescentes de iluminação cósmica.", tags: ["4-painéis", "escalada", "cósmico"] },
    hi: { name: "बढ़ती चेतना (4-पैनल)", description: "ब्रह्मांडीय ज्ञान के चार बढ़ते स्तर।", tags: ["4-पैनल", "बढ़ता-क्रम", "ब्रह्मांड"] },
    id: { name: "Pikiran Naik Level (4 Panel)", description: "Empat tingkat pencerahan kosmik yang meningkat.", tags: ["4-panel", "eskalasi", "kosmik"] },
  },
  "hot-take-banner": {
    en: { name: "Hot Take / Change My Mind", description: "Bold opinion banner built for debate threads.", tags: ["opinion", "debate", "statement"] },
    es: { name: "Opinión polémica", description: "Cartel de opinión audaz pensado para debate.", tags: ["opinión", "debate", "declaración"] },
    "pt-BR": { name: "Opinião polêmica", description: "Faixa de opinião ousada feita para debate.", tags: ["opinião", "debate", "declaração"] },
    hi: { name: "तीखी राय / मेरी सोच बदलें", description: "बहस शुरू करने के लिए बोल्ड राय बैनर।", tags: ["राय", "बहस", "बयान"] },
    id: { name: "Opini Panas / Ubah Pikiranku", description: "Spanduk opini berani untuk memicu diskusi.", tags: ["opini", "debat", "pernyataan"] },
  },
  "side-by-side": {
    en: { name: "Expectation vs Reality", description: "Clean side-by-side contrast layout.", tags: ["comparison", "expectation", "reality"] },
    es: { name: "Expectativa vs realidad", description: "Diseño limpio lado a lado para contrastes.", tags: ["comparación", "expectativa", "realidad"] },
    "pt-BR": { name: "Expectativa vs realidade", description: "Layout lado a lado para contrastes diretos.", tags: ["comparação", "expectativa", "realidade"] },
    hi: { name: "उम्मीद बनाम हकीकत", description: "सीधी तुलना के लिए अगल-बगल लेआउट।", tags: ["तुलना", "उम्मीद", "हकीकत"] },
    id: { name: "Ekspektasi vs Realita", description: "Tata letak berdampingan yang bersih untuk kontras.", tags: ["perbandingan", "ekspektasi", "realita"] },
  },
  "breaking-news": {
    en: { name: "Breaking Lore Alert", description: "Broadcast-style lower-third breaking headline.", tags: ["news", "breaking", "headline"] },
    es: { name: "Alerta de última hora", description: "Titular estilo noticiero en tercio inferior.", tags: ["noticia", "última-hora", "titular"] },
    "pt-BR": { name: "Plantão urgente", description: "Manchete estilo telejornal na barra inferior.", tags: ["notícia", "plantão", "manchete"] },
    hi: { name: "ब्रेकिंग न्यूज़ अलर्ट", description: "न्यूज़ चैनल जैसा लोअर-थर्ड ब्रेकिंग हेडलाइन।", tags: ["समाचार", "ब्रेकिंग", "हेडलाइन"] },
    id: { name: "Breaking News Lore", description: "Judul berita mendadak bergaya siaran TV.", tags: ["berita", "breaking", "judul"] },
  },
  "three-way-triangle": {
    en: { name: "Pick Two (Triangle)", description: "Classic three-constraint trade-off triangle.", tags: ["triangle", "tradeoff", "choice"] },
    es: { name: "Elige dos (Triángulo)", description: "Triángulo clásico de tres restricciones.", tags: ["triángulo", "dilema", "elección"] },
    "pt-BR": { name: "Escolha dois (Triângulo)", description: "Triângulo clássico de três restrições.", tags: ["triângulo", "dilema", "escolha"] },
    hi: { name: "कोई दो चुनें (त्रिकोण)", description: "तीन शर्तों वाला क्लासिक ट्रेड-ऑफ़ त्रिकोण।", tags: ["त्रिकोण", "चुनौती", "चुनाव"] },
    id: { name: "Pilih Dua (Segitiga)", description: "Segitiga klasik kompromi tiga syarat.", tags: ["segitiga", "kompromi", "pilihan"] },
  },
  "four-step-plan": {
    en: { name: "Four-Step Master Plan", description: "Confident plan with an unexpected twist on panel four.", tags: ["plan", "twist", "escalation"] },
    es: { name: "Plan maestro de 4 pasos", description: "Plan confiado con un giro inesperado en el cuarto panel.", tags: ["plan", "giro", "escalada"] },
    "pt-BR": { name: "Plano mestre em 4 passos", description: "Plano confiante com reviravolta no quarto painel.", tags: ["plano", "reviravolta", "escalada"] },
    hi: { name: "चार-चरण की मास्टर प्लान", description: "चौथे पैनल में अचानक ट्विस्ट वाला प्लान।", tags: ["योजना", "ट्विस्ट", "बढ़ता-क्रम"] },
    id: { name: "Rencana Hebat 4 Langkah", description: "Rencana percaya diri dengan kejutan di panel keempat.", tags: ["rencana", "twist", "eskalasi"] },
  },
  "everything-is-fine": {
    en: { name: "This Is Completely Fine", description: "Calm smile while everything around catches fire.", tags: ["classic", "calm", "chaos"] },
    es: { name: "Todo está perfectamente bien", description: "Sonrisa tranquila mientras todo arde alrededor.", tags: ["clásico", "calma", "caos"] },
    "pt-BR": { name: "Está tudo perfeitamente bem", description: "Sorriso calmo enquanto tudo pega fogo ao redor.", tags: ["clássico", "calma", "caos"] },
    hi: { name: "सब कुछ बिल्कुल ठीक है", description: "आसपास अफरा-तफरी के बीच शांत मुस्कान।", tags: ["क्लासिक", "शांत", "हंगामा"] },
    id: { name: "Semuanya Baik-Baik Saja", description: "Senyum tenang saat semuanya kacau di sekitar.", tags: ["klasik", "tenang", "kacau"] },
  },
  "alignment-2x2": {
    en: { name: "2×2 Alignment Matrix", description: "Four-quadrant chart for sorting takes and ideas.", tags: ["matrix", "chart", "comparison"] },
    es: { name: "Matriz 2×2", description: "Gráfico de cuatro cuadrantes para clasificar ideas.", tags: ["matriz", "gráfico", "comparación"] },
    "pt-BR": { name: "Matriz 2×2", description: "Gráfico de quatro quadrantes para classificar ideias.", tags: ["matriz", "gráfico", "comparação"] },
    hi: { name: "2×2 अलाइनमेंट मैट्रिक्स", description: "विचारों को बाँटने के लिए चार-खाने वाला चार्ट।", tags: ["मैट्रिक्स", "चार्ट", "तुलना"] },
    id: { name: "Matriks 2×2", description: "Bagan empat kuadran untuk mengelompokkan ide.", tags: ["matriks", "bagan", "perbandingan"] },
  },
  "distracted-focus": {
    en: { name: "Distracted Attention (3-Slot)", description: "Three-label temptation and loyalty layout.", tags: ["3-slot", "choice", "distracted"] },
    es: { name: "Atención distraída (3 espacios)", description: "Diseño de tres etiquetas sobre tentación y lealtad.", tags: ["3-espacios", "elección", "distraído"] },
    "pt-BR": { name: "Atenção distraída (3 rótulos)", description: "Layout de três rótulos sobre tentação e foco.", tags: ["3-rótulos", "escolha", "distraído"] },
    hi: { name: "भटका हुआ ध्यान (3-स्लॉट)", description: "तीन लेबल वाला आकर्षण और फ़ोकस मीम।", tags: ["3-स्लॉट", "चुनाव", "ध्यान"] },
    id: { name: "Perhatian Teralih (3 Slot)", description: "Tata letak tiga label tentang godaan dan fokus.", tags: ["3-slot", "pilihan", "fokus"] },
  },
  "bell-curve": {
    en: { name: "Bell Curve Distribution", description: "Beginner, mid-curve, and veteran saying the same thing.", tags: ["curve", "chart", "escalation"] },
    es: { name: "Curva de campana", description: "Principiante, intermedio y experto diciendo lo mismo.", tags: ["curva", "gráfico", "escalada"] },
    "pt-BR": { name: "Curva de sino", description: "Iniciante, intermediário e veterano dizendo a mesma coisa.", tags: ["curva", "gráfico", "escalada"] },
    hi: { name: "बेल कर्व डिस्ट्रीब्यूशन", description: "नौसिखिया, मध्यवर्ती और अनुभवी — एक ही बात।", tags: ["कर्व", "चार्ट", "बढ़ता-क्रम"] },
    id: { name: "Kurva Lonceng", description: "Pemula, menengah, dan veteran mengatakan hal yang sama.", tags: ["kurva", "bagan", "eskalasi"] },
  },
  "starter-pack": {
    en: { name: "Starter Pack (2×2)", description: "Four defining traits packed into one grid.", tags: ["starter-pack", "grid", "classic"] },
    es: { name: "Paquete de inicio (2×2)", description: "Cuatro rasgos clave reunidos en una cuadrícula.", tags: ["pack-inicial", "cuadrícula", "clásico"] },
    "pt-BR": { name: "Kit inicial (2×2)", description: "Quatro características marcantes em uma grade.", tags: ["kit-inicial", "grade", "clássico"] },
    hi: { name: "स्टार्टर पैक (2×2)", description: "चार खास पहचान एक ही ग्रिड में।", tags: ["स्टार्टर-पैक", "ग्रिड", "क्लासिक"] },
    id: { name: "Starter Pack (2×2)", description: "Empat ciri khas dirangkum dalam satu kisi.", tags: ["starter-pack", "kisi", "klasik"] },
  },
  "boardroom-pitch": {
    en: { name: "Boardroom Pitch", description: "Bad ideas praised, honest answer rejected.", tags: ["meeting", "office", "comparison"] },
    es: { name: "Reunión de oficina", description: "Aplauden las malas ideas y descartan la respuesta honesta.", tags: ["reunión", "oficina", "comparación"] },
    "pt-BR": { name: "Reunião de escritório", description: "Ideias ruins aplaudidas e a resposta sincera descartada.", tags: ["reunião", "escritório", "comparação"] },
    hi: { name: "ऑफ़िस मीटिंग पिच", description: "खराब सुझाव पसंद और सच्चा जवाब बाहर।", tags: ["मीटिंग", "ऑफ़िस", "तुलना"] },
    id: { name: "Rapat Kantor", description: "Ide buruk dipuji, jawaban jujur malah ditolak.", tags: ["rapat", "kantor", "perbandingan"] },
  },
  "wait-all-orbit": {
    en: { name: "Wait, It's All...?", description: "Shocking realization seen from orbit.", tags: ["reveal", "space", "statement"] },
    es: { name: "¿Espera, todo era…?", description: "Revelación impactante vista desde órbita.", tags: ["revelación", "espacio", "declaración"] },
    "pt-BR": { name: "Espera, sempre foi…?", description: "Descoberta chocante vista da órbita.", tags: ["revelação", "espaço", "declaração"] },
    hi: { name: "रुको, क्या यह हमेशा से…?", description: "अंतरिक्ष से चौंकाने वाला खुलासा।", tags: ["खुलासा", "अंतरिक्ष", "बयान"] },
    id: { name: "Tunggu, Semuanya Ternyata…?", description: "Pengakuan mengejutkan dilihat dari orbit.", tags: ["kejutan", "luar-angkasa", "pernyataan"] },
  },
  "lore-iceberg": {
    en: { name: "Lore Iceberg (4 Tiers)", description: "From mainstream facts to deep-cut trivia.", tags: ["iceberg", "tiers", "escalation"] },
    es: { name: "Iceberg de lore (4 niveles)", description: "Desde datos conocidos hasta curiosidades ocultas.", tags: ["iceberg", "niveles", "escalada"] },
    "pt-BR": { name: "Iceberg de lore (4 níveis)", description: "Do conhecimento popular às curiosidades profundas.", tags: ["iceberg", "níveis", "escalada"] },
    hi: { name: "लोर आइसबर्ग (4 स्तर)", description: "आम तथ्यों से लेकर गहरे रहस्यों तक।", tags: ["आइसबर्ग", "स्तर", "बढ़ता-क्रम"] },
    id: { name: "Iceberg Lore (4 Tingkat)", description: "Dari fakta umum hingga trivia paling dalam.", tags: ["iceberg", "tingkat", "eskalasi"] },
  },
  "tier-list": {
    en: { name: "Tier List (S / A / B / C)", description: "Rank anything from god-tier to mid.", tags: ["ranking", "tier-list", "comparison"] },
    es: { name: "Tier List (S / A / B / C)", description: "Clasifica cualquier cosa de nivel S a C.", tags: ["ranking", "tier-list", "comparación"] },
    "pt-BR": { name: "Tier List (S / A / B / C)", description: "Classifique qualquer coisa de S até C.", tags: ["ranking", "tier-list", "comparação"] },
    hi: { name: "टियर लिस्ट (S / A / B / C)", description: "किसी भी चीज़ को S से C तक रैंक करें।", tags: ["रैंकिंग", "टियर-लिस्ट", "तुलना"] },
    id: { name: "Tier List (S / A / B / C)", description: "Urutkan apa saja dari kelas S sampai C.", tags: ["ranking", "tier-list", "perbandingan"] },
  },
  "chat-exchange": {
    en: { name: "Group Chat Exchange", description: "Punchy multi-bubble text conversation card.", tags: ["chat", "messages", "classic"] },
    es: { name: "Chat grupal", description: "Tarjeta de conversación rápida con burbujas.", tags: ["chat", "mensajes", "clásico"] },
    "pt-BR": { name: "Grupo de chat", description: "Cartão de conversa rápida em balões.", tags: ["chat", "mensagens", "clássico"] },
    hi: { name: "ग्रुप चैट संवाद", description: "मज़ेदार मैसेज बबल बातचीत कार्ड।", tags: ["चैट", "मैसेज", "क्लासिक"] },
    id: { name: "Obrolan Grup", description: "Kartu percakapan chat dengan balon pesan.", tags: ["chat", "pesan", "klasik"] },
  },
  "venn-overlap": {
    en: { name: "Venn Diagram Overlap", description: "Two worlds colliding in the middle.", tags: ["venn", "overlap", "comparison"] },
    es: { name: "Diagrama de Venn", description: "Dos mundos que coinciden en el centro.", tags: ["venn", "intersección", "comparación"] },
    "pt-BR": { name: "Diagrama de Venn", description: "Dois mundos que se encontram no centro.", tags: ["venn", "interseção", "comparação"] },
    hi: { name: "वेन आरेख ओवरलैप", description: "दो अलग दुनियाओं का बीच में मिलन।", tags: ["वेन", "समानता", "तुलना"] },
    id: { name: "Irisan Diagram Venn", description: "Dua dunia berbeda yang bertemu di tengah.", tags: ["venn", "irisan", "perbandingan"] },
  },
  "reaction-mascot": {
    en: { name: "Minimal Reaction Mascot", description: "Clean expressive reaction frame.", tags: ["reaction", "mascot", "classic"] },
    es: { name: "Mascota de reacción", description: "Marco limpio de reacción expresiva.", tags: ["reacción", "mascota", "clásico"] },
    "pt-BR": { name: "Mascote de reação", description: "Quadro limpo de reação expressiva.", tags: ["reação", "mascote", "clássico"] },
    hi: { name: "रिएक्शन मैस्कॉट", description: "साफ़ और भावपूर्ण रिएक्शन फ़्रेम।", tags: ["रिएक्शन", "मैस्कॉट", "क्लासिक"] },
    id: { name: "Maskot Reaksi Minimal", description: "Bingkai reaksi ekspresif yang bersih.", tags: ["reaksi", "maskot", "klasik"] },
  },
  "four-panel-comic": {
    en: { name: "4-Panel Comic Strip", description: "Setup, escalation, pause, punchline.", tags: ["comic", "4-panel", "escalation"] },
    es: { name: "Cómic de 4 paneles", description: "Inicio, escalada, pausa y remate.", tags: ["cómic", "4-paneles", "escalada"] },
    "pt-BR": { name: "Tirinha de 4 painéis", description: "Início, escalada, pausa e piada final.", tags: ["tirinha", "4-painéis", "escalada"] },
    hi: { name: "4-पैनल कॉमिक स्ट्रिप", description: "भूमिका, चढ़ाव, ठहराव और पंचलाइन।", tags: ["कॉमिक", "4-पैनल", "बढ़ता-क्रम"] },
    id: { name: "Komik Strip 4 Panel", description: "Awal, eskalasi, jeda, dan punchline.", tags: ["komik", "4-panel", "eskalasi"] },
  },
  "viral-news": {
    en: { name: "Viral News (1080×1350)", description: "Portrait social news card built for feeds.", tags: ["news", "portrait", "statement"] },
    es: { name: "Noticia viral (1080×1350)", description: "Tarjeta vertical de noticia lista para feeds.", tags: ["noticia", "vertical", "declaración"] },
    "pt-BR": { name: "Notícia viral (1080×1350)", description: "Cartão vertical de notícia pronto para feeds.", tags: ["notícia", "vertical", "declaração"] },
    hi: { name: "वायरल न्यूज़ (1080×1350)", description: "फ़ीड के लिए पोर्ट्रेट सोशल न्यूज़ कार्ड।", tags: ["समाचार", "पोर्ट्रेट", "बयान"] },
    id: { name: "Berita Viral (1080×1350)", description: "Kartu berita vertikal untuk feed media sosial.", tags: ["berita", "potret", "pernyataan"] },
  },
  "youtube-thumbnail": {
    en: { name: "YouTube Thumbnail (1280×720)", description: "Widescreen bold headline thumbnail frame.", tags: ["thumbnail", "widescreen", "statement"] },
    es: { name: "Miniatura de YouTube (1280×720)", description: "Marco panorámico con titular llamativo.", tags: ["miniatura", "panorámico", "declaración"] },
    "pt-BR": { name: "Thumbnail do YouTube (1280×720)", description: "Quadro widescreen com manchete em destaque.", tags: ["thumbnail", "widescreen", "declaração"] },
    hi: { name: "यूट्यूब थंबनेल (1280×720)", description: "वाइडस्क्रीन बोल्ड हेडलाइन थंबनेल फ़्रेम।", tags: ["थंबनेल", "वाइडस्क्रीन", "बयान"] },
    id: { name: "Thumbnail YouTube (1280×720)", description: "Bingkai thumbnail layar lebar dengan judul tegas.", tags: ["thumbnail", "layar-lebar", "pernyataan"] },
  },
});

function normalizeSearchTerm(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

export function getLocalizedTemplateCategory(
  category: TemplateCategory,
  locale?: LaunchLocale | string | null
): LocalizedCategoryMetadata {
  const resolved = resolveLaunchLocale(locale);
  return (
    TEMPLATE_CATEGORY_METADATA[category][resolved] ??
    TEMPLATE_CATEGORY_METADATA[category][DEFAULT_LAUNCH_LOCALE]
  );
}

export function getLocalizedTemplateMetadata(
  templateId: string,
  locale?: LaunchLocale | string | null
): LocalizedTemplateEntry | undefined {
  const entry = TRANSLATED_TEMPLATE_METADATA[templateId];
  if (!entry) return undefined;
  const resolved = resolveLaunchLocale(locale);
  return entry[resolved] ?? entry[DEFAULT_LAUNCH_LOCALE];
}

export interface SearchSynonymExpansion {
  readonly query: string;
  readonly locale: LaunchLocale;
  readonly matchedCategories: readonly TemplateCategory[];
  readonly terms: readonly string[];
}

/**
 * Expands a user query into canonical meme categories and locale-aware search
 * synonyms (accent-insensitive), always including English fallback synonyms.
 */
export function getLocaleSearchSynonyms(
  query: string,
  locale?: LaunchLocale | string | null
): SearchSynonymExpansion {
  const resolved = resolveLaunchLocale(locale);
  const normalizedQuery = normalizeSearchTerm(query);
  const matchedCategories: TemplateCategory[] = [];
  const terms = new Set<string>();

  if (!normalizedQuery) {
    return Object.freeze({
      query,
      locale: resolved,
      matchedCategories: Object.freeze([]),
      terms: Object.freeze([]),
    });
  }

  terms.add(normalizedQuery);

  for (const category of CORE_TEMPLATE_CATEGORIES) {
    const localized = TEMPLATE_CATEGORY_METADATA[category][resolved];
    const english = TEMPLATE_CATEGORY_METADATA[category].en;
    const allSynonyms = new Set<string>([
      category,
      localized.label,
      english.label,
      ...localized.searchSynonyms,
      ...english.searchSynonyms,
    ]);

    const normalizedCandidates = [...allSynonyms].map(normalizeSearchTerm);
    const matches = normalizedCandidates.some(
      (candidate) =>
        candidate === normalizedQuery ||
        candidate.includes(normalizedQuery) ||
        normalizedQuery.includes(candidate)
    );

    if (matches) {
      matchedCategories.push(category);
      for (const candidate of normalizedCandidates) {
        terms.add(candidate);
      }
    }
  }

  return Object.freeze({
    query,
    locale: resolved,
    matchedCategories: Object.freeze(matchedCategories),
    terms: Object.freeze([...terms]),
  });
}

export interface SearchableTemplateLike {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: TemplateCategory;
  readonly tags: readonly string[];
}

/**
 * Searches templates using localized metadata, English fallbacks, and
 * locale-aware category synonyms.
 */
export function searchTemplatesLocalized<T extends SearchableTemplateLike>(
  templates: readonly T[],
  query: string,
  locale?: LaunchLocale | string | null
): T[] {
  const resolved = resolveLaunchLocale(locale);
  const normalizedQuery = normalizeSearchTerm(query);
  if (!normalizedQuery) {
    return [...templates];
  }

  const expansion = getLocaleSearchSynonyms(query, resolved);
  const matchedCategorySet = new Set<TemplateCategory>(
    expansion.matchedCategories
  );

  const scored: Array<{ item: T; score: number; index: number }> = [];

  for (let i = 0; i < templates.length; i += 1) {
    const item = templates[i];
    const locMeta = getLocalizedTemplateMetadata(item.id, resolved);
    const locCat = getLocalizedTemplateCategory(item.category, resolved);

    const hayName = normalizeSearchTerm(
      `${locMeta?.name ?? ""} ${item.name}`
    );
    const hayDesc = normalizeSearchTerm(
      `${locMeta?.description ?? ""} ${item.description}`
    );
    const hayTags = [...(locMeta?.tags ?? []), ...item.tags, locCat.label].map(
      normalizeSearchTerm
    );

    let score = 0;
    if (hayName.includes(normalizedQuery)) score += 6;
    if (hayTags.some((t) => t === normalizedQuery)) score += 5;
    else if (hayTags.some((t) => t.includes(normalizedQuery))) score += 3;
    if (hayDesc.includes(normalizedQuery)) score += 2;

    if (matchedCategorySet.has(item.category)) {
      score += 4;
    } else {
      for (const term of expansion.terms) {
        if (term === normalizedQuery) continue;
        if (hayName.includes(term) || hayTags.some((t) => t.includes(term))) {
          score += 1;
          break;
        }
      }
    }

    if (score > 0) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}

// ---------------------------------------------------------------------------
// 4. Localised Legal/Consent Summary & Moderation-Note Bundles (PRJ-5143)
// ---------------------------------------------------------------------------

export interface LegalConsentSections {
  readonly termsSummary: string;
  readonly privacySummary: string;
  readonly copyrightAndDmcaSummary: string;
  readonly ageGateSummary: string;
  readonly aiDisclosureSummary: string;
  readonly dataDeletionSummary: string;
  readonly cookiesAndStorageSummary: string;
  readonly consentCheckboxLabel: string;
  readonly acceptButtonLabel: string;
  readonly declineButtonLabel: string;
  readonly fullPolicyLinkLabel: string;
}

export interface LegalConsentBundle {
  readonly locale: LaunchLocale;
  readonly translationStatus: TranslationReviewStatus;
  readonly requiresNativeLegalReview: boolean;
  readonly canonicalLanguage: "en";
  readonly pendingReviewNotice: string;
  readonly effectiveDate: string;
  readonly minimumAge: number;
  readonly sections: LegalConsentSections;
}

export const LEGAL_CONSENT_BUNDLES: Readonly<
  Record<LaunchLocale, LegalConsentBundle>
> = Object.freeze({
  en: Object.freeze({
    locale: "en",
    translationStatus: "source-en",
    requiresNativeLegalReview: false,
    canonicalLanguage: "en",
    pendingReviewNotice:
      "Canonical English source text. Subject to formal solicitor sign-off before public launch.",
    effectiveDate: "2026-12-29",
    minimumAge: 13,
    sections: Object.freeze({
      termsSummary:
        "You keep rights to your original meme text and uploads, and grant us permission only to render, store (if you publish), and display them on the service.",
      privacySummary:
        "We minimise data collection. Anonymous local export does not require an account or upload your personal files.",
      copyrightAndDmcaSummary:
        "Only upload media you own or have permission to use. We respond to valid copyright takedown notices and apply a 3-strike repeat-infringer policy.",
      ageGateSummary:
        "You must be at least 13 years old to create an account or publish content.",
      aiDisclosureSummary:
        "Paid AI generation is disabled by default ($0 spend cap). Where AI-assisted tools are enabled, outputs are clearly labelled and not used for model training by default.",
      dataDeletionSummary:
        "Published content is removed publicly immediately on deletion, purged from CDN within 24 hours, and hard-deleted from primary storage within 30 days.",
      cookiesAndStorageSummary:
        "We use essential storage for language preference, session security, and unsaved local drafts. No cross-site ad trackers.",
      consentCheckboxLabel:
        "I am 13 or older and agree to the Terms of Service and Privacy Policy.",
      acceptButtonLabel: "Agree & Continue",
      declineButtonLabel: "Stay in anonymous local mode",
      fullPolicyLinkLabel: "Read full legal & privacy policy",
    }),
  }),
  es: Object.freeze({
    locale: "es",
    translationStatus: "draft-pending-native-review",
    requiresNativeLegalReview: true,
    canonicalLanguage: "en",
    pendingReviewNotice:
      "BORRADOR PENDIENTE DE REVISIÓN NATIVA Y LEGAL: Esta traducción al español es un borrador. En caso de discrepancia, prevalece la versión en inglés.",
    effectiveDate: "2026-12-29",
    minimumAge: 13,
    sections: Object.freeze({
      termsSummary:
        "Conservas los derechos sobre tus textos e imágenes originales y solo nos autorizas a renderizarlos, almacenarlos (si publicas) y mostrarlos en el servicio.",
      privacySummary:
        "Minimizamos la recopilación de datos. La exportación local anónima no requiere cuenta ni sube tus archivos personales.",
      copyrightAndDmcaSummary:
        "Sube únicamente contenido que te pertenezca o tengas permiso para usar. Atendemos avisos válidos de derechos de autor y aplicamos una política de 3 faltas para reincidentes.",
      ageGateSummary:
        "Debes tener al menos 13 años para crear una cuenta o publicar contenido.",
      aiDisclosureSummary:
        "La generación con IA de pago está desactivada por defecto (límite $0). Cuando se habilitan funciones de IA, el resultado se etiqueta y no se usa para entrenar modelos por defecto.",
      dataDeletionSummary:
        "El contenido publicado se oculta al instante al eliminarlo, se purga del CDN en 24 horas y se borra de forma permanente del almacenamiento principal en 30 días.",
      cookiesAndStorageSummary:
        "Usamos almacenamiento esencial para idioma, seguridad de sesión y borradores locales. Sin rastreadores publicitarios externos.",
      consentCheckboxLabel:
        "Tengo 13 años o más y acepto los Términos del servicio y la Política de privacidad.",
      acceptButtonLabel: "Aceptar y continuar",
      declineButtonLabel: "Seguir en modo local anónimo",
      fullPolicyLinkLabel: "Leer la política legal y de privacidad completa",
    }),
  }),
  "pt-BR": Object.freeze({
    locale: "pt-BR",
    translationStatus: "draft-pending-native-review",
    requiresNativeLegalReview: true,
    canonicalLanguage: "en",
    pendingReviewNotice:
      "RASCUNHO PENDENTE DE REVISÃO NATIVA E JURÍDICA: Esta tradução para português (Brasil) é um rascunho. Em caso de divergência, prevalece a versão em inglês.",
    effectiveDate: "2026-12-29",
    minimumAge: 13,
    sections: Object.freeze({
      termsSummary:
        "Você mantém os direitos sobre seus textos e uploads originais e nos autoriza apenas a renderizá-los, armazená-los (se você publicar) e exibi-los no serviço.",
      privacySummary:
        "Minimizamos a coleta de dados. A exportação local anônima não exige conta nem envia seus arquivos pessoais.",
      copyrightAndDmcaSummary:
        "Envie apenas mídias que você possui ou tem permissão para usar. Atendemos notificações válidas de direitos autorais e aplicamos política de 3 infrações para reincidentes.",
      ageGateSummary:
        "Você precisa ter pelo menos 13 anos para criar uma conta ou publicar conteúdo.",
      aiDisclosureSummary:
        "A geração paga por IA fica desativada por padrão (limite de $0). Quando recursos de IA forem ativados, as saídas serão identificadas e não usadas para treino por padrão.",
      dataDeletionSummary:
        "Conteúdo publicado é removido publicamente na hora, limpo do CDN em até 24 horas e excluído definitivamente do banco principal em até 30 dias.",
      cookiesAndStorageSummary:
        "Usamos armazenamento essencial para preferência de idioma, segurança de sessão e rascunhos locais. Sem rastreadores de anúncios entre sites.",
      consentCheckboxLabel:
        "Tenho 13 anos ou mais e concordo com os Termos de Uso e a Política de Privacidade.",
      acceptButtonLabel: "Concordar e continuar",
      declineButtonLabel: "Permanecer em modo local anônimo",
      fullPolicyLinkLabel: "Ler a política jurídica e de privacidade completa",
    }),
  }),
  hi: Object.freeze({
    locale: "hi",
    translationStatus: "draft-pending-native-review",
    requiresNativeLegalReview: true,
    canonicalLanguage: "en",
    pendingReviewNotice:
      "मसौदा — मूल भाषा और कानूनी समीक्षा शेष: यह हिंदी अनुवाद केवल ड्राफ़्ट है। किसी भी अंतर की स्थिति में अंग्रेज़ी संस्करण मान्य होगा।",
    effectiveDate: "2026-12-29",
    minimumAge: 13,
    sections: Object.freeze({
      termsSummary:
        "आपके मूल मीम टेक्स्ट और अपलोड पर आपका अधिकार बना रहता है। आप हमें केवल उन्हें रेंडर करने, सहेजने (यदि आप प्रकाशित करें) और सेवा पर दिखाने की अनुमति देते हैं।",
      privacySummary:
        "हम डेटा संग्रह न्यूनतम रखते हैं। गुमनाम लोकल एक्सपोर्ट के लिए अकाउंट ज़रूरी नहीं है और आपकी निजी फ़ाइलें अपलोड नहीं होतीं।",
      copyrightAndDmcaSummary:
        "केवल वही मीडिया अपलोड करें जिसका स्वामित्व या उपयोग की अनुमति आपके पास हो। हम वैध कॉपीराइट शिकायतों पर कार्रवाई करते हैं और बार-बार उल्लंघन पर 3-स्ट्राइक नीति लागू करते हैं।",
      ageGateSummary:
        "अकाउंट बनाने या सामग्री प्रकाशित करने के लिए आपकी उम्र कम से कम 13 वर्ष होनी चाहिए।",
      aiDisclosureSummary:
        "भुगतान वाली AI जेनरेशन डिफ़ॉल्ट रूप से बंद है ($0 खर्च सीमा)। जहाँ AI सुविधाएँ चालू होंगी, वहाँ आउटपुट को स्पष्ट रूप से लेबल किया जाएगा और डिफ़ॉल्ट रूप से प्रशिक्षण के लिए उपयोग नहीं किया जाएगा।",
      dataDeletionSummary:
        "हटाई गई प्रकाशित सामग्री तुरंत सार्वजनिक रूप से हटा दी जाती है, 24 घंटे में CDN से साफ़ की जाती है, और 30 दिनों के भीतर मुख्य स्टोरेज से स्थायी रूप से मिटा दी जाती है।",
      cookiesAndStorageSummary:
        "हम केवल भाषा चयन, सेशन सुरक्षा और लोकल ड्राफ़्ट के लिए आवश्यक स्टोरेज का उपयोग करते हैं। कोई क्रॉस-साइट विज्ञापन ट्रैकर नहीं।",
      consentCheckboxLabel:
        "मेरी उम्र 13 वर्ष या अधिक है और मैं सेवा की शर्तों व गोपनीयता नीति से सहमत हूँ।",
      acceptButtonLabel: "सहमत हों और जारी रखें",
      declineButtonLabel: "गुमनाम लोकल मोड में रहें",
      fullPolicyLinkLabel: "पूरी कानूनी और गोपनीयता नीति पढ़ें",
    }),
  }),
  id: Object.freeze({
    locale: "id",
    translationStatus: "draft-pending-native-review",
    requiresNativeLegalReview: true,
    canonicalLanguage: "en",
    pendingReviewNotice:
      "DRAF MENUNGGU TINJAUAN PENUTUR ASLI & HUKUM: Terjemahan Bahasa Indonesia ini masih berupa draf. Jika ada perbedaan, versi bahasa Inggris yang berlaku.",
    effectiveDate: "2026-12-29",
    minimumAge: 13,
    sections: Object.freeze({
      termsSummary:
        "Anda tetap memiliki hak atas teks dan unggahan asli Anda, dan hanya memberi kami izin untuk merender, menyimpan (jika dipublikasikan), dan menampilkannya di layanan.",
      privacySummary:
        "Kami meminimalkan pengumpulan data. Ekspor lokal anonim tidak memerlukan akun dan tidak mengunggah file pribadi Anda.",
      copyrightAndDmcaSummary:
        "Unggah hanya media milik Anda atau yang Anda miliki izinnya. Kami menindaklanjuti laporan hak cipta yang sah dan menerapkan kebijakan 3 pelanggaran bagi pelanggar berulang.",
      ageGateSummary:
        "Anda harus berusia minimal 13 tahun untuk membuat akun atau mempublikasikan konten.",
      aiDisclosureSummary:
        "Generasi AI berbayar nonaktif secara bawaan (batas biaya $0). Jika fitur AI diaktifkan, hasilnya diberi label jelas dan tidak dipakai untuk pelatihan model secara bawaan.",
      dataDeletionSummary:
        "Konten terpublikasi yang dihapus langsung disembunyikan dari publik, dibersihkan dari CDN dalam 24 jam, dan dihapus permanen dari penyimpanan utama dalam 30 hari.",
      cookiesAndStorageSummary:
        "Kami hanya memakai penyimpanan penting untuk pilihan bahasa, keamanan sesi, dan draf lokal. Tidak ada pelacak iklan lintas situs.",
      consentCheckboxLabel:
        "Saya berusia 13 tahun ke atas dan menyetujui Ketentuan Layanan serta Kebijakan Privasi.",
      acceptButtonLabel: "Setuju & Lanjutkan",
      declineButtonLabel: "Tetap dalam mode lokal anonim",
      fullPolicyLinkLabel: "Baca kebijakan hukum dan privasi lengkap",
    }),
  }),
});

export const MODERATION_REASON_CODES = Object.freeze([
  "harassment",
  "hate_speech",
  "nsfw_non_consensual",
  "copyright_infringement",
  "spam_or_scam",
  "impersonation",
  "self_harm",
  "repeat_infringer_strike",
  "appeal_under_review",
  "content_restored",
] as const);

export type ModerationReasonCode = (typeof MODERATION_REASON_CODES)[number];

export interface ModerationNoteEntry {
  readonly title: string;
  readonly userMessage: string;
  readonly moderatorTemplate: string;
  readonly appealHint: string;
}

export interface ModerationNoteBundle {
  readonly locale: LaunchLocale;
  readonly translationStatus: TranslationReviewStatus;
  readonly requiresNativeReview: boolean;
  readonly pendingReviewNotice: string;
  readonly notes: Readonly<Record<ModerationReasonCode, ModerationNoteEntry>>;
}

export const MODERATION_NOTE_BUNDLES: Readonly<
  Record<LaunchLocale, ModerationNoteBundle>
> = Object.freeze({
  en: Object.freeze({
    locale: "en",
    translationStatus: "source-en",
    requiresNativeReview: false,
    pendingReviewNotice:
      "Canonical English moderation templates. Review with Trust & Safety before production rollout.",
    notes: Object.freeze({
      harassment: {
        title: "Harassment or targeted abuse",
        userMessage: "This meme was removed because it targets an individual with harassment or abuse.",
        moderatorTemplate: "Action: Removed under harassment policy. Item: {{itemId}}. Evidence logged.",
        appealHint: "If this was satire between consenting friends, submit context in an appeal.",
      },
      hate_speech: {
        title: "Hate speech",
        userMessage: "This content was removed because it promotes hatred or dehumanisation against protected groups.",
        moderatorTemplate: "Action: Removed under hate speech policy. Item: {{itemId}}.",
        appealHint: "You may request a human re-review if you believe this was removed in error.",
      },
      nsfw_non_consensual: {
        title: "Non-consensual or explicit imagery",
        userMessage: "Removed because non-consensual intimate or explicit imagery is strictly prohibited.",
        moderatorTemplate: "Action: Immediate removal (non-consensual/explicit). Item: {{itemId}}.",
        appealHint: "Repeat violations result in permanent account suspension.",
      },
      copyright_infringement: {
        title: "Copyright takedown",
        userMessage: "Removed following a valid copyright or trademark complaint.",
        moderatorTemplate: "Action: DMCA/copyright takedown processed. Item: {{itemId}}. Ref: {{ref}}.",
        appealHint: "If you own rights or claim fair use/parody, submit a counter-notice.",
      },
      spam_or_scam: {
        title: "Spam or deceptive promotion",
        userMessage: "Removed as repetitive spam, phishing, or misleading promotion.",
        moderatorTemplate: "Action: Removed under spam/scam policy. Item: {{itemId}}.",
        appealHint: "Contact support if your legitimate post was caught in an automated filter.",
      },
      impersonation: {
        title: "Impersonation",
        userMessage: "Removed because it impersonates another person or organisation without clear parody labelling.",
        moderatorTemplate: "Action: Removed under impersonation policy. Item: {{itemId}}.",
        appealHint: "Add clear parody disclosure before resubmitting.",
      },
      self_harm: {
        title: "Self-harm or dangerous content",
        userMessage: "Removed because it encourages or depicts self-harm.",
        moderatorTemplate: "Action: Removed under self-harm safety rule. Item: {{itemId}}.",
        appealHint: "If you or someone you know needs support, reach out to local crisis services.",
      },
      repeat_infringer_strike: {
        title: "Repeat infringer strike",
        userMessage: "Your account received strike {{strikeCount}} of 3 for repeated copyright violations.",
        moderatorTemplate: "Action: Strike {{strikeCount}}/3 recorded. Account: {{accountId}}.",
        appealHint: "A third upheld strike leads to account termination.",
      },
      appeal_under_review: {
        title: "Appeal under review",
        userMessage: "Your appeal for item {{itemId}} has been received and is pending human review.",
        moderatorTemplate: "Status: Appeal queued for secondary reviewer. Item: {{itemId}}.",
        appealHint: "No further action is needed while we complete review.",
      },
      content_restored: {
        title: "Content restored",
        userMessage: "After review, your meme {{itemId}} has been restored. Sorry for the interruption.",
        moderatorTemplate: "Status: Decision overturned; item {{itemId}} restored and strike cleared.",
        appealHint: "Thank you for your patience.",
      },
    }),
  }),
  es: Object.freeze({
    locale: "es",
    translationStatus: "draft-pending-native-review",
    requiresNativeReview: true,
    pendingReviewNotice:
      "BORRADOR PENDIENTE DE REVISIÓN NATIVA: Plantillas de moderación en español pendientes de revisión por hablante nativo.",
    notes: Object.freeze({
      harassment: {
        title: "Acoso o abuso dirigido",
        userMessage: "Este meme se eliminó porque ataca a una persona con acoso o abuso.",
        moderatorTemplate: "Acción: Eliminado por política de acoso. Elemento: {{itemId}}.",
        appealHint: "Si era sátira consentida, añade contexto en una apelación.",
      },
      hate_speech: {
        title: "Discurso de odio",
        userMessage: "Este contenido se eliminó por promover odio o deshumanización contra grupos protegidos.",
        moderatorTemplate: "Acción: Eliminado por discurso de odio. Elemento: {{itemId}}.",
        appealHint: "Puedes pedir una revisión humana si crees que hubo un error.",
      },
      nsfw_non_consensual: {
        title: "Imágenes explícitas o no consensuadas",
        userMessage: "Eliminado porque las imágenes íntimas no consensuadas o explícitas están prohibidas.",
        moderatorTemplate: "Acción: Retiro inmediato (explícito/no consensuado). Elemento: {{itemId}}.",
        appealHint: "Las reincidencias provocan la suspensión permanente de la cuenta.",
      },
      copyright_infringement: {
        title: "Retiro por derechos de autor",
        userMessage: "Eliminado tras una reclamación válida de derechos de autor o marca.",
        moderatorTemplate: "Acción: Retiro por copyright procesado. Elemento: {{itemId}}. Ref: {{ref}}.",
        appealHint: "Si tienes derechos o es parodia, puedes enviar una contranotificación.",
      },
      spam_or_scam: {
        title: "Spam o estafa",
        userMessage: "Eliminado por spam repetitivo, phishing o promoción engañosa.",
        moderatorTemplate: "Acción: Eliminado por política de spam/estafa. Elemento: {{itemId}}.",
        appealHint: "Escríbenos si tu publicación legítima fue filtrada por error.",
      },
      impersonation: {
        title: "Suplantación de identidad",
        userMessage: "Eliminado por suplantar a otra persona u organización sin indicar claramente que es parodia.",
        moderatorTemplate: "Acción: Eliminado por suplantación. Elemento: {{itemId}}.",
        appealHint: "Indica claramente que se trata de una parodia antes de volver a subirlo.",
      },
      self_harm: {
        title: "Autolesión o contenido peligroso",
        userMessage: "Eliminado porque fomenta o muestra autolesiones.",
        moderatorTemplate: "Acción: Eliminado por seguridad (autolesión). Elemento: {{itemId}}.",
        appealHint: "Si necesitas apoyo, contacta con servicios de ayuda locales.",
      },
      repeat_infringer_strike: {
        title: "Aviso por reincidencia",
        userMessage: "Tu cuenta recibió el aviso {{strikeCount}} de 3 por infracciones repetidas de derechos de autor.",
        moderatorTemplate: "Acción: Aviso {{strikeCount}}/3 registrado. Cuenta: {{accountId}}.",
        appealHint: "Un tercer aviso confirmado conlleva el cierre de la cuenta.",
      },
      appeal_under_review: {
        title: "Apelación en revisión",
        userMessage: "Recibimos tu apelación para {{itemId}} y está pendiente de revisión humana.",
        moderatorTemplate: "Estado: Apelación en cola para segundo revisor. Elemento: {{itemId}}.",
        appealHint: "No hace falta ninguna acción adicional mientras revisamos.",
      },
      content_restored: {
        title: "Contenido restaurado",
        userMessage: "Tras revisarlo, tu meme {{itemId}} fue restaurado. Disculpa las molestias.",
        moderatorTemplate: "Estado: Decisión revertida; elemento {{itemId}} restaurado.",
        appealHint: "Gracias por tu paciencia.",
      },
    }),
  }),
  "pt-BR": Object.freeze({
    locale: "pt-BR",
    translationStatus: "draft-pending-native-review",
    requiresNativeReview: true,
    pendingReviewNotice:
      "RASCUNHO PENDENTE DE REVISÃO NATIVA: Modelos de moderação em português (Brasil) aguardando revisão nativa.",
    notes: Object.freeze({
      harassment: {
        title: "Assédio ou abuso direcionado",
        userMessage: "Este meme foi removido por direcionar assédio ou abuso a uma pessoa.",
        moderatorTemplate: "Ação: Removido pela política de assédio. Item: {{itemId}}.",
        appealHint: "Se era sátira consensual, envie o contexto no recurso.",
      },
      hate_speech: {
        title: "Discurso de ódio",
        userMessage: "Este conteúdo foi removido por promover ódio ou desumanização contra grupos protegidos.",
        moderatorTemplate: "Ação: Removido por discurso de ódio. Item: {{itemId}}.",
        appealHint: "Você pode pedir revisão humana se acreditar que houve erro.",
      },
      nsfw_non_consensual: {
        title: "Imagens explícitas ou não consensuais",
        userMessage: "Removido porque imagens íntimas não consensuais ou explícitas são proibidas.",
        moderatorTemplate: "Ação: Remoção imediata (explícito/não consensual). Item: {{itemId}}.",
        appealHint: "Violações repetidas resultam em suspensão permanente da conta.",
      },
      copyright_infringement: {
        title: "Remoção por direitos autorais",
        userMessage: "Removido após notificação válida de direitos autorais ou marca.",
        moderatorTemplate: "Ação: Remoção por copyright processada. Item: {{itemId}}. Ref: {{ref}}.",
        appealHint: "Se você detém os direitos ou for paródia, envie uma contranotificação.",
      },
      spam_or_scam: {
        title: "Spam ou golpe",
        userMessage: "Removido por spam repetitivo, phishing ou promoção enganosa.",
        moderatorTemplate: "Ação: Removido pela política de spam/golpe. Item: {{itemId}}.",
        appealHint: "Fale conosco se uma publicação legítima foi bloqueada por engano.",
      },
      impersonation: {
        title: "Falsidade ideológica / imitação",
        userMessage: "Removido por se passar por outra pessoa ou organização sem aviso claro de paródia.",
        moderatorTemplate: "Ação: Removido por imitação indevida. Item: {{itemId}}.",
        appealHint: "Inclua um aviso claro de paródia antes de reenviar.",
      },
      self_harm: {
        title: "Autolesão ou conteúdo perigoso",
        userMessage: "Removido por incentivar ou retratar autolesão.",
        moderatorTemplate: "Ação: Removido por regra de segurança (autolesão). Item: {{itemId}}.",
        appealHint: "Se você precisar de ajuda, procure serviços de apoio locais.",
      },
      repeat_infringer_strike: {
        title: "Advertência por reincidência",
        userMessage: "Sua conta recebeu a advertência {{strikeCount}} de 3 por infrações repetidas de direitos autorais.",
        moderatorTemplate: "Ação: Advertência {{strikeCount}}/3 registrada. Conta: {{accountId}}.",
        appealHint: "A terceira advertência confirmada leva ao encerramento da conta.",
      },
      appeal_under_review: {
        title: "Recurso em análise",
        userMessage: "Seu recurso para {{itemId}} foi recebido e aguarda revisão humana.",
        moderatorTemplate: "Status: Recurso na fila de segundo revisor. Item: {{itemId}}.",
        appealHint: "Nenhuma outra ação é necessária durante a análise.",
      },
      content_restored: {
        title: "Conteúdo restaurado",
        userMessage: "Após revisão, seu meme {{itemId}} foi restaurado. Desculpe o transtorno.",
        moderatorTemplate: "Status: Decisão revertida; item {{itemId}} restaurado.",
        appealHint: "Obrigado pela paciência.",
      },
    }),
  }),
  hi: Object.freeze({
    locale: "hi",
    translationStatus: "draft-pending-native-review",
    requiresNativeReview: true,
    pendingReviewNotice:
      "मसौदा — मूल भाषा समीक्षा शेष: ये हिंदी मॉडरेशन नोट्स ड्राफ़्ट हैं और मूल भाषा समीक्षक की स्वीकृति बाकी है।",
    notes: Object.freeze({
      harassment: {
        title: "उत्पीड़न या लक्षित दुर्व्यवहार",
        userMessage: "यह मीम किसी व्यक्ति को लक्षित कर उत्पीड़न या दुर्व्यवहार करने के कारण हटाया गया।",
        moderatorTemplate: "कार्रवाई: उत्पीड़न नीति के तहत हटाया गया। आइटम: {{itemId}}।",
        appealHint: "यदि यह आपसी सहमति से व्यंग्य था, तो अपील में संदर्भ जोड़ें।",
      },
      hate_speech: {
        title: "घृणास्पद भाषा",
        userMessage: "यह सामग्री संरक्षित समूहों के ख़िलाफ़ नफ़रत फैलाने के कारण हटाई गई।",
        moderatorTemplate: "कार्रवाई: घृणास्पद भाषा नीति के तहत हटाया गया। आइटम: {{itemId}}।",
        appealHint: "यदि आपको लगता है कि यह गलती से हटाया गया है, तो मानवीय समीक्षा का अनुरोध करें।",
      },
      nsfw_non_consensual: {
        title: "ग़ैर-सहमति या अश्लील चित्र",
        userMessage: "ग़ैर-सहमति अंतरंग या अश्लील सामग्री सख़्त रूप से प्रतिबंधित होने के कारण हटाया गया।",
        moderatorTemplate: "कार्रवाई: तुरंत हटाया गया (अश्लील/ग़ैर-सहमति)। आइटम: {{itemId}}।",
        appealHint: "बार-बार उल्लंघन से अकाउंट स्थायी रूप से निलंबित हो सकता है।",
      },
      copyright_infringement: {
        title: "कॉपीराइट के कारण हटाना",
        userMessage: "वैध कॉपीराइट या ट्रेडमार्क शिकायत के बाद यह सामग्री हटाई गई।",
        moderatorTemplate: "कार्रवाई: कॉपीराइट टेकडाउन पूरा। आइटम: {{itemId}}। संदर्भ: {{ref}}।",
        appealHint: "यदि आपके पास अधिकार हैं या यह पैरोडी है, तो प्रति-सूचना भेजें।",
      },
      spam_or_scam: {
        title: "स्पैम या धोखाधड़ी",
        userMessage: "दोहराए गए स्पैम, फ़िशिंग या भ्रामक प्रचार के कारण हटाया गया।",
        moderatorTemplate: "कार्रवाई: स्पैम/धोखाधड़ी नीति के तहत हटाया गया। आइटम: {{itemId}}।",
        appealHint: "यदि आपकी सही पोस्ट गलती से रुकी हो, तो सहायता से संपर्क करें।",
      },
      impersonation: {
        title: "पहचान की नक़ल",
        userMessage: "बिना स्पष्ट पैरोडी सूचना के किसी अन्य व्यक्ति या संस्था की नक़ल करने के कारण हटाया गया।",
        moderatorTemplate: "कार्रवाई: नक़ल नीति के तहत हटाया गया। आइटम: {{itemId}}।",
        appealHint: "दोबारा पोस्ट करने से पहले स्पष्ट पैरोडी टैग जोड़ें।",
      },
      self_harm: {
        title: "आत्म-नुकसान या ख़तरनाक सामग्री",
        userMessage: "आत्म-नुकसान को बढ़ावा देने या दर्शाने के कारण हटाया गया।",
        moderatorTemplate: "कार्रवाई: सुरक्षा नियम (आत्म-नुकसान) के तहत हटाया गया। आइटम: {{itemId}}।",
        appealHint: "यदि आपको मदद चाहिए, तो कृपया स्थानीय सहायता सेवाओं से संपर्क करें।",
      },
      repeat_infringer_strike: {
        title: "बार-बार उल्लंघन स्ट्राइक",
        userMessage: "बार-बार कॉपीराइट उल्लंघन के लिए आपके अकाउंट को 3 में से {{strikeCount}} स्ट्राइक मिला है।",
        moderatorTemplate: "कार्रवाई: स्ट्राइक {{strikeCount}}/3 दर्ज। अकाउंट: {{accountId}}।",
        appealHint: "तीसरा पुष्ट स्ट्राइक मिलने पर अकाउंट बंद किया जा सकता है।",
      },
      appeal_under_review: {
        title: "अपील समीक्षा में है",
        userMessage: "आइटम {{itemId}} के लिए आपकी अपील मिल गई है और मानवीय समीक्षा के अधीन है।",
        moderatorTemplate: "स्थिति: दूसरे समीक्षक के लिए अपील कतारबद्ध। आइटम: {{itemId}}।",
        appealHint: "समीक्षा पूरी होने तक किसी अन्य कार्रवाई की आवश्यकता नहीं है।",
      },
      content_restored: {
        title: "सामग्री बहाल की गई",
        userMessage: "समीक्षा के बाद आपका मीम {{itemId}} बहाल कर दिया गया है। असुविधा के लिए खेद है।",
        moderatorTemplate: "स्थिति: निर्णय बदला गया; आइटम {{itemId}} बहाल।",
        appealHint: "आपके धैर्य के लिए धन्यवाद।",
      },
    }),
  }),
  id: Object.freeze({
    locale: "id",
    translationStatus: "draft-pending-native-review",
    requiresNativeReview: true,
    pendingReviewNotice:
      "DRAF MENUNGGU TINJAUAN PENUTUR ASLI: Catatan moderasi Bahasa Indonesia ini masih berupa draf dan menunggu peninjauan penutur asli.",
    notes: Object.freeze({
      harassment: {
        title: "Pelecehan atau perundungan",
        userMessage: "Meme ini dihapus karena menargetkan seseorang dengan pelecehan atau perundungan.",
        moderatorTemplate: "Tindakan: Dihapus berdasarkan kebijakan pelecehan. Item: {{itemId}}.",
        appealHint: "Jika ini adalah satire yang disetujui, sertakan konteks saat mengajukan banding.",
      },
      hate_speech: {
        title: "Ujaran kebencian",
        userMessage: "Konten ini dihapus karena menyebarkan kebencian terhadap kelompok yang dilindungi.",
        moderatorTemplate: "Tindakan: Dihapus karena ujaran kebencian. Item: {{itemId}}.",
        appealHint: "Anda dapat meminta peninjauan manual jika merasa ini sebuah kekeliruan.",
      },
      nsfw_non_consensual: {
        title: "Gambar eksplisit atau non-konsensual",
        userMessage: "Dihapus karena konten intim tanpa persetujuan atau eksplisit dilarang keras.",
        moderatorTemplate: "Tindakan: Penghapusan segera (eksplisit/non-konsensual). Item: {{itemId}}.",
        appealHint: "Pelanggaran berulang akan berujung pada penangguhan akun permanen.",
      },
      copyright_infringement: {
        title: "Penghapusan hak cipta",
        userMessage: "Dihapus setelah adanya pengaduan hak cipta atau merek dagang yang sah.",
        moderatorTemplate: "Tindakan: Takedown hak cipta diproses. Item: {{itemId}}. Ref: {{ref}}.",
        appealHint: "Jika Anda memiliki hak atau ini parodi, kirimkan pemberitahuan balasan.",
      },
      spam_or_scam: {
        title: "Spam atau penipuan",
        userMessage: "Dihapus karena spam berulang, phishing, atau promosi yang menyesatkan.",
        moderatorTemplate: "Tindakan: Dihapus berdasarkan kebijakan spam/penipuan. Item: {{itemId}}.",
        appealHint: "Hubungi dukungan jika unggahan sah Anda tersaring secara keliru.",
      },
      impersonation: {
        title: "Peniruan identitas",
        userMessage: "Dihapus karena meniru orang atau organisasi lain tanpa keterangan parodi yang jelas.",
        moderatorTemplate: "Tindakan: Dihapus karena peniruan identitas. Item: {{itemId}}.",
        appealHint: "Tambahkan keterangan parodi yang jelas sebelum mengunggah ulang.",
      },
      self_harm: {
        title: "Melukai diri sendiri atau konten berbahaya",
        userMessage: "Dihapus karena mendorong atau menggambarkan tindakan melukai diri sendiri.",
        moderatorTemplate: "Tindakan: Dihapus berdasarkan aturan keamanan. Item: {{itemId}}.",
        appealHint: "Jika Anda membutuhkan bantuan, hubungi layanan dukungan krisis setempat.",
      },
      repeat_infringer_strike: {
        title: "Peringatan pelanggar berulang",
        userMessage: "Akun Anda menerima peringatan {{strikeCount}} dari 3 atas pelanggaran hak cipta berulang.",
        moderatorTemplate: "Tindakan: Peringatan {{strikeCount}}/3 dicatat. Akun: {{accountId}}.",
        appealHint: "Peringatan ketiga yang disahkan akan menyebabkan penutupan akun.",
      },
      appeal_under_review: {
        title: "Banding sedang ditinjau",
        userMessage: "Banding Anda untuk item {{itemId}} telah diterima dan menunggu peninjauan manual.",
        moderatorTemplate: "Status: Banding masuk antrean peninjau kedua. Item: {{itemId}}.",
        appealHint: "Tidak ada tindakan tambahan yang diperlukan saat peninjauan berlangsung.",
      },
      content_restored: {
        title: "Konten dipulihkan",
        userMessage: "Setelah ditinjau, meme {{itemId}} Anda telah dipulihkan. Mohon maaf atas ketidaknyamanannya.",
        moderatorTemplate: "Status: Keputusan dibatalkan; item {{itemId}} dipulihkan.",
        appealHint: "Terima kasih atas kesabaran Anda.",
      },
    }),
  }),
});

export function getLegalConsentBundle(
  locale?: LaunchLocale | string | null
): LegalConsentBundle {
  const resolved = resolveLaunchLocale(locale);
  return LEGAL_CONSENT_BUNDLES[resolved];
}

export function getModerationNoteBundle(
  locale?: LaunchLocale | string | null
): ModerationNoteBundle {
  const resolved = resolveLaunchLocale(locale);
  return MODERATION_NOTE_BUNDLES[resolved];
}

export function formatModerationNotice(
  locale: LaunchLocale | string | undefined | null,
  reason: ModerationReasonCode,
  vars?: TranslationVars
): ModerationNoteEntry {
  const bundle = getModerationNoteBundle(locale);
  const entry = bundle.notes[reason];
  if (!vars) return entry;

  const interpolate = (text: string): string =>
    text.replace(PLACEHOLDER_RE, (full, name: string) =>
      Object.prototype.hasOwnProperty.call(vars, name)
        ? String(vars[name])
        : full
    );

  return Object.freeze({
    title: interpolate(entry.title),
    userMessage: interpolate(entry.userMessage),
    moderatorTemplate: interpolate(entry.moderatorTemplate),
    appealHint: interpolate(entry.appealHint),
  });
}
