// Home Assistant types (minimal) and the panel's runtime config schema.
// Every install-specific value lives in the user's own configuration.yaml
// (`panel_custom` -> `config:`). Nothing household-specific belongs in code.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  themes: { darkMode?: boolean };
  language: string;
  locale?: { time_format?: string };
  user?: { name?: string; is_admin?: boolean };
  connection: {
    subscribeMessage<T = any>(cb: (msg: T) => void, msg: Record<string, any>): Promise<() => void>;
  };
  callService(domain: string, service: string, data?: Record<string, any>, target?: Record<string, any>): Promise<any>;
  callWS<T = any>(msg: Record<string, any>): Promise<T>;
  hassUrl(path?: string): string;
}

export interface NamedEntity {
  name: string;
  entity: string;
  icon?: string;
}

export interface RoomConfig {
  name: string;
  /** Music Assistant player entity for the room. */
  player: string;
  /** Underlying device entity (e.g. a Cast player); used to ignore stale "paused" states. */
  device?: string;
  /** Music Assistant "favourite current song" button for this player. */
  favorite_button?: string;
  /** Never move music to or from this room with "Move to" (e.g. a child's bedroom speaker). */
  no_transfer?: boolean;
}

export interface LightRoomConfig {
  name: string;
  /** Group (or single) light for the room. */
  entity: string;
  icon?: string;
  /** Individual lights shown on the Lights page. */
  members?: string[];
  scenes?: NamedEntity[];
  /** Rooms page: name of the music room (music.rooms) and TV (tv) in this room. Default: same name as the room. */
  music?: string;
  tv?: string;
}

export interface PanelConfig {
  /** Hide Home Assistant's sidebar on this panel (also enabled with ?kiosk=1). */
  kiosk?: boolean;
  /** input_text / input_select whose value is the page to show: home, music, calendar, … or "photos". */
  page_entity?: string;
  /** Seconds of no touches before the photo screensaver starts (0 = never). */
  idle_seconds?: number;
  /** Page to return to after the screensaver (default "home"). */
  home_page?: string;

  weather?: string;
  /** Rain map on the Weather page (radar + Met Office UKV 2 km forecast), centred on the home
   *  zone unless a latitude/longitude is given. `false` hides it. */
  rain_map?: false | { latitude?: number; longitude?: number };
  calendars?: string[];
  /** Local calendar for reminders. Each event's description carries "For: Family" or "For: <name>";
   *  only family reminders are shown on the panel, personal ones just drive phone notifications. */
  reminders?: { calendar: string; people?: string[] };
  /** Appliances shown as screensaver pills: "running" while the binary sensor is on, then
   *  "finished" for an hour after the input_datetime in `finished` (tap ✓ to clear it sooner). */
  /** Live football pills on match days from TeamTracker sensors: kick-off, live score and
   *  minute, then full time. Crests come from the sensor at runtime. */
  team_pills?: { sensor: string; short?: string }[];
  appliance_pills?: { name: string; icon?: string; running: string; finished?: string }[];
  todo_lists?: NamedEntity[];

  music?: {
    rooms: RoomConfig[];
    /** input_select shared with voice automations for the chosen music room. */
    /** Optional backend fetcher service (e.g. a rest_command taking `url`) for lyrics if the tablet can't reach LRCLIB directly. */
    lyrics_proxy?: string;
    room_entity?: string;
    /** Radio stations shown as a row of tiles: a Music Assistant URI (e.g. a BBC Sounds station) and a logo. */
    radio?: { name: string; uri: string; image?: string }[];
  };

  lights?: LightRoomConfig[];
  /** Quick scenes on the Home page. */
  scenes?: NamedEntity[];

  timers?: {
    /** View Assist device sensor holding the `timers` attribute. */
    sensor: string;
    /** Switch that is on while a timer alarm is ringing. */
    alarm_switch?: string;
    /** Script with fields timer_id, minutes that extends a timer. */
    add_minute_script?: string;
    /** Quick-start buttons, in minutes. */
    quick?: number[];
  };

  energy?: {
    power?: string;
    rate?: string;
    costs?: NamedEntity[];
    /** Octopus Energy extras: saving-session calendar, Octoplus points and free-spin counters. */
    octopus?: { saving_calendar?: string; points?: string; spins?: string[] };
    /** Individual appliances on smart plugs: live power (W) and an energy sensor (kWh, total_increasing). */
    devices?: { name: string; icon?: string; power?: string; energy?: string }[];
  };

  bins?: {
    collections: { name: string; entity: string; color?: string }[];
    /** input_boolean that is on the evening before a collection. */
    due_entity?: string;
    /** input_boolean the user turns on once the bin is out. */
    out_entity?: string;
  };

  voice?: {
    satellite: string;
    stt?: string;
    tts?: string;
    /** Button that interrupts the assistant (tap the overlay to stop it). Defaults to the
     *  View Assist Companion App's button.<satellite>_interrupt if present. */
    interrupt?: string;
    /** What the assistant is called in on-screen text, e.g. "Computer". Default "the assistant". */
    assistant_name?: string;
    /** The wake phrase shown in instructions. Default: "Hey <assistant_name>", or "the wake word". */
    wake_phrase?: string;
    /**
     * Optional wake word recording ("Step 2" of voice enrolment): each person records the wake
     * phrase (and some sound-alikes) through the satellite's own mic, to train a better wake word.
     * Leave out to hide Step 2. Scripts may be given as `script.x` or `x`.
     */
    recording?: {
      /** Progress sensor: state recording | finished | off; attributes person, sample, total,
       *  saved, prompt, hint, label ("other" = a sound-alike, anything else = the wake phrase), last. */
      sensor: string;
      /** Script that starts a session; takes field `person` (lower-case id). */
      start: string;
      /** Script that opens the satellite's mic for one sample (presses its wake button). */
      sample: string;
      skip: string;
      undo: string;
      stop: string;
      /** Button that makes the satellite listen without the wake word (Step 1's "Tap instead"). */
      wake_button?: string;
    };
  };

