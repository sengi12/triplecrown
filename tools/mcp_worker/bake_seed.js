#!/usr/bin/env node
// Bake the ENTIRE seed — the fantasy seed plus every sidecar — into the small JSON shards
// the Worker's seed_ls / seed_get / player_data tools read (see shards.js for the layout).
//
//   node tools/mcp_worker/bake_seed.js _site/mcp
//
// The seeds are decoded with the app's own decoder (src/js/15b-nflverse-lazy.js), so a path
// here is the same shape the browser sees; the few positional tables the app keeps as arrays
// (advanced-stat rows against a columns list, weekly rows against cols) are zipped into
// {column: value} objects so a model reads them without a legend. Runs at deploy in
// .github/workflows/pages.yml after tools/tc_mcp.py --bake; stdlib only.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { LIMIT, SEP, chunkIndex, dirOf, ecrNorm } from "./shards.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const { decodeAnySeed } = createRequire(import.meta.url)(path.join(ROOT, "src", "js", "15b-nflverse-lazy.js"));
const { betrayalRank } = createRequire(import.meta.url)(path.join(ROOT, "src", "js", "76e-betrayal.js"));

// What each top-level section is — shown by seed_ls at the root so a model knows where to look.
// The table of contents is filled from the seed at bake time — {HIST} is the span of
// seasons the seed carries, {NHIST} the player count — so no year is ever typed here to go
// stale at the rollover.
export function docFor(root) {
  const seasons = Array.isArray(root && root.history_seasons) ? root.history_seasons.map(Number).filter(Number.isFinite) : [];
  const hist = seasons.length ? `${Math.min(...seasons)}-${Math.max(...seasons)}` : "the seasons at history_seasons";
  const n = root && root.history && typeof root.history === "object" ? Object.keys(root.history).length : 0;
  const nhist = n ? `~${(n / 1000).toFixed(1)}k` : "all";
  const out = {};
  for (const k in DOC) out[k] = String(DOC[k]).replace(/\{HIST\}/g, hist).replace(/\{NHIST\}/g, nhist);
  return out;
}
export const DOC = {
  seed: "projection rows: seed/{TEAM}/{QB|RB|WR|TE} → players with season projections (passing/rushing/receiving), games, ADP per format (adp_ppr, adp_half_ppr, adp_std, adp_2qb), age, risk/upside 1-5, tc = TC model {fpg, base, in:{yr,g,fpg,xfpg,tdoe,age}}",
  ecr: "expert consensus ranks per format (half_ppr, ppr, std, superflex, superflex_ppr, dynasty, dynasty_superflex) keyed by normalized name → {rank_ecr, tier, age, team, pos}",
  history: "history/{sleeper_id} → {season: [stints {team, games_played, games_started, snap_pct, stats{receptions, receiving_yards, rushing_attempts, passing_yards, off_snaps, team_off_snaps…}}]}, {HIST}, {NHIST} players",
  nflverse: "nflverse/{season}/… team (offense/defense/tendencies/pace/personnel/coverage/offensive_line_pass|run: per-team values + ranks), players/{POS}/players/{name} (advanced stats; …/refinements/{1st_down…pressured}/players/{name} by situation), routes (route tree per receiver), qb_passing (passer rating by field zone; totals carry scramble_rate and rk = league rank [rank, n]), qb_charting (on-target/bad-throw/pressure %), rb_fan (rush lanes + line grades; totals carry rk), ol_players (line grades), head_coaches, rosters/{TEAM} (season roster with snaps). The season IN PROGRESS adds per-game blocks: qb_passing_weekly/{name} and rb_fan_weekly/{name} (games[{wk, opp, totals|lanes, rk}]), target_trees/players/{name} (12-zone target chart: season + games, each zone {tgt, rec, yds, td, yac, epa, fd}, rk), ngs_weekly/players/{name} (Next Gen Stats: receivers sep/cush/yac_oe/share, passers ttt/cpoe/agg, rushers ryoe/eff/box8; season + games, rk; lg = league medians), scheme_weekly/{TEAM}/games (per-game pass rate, shotgun, motion, play-action, RPO, box); tendencies (play-calling tendencies per team: teams/{TEAM}/{offense,defense} — situations with run/pass rate beside the league, predictability (guess.team, .situation, .beyond), sequencing, play_action, motion, blitz habits and box counts; league alongside; the season in progress too); identity (the season in progress: per-week team identity counts behind the Identity wheel — off/def.traits = [key, family, label, denominator index, kind], teams/{TEAM}/{off,def}/{week} = [denominators…, numerators…]; a rate is Σ numerator / Σ denominator over the weeks wanted)",
  cfb: "college profiles: cfb/players/{sleeper_id} → {name, pos, college, final, seasons:{yr:{dominator, tgt_share, epa_play, ypr…}}}; classes (pool sizes), prospect_meta (hit-rate model), labels",
  cfb_logs: "college game logs: cfb_logs/{sleeper_id}/{season} → [{wk, opp, opp_elo, tgt, n, yds, epa}]",
  contracts: "contracts/{normalized name} → {age, apy ($/yr), fa (free-agent year), total, gtd, pos}",
  additions: "additions/{TEAM} → offseason free_agents, draft, trades, free_agents_lost (all positions, $M)",
  ktc: "KeepTradeCut slug per player (dynasty value pages)",
  dynasty_values: "dynasty trade value chart: players/{normalized name} → {v: 1QB value, sf: superflex value, pos, team}; picks/{year}; asof, source",
  trade_values: "tradesourced dynasty blend: markets/{1qb|sf}/players/{normalized name} → {fp: FantasyPros chart value, trade: value fit from real Sleeper trades, n: trades seen, pos}; markets/{…}/picks/{token}; asof, source, trades",
  sharp: "team metrics for sharp_season: offense, tendencies, pace, defensive, defensive_line, defensive_tendencies, coverage_schemes, coverage_by_position, offensive_line → teams/{TEAM} {values, ranks}",
  coordinators: "coordinators/{TEAM} → offense/defense {name, since, prev_role, prev_team_name, is_new}",
  hc_history: "head coach per team {name, since, prev_role, prev_team_name, is_new}",
  coach_records: "playcaller career records {name → {z: offense z while calling plays, n: seasons, dz/dn: defense record, side}} — side-aware, staff history back to 2002 through the current season",
  hc_playcallers: "teams whose head coach calls the offensive plays",
  sos: "strength of schedule per team {rank (1 = easiest), win_total (Vegas), opp_win_total, opp_games}",
  team_names: "team code → full name",
  market_model: "the draft-sim market model fit (drafts, eps, tau, Brier, QB round-1 behaviour by format)",
  state: "season, season_type, week, asof of this seed",
  inseason: "current-season sidecar: schedule/{TEAM} → {week: opponent}; schedule_meta/{TEAM}/{week} → [opp, home(1)/away(0), day, time, date]; player_weekly/players/{gsis} (per-week usage lines, cols listed at player_weekly/cols); def_vs_pos/teams/{TEAM}/{POS}/{week}; weeks (played so far); games/{week} → [[AWAY, HOME, date], …] the games whose plays are in the file; upstream → {release: nflverse last_updated} it was built from; asof = bake time. Its nflverse/{season} and adv_weekly/{season} blocks are ALSO merged under the top-level nflverse and adv_weekly, so the live season reads like any other",
  adv_weekly: "team advanced box scores by week: adv_weekly/{season}/teams/{TEAM}/{week} → {off_plays, off_epa, …} (columns listed at adv_weekly/{season}/cols); adv_weekly/{season}/qb_games → one row per quarterback start {week, team, gsis, name, qb_epa (his own plays), off_epa (the offense), dst_epa (defense + special teams)}",
  betrayal: "the Betrayal Index, as the app's Advanced page shows it: betrayal/{season} → {weeks, min_starts, quarterbacks:[{name, team, starts, qb_epa_per_start, qb_rank, dst_epa_per_start, dst_rank, betrayal}]} — each quarterback's rank on his own EPA against his team's defense + special teams rank in the games he started; betrayal = dst_rank − qb_rank (+ = betrayed, − = propped up); a quarterback who started for two clubs has an entry for each",
  prospects: "the coming draft class: prospects/players → [{name, pos, college, year, ht, wt, score (TC production score), rank, pos_rank, scout_rank, stats, seasons, prospect{projected pick…}}]; prospects/scout/players → the ESPN scouting ranking [{rank, pos_rank, name, pos, college, grade}]; class, season, through_week, built",
  drafts: "every NFL draft already held, pick by pick: drafts/{year} → [{round, pick (overall), team (the club that made the pick, trades applied), name, pos, college, gsis}] in pick order, all seven rounds (nflverse draft_picks); the draft still to come is not here — the app projects its order from the standings",
  def_weekly: "individual defenders: def_weekly/{season}/{normalized name} → {name, team, pos, group, gsis, totals, weeks:[…]} (coverage targets, yards allowed, pressures, tackles); two defenders who share a name are keyed {normalized name}|{gsis id} with no bare-name entry — read each one's name, team and pos to tell them apart",
  ol_weekly: "offensive line by week: ol_weekly/{season}/teams/{TEAM}/{pass|run}/{week} → {dropbacks, pressures, stuffed…}",
  coaching: "coaching/{season}/{TEAM} → formations (personnel/alignment, route assignments per slot) and views (usage, pass rate, EPA and run lanes by formation group); the season in progress is charted sets (charting_only: true) — personnel from last season's habits (pers_assumed), routes estimated from target zones (assign src: inf) until the participation file publishes",
  roster_moves_baseline: "frozen Spotrac capture of the offseason's moves, kept as a verification baseline",
  season: "the season these projections are for",
  builder_version: "version of the seed builder that wrote this file",
  history_seasons: "seasons covered by history and nflverse",
  sharp_season: "the season the sharp team metrics describe",
  sumer: "legacy SumerSports block (empty in current seeds)",
  sumer_seasons: "seasons the legacy sumer block covered",
};

