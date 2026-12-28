# Starter Meme Format Specifications

> **Tickets:** PRJ-4194–PRJ-4199 · All built-in templates are **original parametric SVG artwork** (`license: "original"`) with normalized `0..1` text-layer coordinates.

| Ticket | Format | Template ID | Dimensions | Slots |
|---|---|---|---|---|
| PRJ-4194 | Image macro (top/bottom text) | `classic-macro` | 1080×1080 | 2 (`top`, `bottom`) |
| PRJ-4195 | Approve / disapprove two-panel | `approve-reject` | 1080×1080 | 2 (`reject-text`, `approve-text`) |
| PRJ-4196 | Two buttons / dilemma choice | `two-buttons` | 1080×1080 | 3 (`left-btn`, `right-btn`, `bottom-label`) |
| PRJ-4197 | Expanding mind (4-panel escalation) | `expanding-galaxy` | 1080×1200 | 4 (`tier-1`..`tier-4`) |
| PRJ-4198 | Minimal reaction mascot (original) | `reaction-mascot` | 1080×1080 | 2 (`setup`, `caption`) |
| PRJ-4199 | Multi-panel slice-of-life comic | `four-panel-comic` | 1080×1080 | 4 (`p1`..`p4`) |

Every template validates against `TemplateSchema` and renders identically across `1:1`, `4:5`, `9:16`, and `16:9` aspect presets.
