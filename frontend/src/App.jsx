import React, { useEffect, useRef, useState } from "react";
import BottomScoreboard from "./components/bottom_scoreboard";
import TopScoreboard from "./components/Top_Scoreboard";
import "./index.css";
// Local fallback JSON placed in `frontend/DataIngame.json`
import LOCAL_DATA from "../DataIngame.json";

// Kết nối WebSocket (ws/wss) tới backend và hiển thị dữ liệu nhận được.
// Mặc định sẽ dùng VITE_WS_URL nếu được cấu hình, hoặc
// 'ws://localhost:58869/ws/in' (không dùng TLS) — chỉnh thành 'wss://' nếu server hỗ trợ TLS.
const DEFAULT_WS = import.meta.env.VITE_WS_URL || "ws://localhost:58869/ws/in";

export default function App() {
  const [url, setUrl] = useState(DEFAULT_WS);
  const [status, setStatus] = useState("idle");
  // Lưu raw message mới nhất (đủ dài) để debug + parse scoreboard
  const [latestMsg, setLatestMsg] = useState(null);
  const latestLenRef = useRef(0);
  const [scoreboard, setScoreboard] = useState(null); // bottom (tabs/compact)
  const [topScoreboard, setTopScoreboard] = useState(null); // state.scoreboard (teams/gold/kills)
  const wsRef = useRef(null);
  const reconnectRef = useRef({ delay: 1000, timeout: null });
  const lastLogRef = useRef(0); // throttle WSS debug logs

  // Helper: always map champion + summoner spell assets to DataDragon (ignore local feed images)
  const DDRAGON_VERSION = "15.22.1"; // unified to 15.22.1 per request
  const SPELL_DDRAGON_VERSION = "15.22.1"; // spells patch requested previously
  const DDRAGON_BASE = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VERSION}/img`;
  const SPELL_DDRAGON_BASE = `https://ddragon.leagueoflegends.com/cdn/${SPELL_DDRAGON_VERSION}/img`;

  const toChampionKey = (raw) => {
    if (!raw && raw !== 0) return "";
    let s = typeof raw === "string" ? raw : String(raw);
    s = s.replace(/\.(png|jpg|jpeg)$/i, "");
    // strip path segments
    const parts = s.split(/[/\\]/);
    s = parts[parts.length - 1];
    // common feed variants cleanup
    s = s.replace(/[^A-Za-z0-9]/g, "");
    return s;
  };

  const championUrl = (key) =>
    key ? `${DDRAGON_BASE}/champion/${key}.png` : "";
  const spellUrl = (key) =>
    key ? `${SPELL_DDRAGON_BASE}/spell/${key}.png` : "";

  function mapPlayersDataDragon(players) {
    if (!Array.isArray(players)) return players;
    return players.map((p) => {
      const copy = { ...p };
      // champion: alias/key fields
      const champKey =
        toChampionKey(
          p?.champion?.alias ||
            p?.championAssets?.alias ||
            p?.championName ||
            p?.championKey ||
            p?.champion?.name ||
            p?.champion?.key ||
            p?.champion?.id ||
            p?.champion
        ) || "";
      if (champKey) {
        copy.championAssets = {
          ...(p?.championAssets || {}),
          squareImg: championUrl(champKey),
          tileImg: championUrl(champKey),
        };
        copy.champion = { ...(p?.champion || {}), alias: champKey };
      }
      // summoner spells: attempt from abilities (slot D/F) or spellD/spellF keys
      const abilities = Array.isArray(p?.abilities) ? p.abilities : [];
      const dAbility = abilities.find((a) => ["D", "d", 0].includes(a?.slot));
      const fAbility = abilities.find((a) => ["F", "f", 1].includes(a?.slot));
      const dKey = (dAbility?.displayName || p?.spellD || p?.d || "").replace(
        /\.(png|jpg|jpeg)$/i,
        ""
      );
      const fKey = (fAbility?.displayName || p?.spellF || p?.f || "").replace(
        /\.(png|jpg|jpeg)$/i,
        ""
      );
      function normSpell(k) {
        if (!k) return "";
        let s = k.replace(/^S\d+_/, "");
        if (/summonerteleport|unleashed/i.test(s)) return "SummonerTeleport";
        return s;
      }
      const nkD = normSpell(dKey);
      const nkF = normSpell(fKey);
      if (nkD || nkF) {
        copy.abilities = abilities.map((a) => ({ ...a }));
        if (nkD) {
          // ensure D slot
          const slotD = copy.abilities.find((a) =>
            ["D", "d", 0].includes(a?.slot)
          );
          if (slotD) slotD.displayName = nkD;
          else copy.abilities.push({ slot: "D", displayName: nkD });
        }
        if (nkF) {
          const slotF = copy.abilities.find((a) =>
            ["F", "f", 1].includes(a?.slot)
          );
          if (slotF) slotF.displayName = nkF;
          else copy.abilities.push({ slot: "F", displayName: nkF });
        }
      }
      return copy;
    });
  }

  function mapScoreboardDataDragon(sb) {
    if (!sb || !Array.isArray(sb?.teams)) return sb;
    return {
      ...sb,
      teams: sb.teams.map((t) => ({
        ...t,
        players: mapPlayersDataDragon(
          t?.players ||
            t?.playersList ||
            t?.participants ||
            t?.roster ||
            t?.members
        ),
      })),
    };
  }

  useEffect(() => {
    let mounted = true;
    let ws; // single instance; no reconnect loop
    const fallbackLoadedRef = { v: false };

    async function loadFallback() {
      if (fallbackLoadedRef.v) return;
      fallbackLoadedRef.v = true;
      try {
        // Prefer the local JSON bundled with the frontend at `frontend/DataIngame.json`.
        // This lets you edit the file in the repo (no need to place it in /public).
        console.warn(
          "Using local DataIngame.json bundled in frontend folder as fallback"
        );
        const obj = LOCAL_DATA;
        // Prefer rich `state.tabs` (full ingame dump) because it contains
        // player objects with `health`/`resource` fields used by the HUD.
        let sb = null;

        if (Array.isArray(obj?.state?.tabs)) {
          const tabs = obj.state.tabs;
          // prefer tabs with id 2 (left) and 1 (right) ordering if present
          const leftTab = tabs.find((t) => t.id === 2) ?? tabs[0];
          const rightTab = tabs.find((t) => t.id === 1) ?? tabs[1] ?? null;
          if (leftTab && leftTab.players) {
            sb = {
              teams: [
                { players: leftTab.players, name: leftTab.name || leftTab.tag },
                {
                  players: rightTab?.players ?? [],
                  name: rightTab?.name || rightTab?.tag,
                },
              ],
            };

            // Merge compact fields (items/KDA/CS) from scoreboardBottom into tabs players
            try {
              const compact =
                obj?.state?.scoreboardBottom || obj?.scoreboardBottom;
              if (compact?.teams && Array.isArray(compact.teams)) {
                // Build a lookup map by normalized "name" from compact players
                const map = new Map();
                for (const team of compact.teams) {
                  for (const cp of team.players || []) {
                    const key = (cp.name || "")
                      .toString()
                      .toLowerCase()
                      .replace(/\s+/g, "");
                    if (key) map.set(key, cp);
                  }
                }

                // Helper to produce the same "name#hashtag" shape that compact uses
                const normalize = (tp) => {
                  const base = (tp?.name || tp?.playerName || "").toString();
                  const tag = tp?.playerHashtag ? `#${tp.playerHashtag}` : "";
                  return (base + tag).toLowerCase().replace(/\s+/g, "");
                };

                for (const team of sb.teams) {
                  for (const tp of team.players) {
                    const k1 = normalize(tp);
                    const found =
                      map.get(k1) ||
                      map.get(
                        (tp?.name || tp?.playerName || "")
                          .toString()
                          .toLowerCase()
                          .replace(/\s+/g, "")
                      );
                    if (found) {
                      // Copy fields used by HUD
                      if (Array.isArray(found.items)) tp.items = found.items;
                      if (found.kills != null) tp.kills = found.kills;
                      if (found.deaths != null) tp.deaths = found.deaths;
                      if (found.assists != null) tp.assists = found.assists;
                      if (found.creepScore != null)
                        tp.creepScore = found.creepScore;
                      // Also copy vision score and shutdown from compact summary
                      if (found.visionScore != null)
                        tp.visionScore = found.visionScore;
                      if (found.shutdown != null) tp.shutdown = found.shutdown;

                      // Also copy gold-related fields for gold diff column
                      if (found.totalGold != null)
                        tp.totalGold = found.totalGold;
                      if (found.currentGold != null)
                        tp.currentGold = found.currentGold;
                      if (found.gold != null) tp.gold = found.gold;
                      if (found.networth != null) tp.networth = found.networth;
                      if (found.netWorth != null) tp.netWorth = found.netWorth;
                    }
                  }
                }
              }
            } catch (mergeErr) {
              console.warn(
                "merge scoreboardBottom -> tabs players failed",
                mergeErr
              );
            }
          }
        }

        // If the file uses state.teams directly, use that next
        if (!sb && Array.isArray(obj?.state?.teams)) {
          sb = { teams: obj.state.teams };
        }

        // Finally fall back to scoreboardBottom (compact summary) if nothing else
        if (!sb) {
          sb = obj?.state?.scoreboardBottom || obj?.scoreboardBottom || null;
        }

        if (sb && mounted) {
          setScoreboard(mapScoreboardDataDragon(sb));
          setStatus("fallback");
          console.log(
            "Fallback scoreboard loaded from frontend/DataIngame.json (shaped)"
          );
          // Also set top scoreboard if present
          if (obj?.state?.scoreboard) {
            setTopScoreboard(mapScoreboardDataDragon(obj.state.scoreboard));
          }
          return;
        }
      } catch (err) {
        console.error("Failed to load local DataIngame.json fallback", err);
      }

      // If local import failed for any reason, try fetching from public as a last resort.
      try {
        console.warn(
          "Attempting to fetch /DataIngame.json from public folder as fallback"
        );
        const resp = await fetch("/DataIngame.json");
        if (!resp.ok) throw new Error("fetch failed");
        const obj2 = await resp.json();
        const sb2 =
          obj2?.state?.scoreboardBottom || obj2?.scoreboardBottom || null;
        if (sb2 && mounted) {
          setScoreboard(mapScoreboardDataDragon(sb2));
          setStatus("fallback");
          console.log("Fallback scoreboard loaded from public/DataIngame.json");
          if (obj2?.state?.scoreboard)
            setTopScoreboard(mapScoreboardDataDragon(obj2.state.scoreboard));
        }
      } catch (err) {
        console.error("Failed to fetch DataIngame.json fallback", err);
      }
    }
    // Single connection only, no auto-reconnect
    (function singleConnect() {
      if (!mounted) return;
      console.log("Opening single WebSocket to", url);
      setStatus("connecting");
      try {
        ws = new WebSocket(url);
        wsRef.current = ws;
        ws.addEventListener("open", () => {
          if (!mounted) return;
          setStatus("connected");
          try {
            ws.send(JSON.stringify({ type: "subscribe", ts: Date.now() }));
          } catch (_) {}
        });
        ws.addEventListener("message", (ev) => {
          try {
            const data = ev.data;
            if (data && data.length > 50) {
              latestLenRef.current = data.length;
              setLatestMsg(data);
              try {
                const obj = JSON.parse(data);
                if (obj?.type === "ingame-state-update") {
                  // Debug snapshot (throttled) to inspect tabs health/resource/xp
                  const now = Date.now();
                  if (now - lastLogRef.current > 2000) {
                    lastLogRef.current = now;
                    try {
                      const tabs = obj?.state?.tabs;
                      const sampleL = tabs?.[0]?.players?.[0];
                      const sampleR = tabs?.[1]?.players?.[0];
                      console.log("[WSS] ingame-state-update", {
                        haveTabs: Array.isArray(tabs),
                        tabs0Players: tabs?.[0]?.players?.length,
                        tabs1Players: tabs?.[1]?.players?.length,
                        l_hp: sampleL?.health,
                        l_res: sampleL?.resource,
                        l_xp: sampleL?.experience,
                        r_hp: sampleR?.health,
                        r_res: sampleR?.resource,
                        r_xp: sampleR?.experience,
                        haveBottom: !!obj?.state?.scoreboardBottom,
                        haveTop: !!obj?.state?.scoreboard,
                      });
                    } catch (_) {}
                  }

                  // Prefer tabs-based shaping so bars (hp/resource/xp) are present
                  let shaped = null;
                  const tabs = obj?.state?.tabs;
                  if (Array.isArray(tabs)) {
                    const leftTab = tabs.find((t) => t.id === 2) ?? tabs[0];
                    const rightTab =
                      tabs.find((t) => t.id === 1) ?? tabs[1] ?? null;
                    if (leftTab && leftTab.players) {
                      shaped = {
                        teams: [
                          {
                            players: leftTab.players,
                            name: leftTab.name || leftTab.tag,
                          },
                          {
                            players: rightTab?.players ?? [],
                            name: rightTab?.name || rightTab?.tag,
                          },
                        ],
                      };
                      // merge compact summary if present
                      try {
                        const compact = obj?.state?.scoreboardBottom;
                        if (compact?.teams && Array.isArray(compact.teams)) {
                          const map = new Map();
                          for (const team of compact.teams) {
                            for (const cp of team.players || []) {
                              const key = (cp.name || "")
                                .toString()
                                .toLowerCase()
                                .replace(/\s+/g, "");
                              if (key) map.set(key, cp);
                            }
                          }
                          const norm = (tp) => {
                            const base = (
                              tp?.name ||
                              tp?.playerName ||
                              ""
                            ).toString();
                            const tag = tp?.playerHashtag
                              ? `#${tp.playerHashtag}`
                              : "";
                            return (base + tag)
                              .toLowerCase()
                              .replace(/\s+/g, "");
                          };
                          for (const team of shaped.teams) {
                            for (const tp of team.players) {
                              const k1 = norm(tp);
                              const found =
                                map.get(k1) ||
                                map.get(
                                  (tp?.name || tp?.playerName || "")
                                    .toString()
                                    .toLowerCase()
                                    .replace(/\s+/g, "")
                                );
                              if (found) {
                                if (Array.isArray(found.items))
                                  tp.items = found.items;
                                if (found.kills != null) tp.kills = found.kills;
                                if (found.deaths != null)
                                  tp.deaths = found.deaths;
                                if (found.assists != null)
                                  tp.assists = found.assists;
                                if (found.creepScore != null)
                                  tp.creepScore = found.creepScore;
                                if (found.visionScore != null)
                                  tp.visionScore = found.visionScore;
                                if (found.shutdown != null)
                                  tp.shutdown = found.shutdown;
                                if (found.totalGold != null)
                                  tp.totalGold = found.totalGold;
                                if (found.currentGold != null)
                                  tp.currentGold = found.currentGold;
                                if (found.gold != null) tp.gold = found.gold;
                                if (found.networth != null)
                                  tp.networth = found.networth;
                                if (found.netWorth != null)
                                  tp.netWorth = found.netWorth;
                              }
                            }
                          }
                        }
                      } catch (_) {}
                    }
                  }

                  if (shaped) setScoreboard(mapScoreboardDataDragon(shaped));
                  else {
                    const sb = obj?.state?.scoreboardBottom || null;
                    if (sb) setScoreboard(mapScoreboardDataDragon(sb));
                  }

                  const tsb = obj?.state?.scoreboard || null;
                  if (tsb) setTopScoreboard(mapScoreboardDataDragon(tsb));
                }
              } catch (_) {}
            }
          } catch (e) {
            console.error("message error", e);
          }
        });
        ws.addEventListener("error", () => {
          console.warn("WebSocket error; using fallback once");
          loadFallback();
        });
        ws.addEventListener("close", () => {
          console.warn("WebSocket closed (no reconnect)");
          if (!latestLenRef.current) loadFallback();
        });
      } catch (err) {
        console.error("WebSocket create failed", err);
        loadFallback();
      }
    })();

    return () => {
      mounted = false;
      try {
        ws && ws.close();
      } catch (e) {}
    };
  }, [url]);

  // Poll public /DataIngame.json so editing that file updates the HUD in real-time.
  // Useful when running locally and editing the JSON; it will refresh scoreboard/topScoreboard
  // without needing a full dev server restart. Poll interval: 2s.
  // Removed polling logic per request (only WebSocket or initial fallback)

  return (
    <div
      className="min-h-screen bg-transparent"
      style={{ background: "transparent" }}
    >
      <div className="max-w-4xl mx-auto"></div>
      {/* Top center scoreboard (state.scoreboard) */}
      {topScoreboard && <TopScoreboard data={topScoreboard} />}
      {/* Overlay scoreboard đáy màn hình 1920x1080 (không responsive) */}
      {scoreboard && <BottomScoreboard data={scoreboard} />}
    </div>
  );
}