const readJson = (p) => {
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, "utf8"));
  if (fs.existsSync(p + ".gz")) return JSON.parse(zlib.gunzipSync(fs.readFileSync(p + ".gz")).toString("utf8"));
  return null;
};
const zip = (cols, row) => { const o = {}; cols.forEach((c, i) => { if (row && row[i] !== undefined) o[c] = row[i]; }); return o; };
const QB_GAME_COLS = ["week", "team", "gsis", "name", "qb_epa", "off_epa", "dst_epa"];
const ROSTER_COLS = ["name", "pos", "jersey", "yrs_exp", "age", "sleeper_id", "status", "snaps"];

// The positional tables the app leaves as arrays, made self-describing.
export function readable(root) {
  for (const yr of Object.keys(root.nflverse || {})) {
    const y = root.nflverse[yr];
    for (const pos of Object.keys(y.players || {})) {
      const blk = y.players[pos];
      if (!blk || !Array.isArray(blk.columns)) continue;
      const cols = blk.columns;
      const fix = tbl => { for (const n of Object.keys(tbl.players || {})) { const v = tbl.players[n]; if (v && Array.isArray(v.values)) tbl.players[n] = zip(cols, v.values); } delete tbl.columns; };
      fix(blk);
      for (const ref of Object.keys(blk.refinements || {})) fix(blk.refinements[ref]);
    }
    for (const tm of Object.keys(y.rosters || {})) y.rosters[tm] = (y.rosters[tm] || []).map(r => Array.isArray(r) ? zip(ROSTER_COLS, r) : r);
  }
  for (const yr of Object.keys(root.adv_weekly || {})) {
    const y = root.adv_weekly[yr];
    if (!y || !Array.isArray(y.cols)) continue;
    for (const tm of Object.keys(y.teams || {})) {
      const o = {}; (y.teams[tm] || []).forEach((row, i) => { if (row) o[String((y.weeks || [])[i] ?? i + 1)] = zip(y.cols, row); });
      y.teams[tm] = o;
    }
    if (Array.isArray(y.qb_games)) y.qb_games = y.qb_games.map(r => Array.isArray(r) ? zip(QB_GAME_COLS, r) : r);
  }
  for (const yr of Object.keys(root.ol_weekly || {})) {
    const y = root.ol_weekly[yr];
    if (!y || !y.teams) continue;
    for (const tm of Object.keys(y.teams)) {
      const t = y.teams[tm] || {};
      for (const [side, cols] of [["pass", y.pass_cols], ["run", y.run_cols]]) {
        if (!Array.isArray(t[side]) || !Array.isArray(cols)) continue;
        const o = {}; t[side].forEach((row, i) => { if (row) o[String((y.weeks || [])[i] ?? i + 1)] = zip(cols, row); });
        t[side] = o;
      }
    }
  }
  return root;
}

