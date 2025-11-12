import React from "react";
import teamCfg from "../../team_config.json";

// Simple top scoreboard bar styled like the reference image.
// Data source: state.scoreboard (NOT scoreboardBottom)

const ASSET_BASE = import.meta?.env?.VITE_ASSET_BASE || "";
// Starting angle for conic gradients so the first segment begins exactly at 12 o'clock.
// Keep 0deg here so the gradient's reference aligns at true 12:00 as requested.
const START_ANGLE_DEG = 0; // exact 12 o'clock anchor

function resolveAsset(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${ASSET_BASE}${path.startsWith("/") ? path : "/" + path}`;
}

// Build a sensible logo URL from the config value.
// - If it's already an http(s) URL, return as-is.
// - If it looks like a Google Drive file id (alphanumeric, dash, underscore),
//   return a Drive thumbnail URL without any leading '/'.
// - Otherwise fall back to resolveAsset to treat it as a local asset path.
function buildLogoUrl(value) {
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  // Drive file ids are typically a compact id: letters, numbers, - and _
  if (/^[A-Za-z0-9_\-]+$/.test(value)) {
    return `https://drive.google.com/thumbnail?id=${value}`;
  }
  return resolveAsset(value);
}

function formatGoldCompact(n) {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1000) {
    const sign = v < 0 ? "-" : "";
    const absK = Math.abs(v) / 1000;
    const one = absK.toFixed(1);
    return `${sign}${one}K`;
  }
  return String(Math.round(v));
}

