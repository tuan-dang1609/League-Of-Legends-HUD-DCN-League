import React, { useEffect, useRef, useState } from "react";
import teamCfg from "../../team_config.json";

const ASSET_BASE = import.meta?.env?.VITE_ASSET_BASE || "";
const DDRAGON_VERSION = "15.22.1"; // updated to 15.22.1 per request
const DDRAGON_BASE = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img`;
// Use a newer patch specifically for spell icons per user's request
const SPELL_DDRAGON_VERSION = "15.22.1"; // already 15.22.1 (keep)
const SPELL_DDRAGON_BASE = `https://ddragon.leagueoflegends.com/cdn/${SPELL_DDRAGON_VERSION}/img`;
const PERK_IMG_BASE = `https://ddragon.leagueoflegends.com/cdn/img`;

function resolveAsset(path) {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  // Nếu path là tương đối từ upstream (vd: cache/teams/2/icon.png), cho phép prefix base
  // Avoid duplicating ASSET_BASE if path already includes it (e.g. ASSET_BASE='/image' and path='/image/..')
  try {
    let base = ASSET_BASE || "";
    if (base.endsWith("/")) base = base.slice(0, -1);
    if (
      base &&
      (path === base ||
        path.startsWith(base + "/") ||
        path.startsWith("/" + base + "/"))
    ) {
      return path.startsWith("/") ? path : "/" + path;
    }
  } catch (_) {}
  return `${ASSET_BASE}${path.startsWith("/") ? path : "/" + path}`;
}

// Normalize local file-like paths from feed (fix backslashes, trim, collapse slashes)
function normalizeLocalPath(path) {
  if (!path) return "";
  if (typeof path !== "string") return String(path);
  let s = path.trim();
  // Windows backslashes -> forward slashes
  s = s.replace(/\\/g, "/");
  // Collapse repeated slashes
  s = s.replace(/\/{2,}/g, "/");
  // Remove leading ./
  s = s.replace(/^\.\/+/, "/");
  return s;
}

function championNameFromPlayer(p) {
  if (!p) return "";
  // ưu tiên alias nếu upstream cung cấp (alias thường là khóa dùng cho DDragon)
  // helper: prefer string values from various shapes
  const tryExtractString = (v) => {
    if (!v && v !== 0) return "";
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    if (typeof v === "object") {
      // common object shapes: { name: 'Nasus' } or { rawName: 'Nasus' }
      return (
        v.alias || v.name || v.rawName || v.key || v.id || v.displayName || ""
      );
    }
    return "";
  };

  // try champion.alias (common) then championAssets.alias
  const alias =
    tryExtractString(p?.champion?.alias) ||
    tryExtractString(p?.championAssets?.alias);
  if (alias) return String(alias).replace(/\s+/g, "");

  const candFields = [
    p.championName,
    p.champion,
    p.championKey,
    p?.championAssets,
  ];

  for (const f of candFields) {
    const s = tryExtractString(f);
    if (s) return String(s).replace(/\s+/g, "");
  }

  // fallback: try to parse tileImg path
  const tile =
    tryExtractString(p?.championAssets?.tileImg) ||
    tryExtractString(p?.championAssets?.full) ||
    tryExtractString(p?.championAssets?.alias) ||
    "";
  const m = tile && tile.match(/\/champion\/([^/]+)/);
  if (m && m[1]) return m[1];

  return "";
}

function ddragonChampionUrl(name) {
  if (!name) return "";
  const key = String(name)
    .replace(/\.(png|jpg|jpeg)$/i, "")
    .trim();
  return `${DDRAGON_BASE}/champion/${key}.png`;
}

// Try to compute health percent from various possible shapes in feed
function getHealthPercent(p) {
  if (!p) return null;
  const clamp = (x) => Math.max(0, Math.min(100, x));
  const num = (v) => (typeof v === "number" ? v : Number(v));
  const cand =
    p.healthPercent ??
    p.hpPercent ??
    p.hp_percent ??
    p?.health?.percent ??
    p?.stats?.healthPercent ??
    null;
  if (cand != null && !isNaN(num(cand))) return clamp(num(cand));
  // prefer numeric fields inside the health object
  const cur =
    p?.health?.current ?? p?.currentHealth ?? p?.hp ?? p?.health ?? null;
  const max = p?.health?.max ?? p?.maxHealth ?? p?.hpMax ?? null;
  if (
    cur != null &&
    max != null &&
    !isNaN(num(cur)) &&
    !isNaN(num(max)) &&
    num(max) > 0
  ) {
    return clamp((num(cur) / num(max)) * 100);
  }
  return null;
}

function HealthBar({ percent, reverse = false }) {
  // Always render the outer track so alignment is stable.
  // If percent is null/undefined, render an empty (transparent) fill.
  const pct =
    percent == null || isNaN(Number(percent))
      ? null
      : Math.max(0, Math.min(100, Number(percent)));
  const scale = pct !== null ? pct / 100 : 0;
  return (
    <div className="w-[95px] h-[6px] bg-gray-700/70 rounded-sm overflow-hidden border border-black/40 relative">
      <div
        className={
          pct !== null
            ? `h-full bg-green-500 absolute top-0 transition-transform duration-300 ease-out will-change-transform ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
            : `h-full bg-transparent absolute top-0 ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
        }
        style={{
          width: "100%",
          transform: `scaleX(${scale})`,
        }}
      />
    </div>
  );
}

function getResourcePercent(p) {
  if (!p) return null;
  const clamp = (x) => Math.max(0, Math.min(100, x));
  const num = (v) => (typeof v === "number" ? v : Number(v));
  const cand = p.resourcePercent ?? p?.resource?.percent ?? null;
  if (cand != null && !isNaN(num(cand))) return clamp(num(cand));
  const cur = p?.resource?.current ?? p?.mana ?? null;
  const max = p?.resource?.max ?? p?.resourceMax ?? null;
  if (
    cur != null &&
    max != null &&
    !isNaN(num(cur)) &&
    !isNaN(num(max)) &&
    num(max) > 0
  ) {
    return clamp((num(cur) / num(max)) * 100);
  }
  return null;
}

function ResourceBar({ percent, type, reverse = false }) {
  // Always render outer track; inner fill is transparent when percent is null.
  const pct =
    percent == null || isNaN(Number(percent))
      ? null
      : Math.max(0, Math.min(100, Number(percent)));
  const scale = pct !== null ? pct / 100 : 0;
  let color = "bg-blue-500"; // mana default
  if (type === "energy") color = "bg-yellow-400";
  if (type === "gnarfury" || type === "fury") color = "bg-amber-500";
  return (
    <div className="w-[95px] h-[6px] bg-gray-700/50 rounded-sm overflow-hidden border border-black/30 relative">
      <div
        className={
          pct !== null
            ? `h-full ${color} absolute top-0 transition-transform duration-300 ease-out will-change-transform ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
            : `h-full bg-transparent absolute top-0 ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
        }
        style={{
          width: "100%",
          transform: `scaleX(${scale})`,
        }}
      />
    </div>
  );
}

// Experience percent from p.experience { previousLevel, current, nextLevel }
function getExperiencePercent(p) {
  if (!p) return null;
  const clamp = (x) => Math.max(0, Math.min(100, x));
  const num = (v) => (typeof v === "number" ? v : Number(v));
  const xp = p.experience ?? p.xp ?? p.exp ?? null;
  if (xp && xp.percent != null && !isNaN(num(xp.percent))) {
    return clamp(num(xp.percent));
  }
  const prev = xp?.previousLevel ?? xp?.prev ?? null;
  const cur = xp?.current ?? null;
  const next = xp?.nextLevel ?? xp?.next ?? null;
  if (
    prev != null &&
    cur != null &&
    next != null &&
    !isNaN(num(prev)) &&
    !isNaN(num(cur)) &&
    !isNaN(num(next)) &&
    num(next) > num(prev)
  ) {
    return clamp(((num(cur) - num(prev)) / (num(next) - num(prev))) * 100);
  }
  return null;
}