// Everything TripleCrown ships, decoded, as one tree.
export function loadAll(seedDir) {
  const fantasy = readJson(path.join(seedDir, "triplecrown_seed.json"));
  if (!fantasy) throw new Error(`no seed in ${seedDir}`);
  const root = decodeAnySeed(fantasy);
  delete root.__codec;
  for (const side of ["inseason", "adv_weekly", "def_weekly", "ol_weekly", "cfb_logs"]) {
    const v = readJson(path.join(seedDir, `triplecrown_seed.${side}.json`));
    if (v) root[side] = decodeAnySeed(v);
  }
  // The season in progress: the in-season sidecar carries its nflverse blocks (team +
  // player tables, charts, per-game charts, target charts, Next Gen Stats, scheme cards)
  // and its weekly team box scores. Merge them under nflverse/{season} and adv_weekly/
  // {season} so a live season reads exactly like a frozen one — the app does the same.
  if (root.inseason && typeof root.inseason === "object") {
    root.nflverse = root.nflverse || {};
    for (const yr of Object.keys(root.inseason.nflverse || {})) {
      root.nflverse[yr] = Object.assign(root.nflverse[yr] || {}, root.inseason.nflverse[yr]);
    }
    root.adv_weekly = root.adv_weekly || {};
    for (const yr of Object.keys(root.inseason.adv_weekly || {})) {
      if (!root.adv_weekly[yr]) root.adv_weekly[yr] = root.inseason.adv_weekly[yr];
    }
  }
  // The Betrayal Index over each whole season, ranked by the app's own function.
  const betrayal = {};
  for (const yr of Object.keys(root.adv_weekly || {})) {
    const games = root.adv_weekly[yr] && root.adv_weekly[yr].qb_games;
    if (!Array.isArray(games) || !games.length) continue;
    const r = betrayalRank(games, () => true);
    const n1 = v => Math.round(v * 100) / 100;
    betrayal[yr] = { weeks: r.weeks, min_starts: r.min, quarterbacks: r.rows.map(q => ({ name: q.name, team: q.team, starts: q.starts,
      qb_epa_per_start: n1(q.qbPer), qb_rank: q.qbRank, dst_epa_per_start: n1(q.dstPer), dst_rank: q.dstRank, betrayal: q.gap })) };
  }
  if (Object.keys(betrayal).length) root.betrayal = betrayal;
  const pb = readJson(path.join(seedDir, "triplecrown_seed.prospects.json"));
  if (pb) root.prospects = pb;
  // The drafts already held, as named fields a chat can read (the file ships bare rows).
  const dr = readJson(path.join(seedDir, "triplecrown_seed.drafts.json"));
  if (dr && dr.drafts && Array.isArray(dr.cols)) {
    const drafts = {};
    for (const yr of Object.keys(dr.drafts)) drafts[yr] = dr.drafts[yr].map(row => Object.fromEntries(dr.cols.map((c, i) => [c, row[i]])));
    root.drafts = drafts;
  }
  const coaching = {};
  for (const f of fs.readdirSync(seedDir)) {
    const m = f.match(/^triplecrown_seed\.coaching\.(\d{4})\.json(\.gz)?$/);
    if (m && !coaching[m[1]]) coaching[m[1]] = decodeAnySeed(readJson(path.join(seedDir, `triplecrown_seed.coaching.${m[1]}.json`)));
  }
  if (Object.keys(coaching).length) root.coaching = coaching;
  const rm = readJson(path.join(seedDir, "roster_moves_baseline.json"));
  if (rm) root.roster_moves_baseline = rm;
  if (!root.market_model) { const mm = readJson(path.join(seedDir, "market_model.json")); if (mm) root.market_model = mm; }
  return readable(root);
}

