import { reg } from "../registry";
import { css, html, type PropertyValues } from "lit";
import { state } from "lit/decorators.js";
import { PageBase } from "./base";
import type { HomeAssistant } from "../types";

/** The Homeglow panel's own URL, when the Homeglow integration is installed. */
export function homeglowModule(hass?: HomeAssistant): string | undefined {
  const panel = (hass as unknown as { panels?: Record<string, any> } | undefined)?.panels?.homeglow;
  return panel?.config?._panel_custom?.module_url;
}

/**
 * Chores: shows the Homeglow chores panel inside the panel app. Homeglow keeps
 * itself up to date over its own websocket subscription, so this page only has
 * to load Homeglow's module (the same URL Home Assistant uses) and hand it `hass`.
 */
export class PageChores extends PageBase {
  @state() private failed = false;
  private loading?: Promise<unknown>;

  protected watched() {
    return [];
  }

  protected updated(changed: PropertyValues) {
    super.updated(changed);
    if (!this.active || customElements.get("homeglow-panel") || this.loading) return;
    const url = homeglowModule(this.hass);
    if (!url) {
      this.failed = true;
      return;
    }
    this.loading = import(/* @vite-ignore */ url)
      .then(() => customElements.whenDefined("homeglow-panel"))
      .then(() => this.requestUpdate())
      .catch(() => (this.failed = true));
  }

  render() {
    if (this.failed) return html`<div class="page"><div class="empty">Homeglow isn't available. Check the integration is installed.</div></div>`;
    if (!customElements.get("homeglow-panel")) return html`<div class="page"><div class="empty">Loading chores…</div></div>`;
    return html`<div class="wrap"><homeglow-panel embedded .hass=${this.hass} .narrow=${true}></homeglow-panel></div>`;
  }

  static styles = [
    PageBase.styles,
    css`
      .wrap {
        height: 100%;
        overflow-y: auto;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        padding-bottom: 96px; /* clear of the dock */
        box-sizing: border-box;
        background: var(--bg);
      }
      /* Dress Homeglow in the panel app's own look. Homeglow styles itself with Home
         Assistant's theme variables, so setting them here (outer styles win over :host)
         re-themes it, light and dark, without changing Homeglow. */
      homeglow-panel {
        font-family: var(--font);
        --paper-font-body1_-_font-family: var(--font);
        --ha-font-family-body: var(--font);
        --primary-background-color: var(--bg);
        --secondary-background-color: var(--bg-2);
        --card-background-color: var(--tile);
        --ha-card-background: var(--tile);
        --ha-card-border-color: transparent;
        --ha-card-box-shadow: var(--glow);
        --ha-card-border-radius: var(--radius);
        --hg-radius: var(--radius);
        --divider-color: var(--line);
        --primary-text-color: var(--text);
        --secondary-text-color: var(--text-2);
        --primary-color: var(--accent);
        --text-primary-color: #fff;
        --hg-glow: var(--cy);
        --hg-glow2: var(--pk);
        --hg-new: var(--cy);
        --hg-primary-bg: var(--grad);
        background: var(--bg);
        color: var(--text);
      }
    `,
  ];
}

reg("panel-chores", PageChores);