function ExperienceBar({ percent, reverse = false }) {
  const pct =
    percent == null || isNaN(Number(percent))
      ? null
      : Math.max(0, Math.min(100, Number(percent)));
  const scale = pct !== null ? pct / 100 : 0;
  return (
    <div className="w-[95px] h-[3px] bg-gray-700/40 rounded-sm overflow-hidden border border-black/20 relative">
      <div
        className={
          pct !== null
            ? `h-full bg-purple-500 absolute top-0 transition-transform duration-300 ease-out will-change-transform ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
            : `h-full bg-transparent absolute top-0 ${
                reverse ? "origin-right right-0" : "origin-left left-0"
              }`
        }
        style={{
          width: "100%",
          transform: `scaleX(${scale})`,
        }}
      />
    </div>
  );
}

function ddragonItemUrl(id) {
  if (!id && id !== 0) return "";
  return `${DDRAGON_BASE}/item/${id}.png`;
}

function ddragonSpellUrl(key) {
  if (!key) return "";
  return `${SPELL_DDRAGON_BASE}/spell/${key}.png`;
}

// Map certain summoner/spell keys to local /image paths (special cases)
function mapSummonerSpellImage(key) {
  if (!key) return null;
  const k = String(key || "");
  // normalize
  const nk = k.trim();
  // Special-case: Hextech Flashtraption V2 (user request)
  if (/^SummonerFlashPerksHextechFlashtraptionV2$/i.test(nk))
    return "/image/SummonerFlashPerksHextechFlashtraptionV2.png";
  // Exact 'SummonerSmite' should use DDragon default (no local mapping)
  if (/^SummonerSmite$/i.test(nk)) return null;

  // Specific known variants
  if (/^S5_SummonerSmitePlayerGanker$/i.test(nk))
    return "/image/Unleashed_Smite.png";
  // Also handle the normalized key without the S5_ prefix (some upstream code strips the S\d+_ prefix)
  if (/^SummonerSmitePlayerGanker$/i.test(nk))
    return "/image/Unleashed_Smite.png";
  if (/^SummonerSmiteAvatarUtility$/i.test(nk))
    return "/image/Gustwalker's_Gait_buff.png";
  if (/^SummonerSmiteAvatarOffensive$/i.test(nk))
    return "/image/Scorchclaw's_Slash_buff.png";

  // Any other SummonerSmiteAvatar... variants -> Mosstomper's Courage
  if (/^SummonerSmiteAvatar/i.test(nk))
    return "/image/Mosstomper's_Courage_buff.png";

  // If key starts with 'SummonerSmite' followed by a suffix (written together),
  // use the suffix as the image filename (user asked to keep it joined).
  const m = nk.match(/^SummonerSmite(.+)$/i);
  if (m && m[1]) {
    let suffix = m[1];
    // sanitize: remove leading/trailing non-printable whitespace and any file extension
    suffix = suffix.replace(/\.(png|jpg|jpeg)$/i, "").trim();
    // ensure path uses forward slashes and begins with /image/
    let p = `/image/${suffix}.png`;
    p = p.replace(/\\/g, "/");
    if (!p.startsWith("/")) p = "/" + p;
    return p;
  }

  // Fallback for other smite-like keys that don't match above: return generic Mosstomper path
  if (/Summon?er?Smite/i.test(nk))
    return "/image/Mosstomper's_Courage_buff.png";

  return null;
}

function ddragonPerkUrl(id) {
  if (!id && id !== 0) return "";
  const n = Number(id);
  if (!Number.isFinite(n)) return "";
  return `${PERK_IMG_BASE}/perk/${n}.png`;
}

// Infer rune path name from a perk id using its 100-bucket (8xxx ranges)
function inferRunePathFromPerkId(idOrObj) {
  // Accept either a numeric id, numeric string, or an object { id }
  let id = idOrObj;
  // If an object is provided, allow using its name to detect special cases
  if (idOrObj && typeof idOrObj === "object") {
    const name = idOrObj.name ?? idOrObj.displayName ?? null;
    if (typeof name === "string") {
      // Per your instruction: any "Legend" keystone -> Precision path
      if (/legend/i.test(name)) return "Precision";
      // Common perk names that clearly belong to Precision path
      if (
        /(triumph|press the attack|pressTheAttack|conqueror|lethal tempo|lethaltenpo|fleet footwork|fleetfootwork|presence of mind|presenceOfMind|coup de grace|coupDeGrace|overkill|Absorb Life|Last Stand)/i.test(
          name
        )
      )
        return "Precision";
      // Domination keywords
      if (
        /(electrocute|dark harvest|predator|sudden impact|cheap shot|taste of blood|eyeball collection|ravenous hunter|ingenious hunter|relentless hunter)/i.test(
          name
        )
      )
        return "Domination";
      // Sorcery keywords
      if (
        /(arcane comet|scorch|phase rush|manaflow|gathering storm|transcendence|aery)/i.test(
          name
        )
      )
        return "Sorcery";
      // Inspiration keywords
      if (
        /(kleptomancy|unsealed spellbook|magical footwear|cosmic insight|perfect timing|hextech flashtraption|biscuit delivery)/i.test(
          name
        )
      )
        return "Whimsy";
      // Resolve keywords
      if (
        /(grasp of the undying|bone plating|second wind|revitalize|font of life|conditioning|demolish|iron skin|mirror shell|veteran aftershock)/i.test(
          name
        )
      )
        return "Resolve";
    }
    id = idOrObj.id ?? idOrObj.key ?? null;
  }
  // If caller passed a plain string like 'triumph' or 'PressTheAttack', try to map names directly
  if (typeof idOrObj === "string") {
    const s = idOrObj.trim();
    if (s.length === 0) return null;
    // try keyword mapping on the string value
    if (
      /(triumph|press the attack|presstheattack|conqueror|lethal tempo|fleet footwork|presence of mind|coup de grace)/i.test(
        s
      )
    )
      return "Precision";
    if (
      /(electrocute|dark harvest|predator|sudden impact|cheap shot|taste of blood)/i.test(
        s
      )
    )
      return "Domination";
    if (
      /(arcane comet|scorch|phase rush|manaflow|gathering storm|aery|transcendence)/i.test(
        s
      )
    )
      return "Sorcery";
    if (
      /(kleptomancy|unsealed spellbook|magical footwear|cosmic insight|perfect timing)/i.test(
        s
      )
    )
      return "Whimsy";
    if (
      /(grasp of the undying|bone plating|second wind|revitalize|font of life|conditioning)/i.test(
        s
      )
    )
      return "Resolve";
  }
  const n = Number(id);
  if (!Number.isFinite(n)) return null;
  const bucket = Math.floor(n / 100) * 100;
  switch (bucket) {
    case 8000:
      return "Precision";
    case 8100:
      return "Domination";
    case 8200:
      return "Sorcery";
    case 8300:
      // Riot calls this Inspiration; user provided 'Whimsy' for filename
      return "Whimsy";
    case 8400:
      return "Resolve";
    default:
      return null;
  }
}

function runePathImageSrc(pathName) {
  if (!pathName) return "";
  const map = {
    Domination: { code: 7200, name: "Domination" },
    Precision: { code: 7201, name: "Precision" },
    Sorcery: { code: 7202, name: "Sorcery" },
    Whimsy: { code: 7203, name: "Whimsy" },
    Resolve: { code: 7204, name: "Resolve" },
  };
  const m = map[pathName];
  if (!m) return "";
  return `/image/${m.code}_${m.name}.png`;
}

// Extract perks array from various possible player shapes
function extractPerksArray(p) {
  if (!p) return [];
  if (Array.isArray(p.perks)) return p.perks;
  if (Array.isArray(p.perksIds)) return p.perksIds;
  if (Array.isArray(p.runes)) return p.runes;
  if (Array.isArray(p?.runes?.perks)) return p.runes.perks;
  if (Array.isArray(p?.runes?.ids)) return p.runes.ids;
  return [];
}

// Column showing keystone (perks[0]) and path icon (from perks[4]) like the screenshot
function RuneColumn({ perks, size = 20 }) {
  const dim = `${size}px`;
  const raw0 = Array.isArray(perks) ? perks[0] : null;
  const raw4 = Array.isArray(perks) ? perks[4] : null;
  // topSrc: prefer provided iconPath if available, otherwise use ddragon perk url
  let topSrc = "";
  if (raw0) {
    // Build a PascalCase name from the perk's name/displayName (e.g. "Hail of Blades" -> "HailOfBlades")
    const extractName = (r) => {
      if (!r) return "";
      if (typeof r === "string") return r;
      if (typeof r === "object")
        return r.name || r.displayName || r.iconPath || r.id || "";
      return String(r);
    };
    try {
      let nm = extractName(raw0) || "";
      nm = String(nm)
        .replace(/\.(png|jpg|jpeg)$/i, "")
        .trim();
      const parts = nm.split(/[^a-zA-Z0-9]+/).filter(Boolean);
      const pascal = parts
        .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
        .join("");
      if (pascal) topSrc = `/image/${pascal}.png`;
      else if (typeof raw0 === "object" && raw0.iconPath)
        topSrc = resolveAsset(raw0.iconPath);
      else if (typeof raw0 === "object" && raw0.id)
        topSrc = ddragonPerkUrl(raw0.id);
      else topSrc = ddragonPerkUrl(raw0);
    } catch (err) {
      if (typeof raw0 === "object" && raw0.iconPath)
        topSrc = resolveAsset(raw0.iconPath);
      else if (typeof raw0 === "object" && raw0.id)
        topSrc = ddragonPerkUrl(raw0.id);
      else topSrc = ddragonPerkUrl(raw0);
    }
  }
  const pathName = inferRunePathFromPerkId(raw4);
  const bottomSrc = runePathImageSrc(pathName);

  const Img = ({ src, alt }) => (
    <img
      src={src}
      alt={alt}
      className="w-full h-full object-contain"
      onError={(e) => {
        try {
          e.currentTarget.onerror = null;
        } catch (err) {}
      }}
    />
  );

  return (
    <div className="flex flex-col gap-x-1 items-center mr-[4px]">
      <div style={{ width: dim, height: dim }}>
        {topSrc ? (
          <Img src={topSrc} alt="keystone" />
        ) : (
          <div className="w-full h-full bg-gray-700 rounded-sm" />
        )}
      </div>
      <div style={{ width: 15, height: 15 }}>
        {bottomSrc ? (
          <Img src={bottomSrc} alt="rune-path" />
        ) : (
          <div className="w-full h-full bg-gray-700 rounded-sm" />
        )}
      </div>
    </div>
  );
}

// Return two spell objects in order [D, F]. Each object: { key, cd, total }
function getSpellObjects(p) {
  if (!p) return [null, null];

  // prefer explicit fields spellD/spellF which may be key strings
  const dKey = p.spellD ?? p.d ?? null;
  const fKey = p.spellF ?? p.f ?? null;

  // helper to extract key + cooldown from a variety of shapes
  const extractFromObj = (o) => {
    if (!o) return { key: null, cd: null, total: null, asset: null };
    // Prefer `displayName` (matches your DataIngame.json) for the DDragon spell key
    // Fallback to asset/spellName/identifier if displayName is missing
    let key =
      o?.displayName ||
      o?.assets?.spellName ||
      o?.rawName ||
      o?.name ||
      o?.identifier ||
      o?.id ||
      o?.key ||
      null;
    if (typeof key === "string") key = key.replace(/\.(png|jpg|jpeg)$/i, "");

    // Normalize known variants to DDragon-friendly names
    const normalizeSpellKey = (s) => {
      if (!s) return s;
      let t = String(s);
      // common upstream prefixes like S12_, S5_, etc. remove them
      t = t.replace(/^S\d+_/, "");
      // map teleport upgrade variants to canonical SummonerTeleport
      if (
        /summonerteleport|summonerteleportupgrade|unleashed_teleport_new/i.test(
          t
        )
      )
        return "SummonerTeleport";
      return t;
    };

    key = normalizeSpellKey(key);

    // cooldown fields: prefer remaining and total when available
    let remaining = null;
    if (o.cooldownRemaining != null) remaining = Number(o.cooldownRemaining);
    else if (o.cooldownRemainingMs != null)
      remaining = Number(o.cooldownRemainingMs) / 1000;
    else if (o.cooldown != null) remaining = Number(o.cooldown);
    else if (o.cooldownMs != null) remaining = Number(o.cooldownMs) / 1000;

    let total = null;
    if (o.totalCooldown != null) total = Number(o.totalCooldown);
    else if (o.cooldownTotal != null) total = Number(o.cooldownTotal);
    else if (o.maxCooldown != null) total = Number(o.maxCooldown);
    else if (o.baseCooldown != null) total = Number(o.baseCooldown);

    // try to extract local asset path (cache/game/...) if present
    const asset =
      o?.assets?.iconAsset ||
      o?.assets?.icon ||
      o?.iconPath ||
      o?.assets?.iconName ||
      o?.assetUrl ||
      o?.asset ||
      null;

    const cd = Number.isNaN(remaining) ? null : remaining;
    const ttl = Number.isNaN(total) ? null : total;
    return { key: key ?? null, cd: cd, total: ttl, asset: asset ?? null };
  };

  // 1) If abilities array exists (this is how DataIngame.json provides spells), use it
  const abilitiesArr = Array.isArray(p.abilities) ? p.abilities : null;
  let d = null;
  let f = null;
  if (abilitiesArr) {
    for (const a of abilitiesArr) {
      const slot = a?.slot ?? a?.castSlot ?? null;
      const obj = extractFromObj(a);
      if (slot === "D" || slot === "d") {
        d = obj;
        continue;
      }
      if (slot === "F" || slot === "f") {
        f = obj;
        continue;
      }

      // If the slot wasn't explicitly D/F, detect common summoner spell ids/names
      // and prefer them for F if not already set.
      const idLower = String(obj.key ?? "").toLowerCase();
      if (
        !f &&
        /summoner.*(heal|ignite|smite|barrier|haste|exhaust|teleport|ghost)/.test(
          idLower
        )
      ) {
        f = obj;
      }
    }
  }

  // 2) fallback: look at p.summonerSpells / p.spells arrays if present
  const spellsArr = Array.isArray(p.summonerSpells)
    ? p.summonerSpells
    : Array.isArray(p.spells)
    ? p.spells
    : null;
  if (spellsArr) {
    for (const s of spellsArr) {
      const slot = s?.slot ?? s?.castSlot ?? null;
      const obj = extractFromObj(s);
      if (slot === "D" || slot === "d" || slot === 0) d = d || obj;
      else if (slot === "F" || slot === "f" || slot === 1) f = f || obj;
    }
  }

  // 3) fallback to simple explicit keys
  if (!d) d = { key: dKey ?? null, cd: null, total: null, asset: null };
  if (!f) f = { key: fKey ?? null, cd: null, total: null, asset: null };

  return [d, f];
}

// Extract ultimate (R) object: { key, cd, total, asset }
function getUltimateObject(p) {
  if (!p) return { key: null, cd: null, total: null, asset: null };

  // local helper (copy of extractFromObj logic used above)
  const extractFromObj = (o) => {
    if (!o) return { key: null, cd: null, total: null, asset: null };
    let key =
      o?.displayName ||
      o?.assets?.spellName ||
      o?.rawName ||
      o?.name ||
      o?.identifier ||
      o?.id ||
      o?.key ||
      null;
    if (typeof key === "string") key = key.replace(/\.(png|jpg|jpeg)$/i, "");

    let remaining = null;
    if (o.cooldownRemaining != null) remaining = Number(o.cooldownRemaining);
    else if (o.cooldownRemainingMs != null)
      remaining = Number(o.cooldownRemainingMs) / 1000;
    else if (o.cooldown != null) remaining = Number(o.cooldown);
    else if (o.cooldownMs != null) remaining = Number(o.cooldownMs) / 1000;

    let total = null;
    if (o.totalCooldown != null) total = Number(o.totalCooldown);
    else if (o.cooldownTotal != null) total = Number(o.cooldownTotal);
    else if (o.maxCooldown != null) total = Number(o.maxCooldown);
    else if (o.baseCooldown != null) total = Number(o.baseCooldown);

    const asset =
      o?.assets?.iconAsset ||
      o?.assets?.icon ||
      o?.iconPath ||
      o?.assets?.iconName ||
      o?.assetUrl ||
      o?.asset ||
      null;

    const cd = Number.isNaN(remaining) ? null : remaining;
    const ttl = Number.isNaN(total) ? null : total;
    return { key: key ?? null, cd: cd, total: ttl, asset: asset ?? null };
  };

  // Prefer abilities array and find slot 'R'
  if (Array.isArray(p?.abilities)) {
    for (const a of p.abilities) {
      const slot = a?.slot ?? a?.castSlot ?? a?.abilitySlot ?? null;
      if (slot === "R" || slot === "r" || slot === 3) {
        return extractFromObj(a);
      }
      // some feeds mark ultimate via type
      if (
        (a?.type && /ult/i.test(String(a.type))) ||
        /ultimate/i.test(String(a?.name || a?.displayName || ""))
      ) {
        return extractFromObj(a);
      }
    }
  }

  // Fallback: common fields
  if (p.ultimate && typeof p.ultimate === "object")
    return extractFromObj(p.ultimate);
  if (p.ult && typeof p.ult === "object") return extractFromObj(p.ult);

  // If string-like key only
  const k =
    typeof p.ultimate === "string"
      ? p.ultimate
      : typeof p.ult === "string"
      ? p.ult
      : null;
  return { key: k, cd: null, total: null, asset: null };
}

// Build fixed 7-slot array of item ids according to item.slot in feed (slots 0..6).
function buildItemSlots(p) {
  // Return array of 7 slot descriptors: { id?: number|string, src?: string } or null
  const slots = new Array(7).fill(null);
  if (!p) return slots;

  // Helper to set slot safely (use provided slot index if valid, otherwise first empty)
  const setSlot = (idx, value) => {
    if (idx != null && !isNaN(idx) && idx >= 0 && idx <= 6) {
      slots[idx] = value;
      return;
    }
    for (let i = 0; i < 7; i++) {
      if (!slots[i]) {
        slots[i] = value;
        return;
      }
    }
  };

  // Normalize many possible item sources
  let items = null;
  if (Array.isArray(p.items)) items = p.items;
  else if (p.items && typeof p.items === "object") {
    // object with numeric keys or nested structure
    const vals = Object.values(p.items);
    if (vals.length > 0) items = vals;
  }

  // support fields item0..item6 or item_0 names
  if (!items) {
    const maybe = [];
    for (let i = 0; i < 7; i++) {
      const k1 = `item${i}`;
      const k2 = `item_${i}`;
      if (p[k1] != null) maybe.push({ id: p[k1] });
      else if (p[k2] != null) maybe.push({ id: p[k2] });
    }
    if (maybe.length > 0) items = maybe;
  }

  if (!items) items = [];

  for (const it of items) {
    if (it == null) continue;
    // determine slot index if provided on the item object
    let s = null;
    if (typeof it === "object") {
      if (Number.isFinite(it.slot)) s = Number(it.slot);
      else if (it.slotName && !isNaN(Number(it.slotName)))
        s = Number(it.slotName);
    }

    // Extract id and asset
    let id = null;
    let src = null;
    if (
      typeof it === "number" ||
      (typeof it === "string" && /^\d+$/.test(it))
    ) {
      id = Number(it);
    } else if (typeof it === "string") {
      // maybe an asset path
      src = resolveAsset(it);
    } else if (typeof it === "object") {
      id = it.id ?? it.itemId ?? it.item ?? it.itemID ?? null;
      src =
        it.assetUrl ??
        it.iconAsset ??
        it.image ??
        it.asset ??
        it.asset_url ??
        null;
      if (typeof src === "string") src = resolveAsset(src);
      // if id is missing but asset contains an id-like filename, try to extract
      if (!id && typeof src === "string") {
        const m = src.match(/item\/(\d+)\.|item_(\d+)\.|item-(\d+)\./);
        if (m) id = Number(m[1] || m[2] || m[3]);
      }
    }

    // Capture extra fields for stacks + cooldown visualization
    let stacks = null;
    let cooldown = null;
    let maxCooldown = null;
    let modifier = null;
    if (typeof it === "object") {
      if (it.stacks != null) stacks = Number(it.stacks);
      if (it.cooldown != null) cooldown = Number(it.cooldown);
      if (it.maxCooldown != null) maxCooldown = Number(it.maxCooldown);
      // capture modifier/overlay path if present in feed (many names possible)
      modifier =
        it.modifierUrl ??
        it.modifier ??
        it.assetModifier ??
        it.overlay ??
        it.modifierPath ??
        null;
      // Some feeds might use remainingCooldown / maxCd naming variants
      if (cooldown == null && it.cooldownRemaining != null)
        cooldown = Number(it.cooldownRemaining);
      if (maxCooldown == null && it.totalCooldown != null)
        maxCooldown = Number(it.totalCooldown);
    }
    const descriptor = {
      id: id ?? null,
      src: src ?? null,
      stacks: Number.isFinite(stacks) ? stacks : null,
      cooldown: Number.isFinite(cooldown) ? cooldown : null,
      maxCooldown: Number.isFinite(maxCooldown) ? maxCooldown : null,
      modifier: typeof modifier === "string" && modifier ? modifier : null,
    };
    // place into slot (support 0..6 directly)
    let idx = null;
    if (s !== null) idx = Math.max(0, Math.min(6, s));
    setSlot(idx, descriptor);
  }

  return slots;
}

function collectSummonerSpells(p) {
  if (!p) return [];
  let keys = [];
  if (Array.isArray(p.summonerSpells)) {
    keys = p.summonerSpells
      .map((s) => s?.rawName || s?.name || s?.id)
      .filter(Boolean);
  }
  if (keys.length === 0 && Array.isArray(p.spells)) {
    keys = p.spells.map((s) => s?.rawName || s?.name || s?.id).filter(Boolean);
  }
  if (keys.length === 0) {
    const cands = [p.spellD, p.spellF, p.d, p.f];
    keys = cands.filter(Boolean);
  }
  return keys.slice(0, 2);
}

// Spell icon with radial cooldown overlay (clockwise, starting from 12 o'clock)
// rounded: 'sm' (default square-ish) or 'full' (circle)
function SpellIcon({
  src,
  remaining,
  total,
  alt = "spell",
  size = 20,
  rounded = "sm",
  showRingWhenEmpty = false,
  mode = "ring", // 'ring' (default) or 'wedge' (conic fill)
}) {
  const hasCd =
    remaining != null &&
    total != null &&
    Number(total) > 0 &&
    Number(remaining) >= 0;
  const r = Number(remaining || 0);
  const t = Number(total || 0);
  // We want: just-used -> fully dark; then dark area shrinks as it refreshes.
  // So use remaining fraction directly (1 at start, 0 when ready)
  const remainingFrac = hasCd ? Math.max(0, Math.min(1, r / t)) : 0;
  const filledFrac = hasCd ? Math.max(0, Math.min(1, 1 - remainingFrac)) : 0; // light (recovered) portion
  const dim = `${size}px`;
  const radius = size / 2 - 2; // padding for stroke
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - remainingFrac);
  const roundedClass = rounded === "full" ? "rounded-full" : "";
  return (
    <div
      className={`relative ${roundedClass} overflow-hidden`}
      style={{ width: dim, height: dim }}
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          className="w-full h-full object-contain"
          onError={(e) => {
            try {
              e.currentTarget.onerror = null;
            } catch (err) {}
          }}
        />
      ) : showRingWhenEmpty ? (
        <div
          className={`w-full h-full ${roundedClass} border border-white/70 bg-transparent`}
        />
      ) : (
        <div className={`w-full h-full bg-gray-700 ${roundedClass}`} />
      )}
      {hasCd && r > 0 ? (
        mode === "wedge" ? (
          <div
            className={`absolute inset-0 z-10 ${roundedClass}`}
            style={
              remainingFrac >= 0.999
                ? {
                    backgroundColor: "rgba(0,0,0,0.75)",
                    transition: "background-color 0.25s linear",
                    pointerEvents: "none",
                  }
                : {
                    // Light recovers clockwise; rely on env's 0deg at 12h
                    backgroundImage: `conic-gradient(rgba(0,0,0,0) 0deg ${
                      filledFrac * 360
                    }deg, rgba(0,0,0,0.75) ${filledFrac * 360}deg 360deg)`,
                    transition: "background-image 0.25s linear",
                    pointerEvents: "none",
                  }
            }
          />
        ) : (
          <svg
            className="absolute inset-0 z-10 pointer-events-none"
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            style={{ transform: "rotate(-90deg)" }}
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke="rgba(0,0,0,0.75)"
              strokeWidth={2}
              fill="transparent"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-[stroke-dashoffset] duration-500 ease-linear"
            />
          </svg>
        )
      ) : null}
    </div>
  );
}

// ItemIcon with optional stack badge and smooth cooldown wedge
function ItemIcon({ item, slotIndex, size = 22, showStacks = true }) {
  const dim = `${size}px`;
  const id = item?.id;
  const stacks = item?.stacks;
  const modifierRaw =
    item?.modifier ??
    item?.modifierUrl ??
    item?.modifierPath ??
    item?.assetModifier ??
    item?.overlay ??
    null;
  // Cooldown smoothing: when cooldown + maxCooldown provided (>0), animate locally until next prop update.
  const initialRemaining = item?.cooldown;
  const total = item?.maxCooldown;
  const [remaining, setRemaining] = useState(initialRemaining);
  const deadlineRef = useRef(null);
  useEffect(() => {
    if (
      initialRemaining != null &&
      total != null &&
      Number(initialRemaining) > 0 &&
      Number(total) > 0
    ) {
      const now = Date.now();
      const target = now + Number(initialRemaining) * 1000;
      if (!deadlineRef.current) {
        deadlineRef.current = target;
        setRemaining(Number(initialRemaining));
      } else {
        // Reconcile with existing deadline (snap if big difference, else gently shift)
        const diff = target - deadlineRef.current;
        const abs = Math.abs(diff);
        if (abs > 1200 || diff < -300)
          deadlineRef.current = target; // snap earlier or large jump
        else if (diff > 300) deadlineRef.current += diff * 0.5; // extend gradually
      }
    } else {
      deadlineRef.current = null;
      setRemaining(null);
    }
  }, [initialRemaining, total]);

  useEffect(() => {
    if (!deadlineRef.current) return;
    const interval = setInterval(() => {
      const leftMs = Math.max(0, (deadlineRef.current || 0) - Date.now());
      const leftSec = leftMs / 1000;
      setRemaining(leftSec > 0 ? leftSec : 0);
      if (leftSec <= 0) {
        clearInterval(interval);
        deadlineRef.current = null;
      }
    }, 100);
    return () => clearInterval(interval);
  }, [deadlineRef.current]);

  const hasCd =
    remaining != null &&
    total != null &&
    Number(total) > 0 &&
    Number(remaining) >= 0;
  const r = Number(remaining || 0);
  const t = Number(total || 0);
  const remainingFrac = hasCd ? Math.max(0, Math.min(1, r / t)) : 0; // 1 at start (just used), 0 when ready
  const filledFrac = hasCd ? Math.max(0, Math.min(1, 1 - remainingFrac)) : 0;

  return (
    <div className="w-[22px] h-[22px] relative">
      {id != null ? (
        <img
          src={ddragonItemUrl(id)}
          alt={`item-${id}`}
          className="w-[22px] h-[22px] object-contain"
          onError={(e) => {
            try {
              e.currentTarget.onerror = null;
            } catch (_) {}
          }}
        />
      ) : (
        <div className="w-[22px] h-[22px]" />
      )}
      {/* Overlay modifier/border (when feed provides a modifier/tex path). */}
      {typeof modifierRaw === "string" && modifierRaw
        ? (() => {
            try {
              const s = String(modifierRaw).replace(/\\/g, "/");
              const parts = s.split("/");
              let name = parts[parts.length - 1] || s;
              name = name.replace(/\.(tex|dds|png|jpg|jpeg)$/i, "");
              const overlaySrc = `/image/${name}.png`;
              return (
                <img
                  src={overlaySrc}
                  alt={`modifier-${name}`}
                  className="absolute inset-0 z-5 w-full h-full object-contain pointer-events-none"
                  onError={(e) => {
                    try {
                      e.currentTarget.onerror = null;
                      e.currentTarget.style.display = "none";
                    } catch (_) {}
                  }}
                />
              );
            } catch (err) {
              return null;
            }
          })()
        : null}
      {/* Cooldown wedge overlay */}
      {hasCd && r > 0 ? (
        <div
          className="absolute inset-0 z-10"
          style={
            remainingFrac >= 0.999
              ? {
                  backgroundColor: "rgba(0,0,0,0.75)",
                  pointerEvents: "none",
                }
              : {
                  // Light recovers clockwise; rely on env's 0deg at 12h
                  backgroundImage: `conic-gradient(rgba(0,0,0,0) 0deg ${
                    filledFrac * 360
                  }deg, rgba(0,0,0,0.75) ${filledFrac * 360}deg 360deg)`,
                  transition: "background-image 0.1s linear",
                  pointerEvents: "none",
                }
          }
        />
      ) : null}
      {/* Stack badge: only show when stacks is a natural integer > 0
          (this ensures we only display for wards, jungle items, or other items
           that report integer stack counts). */}
      {showStacks &&
      stacks != null &&
      Number.isFinite(Number(stacks)) &&
      Number.isInteger(Number(stacks)) &&
      Number(stacks) > 0 ? (
        <div
          className="absolute -bottom-[4px] left-1/2 -translate-x-1/2 z-20 px-[2px] py-[0px] text-white text-[10px] leading-none font-semibold pointer-events-none"
          style={{
            textShadow:
              "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000",
          }}
        >
          {Number(stacks)}
        </div>
      ) : null}
    </div>
  );
}

// PlayerRow supports left (default) and right (mirrored) layouts.
function PlayerRow({ p, isRight = false }) {
  const name =
    p?.displayNameOverride ?? p?.playerName ?? p?.name ?? p?.summonerName ?? "";
  const level = p?.level ?? "";
  const k = p?.kills ?? 0;
  const d = p?.deaths ?? 0;
  const a = p?.assists ?? 0;
  const cs = p?.creepScore ?? p?.cs ?? p?.stats?.cs ?? "";
  // Track level up animation (show new level centered for 3s)
  const [levelFlash, setLevelFlash] = useState(null);
  const prevLevelRef = useRef(Number(level) || 0);
  // Vision score: ưu tiên top-level; nếu KHÔNG có (null/undefined) thì mới thử vài fallback cùng cấp dữ liệu
  const vsTop = p?.visionScore;
  let vs = vsTop;
  if (vs == null) {
    // chỉ chạy khi thiếu trường top-level
    const alt1 = p?.stats?.visionScore;
    const alt2 =
      p?.vision && (typeof p.vision === "number" ? p.vision : p?.vision?.score);
    // fallback trinket slot 6 stats[7] CHỈ khi vs không có trong feed
    let alt3 = null;
    try {
      if (Array.isArray(p?.items)) {
        const it6 = p.items.find((it) => Number(it?.slot) === 6);
        const statsArr = Array.isArray(it6?.stats) ? it6.stats : null;
        if (statsArr && Number(statsArr[7]) > 0) alt3 = Number(statsArr[7]);
      }
    } catch (_) {}
    vs = alt1 ?? alt2 ?? alt3 ?? 0; // nếu tất cả đều không có, hiển thị 0
  }
  // Shutdown: ưu tiên top-level; nếu KHÔNG có (null/undefined) thì mới thử các biến thể tương tự
  const sdTop = p?.shutdown;
  const shutdownVal =
    sdTop ??
    p?.stats?.shutdown ??
    p?.shutdownGold ??
    p?.stats?.shutdownGold ??
    p?.shutdownValue ??
    (p?.shutdown && p.shutdown.value) ??
    0;

  // Build local-only champion icon candidates (prefer square, then tile). No external fetches.
  // Force champion icon to always use DataDragon (square) ignoring local feed paths
  const champKey = championNameFromPlayer(p);
  const initialChampSrc = champKey ? ddragonChampionUrl(champKey) : "";

  // Debug logs removed
  const spellKeys = collectSummonerSpells(p);
  const hpPct = getHealthPercent(p);
  const resPct = getResourcePercent(p);
  const xpPct = getExperiencePercent(p);
  // Debug: log raw and computed bar values once per render for this player
  try {
    if (p && typeof p === "object") {
      console.log(
        "[Bars] Player=",
        name,
        "level=",
        level,
        "HP=",
        p?.health?.current,
        "/",
        p?.health?.max,
        "hpPct=",
        hpPct,
        "Resource=",
        p?.resource?.current,
        "/",
        p?.resource?.max,
        "resPct=",
        resPct,
        "XP cur=",
        p?.experience?.current,
        "prev=",
        p?.experience?.previousLevel,
        "next=",
        p?.experience?.nextLevel,
        "xpPct=",
        xpPct
      );
    }
  } catch (_) {}
  // Respawn state
  const resp = Number(p?.timeToRespawn ?? 0);
  const isDead = (hpPct != null && Number(hpPct) <= 0) || resp > 0;

  // Precise countdown synced to WSS but smoothed between updates
  const [respShown, setRespShown] = useState(null);
  const respDeadlineRef = useRef(null);
  const respIntervalRef = useRef(null);

  useEffect(() => {
    // If not dead, clear everything
    if (!isDead || resp <= 0) {
      if (respIntervalRef.current) {
        clearInterval(respIntervalRef.current);
        respIntervalRef.current = null;
      }
      respDeadlineRef.current = null;
      setRespShown(null);
      return;
    }

    // Compute target deadline from latest WSS value
    const target = Date.now() + Number(resp) * 1000;
    if (respDeadlineRef.current == null) {
      // first time: initialize
      respDeadlineRef.current = target;
      setRespShown(Math.ceil(Number(resp)));
    } else {
      // Smoothly reconcile with incoming target to avoid jitter
      const diff = target - respDeadlineRef.current; // ms
      const abs = Math.abs(diff);
      // If server says sooner or jump is large, snap to target
      if (diff < -300 || abs > 1200) {
        respDeadlineRef.current = target;
      } else if (diff > 300) {
        // Server says a bit longer: extend gently (low-pass)
        respDeadlineRef.current += diff * 0.5; // adjust half the gap
      }
    }

    // Start interval once; keep running while dead
    if (!respIntervalRef.current) {
      respIntervalRef.current = setInterval(() => {
        const leftMs = Math.max(0, (respDeadlineRef.current || 0) - Date.now());
        const leftSec = Math.ceil(leftMs / 1000);
        setRespShown(leftSec > 0 ? leftSec : 0);
        if (leftSec <= 0) {
          clearInterval(respIntervalRef.current);
          respIntervalRef.current = null;
        }
      }, 250);
    }

    return () => {
      // Cleanup on unmount only; do not clear on every prop update
    };
  }, [resp, isDead]);

  // Detect level up and trigger a 3s flash overlay with the new level
  useEffect(() => {
    const cur = Number(level) || 0;
    const prev = Number(prevLevelRef.current) || 0;
    if (cur > prev) {
      setLevelFlash(cur);
      const t = setTimeout(() => setLevelFlash(null), 3000);
      prevLevelRef.current = cur;
      return () => clearTimeout(t);
    }
    // keep ref in sync
    prevLevelRef.current = cur;
  }, [level]);
  // Extract D/F spell objects (key + cooldown)
  const [dSpellObj, fSpellObj] = getSpellObjects(p);
  // Extract Ultimate (R)
  const ultObj = getUltimateObject(p);
  // Determine whether the ultimate has been learned/leveled (various feeds use different fields)
  let ultLearned = false;
  try {
    if (Array.isArray(p?.abilities)) {
      for (const a of p.abilities) {
        const slot = a?.slot ?? a?.castSlot ?? a?.abilitySlot ?? null;
        if (slot === "R" || slot === "r" || slot === 3) {
          const lvl =
            a?.level ??
            a?.currentRank ??
            a?.rank ??
            a?.abilityLevel ??
            a?.points ??
            a?.pointsSpent ??
            {
              /* Level-up flash overlay: show new level centered for 3s with pop/fade animation */
            };
          {
            levelFlash != null ? (
              <>
                <style>
                  {`
            @keyframes hudLevelPop {
              0% { transform: scale(1.6); opacity: 0; }
              10% { opacity: 1; }
              60% { transform: scale(1.0); opacity: 1; }
              100% { opacity: 0; }
            }
          `}
                </style>
                <div className="absolute inset-0 z-[10002] flex items-center justify-center bg-black">
                  <span
                    className="text-white font-extrabold"
                    style={{
                      fontSize: 16,
                      animation: "hudLevelPop 3s ease-in-out forwards",
                    }}
                  >
                    {levelFlash}
                  </span>
                </div>
              </>
            ) : null;
          }
          null;
          const learned = a?.isLearned ?? a?.learned ?? null;
          if (
            (typeof lvl === "number" && lvl > 0) ||
            (typeof lvl === "string" && Number(lvl) > 0) ||
            learned === true
          ) {
            ultLearned = true;
          }
          break;
        }
      }
    }
    if (!ultLearned) {
      const altLvl =
        p?.ultLevel ??
        p?.ultimateLevel ??
        p?.rLevel ??
        p?.ultimate?.level ??
        p?.ult?.level ??
        null;
      if (
        (typeof altLvl === "number" && altLvl > 0) ||
        (typeof altLvl === "string" && Number(altLvl) > 0)
      )
        ultLearned = true;
    }
  } catch (err) {}
  // Ultimate icon: prefer DataDragon champion ability icon (e.g., NasusR). If not learned, show ring only.
  const ultShowImage = ultLearned && !!(ultObj && (ultObj.key || ultObj.asset));
  // Only provide the image src when the ultimate has at least level 1; otherwise keep empty to render border ring only
  // Special-case mapping: if the ultimate key indicates the 'Guide' variant of Hallucinate,
  // use the Full variant image instead so visuals match other abilities.
  let ultSrc = "";
  if (ultShowImage && ultObj?.key) {
    try {
      const k = String(ultObj.key || "");
      // Normalize known ultimate key variants to canonical spell keys.
      // User-request: map Leblanc ultimate variants (LeblancRW, LeblancRQ, LeblancRP, LeblancRE)
      // to their base ability icons (LeblancW, LeblancQ, LeblancP, LeblancE).
      let mapped = k;
      try {
        // Strip any file extension and whitespace
        mapped = mapped.replace(/\.(png|jpg|jpeg)$/i, "").trim();
      } catch (_) {}
      // Leblanc R-variants -> base ability (e.g., LeblancRW -> LeblancW)
      mapped = mapped.replace(/LeblancR([WQPE])/i, "Leblanc$1");
      // Keep special-case for Hallucinate guide variant
      if (/hallucinateguide/i.test(k)) mapped = "HallucinateFull";
      // Special-case: if ultimate key is XerathRMissileWrapper, prefer local asset
      if (/^XerathRMissileWrapper$/i.test(mapped)) {
        ultSrc = resolveAsset("/image/XerathRMissileWrapper.png");
      } else {
        ultSrc = ddragonSpellUrl(mapped);
      }
    } catch (err) {
      ultSrc = ddragonSpellUrl(ultObj.key);
    }
  }
  const ultShowRing = !ultLearned;
  // Debug logs removed

  // compute item slots once
  const slots = buildItemSlots(p);

  // Prepare rounded display values for VS and shutdown
  const vsNum = vs !== null && vs !== undefined && vs !== "" ? Number(vs) : NaN;
  const vsRounded = Number.isFinite(vsNum) ? Math.round(vsNum) : "";
  const shutdownNum = shutdownVal != null ? Number(shutdownVal) : NaN;
  const shutdownRounded = Number.isFinite(shutdownNum)
    ? Math.round(shutdownNum)
    : null;

  // Debug logs removed

  // Order item slots visually:
  // - Left team (isRight=false): 6,5,4,3,2,1,0 left-to-right
  // - Right team (isRight=true): 0..6 left-to-right
  const slotEntries = slots.map((s, i) => ({ slotIndex: i, slot: s }));
  const orderedSlots = isRight ? slotEntries : slotEntries.slice().reverse();

  // Removed old itemsEl (local or mixed asset logic) replaced by pure DataDragon version below.

  const spellsEl = (() => {
    const dSpell = dSpellObj;
    const fSpell = fSpellObj;
    const renderSpell = (s, slot) => {
      const key = s?.key ?? null;
      const remaining = s?.cd ?? null;
      const total = s?.total ?? null;
      // Use DataDragon summoner/champion spell icon, stable across renders
      // Allow special-case local images for some summoner spells (smite variants, etc.)
      const mapped = key ? mapSummonerSpellImage(key) : null;
      let src = "";
      if (mapped) {
        // If mapped is already an absolute URL, use it. Otherwise resolve via resolveAsset
        src = /^(https?:)?\/\//i.test(mapped) ? mapped : resolveAsset(mapped);
      } else {
        src = key ? ddragonSpellUrl(key) : "";
      }
      return (
        <SpellIcon
          key={slot}
          src={src}
          remaining={remaining}
          total={total}
          alt={`spell-${slot}`}
          size={20}
          mode="wedge"
        />
      );
    };

    return (
      <div className="flex flex-col gap-1 mr-[4px] items-center">
        {renderSpell(dSpell, "D")}
        {renderSpell(fSpell, "F")}
      </div>
    );
  })();

  // Rune column (keystone + path from perks[4])
  const perks = extractPerksArray(p);
  // Debug logs removed

  const runesEl = <RuneColumn perks={perks} />;

  const champEl = (
    <div className="w-[40px] h-[40px] min-w-[32px] bg-gray-700 overflow-hidden relative shrink-0">
      {/* Shutdown badge (xG) on the top edge of the champion image (mirrored by side) */}
      {shutdownVal != null && Number(shutdownVal) > 0 ? (
        <div
          className={`absolute top-[1px] left-1/2 -translate-x-1/2 z-[9999] pointer-events-none`}
        >
          <div
            className="text-[12.5px] leading-none text-yellow-200 font-semibold"
            style={{
              textShadow:
                "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000",
            }}
          >
            {`${Math.round(Number(shutdownVal))}G`}
          </div>
        </div>
      ) : null}
      {initialChampSrc ? (
        <img
          src={initialChampSrc}
          alt="champ"
          className="w-[40px] h-[40px] object-contain"
          onError={(e) => {
            try {
              e.currentTarget.onerror = null;
            } catch (_) {}
          }}
        />
      ) : (
        <div className="w-full h-full bg-gray-600" />
      )}
      {/* stacksData badge: top-right of champion tile (visible if not null) */}
      {p?.stacksData != null ? (
        <div className="absolute bottom-[2px] z-[10000] pointer-events-none">
          <div
            className="text-[10px] font-bold text-white leading-none"
            style={{
              textShadow:
                "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000",
            }}
          >
            {String(Number(p.stacksData))}
          </div>
        </div>
      ) : null}
      {/* If dead, show respawn countdown in the center of champion tile */}
      {isDead && (respShown ?? 0) > 0 ? (
        <div className="absolute inset-0 z-[10001] flex items-center justify-center pointer-events-none">
          <div className="flex items-center justify-center">
            <span
              className="text-white font-extrabold leading-none"
              style={{
                fontSize: 16,
                textShadow:
                  "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000",
              }}
            >
              {respShown}
            </span>
          </div>
        </div>
      ) : null}
      {/* Level-up flash badge: appears briefly when leveling up */}
      {levelFlash != null ? (
        <>
          <style>{`
            @keyframes hudLevelUpPop {
              0% { opacity: 0; }
              15% { opacity: 1; }
              80% { opacity: 1; }
              100% { opacity: 0; }
            }
          `}</style>
          <div
            className="absolute inset-0 z-[10002] flex items-center justify-center pointer-events-none bg-black/85"
            style={{ animation: "hudLevelUpPop 4s ease-in-out forwards" }}
          >
            <span
              className="text-white font-extrabold leading-none"
              style={{
                fontSize: 16,
                textShadow:
                  "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000",
              }}
            >
              {levelFlash}
            </span>
          </div>
        </>
      ) : null}
      {/* Level badge in bottom corner (mirrored by side) */}
      {level != null && level !== "" ? (
        <div
          className={`absolute bottom-[0px] ${
            isRight ? "left-[0px]" : "right-[0px]"
          } px-[2px] py-[1px] z-[9999] pointer-events-none`}
        >
          <div
            className="text-[12px] text-white font-semibold leading-none"
            style={{
              textShadow:
                "1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000",
            }}
          >
            {String(level)}
          </div>
        </div>
      ) : null}
    </div>
  );

  const itemsEl = (
    <div className="flex items-center gap-1">
      {orderedSlots.map(({ slotIndex, slot }) => (
        <div key={slotIndex} className="relative">
          {slotIndex === 6 && vsRounded !== "" ? (
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
              <div className="text-[10px] px-[4px]  text-white  font-semibold">
                {String(vsRounded)}
              </div>
            </div>
          ) : null}
          <ItemIcon
            item={slot}
            slotIndex={slotIndex}
            showStacks={slotIndex !== 6}
          />
        </div>
      ))}
    </div>
  );

  // Name + ultimate icon + XP/HP/Resource bars (restored)
  const healthEl = (
    <div className="flex flex-col gap-y-1">
      <div
        className={`text-[17px] leading-none w-[95px] flex items-center ${
          isRight ? "justify-end" : "justify-start"
        }`}
      >
        {isRight ? (
          ultObj ? (
            <div className="mr-[4px]">
              <SpellIcon
                src={ultSrc}
                remaining={ultObj?.cd}
                total={ultObj?.total}
                alt="ult"
                size={16}
                rounded="full"
                showRingWhenEmpty={ultShowRing}
                mode="wedge"
              />
            </div>
          ) : null
        ) : null}
        <div className="truncate max-w-full">
          <span className="text-[12px] font-bold">{name}</span>
        </div>
        {!isRight ? (
          ultObj ? (
            <div className="ml-[4px]">
              <SpellIcon
                src={ultSrc}
                remaining={ultObj?.cd}
                total={ultObj?.total}
                alt="ult"
                size={16}
                rounded="full"
                showRingWhenEmpty={ultShowRing}
                mode="wedge"
              />
            </div>
          ) : null
        ) : null}
      </div>
      <div
        className={`flex flex-col gap-[3px] w-[95px] ${
          isRight ? "" : "items-start"
        }`}
      >
        <ExperienceBar percent={xpPct} reverse={isRight} />
        <HealthBar percent={hpPct} reverse={isRight} />
        <ResourceBar
          percent={resPct}
          type={p?.resource?.type ?? p?.resourceType}
          reverse={isRight}
        />
      </div>
    </div>
  );

  const kdaEl = (
    <div className="flex flex-col font-bold gap-y-1">
      <div
        className={`text-[14px] leading-none w-[56px] text-yellow-300 ${
          isRight ? "text-left" : "text-right"
        }`}
      >
        {cs}
      </div>
      <div
        className={`text-[14px] leading-none w-[56px]  ${
          isRight ? "text-left" : "text-right"
        }`}
      >
        {k}/{d}/{a}
      </div>
    </div>
  );

  const pieces = [itemsEl, spellsEl, champEl, healthEl, kdaEl];
  // Insert rune column after items and before spells to match screenshot-esque layout
  pieces.splice(1, 0, runesEl);
  const ordered = isRight ? pieces.slice().reverse() : pieces;

  return (
    <div
      className={`flex items-center gap-[6px] h-[44px] ${
        isDead ? "filter grayscale opacity-60" : ""
      }`}
    >
      {ordered.map((el, idx) => (
        <React.Fragment key={idx}>{el}</React.Fragment>
      ))}
    </div>
  );
}

export default function BottomScoreboard({ data }) {
  // Kỳ vọng data từ state.scoreboardBottom hoặc cấu trúc gần giống
  // data = { gameTime, teams: [ { id, name, tag, players: [...] }, { ... } ] }
  const left = data?.teams?.[0];
  const right = data?.teams?.[1];

  // Use build-time team config (frontend/team_config.json)
  const cfgBlue = teamCfg?.blue?.color || "#3b82f6";
  const cfgRed = teamCfg?.red?.color || "#ef4444";

  // Chuẩn hoá danh sách 5 người mỗi đội - hỗ trợ nhiều tên trường khác nhau
  const resolvePlayers = (team) => {
    if (!team) return [];
    return (
      team.players ||
      team.playersList ||
      team.participants ||
      team.roster ||
      team.members ||
      []
    );
  };

  const leftPlayers = (resolvePlayers(left) || []).map((p, i) => ({
    ...p,
    // pick override name from config if present (order: top,jung,mid,adc,sup)
    displayNameOverride: teamCfg?.blue?.players?.[i] ?? null,
  }));
  const rightPlayers = (resolvePlayers(right) || []).map((p, i) => ({
    ...p,
    displayNameOverride: teamCfg?.red?.players?.[i] ?? null,
  }));

  // Helper: robustly extract gold/net worth from various possible player shapes
  const getPlayerGold = (p) => {
    if (!p) return null;
    // Try a list of common fields used by different feeds
    const cand = p.totalGold ?? p?.stats?.gold ?? p?.stats?.netWorth ?? null;
    if (cand == null) return null;
    const n = typeof cand === "number" ? cand : Number(cand);
    return Number.isNaN(n) ? null : n;
  };

  // Build per-row gold diff array for middle column (left - right)
  const goldDiffRows = [0, 1, 2, 3, 4].map((i) => {
    const lg = getPlayerGold(leftPlayers?.[i]) ?? 0;
    const rg = getPlayerGold(rightPlayers?.[i]) ?? 0;
    const diff = Math.round(lg - rg);
    return diff;
  });

  // Format gold like: 1000 => 1k, 1100 => 1k1, 2500 => 2k5, etc.
  const formatGoldCompact = (n) => {
    const v = Math.max(0, Math.round(Math.abs(Number(n) || 0)));
    if (v >= 1000) {
      // Always show one decimal place for thousands and above (e.g., 1.0K, 12.3K)
      // Keep hundreds display for values below 1000.
      const k = Math.floor(v / 1000);
      const h = Math.floor((v % 1000) / 100);
      return `${k}.${h}K`;
    }
    return String(v);
  };

  // A small cell that shows absolute gold diff and a colored side marker for the leading team
  const GoldDiffCell = ({ diff }) => {
    const val = Number(diff) || 0;
    const isZero = val === 0;
    const leadLeft = val > 0; // strictly > 0 for left lead; < 0 for right; 0 => no lead
    const text = formatGoldCompact(diff);
    return (
      <div className="relative w-[48px] h-[44px] flex items-center justify-center">
        {/* side markers like the screenshot */}
        {!isZero && leadLeft ? (
          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0 h-0 border-y-[5px] border-y-transparent border-r-[6px] border-r-white" />
        ) : null}
        {!isZero && !leadLeft ? (
          <span className="absolute right-0 top-1/2 -translate-y-1/2 w-0 h-0 border-y-[5px] border-y-transparent border-l-[6px] border-white" />
        ) : null}
        <div className="text-[14px] font-semibold text-white">{text}</div>
        {/* centered colored bar under the number text (not under the triangle) */}
        {isZero ? (
          <span className="absolute left-1/2 -translate-x-1/2 bottom-[6px] w-full h-[4px] bg-white rounded-sm" />
        ) : leadLeft ? (
          <span
            className="absolute left-1/2 -translate-x-1/2 bottom-[6px] w-full h-[4px] rounded-sm"
            style={{ backgroundColor: cfgBlue }}
          />
        ) : (
          <span
            className="absolute left-1/2 -translate-x-1/2 bottom-[6px] w-full h-[4px] rounded-sm"
            style={{ backgroundColor: cfgRed }}
          />
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2"
      style={{
        bottom: 12,
        width: 1920,
        height: 245,
        pointerEvents: "none",
        overflow: "visible",
      }}
    >
      <div className="mx-auto" style={{ width: 996 }}>
        {/* Thanh nền */}
        <div
          className="bg-[#27233a] backdrop-blur-sm rounded-t-md p-[10px]"
          style={{ pointerEvents: "auto" }}
        >
          <div
            className="grid gap-[20px] text-white items-start"
            style={{ gridTemplateColumns: "auto 40px auto" }}
          >
            {/* Bên trái */}
            <div className="flex flex-col gap-[6px]">
              {[0, 1, 2, 3, 4].map((i) => (
                <PlayerRow key={`l-${i}`} p={leftPlayers[i] ?? null} />
              ))}
            </div>

            {/* Middle: per-row gold difference (left - right) */}
            <div className="flex flex-col gap-[6px] items-center justify-start">
              {[0, 1, 2, 3, 4].map((i) => (
                <GoldDiffCell key={`g-${i}`} diff={goldDiffRows[i]} />
              ))}
            </div>

            {/* Bên phải */}
            <div className="flex flex-col gap-[6px]">
              {[0, 1, 2, 3, 4].map((i) => (
                <PlayerRow key={`r-${i}`} p={rightPlayers[i] ?? null} isRight />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