// ── What the MCP must cover ─────────────────────────────────────────────────
// Every data file the app ships and every page of its Advanced view is listed here with the
// seed section a chat reads it from. tests/test_mcp_worker.js fails when a file appears in
// seeds/ or a page appears in the app without an entry, so a new feature cannot ship with
// its data out of the MCP's reach. An entry is {section: "<top-level seed section>"} or, for
// something that is not app data or is read live from another service, {skip: "<why>"}.
export const SEED_FILE_COVERAGE = [
  [/^triplecrown_seed\.json$/, { section: "seed" }],
  [/^triplecrown_seed\.inseason\.json$/, { section: "inseason" }],
  [/^triplecrown_seed\.adv_weekly\.json$/, { section: "adv_weekly" }],
  [/^triplecrown_seed\.def_weekly\.json$/, { section: "def_weekly" }],
  [/^triplecrown_seed\.ol_weekly\.json$/, { section: "ol_weekly" }],
  [/^triplecrown_seed\.cfb_logs\.json$/, { section: "cfb_logs" }],
  [/^triplecrown_seed\.prospects\.json$/, { section: "prospects" }],
  [/^triplecrown_seed\.drafts\.json$/, { section: "drafts" }],
  [/^triplecrown_seed\.coaching\.\d{4}\.json$/, { section: "coaching" }],
  [/^coach_records\.json$/, { section: "coach_records" }],
  [/^market_model\.json$/, { section: "market_model" }],
  [/^trade_values\.json$/, { section: "trade_values" }],
  [/^roster_moves_baseline\.json$/, { section: "roster_moves_baseline" }],
  [/^refresh-state\.json$/, { skip: "the refresh workflow's own bookkeeping (when each source was last pulled), not app data" }],
  [/^manifest\.json$/, { skip: "written at deploy: content hashes of the files above" }],
];
export const ADVANCED_PAGE_COVERAGE = {
  offense: { section: "nflverse" },        // nflverse/{season}/team: per-team values and ranks; adv_weekly for a week range
  defense: { section: "nflverse" },
  sos: { section: "sos" },
  power: { section: "adv_weekly" },        // the six inputs by team and week (pass/run EPA both ways, points for/against)
  betrayal: { section: "betrayal" },
  prospects: { section: "prospects" },
  playoffs: { skip: "seeded in the browser from the season's results (nflverse games.csv, fetched live), a finished season's bracket and scores included; nothing is stored in the seed" },
  draft: { section: "drafts" },             // a draft already held; the coming one is ordered in the browser from live standings
};