  /** Voice match (speaker recognition) settings: adds a Settings page with Voices. */
  voice_match?: {
    /** Sensor fed by voice-match with enrolment progress (state active/idle; attributes name, done, total, message, voices). */
    status_sensor: string;
    /** Service that calls the voice-match control API, taking `path` and `body` (e.g. a rest_command). */
    control_service: string;
    /** Unused: people offered for enrolment are the Home Assistant people with a user account (except the panel's own). */
    people?: string[];
  };

  /**
   * Photo screensaver (an Immich Kiosk page). Optional album switch: `album_entity` is an
   * input_select whose options are keys of `albums` (name → Immich album ID); the chosen
   * album is passed to Immich Kiosk as `?album=`, so it can be changed without touching Docker.
   */
  /** `albums_sensor`: alternatively, an entity whose `albums` attribute is that name → ID map (e.g. filled from Immich's API). */
  /** `album_entity` may also be an input_text holding several album names separated by " | " (multi-select). */
  photos?: { url: string; album_entity?: string; albums?: Record<string, string>; albums_sensor?: string };
  /** Media player whose track is shown on the screensaver while it plays. */
  now_playing?: string;
  /**
   * Match-day pill on the screensaver: a timestamp sensor holding the next home kick-off
   * (attributes: opponent, competition). Shown only on the day of the match.
   */
  /** `crest`: a TeamTracker sensor whose team_logo replaces the icon. */
  match?: { sensor: string; label?: string; color?: string; icon?: string; crest?: string };
  media?: { url: string; title?: string };
  /** `number` entity for the tablet's media volume (e.g. VACA's music volume); shown on Live TV and Media. */
  volume?: string;
  /** Recipes page backed by the Mealie integration. `url` is Mealie's address (for photos). */
  recipes?: { url?: string; config_entry?: string };
  /** Chores page from the Homeglow integration. Shown automatically when Homeglow is installed; set false to hide it. */
  homeglow?: boolean;
  /** Live TV page: an M3U playlist (e.g. a free-to-air list from iptv-org). */
  iptv?: { playlist: string };
  /** TV remotes (Android TV Remote integration). */
  tv?: TvConfig[];
  transit?: TransitConfig;
}

/** One departure row as published by the board sensor's `departures` attribute. */
export interface TransitDeparture {
  line?: string;
  to: string;
  /** "14:51", "5 min" or "Due" */
  time: string;
  live?: boolean;
}

/** A tram or bus line drawn as a strip map between two termini A and B. */
export interface TransitConfig {
  title?: string;
  icon?: string;
  /** CSS colour of the line */
  color?: string;
  /** Terminus A: name and the sensor whose `departures` attribute lists departures from it. */
  a: { name: string; sensor: string };
  b: { name: string; sensor: string };
  /** Stops from A to B with timetable run times: `ab` = minutes after leaving A, `ba` = minutes after leaving B. */
  stops: { name: string; short?: string; ab: number; ba: number; major?: boolean }[];
  /** Stop to highlight (defaults to A). */
  home?: string;
  /** Fallback minutes between departures when the board lists only one. */
  headway_min?: number;
  /** Walking time from the house to terminus A, in minutes; drives the "leave now?" advice. */
  walk_min?: number;
  /** The stop before A on the way in, with its board sensor and the run time to A. Gives real
   *  (timetabled or live) arrival times at A and the window the vehicle waits there. */
  approach?: { name: string; sensor: string; run_min: number };
  /** How long a vehicle typically waits at terminus A before leaving. When set, arrivals at A are
   *  shown as each departure minus this, instead of being estimated from the run from B. */
  layover_min?: number;
}

export interface PanelInfo {
  config: PanelConfig;
}

export type PageId = "home" | "music" | "calendar" | "weather" | "lights" | "timers" | "energy" | "media" | "transit" | "tv" | "recipes" | "iptv" | "settings" | "shopping" | "chores";

export interface TvConfig {
  name?: string;
  /** remote.* entity from the Android TV Remote integration. */
  remote: string;
  /** Matching media_player.* for what's on screen (optional). */
  media_player?: string;
  /**
   * Optional media_player.* from the Android TV (ADB) integration. When set, apps with a
   * `package` are opened by package name, which works for apps without an app link.
   */
  adb?: string;
  /**
   * Send volume and mute to a different remote, e.g. the TV itself when the streaming box
   * can't reach a soundbar. Commands default to Samsung's KEY_VOLUP / KEY_VOLDOWN / KEY_MUTE.
   */
  volume?: { remote: string; up?: string; down?: string; mute?: string };
  /** App shortcuts: `package` (needs `adb`) or `activity`, an app link such as spotify://. */
  apps?: { name: string; package?: string; activity?: string; icon?: string; color?: string }[];
}
