import { reg } from "../registry";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import { shared, tokens } from "../styles";
import type { HassEntity, HomeAssistant, PanelConfig } from "../types";
import { assistantNames } from "../util";

export interface RecPerson {
  name: string;
  label: string;
  picture?: string;
}

type RecConfig = NonNullable<NonNullable<PanelConfig["voice"]>["recording"]>;

type View = "pick" | "intro" | "starting" | "rec" | "confirm" | "done" | "paused" | "error";

/** How long the mic button stays "listening" if the sensor doesn't report back. */
const LISTEN_MS = 8000;
/** How long to wait for the session to start before showing the friendly error. */
const START_MS = 20000;
const CHEER_MS = 2800;

interface Cheer {
  big: string;
  small?: string;
}

/** Call a configured script (`script.x` or `x`) without waiting for it to finish. */
export function runScript(hass: HomeAssistant, id: string, variables?: Record<string, unknown>) {
  const entity_id = id.includes(".") ? id : `script.${id}`;
  return hass.callService("script", "turn_on", variables ? { entity_id, variables } : { entity_id });
}

/** Press a button-like entity (button, input_button) or run a script. */
export function pressEntity(hass: HomeAssistant, id: string) {
  const domain = id.split(".")[0];
  if (domain === "script") return runScript(hass, id);
  return hass.callService(domain, "press", { entity_id: id });
}

/**
 * Wake word recording ("Step 2" of voice enrolment), full screen and made to be used
 * from a metre or two away by anyone, young children included: pick who you are, then
 * tap one big button and say what's on screen. Every word shown comes from the
 * recording sensor, so the household's wake phrase never lives in this code.
 * The panel plays no sound itself; Home Assistant speaks the "Got it" / "Try again".
 */