const dump = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj)); };
const size = v => Buffer.byteLength(JSON.stringify(v === undefined ? null : v));
export const CHUNK_CAP = 2 * LIMIT;      // no shard heavier than this, however the keys hash

// Cut the tree into directories + chunks (layout in shards.js). Returns the tree map.
export function shard(root, outDir) {
  const tree = {};
  let files = 0;
  const visit = (node, parts) => {
    const isList = Array.isArray(node);
    const keys = isList ? node.map((_, i) => String(i)) : Object.keys(node);
    const sized = keys.map(k => { const v = isList ? node[+k] : node[k]; return [k, v, size(v)]; });
    const split = sized.filter(([, v, s]) => s > LIMIT && v && typeof v === "object").map(([k]) => k);
    const small = sized.reduce((a, [k, , s]) => a + (split.includes(k) ? 0 : s), 0);
    const rec = { t: isList ? "list" : "dict", n: keys.length, c: Math.max(1, Math.ceil(small / (LIMIT * 0.6))), split };
    // A dict child lands in chunk hash(key) % c, so the chunks are only even ON AVERAGE: a
    // few children near LIMIT that hash together stack into one shard several times the
    // size (a seed refresh once grew one to 225 KB and failed the bake's own size check).
    // Add chunks until the heaviest is under CHUNK_CAP. The Worker reads c from the tree
    // map, so the count is free to move; every child here is <= LIMIT,
    // so a count that separates them is never far off (the bound only stops a runaway).
    const kept = sized.filter(([k]) => !split.includes(k));
    const heaviest = () => { const w = new Array(rec.c).fill(0); for (const [k, , s] of kept) w[chunkIndex(rec, k)] += s; return Math.max(0, ...w); };
    for (const most = rec.c * 4 + 16; rec.c < most && heaviest() > CHUNK_CAP;) rec.c++;
    tree[parts.join(SEP)] = rec;
    const chunks = Array.from({ length: rec.c }, () => ({}));
    for (const [k, v] of sized) {
      if (split.includes(k)) visit(v, [...parts, k]);
      else chunks[chunkIndex(rec, k)][k] = v;
    }
    const dir = path.join(outDir, dirOf(parts));
    dump(path.join(dir, "_ls.json"), { t: rec.t, n: rec.n, split, ...(isList ? {} : { keys }), ...(parts.length ? {} : { doc: docFor(typeof root !== "undefined" ? root : null) }) });
    chunks.forEach((ch, i) => dump(path.join(dir, `c${i}.json`), ch));
    files += 1 + rec.c;
  };
  visit(root, []);
  dump(path.join(outDir, "seed", "_tree.json"), tree);
  return { tree, files: files + 1 };
}

