import { reg } from "../registry";
import { LitElement, css, html } from "lit";
import { property, state } from "lit/decorators.js";
import { tokens } from "../styles";

/**
 * Date and time pickers in the panel's own style, used instead of the browser's built-in
 * inputs (on the tablet those open Android's dialogs, which get clipped in landscape).
 * Both fire a `change` event with `detail` = the new value ("YYYY-MM-DD" / "HH:MM").
 */

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function fire(el: HTMLElement, value: string) {
  el.dispatchEvent(new CustomEvent("change", { detail: value, bubbles: true, composed: true }));
}

/** Month grid with ‹ › and quick "Today" / "Tomorrow" chips. */
export class PanelDatePick extends LitElement {
  @property() value = isoDate(new Date());
  /** Earliest selectable date (YYYY-MM-DD). */
  @property() min = "";
  @state() private month?: Date;

  render() {
    const sel = new Date(`${this.value}T00:00:00`);
    const m = this.month ?? new Date(sel.getFullYear(), sel.getMonth(), 1);
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const today = isoDate(new Date());
    const tomorrow = isoDate(new Date(Date.now() + 86400_000));
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(html`<span></span>`);
    for (let d = 1; d <= days; d++) {
      const iso = isoDate(new Date(m.getFullYear(), m.getMonth(), d));
      const off = !!this.min && iso < this.min;
      cells.push(
        html`<button class="d ${iso === this.value ? "on" : ""} ${iso === today ? "today" : ""}" ?disabled=${off} @click=${() => this.pick(iso)}>${d}</button>`,
      );
    }
    return html`
      <div class="quick">
        <button class="chip ${this.value === today ? "on" : ""}" ?disabled=${!!this.min && today < this.min} @click=${() => this.pick(today)}>Today</button>
        <button class="chip ${this.value === tomorrow ? "on" : ""}" ?disabled=${!!this.min && tomorrow < this.min} @click=${() => this.pick(tomorrow)}>Tomorrow</button>
        <span class="grow"></span>
        <button class="nav" aria-label="Previous month" @click=${() => (this.month = new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ha-icon icon="mdi:chevron-left"></ha-icon></button>
        <b class="mn">${m.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</b>
        <button class="nav" aria-label="Next month" @click=${() => (this.month = new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ha-icon icon="mdi:chevron-right"></ha-icon></button>
      </div>
      <div class="grid">
        ${["M", "T", "W", "T", "F", "S", "S"].map((x) => html`<span class="wd">${x}</span>`)} ${cells}
      </div>
    `;
  }

  private pick(iso: string) {
    this.value = iso;
    fire(this, iso);
  }

  static styles = [
    tokens,
    css`
      :host {
        display: block;
      }
      .quick {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 10px;
      }
      .grow {
        flex: 1;
      }
      .mn {
        min-width: 9em;
        text-align: center;
        font: 600 16px var(--font);
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 4px;
      }
      .wd {
        text-align: center;
        font: 600 12px var(--font);
        color: var(--text-2);
        padding: 2px 0;
      }
      .d,
      .chip,
      .nav {
        border: 1px solid var(--line, rgba(255, 255, 255, 0.12));
        background: var(--tile-2);
        color: var(--text);
        font: 16px var(--font);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .d {
        height: 40px;
        border-radius: 10px;
      }
      .d.today {
        border-color: var(--accent);
      }
      .d.on,
      .chip.on {
        background: var(--grad);
        border-color: transparent;
        color: #fff;
        font-weight: 700;
      }
      .d[disabled],
      .chip[disabled] {
        opacity: 0.3;
      }
      .chip {
        padding: 8px 16px;
        border-radius: 999px;
      }
      .nav {
        display: grid;
        place-items: center;
        width: 38px;
        height: 38px;
        border-radius: 50%;
        --mdc-icon-size: 22px;
      }
    `,
  ];
}

/** Hour chips (24 h) and minute chips in 5-minute steps, with a few quick picks. */
export class PanelTimePick extends LitElement {
  @property() value = "09:00";

  render() {
    const [h, m] = this.value.split(":").map(Number);
    const set = (hh: number, mm: number) => {
      this.value = `${pad(hh)}:${pad(mm)}`;
      fire(this, this.value);
    };
    const quick = ["07:00", "08:00", "12:00", "17:00", "20:00"];
    return html`
      <div class="quick">
        ${quick.map((q) => html`<button class="chip ${q === this.value ? "on" : ""}" @click=${() => set(...(q.split(":").map(Number) as [number, number]))}>${q}</button>`)}
      </div>
      <div class="lbl">Hour</div>
      <div class="hours">
        ${Array.from({ length: 24 }, (_, i) => html`<button class="c ${i === h ? "on" : ""}" @click=${() => set(i, m)}>${pad(i)}</button>`)}
      </div>
      <div class="lbl">Minutes</div>
      <div class="mins">
        ${Array.from({ length: 12 }, (_, i) => i * 5).map((x) => html`<button class="c ${x === m ? "on" : ""}" @click=${() => set(h, x)}>:${pad(x)}</button>`)}
      </div>
    `;
  }

  static styles = [
    tokens,
    css`
      :host {
        display: block;
      }
      .quick {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 10px;
      }
      .lbl {
        font: 600 12px var(--font);
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--text-2);
        margin: 6px 0 6px;
      }
      .hours,
      .mins {
        display: grid;
        grid-template-columns: repeat(12, 1fr);
        gap: 4px;
      }
      .c,
      .chip {
        border: 1px solid var(--line, rgba(255, 255, 255, 0.12));
        background: var(--tile-2);
        color: var(--text);
        font: 16px var(--font);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
      }
      .c {
        height: 40px;
        border-radius: 10px;
        font-variant-numeric: tabular-nums;
      }
      .chip {
        padding: 8px 16px;
        border-radius: 999px;
      }
      .c.on,
      .chip.on {
        background: var(--grad);
        border-color: transparent;
        color: #fff;
        font-weight: 700;
      }
    `,
  ];
}

reg("panel-datepick", PanelDatePick);
reg("panel-timepick", PanelTimePick);