export class PanelWakeRecording extends LitElement {
  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) config!: PanelConfig;
  @property({ attribute: false }) people: RecPerson[] = [];
  /** Open straight at the intro for this person (e.g. right after Step 1). */
  @property({ attribute: false }) person?: RecPerson;
  /** Re-open a session that is already running for `person`. */
  @property({ type: Boolean }) resume = false;
  @property({ type: Boolean }) active = false;
  @property({ type: Boolean, reflect: true }) dark = false;

  @state() private view: View = "pick";
  @state() private who?: RecPerson;
  @state() private listening = false;
  @state() private feedback?: { ok: boolean; text: string };
  @state() private cheer?: Cheer;
  @state() private sending = false;

  private listenTimer?: number;
  private cheerTimer?: number;
  private startTimer?: number;
  private startStamp?: string;
  private prevKey = "";
  private prevSaved = 0;
  private prevOther = false;
  private stopping = false;

  private get rc(): RecConfig | undefined {
    return this.config?.voice?.recording;
  }
  private get s(): HassEntity | undefined {
    const id = this.rc?.sensor;
    return id ? this.hass?.states[id] : undefined;
  }
  private get names() {
    return assistantNames(this.config);
  }
  private get running() {
    return ["starting", "rec", "confirm"].includes(this.view);
  }

  private inited = false;

  protected willUpdate() {
    if (this.inited || !this.hass) return;
    this.inited = true;
    if (this.person) {
      this.who = this.person;
      if (this.resume && this.s?.state === "recording") this.enterRec();
      else this.view = "intro";
    }
  }

  connectedCallback() {
    super.connectedCallback();
    this.setFull(true);
  }

  /** Hide the dock and stop page swipes while this screen is open. */
  private setFull(on: boolean) {
    this.dispatchEvent(new CustomEvent("panel-fullscreen", { detail: { on }, bubbles: true, composed: true }));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.setFull(false);
    if (this.running) this.stop(false);
    window.clearTimeout(this.listenTimer);
    window.clearTimeout(this.cheerTimer);
    window.clearTimeout(this.startTimer);
    this.setAwake(false);
  }

  private setAwake(on: boolean) {
    this.dispatchEvent(new CustomEvent("panel-keep-awake", { detail: { on }, bubbles: true, composed: true }));
  }

  private close() {
    this.setAwake(false);
    this.setFull(false);
    this.dispatchEvent(new CustomEvent("rec-close", { bubbles: true, composed: true }));
  }

  private call(id: string | undefined, vars?: Record<string, unknown>) {
    if (!id) return Promise.resolve();
    return runScript(this.hass, id, vars).catch(() => {
      if (this.running) this.view = "error";
    });
  }

  private key(s?: HassEntity) {
    const a = s?.attributes ?? {};
    return [s?.state, a.sample, a.saved, a.last, s?.last_updated].join("|");
  }

  // ---------- actions ----------

  private pick(p: RecPerson) {
    this.who = p;
    this.view = "intro";
  }

  private start() {
    if (!this.rc || !this.who) return;
    const cur = this.s;
    if (cur?.state === "recording" && cur.attributes.person === this.who.name) return this.enterRec();
    this.view = "starting";
    this.feedback = undefined;
    this.startStamp = this.s?.last_updated;
    this.setAwake(true);
    window.clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => {
      if (this.view !== "starting") return;
      const s = this.s;
      if (s?.state === "recording" && s.attributes.person === this.who?.name) this.enterRec();
      else this.view = "error";
    }, START_MS);
    this.call(this.rc.start, { person: this.who.name });
  }

  private enterRec() {
    window.clearTimeout(this.startTimer);
    const s = this.s;
    this.prevKey = this.key(s);
    this.prevSaved = Number(s?.attributes.saved ?? 0);
    this.prevOther = s?.attributes.label === "other";
    this.listening = false;
    this.feedback = undefined;
    this.view = "rec";
    this.setAwake(true);
  }

  private tapMic() {
    if (this.listening || !this.rc) return;
    this.listening = true;
    this.feedback = undefined;
    window.clearTimeout(this.listenTimer);
    this.listenTimer = window.setTimeout(() => (this.listening = false), LISTEN_MS);
    this.call(this.rc.sample);
  }

  private async small(id: string | undefined) {
    if (this.sending) return;
    this.sending = true;
    this.feedback = undefined;
    await this.call(id);
    window.setTimeout(() => (this.sending = false), 800);
  }

  private finishTapped() {
    const a = this.s?.attributes ?? {};
    const saved = Number(a.saved ?? 0);
    const total = Number(a.total ?? 0);
    if (saved > 0 && saved < total) this.view = "confirm";
    else this.stop(true);
  }

  /** End the session. `andClose` closes the screen too. */
  private stop(andClose: boolean) {
    if (this.stopping) return;
    this.stopping = true;
    window.clearTimeout(this.startTimer);
    if (this.rc && this.hass) this.call(this.rc.stop);
    window.setTimeout(() => (this.stopping = false), 3000);
    this.view = "pick";
    if (andClose) this.close();
  }

  private nextPerson() {
    this.who = undefined;
    this.view = "pick";
  }

  // ---------- following the sensor ----------

  protected updated(changed: PropertyValues) {
    if (changed.has("active") && changed.get("active") === true && !this.active) {
      // left the page, or the screensaver came on
      if (this.running) this.stop(false);
      this.close();
      return;
    }
    if (!changed.has("hass")) return;
    const s = this.s;
    if (!s) return;
    const a = s.attributes;
    const last = String(a.last ?? "");
    const fresh = s.last_updated !== this.startStamp;

    if (this.view === "starting") {
      if (s.state === "recording" && (!a.person || a.person === this.who?.name)) this.enterRec();
      else if (fresh && last === "recorder not reachable") this.view = "error";
      return;
    }

    if (this.view !== "rec" && this.view !== "confirm") return;

    if (s.state === "finished" || last === "finished") {
      this.view = "done";
      this.setAwake(false);
      return;
    }
    if (s.state === "off" || s.state === "unavailable") {
      if (last === "timed out") this.view = "paused";
      else if (last === "recorder not reachable" || s.state === "unavailable") this.view = "error";
      else this.close(); // stopped from somewhere else
      this.setAwake(false);
      return;
    }

    const k = this.key(s);
    if (k === this.prevKey) return;
    this.prevKey = k;
    this.listening = false;
    window.clearTimeout(this.listenTimer);

    const saved = Number(a.saved ?? 0);
    const total = Number(a.total ?? 0);
    const other = a.label === "other";
    if (last === "saved") this.feedback = { ok: true, text: "Got it!" };
    else if (last.startsWith("retry")) this.feedback = { ok: false, text: "Didn't catch that. Tap and try again." };
    else if (last === "skipped") this.feedback = { ok: true, text: "Skipped. Here's the next one." };
    else if (last === "undone") this.feedback = { ok: true, text: "Removed the last one. Say it again." };
    else if (last === "recorder not reachable") this.view = "error";

    if (saved > this.prevSaved && saved < total) {
      const half = Math.ceil(total / 2);
      if (other && !this.prevOther) this.celebrate({ big: "Brilliant!", small: "Now some tricky ones. They sound a bit like the real thing." });
      else if (this.prevSaved < half && saved >= half) this.celebrate({ big: "Halfway there!", small: "You're doing great." });
      else if (Math.floor(saved / 10) > Math.floor(this.prevSaved / 10)) this.celebrate({ big: `${saved} done!`, small: "Amazing. Keep going!" });
    }
    this.prevSaved = saved;
    this.prevOther = other;
  }

  private celebrate(c: Cheer) {
    this.cheer = c;
    window.clearTimeout(this.cheerTimer);
    this.cheerTimer = window.setTimeout(() => (this.cheer = undefined), CHEER_MS);
  }

  // ---------- render ----------

  render() {
    if (!this.rc) return nothing;
    return html`<div class="full">
      <div class="body">${this.bodyFor(this.view)}</div>
      ${this.cheer ? this.cheerView(this.cheer) : nothing}
    </div>`;
  }

  private avatar(p: RecPerson, big = false) {
    return html`<span class="av ${big ? "big" : ""}">
      ${p.picture ? html`<img src=${p.picture} alt="" />` : html`<span>${p.label.charAt(0).toUpperCase()}</span>`}
    </span>`;
  }

  private top(title: string, canClose = true) {
    return html`<div class="top">
      <div class="label"><ha-icon icon="mdi:account-voice"></ha-icon>${title}</div>
      <span class="grow"></span>
      ${canClose ? html`<button class="btn round" aria-label="Close" @click=${() => (this.running ? this.finishTapped() : this.close())}><ha-icon icon="mdi:close"></ha-icon></button>` : nothing}
    </div>`;
  }

  private bodyFor(v: View) {
    const n = this.names;
    const stepTitle = `Teach ${n.name} to hear you`;
    if (v === "pick") {
      return html`
        ${this.top(stepTitle)}
        <div class="center">
          <div class="h1">Who's going to talk?</div>
          ${this.people.length
            ? html`<div class="people">
                ${this.people.map(
                  (p) => html`<button class="person" @click=${() => this.pick(p)}>${this.avatar(p, true)}<span class="pname">${p.label}</span></button>`,
                )}
              </div>`
            : html`<div class="muted lead">No Home Assistant accounts to record. Give someone an account first (it can have logging in turned off).</div>`}
        </div>
      `;
    }
    const p = this.who;
    if (!p) return nothing;
    if (v === "intro") {
      return html`
        ${this.top(stepTitle)}
        <div class="center">
          ${this.avatar(p, true)}
          <div class="h1">Hi ${p.label}!</div>
          <div class="lead">Tap the big button, then say it. About 5 minutes.</div>
          <div class="how">
            <div><span class="hi"><ha-icon icon="mdi:gesture-tap"></ha-icon></span>Tap</div>
            <ha-icon class="arrow" icon="mdi:arrow-right"></ha-icon>
            <div><span class="hi"><ha-icon icon="mdi:account-voice"></ha-icon></span>Say it</div>
            <ha-icon class="arrow" icon="mdi:arrow-right"></ha-icon>
            <div><span class="hi"><ha-icon icon="mdi:star"></ha-icon></span>Get a star</div>
          </div>
          <button class="btn primary go" @click=${() => this.start()}><ha-icon icon="mdi:play"></ha-icon>Let's go!</button>
          <div class="muted small">For grown-ups: stand where you'd normally talk to ${n.name}, and let one person talk at a time.</div>
        </div>
      `;
    }
    if (v === "starting") {
      return html`
        ${this.top(stepTitle)}
        <div class="center">
          <div class="spinner"></div>
          <div class="lead">Getting ready…</div>
        </div>
      `;
    }
    if (v === "rec") return this.recView(p);
    if (v === "confirm") {
      const a = this.s?.attributes ?? {};
      return html`
        ${this.top(stepTitle, false)}
        <div class="center">
          <div class="h1">Stop for now?</div>
          <div class="lead">You've done ${a.saved ?? 0} of ${a.total ?? "?"}. They're all saved, and you can finish another time.</div>
          <div class="row">
            <button class="btn primary go" @click=${() => (this.view = "rec")}>Keep going</button>
            <button class="btn go" @click=${() => this.stop(true)}>Stop for now</button>
          </div>
        </div>
      `;
    }
    if (v === "done") {
      return html`
        ${this.top(stepTitle)}
        <div class="center">
          <div class="burst tall">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => html`<ha-icon style="--i:${i}" icon="mdi:star"></ha-icon>`)}</div>
          <div class="h1">All done, thank you!</div>
          <div class="lead">That really helps ${n.name} hear ${p.label}.</div>
          <div class="row">
            <button class="btn primary go" @click=${() => this.nextPerson()}><ha-icon icon="mdi:account-arrow-right"></ha-icon>Next person</button>
            <button class="btn go" @click=${() => this.close()}>Close</button>
          </div>
        </div>
      `;
    }
    if (v === "paused") {
      return html`
        ${this.top(stepTitle)}
        <div class="center">
          <ha-icon class="bigicon" icon="mdi:pause-circle-outline"></ha-icon>
          <div class="h1">Paused</div>
          <div class="lead">Paused because nobody spoke for 5 minutes. Tap to carry on.</div>
          <div class="row">
            <button class="btn primary go" @click=${() => this.start()}><ha-icon icon="mdi:play"></ha-icon>Carry on</button>
            <button class="btn go" @click=${() => this.close()}>Close</button>
          </div>
        </div>
      `;
    }
    // error
    return html`
      ${this.top(stepTitle)}
      <div class="center">
        <ha-icon class="bigicon" icon="mdi:emoticon-confused-outline"></ha-icon>
        <div class="h1">Oops, that didn't work</div>
        <div class="lead">The recorder isn't answering right now. Nothing's been lost. Try again in a minute, or ask a grown-up to check the home server.</div>
        <div class="row">
          <button class="btn primary go" @click=${() => this.start()}><ha-icon icon="mdi:refresh"></ha-icon>Try again</button>
          <button class="btn go" @click=${() => this.close()}>Close</button>
        </div>
      </div>
    `;
  }

  private recView(p: RecPerson) {
    const a = this.s?.attributes ?? {};
    const saved = Math.max(0, Number(a.saved ?? 0));
    const total = Math.max(1, Number(a.total ?? 1));
    const pct = Math.min(100, (saved / total) * 100);
    const other = a.label === "other";
    const marks: number[] = [];
    for (let m = 10; m < total; m += 10) marks.push(m);
    return html`
      <div class="top">
        ${this.avatar(p)}
        <div class="who">${p.label}</div>
        <span class="grow"></span>
        <div class="count"><ha-icon icon="mdi:star"></ha-icon>${saved} of ${total}</div>
      </div>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax=${total} aria-valuenow=${saved}>
        <div class="fill" style="width:${pct}%"></div>
        ${marks.map((m) => html`<ha-icon class="mark ${saved >= m ? "on" : ""}" style="left:${(m / total) * 100}%" icon="mdi:star"></ha-icon>`)}
        <ha-icon class="mark end ${saved >= total ? "on" : ""}" icon="mdi:trophy"></ha-icon>
      </div>
      <div class="stage">
        ${other ? html`<div class="badge"><ha-icon icon="mdi:alert-decagram-outline"></ha-icon>Not my name – say it anyway</div>` : nothing}
        <div class="prompt">${a.prompt ?? ""}</div>
        ${a.hint ? html`<div class="hint">${a.hint}</div>` : nothing}
        <button class="mic ${this.listening ? "on" : ""}" ?disabled=${this.listening} aria-label="Tap, then say it" @click=${() => this.tapMic()}>
          <i></i><i></i>
          <ha-icon icon=${this.listening ? "mdi:microphone" : "mdi:microphone-outline"}></ha-icon>
        </button>
        <div class="fb ${this.listening ? "now" : this.feedback ? (this.feedback.ok ? "ok" : "bad") : ""}">
          ${this.listening ? "Listening… say it now!" : this.feedback ? this.feedback.text : "Tap the button, then say it"}
        </div>
      </div>
      <div class="row small-row">
        <button class="btn" ?disabled=${this.sending || this.listening || saved === 0} @click=${() => this.small(this.rc?.undo)}><ha-icon icon="mdi:undo"></ha-icon>Redo last</button>
        <button class="btn" ?disabled=${this.sending || this.listening} @click=${() => this.small(this.rc?.skip)}><ha-icon icon="mdi:skip-next"></ha-icon>Skip</button>
        <span class="grow"></span>
        <button class="btn" @click=${() => this.finishTapped()}><ha-icon icon="mdi:flag-checkered"></ha-icon>Finish for now</button>
      </div>
    `;
  }

  private cheerView(c: Cheer) {
    return html`<div class="cheer" aria-live="polite">
      <div class="burst">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => html`<ha-icon style="--i:${i}" icon="mdi:star"></ha-icon>`)}</div>
      <div class="cbig">${c.big}</div>
      ${c.small ? html`<div class="csmall">${c.small}</div>` : nothing}
    </div>`;
  }

  static styles = [
    tokens,
    shared,
    css`
      .full {
        position: fixed;
        inset: 0;
        z-index: 40;
        background: var(--bg);
        color: var(--text);
        font-family: var(--font);
        display: flex;
        justify-content: center;
        overflow-y: auto;
      }
      .body {
        width: min(1100px, 100%);
        min-height: 100%;
        padding: 22px 32px 26px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .top {
        display: flex;
        align-items: center;
        gap: 14px;
      }
      .top .label {
        margin: 0;
        font-size: 14px;
      }
      .grow {
        flex: 1;
      }
      .btn {
        font-size: 18px;
        padding: 14px 22px;
      }
      .btn[disabled] {
        opacity: 0.45;
        pointer-events: none;
      }
      .btn.round {
        padding: 12px;
        --mdc-icon-size: 28px;
      }
      .btn.go {
        font-size: 24px;
        padding: 18px 36px;
        --mdc-icon-size: 30px;
      }
      .center {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 20px;
      }
      .h1 {
        font-size: clamp(32px, 5vw, 52px);
        font-weight: 800;
        line-height: 1.15;
      }
      .lead {
        font-size: clamp(20px, 2.6vw, 28px);
        line-height: 1.4;
        max-width: 760px;
      }
      .small {
        font-size: 15px;
        max-width: 620px;
      }
      .row {
        display: flex;
        gap: 14px;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
      }
      .people {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 22px;
      }
      .person {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 12px;
        width: 190px;
        padding: 24px 12px 20px;
        border: 0;
        border-radius: var(--radius);
        background: var(--tile);
        box-shadow: var(--glow);
        color: var(--text);
        cursor: pointer;
        font-family: var(--font);
        transition: transform 0.12s;
        -webkit-tap-highlight-color: transparent;
      }
      .person:active {
        transform: scale(0.95);
      }
      .pname {
        font-size: 26px;
        font-weight: 700;
      }
      .av {
        width: 52px;
        height: 52px;
        border-radius: 50%;
        background: var(--grad);
        color: #fff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 24px;
        font-weight: 800;
        overflow: hidden;
        flex: none;
      }
      .av.big {
        width: 120px;
        height: 120px;
        font-size: 56px;
      }
      .av img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .who {
        font-size: 26px;
        font-weight: 700;
      }
      .count {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 26px;
        font-weight: 800;
        --mdc-icon-size: 30px;
      }
      .count ha-icon {
        color: #ffb703;
      }
      .how {
        display: flex;
        align-items: center;
        gap: 18px;
        font-size: 22px;
        font-weight: 700;
      }
      .how > div {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
      }
      .hi {
        width: 84px;
        height: 84px;
        border-radius: 50%;
        background: var(--accent-soft);
        color: var(--accent);
        display: flex;
        align-items: center;
        justify-content: center;
        --mdc-icon-size: 44px;
      }
      .how .arrow {
        color: var(--text-2);
        --mdc-icon-size: 32px;
        margin-bottom: 30px;
      }
      .bigicon {
        --mdc-icon-size: 110px;
        color: var(--accent);
      }
      .spinner {
        width: 80px;
        height: 80px;
        border-radius: 50%;
        border: 8px solid var(--accent-soft);
        border-top-color: var(--accent);
        animation: spin 1s linear infinite;
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      /* progress */
      .bar {
        position: relative;
        height: 22px;
        border-radius: 11px;
        background: var(--line);
        margin: 6px 18px 6px 0;
      }
      .fill {
        height: 100%;
        border-radius: 11px;
        background: var(--grad);
        transition: width 0.5s ease;
      }
      .mark {
        position: absolute;
        top: 50%;
        transform: translate(-50%, -50%);
        --mdc-icon-size: 34px;
        color: var(--tile);
        filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.35));
        transition: color 0.3s, transform 0.3s;
      }
      .mark.on {
        color: #ffb703;
        transform: translate(-50%, -50%) scale(1.15);
      }
      .mark.end {
        left: 100%;
      }

      /* recording stage */
      .stage {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 14px;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 10px 20px;
        border-radius: 999px;
        background: #ffb703;
        color: #2b1d00;
        font-size: 20px;
        font-weight: 800;
        --mdc-icon-size: 26px;
      }
      .prompt {
        font-size: clamp(44px, 7.5vw, 92px);
        font-weight: 800;
        line-height: 1.1;
        max-width: 100%;
        overflow-wrap: anywhere;
      }
      .hint {
        font-size: clamp(20px, 2.8vw, 30px);
        color: var(--text-2);
        max-width: 820px;
      }
      .mic {
        position: relative;
        width: clamp(150px, 26vh, 230px);
        height: clamp(150px, 26vh, 230px);
        margin: 10px 0 4px;
        border-radius: 50%;
        border: 0;
        background: var(--grad);
        color: #fff;
        cursor: pointer;
        --mdc-icon-size: clamp(70px, 12vh, 110px);
        box-shadow: 0 10px 30px rgba(122, 27, 209, 0.35);
        animation: breathe 2.2s ease-in-out infinite;
        -webkit-tap-highlight-color: transparent;
      }
      .mic:active {
        transform: scale(0.94);
      }
      .mic ha-icon {
        position: relative;
        z-index: 1;
      }
      .mic i {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 4px solid var(--pk);
        opacity: 0;
      }
      .mic.on {
        animation: none;
        background: linear-gradient(135deg, #ff2e63, var(--pk));
        cursor: default;
      }
      .mic.on i {
        animation: ripple 1.6s ease-out infinite;
      }
      .mic.on i + i {
        animation-delay: 0.8s;
      }
      @keyframes breathe {
        0%,
        100% {
          transform: scale(1);
        }
        50% {
          transform: scale(1.06);
        }
      }
      @keyframes ripple {
        from {
          transform: scale(1);
          opacity: 0.8;
        }
        to {
          transform: scale(1.6);
          opacity: 0;
        }
      }
      .fb {
        min-height: 1.3em;
        font-size: clamp(24px, 3.2vw, 36px);
        font-weight: 800;
        color: var(--text-2);
      }
      .fb.now {
        color: var(--accent);
      }
      .fb.ok {
        color: #1fae5b;
      }
      .fb.bad {
        color: #e8590c;
      }
      .small-row {
        justify-content: flex-start;
      }

      /* celebrations */
      .cheer {
        position: fixed;
        inset: 0;
        z-index: 2;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        pointer-events: none;
        background: rgba(10, 4, 20, 0.65);
        color: #fff;
        text-align: center;
        animation: cheer ${CHEER_MS}ms ease forwards;
      }
      .cbig {
        font-size: clamp(54px, 9vw, 110px);
        font-weight: 900;
        text-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
      }
      .csmall {
        font-size: clamp(22px, 3vw, 34px);
        font-weight: 700;
        max-width: 80vw;
      }
      @keyframes cheer {
        0% {
          opacity: 0;
          transform: scale(0.8);
        }
        12%,
        80% {
          opacity: 1;
          transform: scale(1);
        }
        100% {
          opacity: 0;
        }
      }
      .burst {
        position: relative;
        width: 1px;
        height: 120px;
      }
      .burst.tall {
        height: 250px;
        margin: -20px 0 -30px;
      }
      .burst ha-icon {
        position: absolute;
        left: 0;
        top: 50%;
        color: #ffb703;
        --mdc-icon-size: 46px;
        animation: fly 1.4s ease-out both;
        animation-delay: calc(var(--i) * 40ms);
      }
      @keyframes fly {
        from {
          transform: translate(-50%, -50%) rotate(calc(var(--i) * 45deg)) translateY(0) scale(0.3);
          opacity: 0;
        }
        40% {
          opacity: 1;
        }
        to {
          transform: translate(-50%, -50%) rotate(calc(var(--i) * 45deg)) translateY(-110px) scale(1);
          opacity: 0.9;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .mic,
        .mic.on i,
        .burst ha-icon,
        .cheer {
          animation: none;
        }
      }
    `,
  ];
}

reg("panel-wake-recording", PanelWakeRecording);