// One file per projected player with every table's entry for them, so player_data is a
// single read instead of a dozen.
export function playerData(root, outDir) {
  const byName = (tbl, n) => (tbl && tbl[n] !== undefined ? tbl[n] : undefined);
  let count = 0;
  for (const tm of Object.keys(root.seed || {})) {
    for (const pos of Object.keys(root.seed[tm] || {})) {
      for (const r of root.seed[tm][pos] || []) {
        const id = r && r.player_id != null ? String(r.player_id) : null;
        if (!id) continue;
        const n = ecrNorm(r.name);
        const sec = { projection: r };
        const ecr = {}; for (const f of Object.keys(root.ecr || {})) if (root.ecr[f] && root.ecr[f][n]) ecr[f] = root.ecr[f][n];
        if (Object.keys(ecr).length) sec.ecr = ecr;
        const put = (k, v) => { if (v !== undefined && v !== null) sec[k] = v; };
        put("contract", byName(root.contracts, n));
        put("ktc", byName(root.ktc, n));
        put("dynasty_value", byName(root.dynasty_values && root.dynasty_values.players, n));
        put("history", byName(root.history, id));
        const nv = {};
        for (const yr of Object.keys(root.nflverse || {})) {
          const y = root.nflverse[yr], o = {};
          const blk = y.players && y.players[r.pos];
          if (blk && blk.players && blk.players[n]) {
            o.stats = blk.players[n];
            const refs = {}; for (const ref of Object.keys(blk.refinements || {})) { const t = blk.refinements[ref]; if (t && t.players && t.players[n]) refs[ref] = t.players[n]; }
            if (Object.keys(refs).length) o.by_situation = refs;
          }
          for (const k of ["routes", "qb_passing", "rb_fan", "qb_passing_weekly", "rb_fan_weekly", "routes_weekly"]) if (y[k] && y[k][n]) o[k] = y[k][n];
          // {players:{name}} shaped blocks: charting, the live target chart, Next Gen Stats
          for (const k of ["qb_charting", "target_trees", "ngs_weekly"]) if (y[k] && y[k].players && y[k].players[n]) o[k] = y[k].players[n];
          for (const t of Object.keys(y.rosters || {})) { const row = (y.rosters[t] || []).find(x => x && String(x.sleeper_id) === id); if (row) { o.roster = { team: t, ...row }; break; } }
          if (Object.keys(o).length) nv[yr] = o;
        }
        if (Object.keys(nv).length) sec.nflverse = nv;
        put("cfb", byName(root.cfb && root.cfb.players, id));
        put("cfb_logs", byName(root.cfb_logs, id));
        dump(path.join(outDir, "pd", `${id}.json`), { n: r.name, pos: r.pos, team: r.team, sections: sec });
        count++;
      }
    }
  }
  return count;
}

export function bakeAll(outDir, seedDir = path.join(ROOT, "seeds")) {
  const root = loadAll(seedDir);
  fs.rmSync(path.join(outDir, "seed"), { recursive: true, force: true });
  fs.rmSync(path.join(outDir, "pd"), { recursive: true, force: true });
  const { tree, files } = shard(root, outDir);
  const players = playerData(root, outDir);
  return { sections: Object.keys(root).length, dirs: Object.keys(tree).length, files, players };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) { console.error("usage: bake_seed.js OUT_DIR [SEED_DIR]"); process.exit(2); }
  const r = bakeAll(out, process.argv[3]);
  console.error(`[bake_seed] ${r.sections} sections → ${r.dirs} directories, ${r.files} shard files, ${r.players} player files in ${out}`);
}