// Format gold difference specifically
function formatGoldDiff(n) {
  const v = Number(n || 0);
  const abs = Math.abs(v);
  const sign = v >= 0 ? "+" : "-";
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}K`;
  if (abs >= 100) return `${sign}${(abs / 1000).toFixed(1)}K`;
  return ``;
}

function formatClock(secs) {
  const t = Math.floor(Number(secs || 0));
  const m = Math.floor(t / 60)
    .toString()
    .padStart(2, "0");
  const s = (t % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function TopScoreboard({ data }) {
  const sb = data || {};
  const teams = Array.isArray(sb?.teams) ? sb.teams : [];
  // Chọn đội trái/phải theo teamId/id bất kể thứ tự (2=BLUE/left, 1=RED/right)
  const toNum = (v) => (v == null ? null : Number(v));
  const getTeamId = (t) => toNum(t?.teamId ?? t?.id ?? t?.team?.id);
  let left = teams.find((t) => getTeamId(t) === 2) || null;
  let right = teams.find((t) => getTeamId(t) === 1 && t !== left) || null;
  if (!left) left = teams[0] || {};
  if (!right) right = teams.find((t) => t !== left) || teams[1] || {};
  const gameTime = sb?.gameTime ?? 0;

  // Use build-time team config (frontend/team_config.json). Prefer config values
  // but fall back to feed values when missing.

  // Prefer config colors/logos when provided, fall back to defaults or feed data
  const cfgBlue = teamCfg?.blue?.color || "#3b82f6";
  const cfgRed = teamCfg?.red?.color || "#ef4444";
  const cfgseedBlue = teamCfg?.blue?.seed;
  const cfgseedRed = teamCfg?.red?.seed;
  const cfgBlueTeamName = teamCfg?.blue?.team || "Team A";
  const cfgRedTeamName = teamCfg?.red?.team || "Team B";
  const leftIconSrc =
    (teamCfg?.blue?.logo ? buildLogoUrl(teamCfg.blue.logo) : null) ||
    resolveAsset(left?.teamIconUrl);
  const rightIconSrc =
    (teamCfg?.red?.logo ? buildLogoUrl(teamCfg.red.logo) : null) ||
    resolveAsset(right?.teamIconUrl);

  const leftGold = Number(left?.gold || 0);
  const rightGold = Number(right?.gold || 0);
  const goldDiff = leftGold - rightGold;

  // Feats of strength helpers
  const featTypes = ["objective", "tower", "kill"];
  const leftFeats = left?.featsOfStrength || {};
  const rightFeats = right?.featsOfStrength || {};
  const leftCompletedCount = featTypes.reduce(
    (acc, t) => acc + (leftFeats?.[t]?.isCompleted ? 1 : 0),
    0
  );
  const rightCompletedCount = featTypes.reduce(
    (acc, t) => acc + (rightFeats?.[t]?.isCompleted ? 1 : 0),
    0
  );

  // Series (best-of) helpers: determine bestOf and render small win boxes
  const resolveBestOf = () => {
    // try common locations for bestOf: team.seriesScore.bestOf, scoreboard fields, default to 3
    const b =
      left?.seriesScore?.bestOf ??
      right?.seriesScore?.bestOf ??
      sb?.bestOf ??
      sb?.series?.bestOf ??
      sb?.seriesBestOf ??
      null;
    const n = Number(b || 3);
    return Number.isFinite(n) && n > 0 ? n : 3;
  };

  const renderSeriesBoxes = (team, color) => {
    const bestOf = resolveBestOf();
    const boxes = Math.max(1, Math.ceil(bestOf / 2)); // BO3 -> 2, BO5 -> 3
    const wins = Number(team?.seriesScore?.win ?? team?.seriesScore?.wins ?? 0);
    return (
      <div
        className="flex gap-1 flex-col items-center justify-center"
        aria-hidden
      >
        {Array.from({ length: boxes }).map((_, i) => {
          const filled = i < wins;
          return (
            <div
              key={`series-${team?.teamId ?? team?.id ?? i}-${i}`}
              className="w-3 h-3 rounded-sm border"
              style={{
                backgroundColor: filled ? color : "transparent",
                borderColor: filled ? "transparent" : "rgba(255,255,255,0.8)",
              }}
            />
          );
        })}
      </div>
    );
  };

  // Debug info to help trace why a completed feat might not appear above a team
  try {
    // eslint-disable-next-line no-console
    console.debug(
      "[TopScoreboard] teamIds =>",
      getTeamId(left),
      getTeamId(right),
      "leftCompleted=>",
      leftCompletedCount,
      "rightCompleted=>",
      rightCompletedCount,
      "leftFeats=>",
      leftFeats,
      "rightFeats=>",
      rightFeats
    );
  } catch (e) {}

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 text-white"
      style={{ width: 1920 }}
    >
      <div className="mx-auto" style={{ width: 884 }}>
        {/* Main bar */}
        <div className="relative text-white rounded-md border border-white/10">
          <div className="flex flex-row bg-[#27233a]">
            {/* LEFT TEAM */}
            <div className="flex flex-row gap-x-2 justify-start w-[35%]">
              <div className="flex flex-row items-center justify-center leading-none">
                <div
                  className="h-[57px] w-[66px] flex-shrink-0"
                  style={{ backgroundColor: cfgBlue }}
                >
                  <img
                    alt="L-icon"
                    src={
                      `/image/10A14.png` /* ||
                    `https://drive.google.com/thumbnail?id=${leftIconSrc}` */
                    }
                    className="w-[57px] h-[57px] object-contain p-[2px] mx-auto"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                    }}
                  />
                </div>
              </div>
              {left?.seriesScore ? (
                <>{renderSeriesBoxes(left, cfgBlue)}</>
              ) : null}
              <div className="flex flex-col leading-none w-1/4 justify-center gap-y-1">
                <span
                  className="text-[18px] font-black uppercase tracking-wide"
                  style={{ color: cfgBlue }}
                >
                  {cfgBlueTeamName || "Team A"}
                </span>
                {cfgseedBlue ? (
                  <span className="text-[12px] font-black text-white">
                    {cfgseedBlue}
                  </span>
                ) : null}
              </div>
              {/* small objective icons: towers, dragons, grubs */}
              <div className="flex items-center gap-1 ml-4 mb-[15px] w-1/4 justify-center">
                <img
                  src="/image/turreticon.png"
                  className="w-[18px] h-[18px]"
                />
                <div
                  className="flex items-center text-[20px] font-black"
                  style={{ color: cfgBlue }}
                >
                  {left?.towers ?? 0}
                </div>
              </div>

              {/* GOLD */}
              <div className="flex flex-col justify-start items-end mt-[12px] h-[45px] w-1/4">
                <div className="flex flex-row gap-x-1">
                  <img
                    src="/image/goldicon.png"
                    className="w-[18px] h-[18px]"
                  />
                  <span
                    className="text-[20px] font-black text-center leading-[1]"
                    style={{ color: cfgBlue }}
                  >
                    {formatGoldCompact(leftGold)}
                  </span>
                </div>
                {goldDiff > 0 ? (
                  <span
                    className="text-[13px] w-[69px] flex justify-center rounded-sm text-[#27233a] font-black mt-[2px]"
                    style={{ backgroundColor: cfgBlue }}
                  >
                    {formatGoldDiff(Math.abs(goldDiff))}
                  </span>
                ) : (
                  <span className="block h-[12px]" aria-hidden />
                )}
              </div>
            </div>

            {/* CENTER: kills/time/logo */}
            <div className="flex justify-center gap-x-3 w-[30%]">
              <div
                className="text-[33px] font-black"
                style={{ color: cfgBlue }}
              >
                {left?.kills ?? 0}
              </div>
              <div className="flex items-center justify-center">
                <img
                  src="/image/waiting.png"
                  className="w-[40px] h-[40px] mb-1"
                />
              </div>
              <div className="text-[33px] font-black" style={{ color: cfgRed }}>
                {right?.kills ?? 0}
              </div>
            </div>

            {/* RIGHT TEAM */}
            <div className="flex flex-row gap-x-2 justify-end w-[35%]">
              <div className="flex flex-col w-1/4 justify-start items-start mt-[12px] h-[45px]">
                <div className="flex flex-row-reverse gap-x-1">
                  <img
                    src="/image/goldicon.png"
                    className="w-[18px] h-[18px]"
                  />
                  <span
                    className="text-[20px] font-black text-center leading-[1] text-"
                    style={{ color: cfgRed }}
                  >
                    {formatGoldCompact(rightGold)}
                  </span>
                </div>
                {goldDiff < 0 ? (
                  <div
                    className="text-[13px] flex justify-center font-black text-[#27233a] w-[68px] rounded-sm mt-[2px]"
                    style={{ backgroundColor: cfgRed }}
                  >
                    {formatGoldDiff(Math.abs(goldDiff))}
                  </div>
                ) : (
                  <div className="block mt-1 h-[12px]" aria-hidden />
                )}
              </div>

              <div className="flex items-center w-1/4 gap-1 justify-center mb-[15px] flex-row-reverse">
                <img
                  src="/image/turreticon.png"
                  className="w-[18px] h-[18px]"
                />
                <div
                  className="flex items-center text-[20px] font-black"
                  style={{ color: cfgRed }}
                >
                  {right?.towers ?? 0}
                </div>
              </div>
              <div className="flex flex-col justify-center leading-none w-1/4">
                <div className="flex flex-col leading-none text-right gap-y-1">
                  <span
                    className="text-[18px] font-black uppercase tracking-wide"
                    style={{ color: cfgRed }}
                  >
                    {cfgRedTeamName || "Team B"}
                  </span>
                  {cfgseedRed ? (
                    <span className="text-[12px] font-bold text-white">
                      {cfgseedRed}
                    </span>
                  ) : null}
                </div>
              </div>
              {right?.seriesScore ? (
                <>{renderSeriesBoxes(right, cfgRed)}</>
              ) : null}
              <div
                className="h-[57px] w-[66px] flex-shrink-0"
                style={{ backgroundColor: cfgRed }}
              >
                <img
                  alt="R-icon"
                  src={
                    `/image/11A9.png` /* ||
                    `https://drive.google.com/thumbnail?id=${rightIconSrc}` */
                  }
                  className="w-[57px] h-[57px] object-contain p-[2px] mx-auto"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                  }}
                />
              </div>
            </div>
          </div>

          {/* Bottom bar: dragons left/right, shared feats centered under time */}
          <div className="h-[35px] w-[750px] mx-auto items-center justify-between  text-[11px] bg-black/80">
            <div className="flex flex-row w-full h-full">
              <div className="flex flex-row items-center w-[40%]">
                {/* flowers + grubs count for left team */}
                <div className="flex items-center ml-2 w-[40%] justify-start gap-x-9">
                  {/* <div className="flex items-center gap-x-1">
                    <img
                      src={"/image/flower.png"}
                      className="w-[22px] h-[22px]"
                    />
                    <span
                      className="text-[17px] font-black"
                      style={{ color: cfgBlue }}
                    >
                      {left?.bloodPetalsCollected ?? left?.flowers ?? 0}
                    </span>
                  </div> */}
                  <div className="flex items-center gap-x-1">
                    <img
                      src={"/image/grubs.png"}
                      className="w-[16px] h-[16px]"
                    />
                    <span
                      className="text-[17px] font-black"
                      style={{ color: cfgBlue }}
                    >
                      {left?.grubs ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center gap-x-2">
                    {(() => {
                      const icons = {
                        objective: "/image/pip.png",
                        tower: "/image/turreticon.png",
                        kill: "/image/firstblood.png",
                      };
                      return featTypes.map((ft) => {
                        if (leftFeats?.[ft]?.isCompleted) {
                          return (
                            <img
                              key={`r-feat-${ft}`}
                              src={resolveAsset(icons[ft])}
                              alt={ft}
                              className="aspect-square w-[18px]"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          );
                        }
                        return null;
                      });
                    })()}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1 ml-2 w-[60%]">
                  {(Array.isArray(left?.dragons) ? left.dragons : []).map(
                    (d, idx) => {
                      const name = String(d || "")
                        .replace(/\s+/g, "_")
                        .replace(/[^a-zA-Z0-9_\-]/g, "");
                      const src = resolveAsset(`/image/${name}.png`);
                      return (
                        <img
                          key={`l-dragon-${idx}`}
                          src={src}
                          alt={`dragon-${name}`}
                          className="w-[20px] h-[20px] object-contain"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      );
                    }
                  )}
                </div>
              </div>
              {/* Center column: time on top, shared feats row below */}
              <div className="flex flex-col items-center justify-center text-[13px] text-center w-[20%]">
                <div className="leading-none text-[17px] font-bold">
                  {formatClock(gameTime)}
                </div>
              </div>
              <div className="flex items-center w-[40%] ">
                <div className="flex items-center gap-x-1 mr-2 w-[60%]">
                  {(Array.isArray(right?.dragons) ? right.dragons : []).map(
                    (d, idx) => {
                      const name = String(d || "")
                        .replace(/\s+/g, "_")
                        .replace(/[^a-zA-Z0-9_\-]/g, "");
                      const src = resolveAsset(`/image/${name}.png`);
                      return (
                        <img
                          key={`r-dragon-${idx}`}
                          src={src}
                          alt={`dragon-${name}`}
                          className="w-[20px] h-[20px] object-contain"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      );
                    }
                  )}
                </div>
                {/* flowers + grubs count for right team (and completed feats icons) */}
                <div className="flex items-center mr-2 gap-x-9 w-[40%] justify-end ">
                  <div className="flex items-center gap-x-2">
                    {(() => {
                      const icons = {
                        objective: "/image/pip.png",
                        tower: "/image/turreticon.png",
                        kill: "/image/firstblood.png",
                      };
                      return featTypes.map((ft) => {
                        if (rightFeats?.[ft]?.isCompleted) {
                          return (
                            <img
                              key={`r-feat-${ft}`}
                              src={resolveAsset(icons[ft])}
                              alt={ft}
                              className="aspect-square w-[18px]"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          );
                        }
                        return null;
                      });
                    })()}
                  </div>
                  <div className="flex items-center flex-row-reverse gap-x-1">
                    <img
                      src={"/image/grubs.png"}
                      className="w-[17px] h-[17px]"
                    />
                    <span
                      className="text-[17px] font-black"
                      style={{ color: cfgRed }}
                    >
                      {right?.grubs ?? 0}
                    </span>
                  </div>
                  {/* Completed feats icons for right team (show pip/turret/kill when completed) */}

                  {/* <div className="flex items-center gap-x-1 flex-row-reverse">
                    <img
                      src={"/image/flower.png"}
                      className="w-[22px] h-[22px]"
                    />
                    <span
                      className="text-[17px] font-black"
                      style={{ color: cfgRed }}
                    >
                      {right?.bloodPetalsCollected ?? right?.flowers ?? 0}
                    </span>
                  </div> */}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!(leftCompletedCount >= 2 || rightCompletedCount >= 2) ? (
        <div className="w-[110px] mx-auto flex flex-row justify-center gap-x-2 py-1 mb-8 ">
          {(() => {
            const types = [
              { t: "objective", icon: "/image/pip.png" },
              { t: "tower", icon: "/image/turreticon.png" },
              { t: "kill", icon: "/image/firstblood.png" },
            ];
            return types.map((it) => {
              // If either team has completed this specific feat, remove it from the
              // central shared display (it will be shown above the team instead).
              if (
                leftFeats?.[it.t]?.isCompleted ||
                rightFeats?.[it.t]?.isCompleted
              ) {
                return null;
              }

              const lNode = left?.featsOfStrength?.[it.t];
              const rNode = right?.featsOfStrength?.[it.t];
              const normStacks = (n) => {
                if (!n) return { cur: 0, max: 1, completed: false };
                const max = Math.max(1, Number(n.maxStacks || 1));
                const cur = Math.max(
                  0,
                  Math.min(max, Number(n.currentStacks || 0))
                );
                const completed = n.isCompleted === true || cur >= max;
                return { cur, max, completed };
              };
              const L = normStacks(lNode);
              const R = normStacks(rNode);

              const SEGMENTS = 5;

              const clampSegments = (val) =>
                Math.max(0, Math.min(SEGMENTS, Math.round(val || 0)));

              let leftSeg = L.completed ? SEGMENTS : clampSegments(L.cur);
              let rightSeg = R.completed ? SEGMENTS : clampSegments(R.cur);

              if (L.completed && !R.completed) {
                leftSeg = SEGMENTS;
                rightSeg = 0;
              } else if (R.completed && !L.completed) {
                rightSeg = SEGMENTS;
                leftSeg = 0;
              } else if (L.completed && R.completed) {
                leftSeg = Math.ceil(SEGMENTS / 2);
                rightSeg = SEGMENTS - leftSeg;
              }

              if (leftSeg + rightSeg > SEGMENTS) {
                const overflow = leftSeg + rightSeg - SEGMENTS;
                if (leftSeg >= rightSeg) {
                  leftSeg = Math.max(0, leftSeg - overflow);
                } else {
                  rightSeg = Math.max(0, rightSeg - overflow);
                }
              }

              const sliceDeg = 360 / SEGMENTS;
              // Use the same inner-circle background (bg-black/80) for the neutral
              // segments so the leftover pieces match the inner fill.
              const neutralColor = "rgba(0,0,0,0.8)";
              const redColor = cfgRed;
              const blueColor = cfgBlue;

              const segments = Array.from({ length: SEGMENTS }, (_, idx) => {
                const start = idx * sliceDeg;
                const end = start + sliceDeg;
                return { start, end, color: neutralColor };
              });

              for (let i = 0; i < leftSeg; i++) {
                const idx = i;
                if (idx < SEGMENTS) segments[idx].color = blueColor;
              }
              for (let i = 0; i < rightSeg; i++) {
                const idx = SEGMENTS - 1 - i;
                if (idx >= 0) segments[idx].color = redColor;
              }

              const stops = segments.map(
                ({ start, end, color }) => `${color} ${start}deg ${end}deg`
              );
              const grad = `conic-gradient(from ${START_ANGLE_DEG}deg, ${stops.join(
                ", "
              )})`;

              return (
                <div
                  key={`shared-${it.t}`}
                  className="relative w-[30px] h-[30px]"
                >
                  <div
                    className="absolute inset-0 rounded-full"
                    style={{
                      backgroundImage: grad,
                    }}
                  />
                  <div className="absolute inset-[3px] rounded-full bg-black/50" />
                  <img
                    src={resolveAsset(it.icon)}
                    alt={it.t}
                    className="absolute inset-[5px] w-[20px] h-[20px] object-contain"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.style.display = "none";
                    }}
                  />
                </div>
              );
            });
          })()}
        </div>
      ) : null}
    </div>
  );
}
