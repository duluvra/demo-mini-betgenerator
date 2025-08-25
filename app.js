/*
  AI BET GENERATOR — Refactor v2 (React, no-build version)
  - Uses React 18 UMD + Babel Standalone (see index.html)
  - Tailwind via CDN
  - Everything else is plain JS (no TypeScript types)
*/

const { useEffect, useMemo, useRef, useState } = React;

// =============================================================================
// Konstante / konfiguracija
// =============================================================================
const TL = 900_000; // donji prag ciljne kvote (product)
const TH = 1_100_000; // gornji prag ciljne kvote (product)
const LEGS_MIN = 7;
const LEGS_MAX = 20;
const STAKE = 10; // RSD, demonstraciono fiksan iznos
const MAX_PER_COMP = 3; // najviše tipova po takmičenju u tiketu
const TRIES = 40; // pokušaja generisanja per klik
const ARCHIVE_KEY = "aibet_archive_v1";
const ARCHIVE_CAP = 50; // čuvamo 50 poslednjih (tiket + singl)

// Bonus tabela po broju parova (step-like)
const BONUS_BY_LEGS = [
  { min: 7, pct: 12 },
  { min: 8, pct: 16 },
  { min: 9, pct: 22 },
  { min: 10, pct: 28 },
  { min: 11, pct: 33 },
  { min: 12, pct: 38 },
  { min: 13, pct: 43 },
  { min: 14, pct: 50 },
  { min: 15, pct: 55 },
  { min: 16, pct: 60 },
  { min: 17, pct: 65 },
  { min: 18, pct: 70 },
  { min: 19, pct: 75 },
  { min: 20, pct: 80 },
];

const bonusPctFor = (n) => { let pct = 0; for (const t of BONUS_BY_LEGS) if (n >= t.min) pct = t.pct; return pct; };
const specBounds = (legs) => (legs >= 10 ? { min: 1, max: 3 } : { min: 0, max: 2 });

function computePayout(product, legs, stake = STAKE) {
  const pct = bonusPctFor(legs);
  const base = Math.round(product * stake);
  const bonus = Math.round((base * pct) / 100);
  const total = base + bonus;
  return { base, bonus, total, pct };
}

// =============================================================================
// Sitne util funkcije
// =============================================================================
function pick(r, a){ return a[Math.floor(r() * a.length)]; }
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function inc(m, k, v = 1){ m.set(k, (m.get(k) || 0) + v); return m; }
function dec(m, k, v = 1){ m.set(k, (m.get(k) || 0) - v); return m; }

function rnd32(a){
  return function(){
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => (n < 10 ? "0" : "") + n;
const fmtLeft = (ms) => {
  if (ms < 0) ms = 0;
  const t = Math.floor(ms / 1000);
  const d = Math.floor(t / 86400);
  let r = t % 86400;
  const h = Math.floor(r / 3600);
  r %= 3600;
  const m = Math.floor(r / 60);
  const s = r % 60;
  return d ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
};

function fmtEu(num, decimals){
  const sign = num < 0 ? "-" : "";
  const n = Math.abs(num);
  const s = decimals != null ? n.toFixed(decimals) : Math.round(n).toString();
  const [intPartRaw, frac] = s.split(".");
  const intPart = intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return sign + (frac ? intPart + "," + frac : intPart);
}
const fmtMoney = (n) => `${fmtEu(Math.round(n))} RSD`;
const fmtDateTime = (ts) => new Date(ts).toLocaleString("sr-RS");

// =============================================================================
// Domen / podaci (takmičenja, timovi)
// =============================================================================
const COMPS = [
  "UEFA Champions League",
  "English Premier League",
  "La Liga",
  "Bundesliga",
  "Ligue 1",
  "Serie A",
  "Eredivisie",
  "Primeira Liga",
  "MLS",
  "NBA",
  "EuroLeague",
  "NHL",
  "MLB",
  "NFL",
];

const COMP2SPORT = {
  "UEFA Champions League": "Football",
  "English Premier League": "Football",
  "La Liga": "Football",
  Bundesliga: "Football",
  "Ligue 1": "Football",
  "Serie A": "Football",
  Eredivisie: "Football",
  "Primeira Liga": "Football",
  MLS: "Football",
  NBA: "Basketball",
  EuroLeague: "Basketball",
  NHL: "Ice Hockey",
  MLB: "Baseball",
  NFL: "American Football",
};

const COMP_TEAMS = {
  "English Premier League": [
    "Arsenal","Aston Villa","Bournemouth","Brentford","Brighton","Chelsea","Crystal Palace","Everton","Fulham","Ipswich Town","Leicester City","Liverpool","Manchester City","Manchester United","Newcastle United","Nottingham Forest","Southampton","Tottenham Hotspur","West Ham United","Wolves",
  ],
  "La Liga": [
    "Real Madrid","Barcelona","Atlético Madrid","Sevilla","Valencia","Villarreal","Real Sociedad","Athletic Club","Real Betis","Celta Vigo","Osasuna","Getafe","Rayo Vallecano","Mallorca","Alavés","Las Palmas","Girona","Leganés","Valladolid","Espanyol",
  ],
  "Serie A": [
    "Inter","Milan","Juventus","Napoli","Roma","Lazio","Atalanta","Fiorentina","Bologna","Torino","Udinese","Genoa","Sassuolo","Lecce","Empoli","Cagliari","Verona","Parma","Venezia","Monza",
  ],
  Bundesliga: [
    "Bayern Munich","Borussia Dortmund","RB Leipzig","Bayer Leverkusen","Stuttgart","Eintracht Frankfurt","Wolfsburg","Borussia Mönchengladbach","Werder Bremen","Freiburg","Hoffenheim","Mainz 05","Augsburg","Union Berlin","Bochum","Heidenheim","Köln","Hertha BSC","Hamburg","Hannover 96",
  ],
};

const TEAM_POOL = {
  Football: [
    "Arsenal","Liverpool","Manchester City","Manchester United","Chelsea","Tottenham Hotspur",
    "Newcastle United","Real Madrid","Barcelona","Atlético Madrid","Sevilla","Valencia","Villarreal",
    "Real Sociedad","Athletic Club","Inter","Milan","Juventus","Napoli","Roma","Lazio","Atalanta",
    "Fiorentina","PSG","Marseille","Lyon","Bayern Munich","Borussia Dortmund","RB Leipzig","Bayer Leverkusen",
    "Ajax","PSV","Benfica","Porto",
  ],
  Basketball: ["Lakers", "Celtics", "Warriors", "Bulls", "Nets"],
  Tennis: ["Player A", "Player B", "Player C", "Player D"],
  "Ice Hockey": ["Rangers", "Penguins", "Maple Leafs", "Canadiens"],
  Baseball: ["Yankees", "Dodgers", "Cubs", "Red Sox"],
  "American Football": ["Patriots", "Cowboys", "Packers", "Giants"],
};

function randTeams(r, sport, competition){
  const arr = COMP_TEAMS[competition] || TEAM_POOL[sport] || ["Alpha","Beta","Gamma","Delta"];
  const i = Math.floor(r() * arr.length);
  let j = Math.floor(r() * arr.length);
  if (j === i) j = (j + 1) % arr.length;
  return `${arr[i]} vs ${arr[j]}`;
}

const fKey = (e) => `${e.competition}|${e.teams}|${e.startTime}`;

// =============================================================================
// Trajanje događaja i countdown do završetka
// =============================================================================
const DUR = {
  Football: 2 * 3600e3,
  Basketball: 2.5 * 3600e3,
  "Ice Hockey": 2.2 * 3600e3,
  Baseball: 3 * 3600e3,
  "American Football": 3.5 * 3600e3,
  Tennis: 2 * 3600e3,
};
const eventEnd = (e) => e.startTime + (DUR[e.sport] || 2 * 3600e3);

// =============================================================================
// Kvotne funkcije (market-aware)
// =============================================================================
const OUT = "Konačan ishod";
const GOALS = "Golovi";
const HTFT = "Poluvreme/kraj";
const SPEC = "Specijal";

const R = (r, a, b) => Math.round((a + (b - a) * r()) * 100) / 100;

function oddsFootball(m, sel, r){
  if (m === OUT){
    if (sel === "X") return R(r, 3.1, 3.9);
    return r() < 0.6 ? R(r, 1.5, 2.2) : R(r, 2.3, 3.5);
  }
  if (m === GOALS){
    if (sel === "0-2") return R(r, 1.7, 2.3);
    if (sel === "3+") return R(r, 1.6, 2.1);
    if (sel === "4+") return R(r, 2.3, 3.6);
    if (sel === "5+") return R(r, 3.8, 6.5);
    if (sel === "7+") return R(r, 12, 30);
    if (sel === "GG") return R(r, 1.7, 2.2);
    if (sel === "GG3+") return R(r, 2.0, 3.0);
  }
  if (m === HTFT){
    if (sel === "1-1") return R(r, 2.4, 3.8);
    if (sel === "2-2") return R(r, 2.8, 4.5);
    if (sel === "X-X") return R(r, 4.0, 5.5);
    return R(r, 5.0, 12.0);
  }
  return R(r, 1.5, 3.0);
}

function oddsBasketball(m, _sel, _comp, r){ if (m === "Poeni") return R(r, 1.75, 2.05); return R(r, 1.6, 2.6); }
function oddsHockey(m, _sel, _comp, r){ if (m === GOALS) return R(r, 1.8, 2.1); if (m === HTFT) return R(r, 4.0, 8.0); return R(r, 1.7, 2.7); }
function marketAwareOdds(r, sport, comp, market, sel){
  if (sport === "Football") return oddsFootball(market, sel, r);
  if (sport === "Basketball") return oddsBasketball(market, sel, comp, r);
  if (sport === "Ice Hockey") return oddsHockey(market, sel, comp, r);
  return R(r, 1.6, 3.0);
}

// =============================================================================
// SPECIJAL (fudbal) + NBA igrački specijali (poeni +/-)
// =============================================================================
const SPECIAL_POOL = [
  "CRVENI KARTON NA MEČU",
  "PENAL NA MEČU",
  "VAR PONIŠTIO GOL",
  "GOL GLAVOM",
  "GOL VAN 16",
  "GOL IZ SLOBODNOG UDARCA",
  "AUTOGOL",
];

function specialOdds(type, r){
  const inRange = (lo, hi) => Math.round((lo + (hi - lo) * r()) * 100) / 100;
  switch (type){
    case "PENAL NA MEČU": return inRange(2.8, 4.0);
    case "CRVENI KARTON NA MEČU": return inRange(5.0, 9.0);
    case "VAR PONIŠTIO GOL": return inRange(6.0, 12.0);
    case "GOL GLAVOM": return inRange(2.6, 4.2);
    case "GOL VAN 16": return inRange(5.0, 9.0);
    case "GOL IZ SLOBODNOG UDARCA": return inRange(12.0, 25.0);
    case "AUTOGOL": return inRange(9.0, 16.0);
    default: return inRange(3.0, 9.0);
  }
}

const NBA_STARS = [
  "Nikola Jokić","Luka Dončić","Giannis Antetokounmpo","Stephen Curry","LeBron James","Kevin Durant",
  "Shai Gilgeous-Alexander","Jayson Tatum","Joel Embiid","Anthony Davis","Devin Booker","Kawhi Leonard",
  "Jimmy Butler","Damian Lillard","Kyrie Irving","Anthony Edwards","Donovan Mitchell","Paul George",
  "Tyrese Haliburton","Ja Morant","Jamal Murray","Jalen Brunson","Jaylen Brown","Victor Wembanyama",
  "Zion Williamson","Bogdan Bogdanović",
];
const randNBALine = (r) => { const base = 18 + Math.floor(r() * 17); return base + 0.5; };

// =============================================================================
// Synthetika događaja (24h prozor)
// =============================================================================
function synth(seed, hours = 24){
  const r = rnd32(seed);
  const rows = [];
  const now = Date.now();
  const end = now + hours * 3600e3;

  for (const comp of COMPS){
    const sport = COMP2SPORT[comp];
    const n = 2 + Math.floor(r() * 5); // 2–6 događaja
    for (let i = 0; i < n; i++){
      const st = Math.floor(now + r() * (end - now));
      const teams = randTeams(r, sport, comp);

      const markets = sport === "Football" ? [OUT, GOALS, HTFT, SPEC]
        : sport === "Basketball" ? ["Poeni", SPEC]
        : ["Hendikep", "Ukupno", SPEC];

      let market = pick(r, markets);
      if (market === SPEC && r() < 0.5 && sport !== "Football" && sport !== "Basketball") market = "Hendikep";

      let selection = "";
      if (sport === "Football"){
        if (market === OUT) selection = pick(r, ["1", "X", "2"]);
        else if (market === GOALS) selection = pick(r, ["0-2", "3+", "4+", "5+", "7+", "GG", "GG3+"]);
        else if (market === HTFT) selection = pick(r, ["1-1", "2-2", "X-X", "1-2", "2-1", "1-X", "2-X"]);
        else if (market === SPEC) selection = pick(r, SPECIAL_POOL);
      } else if (sport === "Basketball"){
        if (market === SPEC){
          const name = pick(r, NBA_STARS);
          const side = pick(r, ["VIŠE", "MANJE"]);
          const line = randNBALine(r).toFixed(1);
          selection = `${name} POENI ${side} ${line}`;
        } else if (market === "Poeni"){
          selection = pick(r, ["VIŠE", "MANJE"]);
        } else {
          selection = pick(r, ["1", "2"]);
        }
      } else {
        if (market === SPEC) market = "Hendikep";
        if (market === "Ukupno") selection = pick(r, ["VIŠE", "MANJE"]);
        else selection = pick(r, ["1", "2"]);
      }

      const odds = market === SPEC && sport === "Football"
        ? specialOdds(selection, r)
        : marketAwareOdds(r, sport, comp, market, selection);

      rows.push({
        id: `${comp}|${teams}|${st}|${market}|${selection}`,
        sport,
        competition: comp,
        teams,
        market,
        selection,
        odds: clamp(Number((typeof odds === "number" ? odds : 1.0).toFixed(2)), 1.1, 80),
        startTime: st,
      });
    }
  }
  return rows;
}

// =============================================================================
// Selekcija redova — izgradnja tiketa (log-target heuristika)
// =============================================================================
function bucket(x){ if (x < 1.75) return "short"; if (x < 3.5) return "mid"; return "long"; }
function closestByLogRatio(cands, want){
  const lw = Math.log(want);
  let best = null; let bestD = Infinity;
  for (const e of cands){
    if (e.odds < 1.2 || e.odds > 40) continue;
    const d = Math.abs(Math.log(e.odds) - lw);
    if (d < bestD){ bestD = d; best = e; }
  }
  return best;
}

function buildSeq(rows, legs, lo, hi, maxPerComp, maxSpecials, minSpecials = 0){
  const used = new Set();
  const usedFx = new Set();
  const compCnt = new Map();

  const targetLog = Math.log((lo + hi) / 2);
  let ticket = [];
  let p = 1;
  let spc = 0;

  const add = (e) => {
    used.add(e.id); usedFx.add(fKey(e)); inc(compCnt, e.competition);
    if (e.market === SPEC) spc++;
    ticket.push({ event: e }); p *= e.odds;
  };

  const maxPer = (c) => (compCnt.get(c) || 0) < maxPerComp;
  const ok = (e) => !used.has(e.id) && !usedFx.has(fKey(e)) && maxPer(e.competition) && (spc + (e.market === SPEC ? 1 : 0)) <= maxSpecials;

  const need = { short: Math.ceil(legs * 0.35), mid: Math.ceil(legs * 0.45), long: Math.ceil(legs * 0.2) };

  const bounds = specBounds(legs);
  minSpecials = Math.max(minSpecials, bounds.min);
  maxSpecials = Math.min(maxSpecials, bounds.max);

  const r = rnd32(rows.length ^ legs ^ Math.floor(rows[0]?.odds ?? 17));
  if (r() < 0.08){
    const hot = rows.filter((e) => e.sport === "Football" && e.market === GOALS && e.selection === "7+" && ok(e));
    if (hot.length) add(pick(r, hot));
  }

  for (let s = ticket.length; s < legs; s++){
    const rem = legs - s;
    const want = Math.exp((targetLog - Math.log(p)) / rem);

    const allowed = []; for (const e of rows) if (ok(e)) allowed.push(e);
    if (!allowed.length) break;

    let pool = allowed;
    const pref = allowed.filter((e) => need[bucket(e.odds)] > 0);
    if (pref.length) pool = pref;

    const useSpice = Object.values(need).every((v) => v <= 0) && r() < (legs >= 12 ? 0.22 : 0.15);
    if (useSpice){
      let far = null; let farD = -1; const lw = Math.log(want);
      for (const e of pool){
        if (e.odds < 1.6 || e.odds > 25) continue;
        const d = Math.abs(Math.log(e.odds) - lw);
        if (d > farD){ farD = d; far = e; }
      }
      if (far){ add(far); need[bucket(far.odds)]--; continue; }
    }

    const ch = closestByLogRatio(pool, want);
    if (!ch) break;
    add(ch); need[bucket(ch.odds)]--;
  }

  if (ticket.length < legs){
    for (const e of rows){ if (ticket.length >= legs) break; if (ok(e)) add(e); }
  }

  if (spc < minSpecials){
    const err = (x) => Math.abs(Math.log(Math.max(1e-12, x)) - targetLog);
    let improved = true;
    while (spc < minSpecials && improved){
      improved = false; let bestGain = 0, bestIdx = -1, bestRep = null;
      for (let i = 0; i < ticket.length; i++){
        const old = ticket[i].event; if (old.market === SPEC) continue; const without = p / old.odds;
        for (const e of rows){
          if (e.market !== SPEC) continue; if (used.has(e.id)) continue; const eK = fKey(e); if (usedFx.has(eK)) continue;
          const curCnt = compCnt.get(e.competition) || 0; const oldAdj = old.competition === e.competition ? 1 : 0;
          const afterComp = curCnt - oldAdj + 1; if (afterComp > maxPerComp) continue;
          const p2 = without * e.odds; const gain = err(p) - err(p2);
          if (gain > bestGain){ bestGain = gain; bestIdx = i; bestRep = e; }
        }
      }
      if (bestRep && bestIdx >= 0){
        const old = ticket[bestIdx].event;
        used.delete(old.id); usedFx.delete(fKey(old)); dec(compCnt, old.competition);
        ticket[bestIdx] = { event: bestRep };
        used.add(bestRep.id); usedFx.add(fKey(bestRep)); inc(compCnt, bestRep.competition);
        p = (p / old.odds) * bestRep.odds; spc++; improved = true;
      }
    }
  }

  return { legs: ticket, product: p, inRange: p >= lo && p <= hi };
}

function refineTicket(rows, base, lo, hi, maxPerComp, maxSpecials, minSpecials = 0){
  const targetLog = Math.log((lo + hi) / 2);
  const err = (x) => Math.abs(Math.log(Math.max(1e-12, x)) - targetLog);

  let cur = base.legs.slice();
  let p = base.product;
  const compCnt = new Map();
  let spc = 0;
  const fixtures = new Set();

  for (const { event: ev } of cur){ inc(compCnt, ev.competition); fixtures.add(fKey(ev)); if (ev.market === SPEC) spc++; }

  let improved = true; let tries = 0;
  while (improved && tries < 200){
    improved = false; tries++;
    let bestGain = 0, bestIdx = -1, bestRep = null, bestSpc = spc;
    for (let i = 0; i < cur.length; i++){
      const old = cur[i].event; const oldK = fKey(old); const without = p / old.odds; const want = Math.exp(targetLog - Math.log(without));
      for (const e of rows){
        if (e.id === old.id) continue; const eK = fKey(e);
        if (eK !== oldK && fixtures.has(eK)) continue; // zadrži jedinstven par
        const curCnt = compCnt.get(e.competition) || 0; const oldAdj = old.competition === e.competition ? 1 : 0;
        const afterComp = curCnt - oldAdj + 1; if (afterComp > maxPerComp) continue;
        const nextSpc = spc - (old.market === SPEC ? 1 : 0) + (e.market === SPEC ? 1 : 0);
        const { min, max } = specBounds(cur.length);
        if (nextSpc > Math.min(max, maxSpecials)) continue;
        if (nextSpc < Math.max(min, minSpecials)) continue;
        const p2 = without * e.odds; const gain = err(p) - err(p2);
        if (gain > bestGain){ bestGain = gain; bestIdx = i; bestRep = e; bestSpc = nextSpc; }
      }
    }
    if (bestRep && bestIdx >= 0){
      const old = cur[bestIdx].event; cur[bestIdx] = { event: bestRep };
      p = (p / old.odds) * bestRep.odds; spc = bestSpc;
      const oldCnt = (compCnt.get(old.competition) || 0) - 1; compCnt.set(old.competition, Math.max(0, oldCnt));
      inc(compCnt, bestRep.competition); fixtures.delete(fKey(old)); fixtures.add(fKey(bestRep));
      improved = true; if (p >= lo && p <= hi) break;
    }
  }
  return { legs: cur, product: p, inRange: p >= lo && p <= hi };
}

// =============================================================================
// Ticket helpers (remove, replace & recompute)
// =============================================================================
function computeTicketProduct(legs){ return legs.reduce((acc, l) => acc * l.event.odds, 1); }
function removeLegFromTicket(t, index){
  const legs = t.legs.slice(); if (index < 0 || index >= legs.length) return t;
  legs.splice(index, 1); const product = computeTicketProduct(legs);
  return { legs, product, inRange: product >= TL && product <= TH };
}
function findReplacementCandidate(rows, t, index, maxPerComp, maxSpecials, minSpecials = 0){
  const old = t.legs[index]?.event; if (!old) return null;
  const legs = t.legs.length; const { min, max } = specBounds(legs);
  minSpecials = Math.max(minSpecials, min); maxSpecials = Math.min(maxSpecials, max);

  const compCnt = new Map(); let spc = 0; const fixtures = new Set();
  t.legs.forEach((L, i) => { if (i === index) return; inc(compCnt, L.event.competition); fixtures.add(fKey(L.event)); if (L.event.market === SPEC) spc++; });

  let best = null; let bestD = Infinity;
  for (const e of rows){
    if (e.id === old.id) continue; if (fKey(e) === fKey(old)) continue; if (fixtures.has(fKey(e))) continue;
    if (e.selection === old.selection && e.market === old.market) continue;
    const afterComp = (compCnt.get(e.competition) || 0) + 1; if (afterComp > maxPerComp) continue;
    const nextSpc = spc + (e.market === SPEC ? 1 : 0); if (nextSpc < minSpecials || nextSpc > maxSpecials) continue;
    const d = Math.abs(Math.log(e.odds) - Math.log(old.odds)); if (d < bestD){ bestD = d; best = e; }
  }
  return best;
}
function replaceLegInTicket(t, index, repl){
  const legs = t.legs.slice(); const old = legs[index]?.event; if (!old) return t;
  legs[index] = { event: repl }; const product = (t.product / old.odds) * repl.odds;
  return { legs, product, inRange: product >= TL && product <= TH };
}

// =============================================================================
// Arhiva — helpers
// =============================================================================
function loadArchive(){
  try {
    const s = localStorage.getItem(ARCHIVE_KEY); if (!s) return [];
    const arr = JSON.parse(s); const list = Array.isArray(arr) ? arr : [];
    return list.slice(0, ARCHIVE_CAP);
  } catch { return []; }
}
function pushArchive(list, item, cap = ARCHIVE_CAP){ const next = [item, ...list]; return next.slice(0, cap); }

// =============================================================================
// UI helpers (badge boje, ikonice, akcije)
// =============================================================================
const TIP_CLASS = {
  [OUT]: "bg-emerald-50 text-emerald-800 border-emerald-200",
  Poeni: "bg-sky-50 text-sky-800 border-sky-200",
  Hendikep: "bg-sky-50 text-sky-800 border-sky-200",
  [GOALS]: "bg-amber-50 text-amber-800 border-amber-200",
  Ukupno: "bg-amber-50 text-amber-800 border-amber-200",
  [HTFT]: "bg-violet-50 text-violet-800 border-violet-200",
  [SPEC]: "bg-rose-50 text-rose-800 border-rose-200",
};
const tipCls = (m) => TIP_CLASS[m] || "bg-neutral-50 text-neutral-700 border-neutral-200";

const SPORT_ICON = { Football: "⚽", Basketball: "🏀", Tennis: "🎾", "Ice Hockey": "🏒", Baseball: "⚾", "American Football": "🏈" };
const sportIcon = (s) => SPORT_ICON[s] || "🎲";

const SPORT_LABEL_SR = { Football: "Fudbal", Basketball: "Košarka", Tennis: "Tenis", "Ice Hockey": "Hokej na ledu", Baseball: "Bejzbol", "American Football": "Američki fudbal" };
const sportLabelSr = (s) => SPORT_LABEL_SR[s] || s;

const sportAccentCls = (s) => ({
  Football: "border-l-emerald-300", Basketball: "border-l-sky-300", Tennis: "border-l-lime-300",
  "Ice Hockey": "border-l-cyan-300", Baseball: "border-l-amber-300", "American Football": "border-l-orange-300",
})[s] || "border-l-neutral-200";

const CHIP_BASE = "inline-flex items-center rounded-full border px-2 py-[2px] text-xs font-medium select-none";
const SINGL_BTN_BASE = "items-center rounded-full border px-2 py-[1px] text-[10px] font-semibold bg-indigo-100 text-indigo-700 border-indigo-200 hover:bg-indigo-200 active:scale-95 transition";
const SWAP_BTN_BASE = "items-center rounded-full border px-2 py-[1px] text-[10px] font-semibold bg-amber-100 text-amber-700 border-amber-200 hover:bg-amber-200 active:scale-95 transition";
const DELETE_BTN_BASE = "items-center rounded-full border px-2 py-[1px] text-[10px] font-semibold bg-rose-100 text-rose-700 border-rose-200 hover:bg-rose-200 active:scale-95 transition";

async function copy(text){
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText){ await navigator.clipboard.writeText(text); return true; }
    throw new Error('clipboard API not available');
  } catch {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly',''); ta.style.position='fixed'; ta.style.opacity='0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta);
      if (ok) return true; throw new Error('execCommand copy failed');
    } catch {
      try { window.prompt?.('Kopiraj ručno (Ctrl/Cmd+C, pa Enter):', text); } catch {}
      return false;
    }
  }
}

function SkeletonCard(){
  return (
    <div className="space-y-3 animate-pulse">
      <div className="rounded-2xl bg-white ring-1 ring-neutral-200 overflow-hidden shadow-sm">
        <div className="h-10 bg-neutral-100" />
        {[...Array(6)].map((_, i) => (
          <div key={i} className={"h-10 " + (i % 2 ? "bg-neutral-50" : "bg-white")}></div>
        ))}
      </div>
      <div className="rounded-xl p-6 bg-gradient-to-r from-amber-100 via-yellow-100 to-amber-50 border border-amber-300">
        <div className="h-6 w-2/5 bg-amber-200/60 rounded" />
        <div className="mt-2 h-8 w-3/5 bg-amber-200/70 rounded" />
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="h-12 rounded-lg bg-neutral-200 flex-1" />
        <div className="h-12 rounded-lg bg-neutral-300 flex-1" />
      </div>
    </div>
  );
}

function AIBetGeneratorV2(){
  const [ticket, setTicket] = useState(null);
  const [seed, setSeed] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [showToast, setShowToast] = useState(false);
  const [visibleCount, setVisibleCount] = useState(0);
  const [revealing, setRevealing] = useState(false);
  const [singleStake, setSingleStake] = useState(() => { try { const v = localStorage.getItem("singleStake"); return v ? Number(v) : 100; } catch { return 100; } });
  const [archive, setArchive] = useState(() => { try { return loadArchive(); } catch { return []; } });
  const [showArchive, setShowArchive] = useState(() => { try { const v = localStorage.getItem("showArchive"); return v ? v === "1" : false; } catch { return false; } });
  const revealTimer = useRef(null);
  const [now, setNow] = useState(Date.now());
  const [rowsPool, setRowsPool] = useState([]);

  useEffect(() => { try { localStorage.setItem("singleStake", String(singleStake)); } catch {} }, [singleStake]);
  useEffect(() => { try { localStorage.setItem(ARCHIVE_KEY, JSON.stringify(archive)); } catch {} }, [archive]);
  useEffect(() => { try { localStorage.setItem("showArchive", showArchive ? "1" : "0"); } catch {} }, [showArchive]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { return () => { if (revealTimer.current){ clearInterval(revealTimer.current); revealTimer.current = null; } }; }, []);

  const gen = () => {
    if (busy) return; setBusy(true);
    if (revealTimer.current){ clearInterval(revealTimer.current); revealTimer.current = null; }
    setVisibleCount(0); setRevealing(false);

    const baseSeed = Date.now() + seed; const r = rnd32(baseSeed);
    const legs = LEGS_MIN + Math.floor(r() * (LEGS_MAX - LEGS_MIN + 1));

    let chosenTicket = null; let usedRows = [];

    for (let i = 0; i <= TRIES; i++){
      const rows = synth(baseSeed + i, 24); const { min } = specBounds(legs);
      const base = buildSeq(rows, legs, TL, TH, MAX_PER_COMP, 3, min);
      const t = base.inRange ? base : refineTicket(rows, base, TL, TH, MAX_PER_COMP, 3, min);
      if (t.inRange){ chosenTicket = t; usedRows = rows; break; }
      if (i === TRIES){ chosenTicket = t; usedRows = rows; }
    }

    setSeed((s) => s + 1); setTicket(chosenTicket); setRowsPool(usedRows); setRevealing(true);

    let i = 0; revealTimer.current = setInterval(() => {
      i += 1; setVisibleCount(i);
      if (!chosenTicket?.legs?.length || i >= chosenTicket.legs.length){
        if (revealTimer.current) clearInterval(revealTimer.current); revealTimer.current = null; setRevealing(false);
      }
    }, 90);

    setBusy(false);
  };

  useEffect(() => { if (!ticket && !busy) gen(); }, []);

  const toast = (msg) => { setNotice(msg); setShowToast(true); setTimeout(() => setShowToast(false), 2200); setTimeout(() => setNotice(""), 2400); };

  const logSingleToArchive = (ev, stake, potential) => {
    const item = { kind: "single", id: "SING-" + Date.now().toString(36).toUpperCase(), at: Date.now(), sport: ev.sport, competition: ev.competition, teams: ev.teams, market: ev.market, selection: ev.selection, odds: ev.odds, stake, potentialPayout: potential };
    setArchive((prev) => pushArchive(prev, item));
  };

  const playSingle = async (ev) => {
    const potential = Math.round(singleStake * ev.odds);
    const payload = { single: true, stake: singleStake, stakeCurrency: "RSD", sport: ev.sport, competition: ev.competition, teams: ev.teams, market: ev.market, selection: ev.selection, odds: ev.odds, eventStart: ev.startTime, potentialPayout: potential };
    await copy(JSON.stringify(payload, null, 2)); logSingleToArchive(ev, singleStake, potential);
    toast(`SINGL UPLAĆEN (${fmtEu(singleStake)} RSD) • Potencijalno: ${fmtEu(potential)} RSD`);
  };

  const removeLeg = (idx) => {
    if (!ticket) return; const t2 = removeLegFromTicket(ticket, idx); setTicket(t2); setVisibleCount((vc) => Math.min(vc, t2.legs.length)); toast(`Događaj obrisan • Preostalo parova: ${t2.legs.length}`);
  };

  const changeLeg = (idx) => {
    if (!ticket) return; const old = ticket.legs[idx]?.event;
    let cand = findReplacementCandidate(rowsPool, ticket, idx, MAX_PER_COMP, 3, specBounds(ticket.legs.length).min);
    if (!cand){
      for (let k = 0; k < 3 && !cand; k++){
        const extraRows = synth((Date.now() ^ seed ^ (idx + 1) ^ k) >>> 0, 24);
        cand = findReplacementCandidate(extraRows, ticket, idx, MAX_PER_COMP, 3, specBounds(ticket.legs.length).min);
        if (cand) setRowsPool(extraRows);
      }
    }
    if (!cand){ toast("Nema odgovarajuće zamene za ovaj događaj."); return; }
    const t2 = replaceLegInTicket(ticket, idx, cand); setTicket(t2); setVisibleCount((vc) => Math.max(vc, idx + 1));
    toast(`Događaj PROMENJEN • kvota ${old?.odds?.toFixed?.(2) ?? "-"} → ${cand.odds.toFixed(2)}`);
  };

  const pay = async () => {
    if (!ticket) return; const legs = ticket.legs.length; const { base, bonus, total, pct } = computePayout(ticket.product, legs, STAKE);
    const slipId = "SLIP-" + Date.now().toString(36).toUpperCase();
    const payload = { slipId, stake: STAKE, stakeCurrency: "RSD", product: Math.round(ticket.product), payout: total, payoutBeforeBonus: base, bonusPct: pct, bonusAmount: bonus, payoutWithBonus: total, payoutCurrency: "RSD", legs: ticket.legs.map((l, i) => ({ i, sport: l.event.sport, competition: l.event.competition, teams: l.event.teams, market: l.event.market, selection: l.event.selection, odds: l.event.odds })) };
    await copy(JSON.stringify(payload, null, 2));
    const archItem = { kind: "ticket", id: slipId, at: Date.now(), legs, product: Math.round(ticket.product), stake: STAKE, payoutBeforeBonus: base, bonusPct: pct, bonusAmount: bonus, payoutWithBonus: total, items: ticket.legs.map((l) => ({ sport: l.event.sport, competition: l.event.competition, teams: l.event.teams, market: l.event.market, selection: l.event.selection, odds: l.event.odds })) };
    setArchive((prev) => pushArchive(prev, archItem));
    toast("Uspešno ste uplatili tiket. SREĆNO!"); setTimeout(() => gen(), 600);
  };

  const payout = useMemo(() => {
    if (!ticket) return { base: 0, bonus: 0, total: 0, pct: 0, legs: 0 };
    const legs = ticket.legs.length; const { base, bonus, total, pct } = computePayout(ticket.product, legs, STAKE);
    return { base, bonus, total, pct, legs };
  }, [ticket]);

  const lastEnd = useMemo(() => {
    if (!ticket) return Date.now(); let m = 0; for (const l of ticket.legs) m = Math.max(m, eventEnd(l.event)); return m;
  }, [ticket]);

  const left = Math.max(0, lastEnd - now);

  const btnBase = "flex-1 rounded-lg px-3 py-3 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.99] transition";
  const payBtnClass = btnBase + " bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-lg shadow-emerald-600/20 focus-visible:ring-emerald-400";
  const genBtnClass = btnBase + " bg-neutral-800 hover:bg-neutral-900 shadow-lg shadow-black/20 focus-visible:ring-neutral-400";

  const [betpot, setBetpot] = useState(1_000_000);
  useEffect(() => { const id = setInterval(() => setBetpot((v) => v + Math.floor(50 + Math.random() * 250)), 1800); return () => clearInterval(id); }, []);

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <div className="max-w-5xl mx-auto p-4 md:p-6 lg:p-8">
        <header className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">AI BET GENERATOR <span className="text-neutral-400 font-black">v2</span></h1>
          <div className="flex items-center gap-2">
            <button className="text-xs px-2 py-1 rounded border bg-white hover:bg-neutral-50" onClick={() => setShowArchive((s) => !s)}>
              {showArchive ? "Sakrij arhivu" : `Prikaži arhivu (${archive.length})`}
            </button>
          </div>
        </header>

        {/* BETPOT / PROMO */}
        <div className="mb-4 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-100 via-yellow-100 to-amber-50 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">SVAKI TIKET UČESTVUJE!</div>
          <div className="mt-1 text-sm text-amber-800">BETPOT trenutno:</div>
          <div className="big-figure tabular-nums text-3xl sm:text-4xl md:text-5xl font-black text-amber-900 select-none animate-pulse">{fmtMoney(betpot)}</div>
        </div>

        {/* Tiket / tabela */}
        <div className="rounded-2xl overflow-hidden bg-white ring-1 ring-neutral-200 shadow-sm">
          <div className="px-4 py-3 bg-neutral-100/60 flex items-center justify-between">
            <div className="text-sm font-semibold">Tiket ({payout.legs} parova) • Kraj poslednjeg: <span className="tabular-nums">{fmtLeft(left)}</span></div>
            <div className="text-xs text-neutral-500">Target product: {fmtEu((TL + TH) / 2)}</div>
          </div>

          {!ticket ? (
            <div className="p-4"><SkeletonCard /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-neutral-50 text-neutral-600">
                  <tr>
                    <th className="text-left px-4">Sport</th>
                    <th className="text-left">Takmičenje</th>
                    <th className="text-left">Par</th>
                    <th className="text-left">Tržište</th>
                    <th className="text-left">Tip</th>
                    <th className="text-right pr-4">Kvota</th>
                    <th className="text-right pr-4">Akcije</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100/60">
                  {ticket.legs.slice(0, revealing ? visibleCount : ticket.legs.length).map((L, i) => (
                    <tr key={L.event.id + ":" + i} className={`border-l-4 ${sportAccentCls(L.event.sport)}`}>
                      <td className="px-4 whitespace-nowrap"><span className="mr-1">{sportIcon(L.event.sport)}</span>{sportLabelSr(L.event.sport)}</td>
                      <td className="whitespace-nowrap">{L.event.competition}</td>
                      <td className="whitespace-nowrap">{L.event.teams}</td>
                      <td className="whitespace-nowrap">
                        <span className={`${CHIP_BASE} ${tipCls(L.event.market)}`}>{L.event.market}</span>
                      </td>
                      <td className="whitespace-nowrap">{L.event.selection}</td>
                      <td className="text-right tabular-nums pr-4 font-semibold">{L.event.odds.toFixed(2)}</td>
                      <td className="text-right pr-4">
                        <div className="flex items-center justify-end gap-2">
                          <button aria-label={`Singl ${L.event.teams} — ${L.event.selection}`} className={"inline-flex " + SINGL_BTN_BASE} onClick={() => playSingle(L.event)}>SINGL</button>
                          <button aria-label={`Zameni događaj ${i + 1} u tiketu`} className={"inline-flex " + SWAP_BTN_BASE} onClick={() => changeLeg(i)}>ZAMENI</button>
                          <button aria-label={`Obriši događaj ${i + 1} iz tiketa`} className={"inline-flex " + DELETE_BTN_BASE} onClick={() => removeLeg(i)}>OBRIŠI</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Footer: isplata & kontrole */}
          <div className="p-4 bg-neutral-50 flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
            <div className="flex items-end gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-neutral-600">Uplata:</div>
                <div className="tabular-nums text-lg font-bold">{fmtMoney(STAKE)}</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wide text-neutral-600">Multiplikator (produkt):</div>
                <div className="tabular-nums text-lg font-bold">{ticket ? fmtEu(Math.round(ticket.product)) : "-"}</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wide text-neutral-600">Bonus po parovima:</div>
                <div className="tabular-nums text-lg font-bold">+{payout.pct}%</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wide text-neutral-600">Potencijalna isplata:</div>
                <div className="big-figure tabular-nums text-2xl md:text-3xl font-black">{fmtMoney(payout.total)}</div>
              </div>
            </div>
            <div className="flex gap-3">
              <button className={payBtnClass} onClick={pay} disabled={!ticket || busy}>UPLATI TIKET</button>
              <button className={genBtnClass} onClick={gen} disabled={busy}>GENERIŠI NOVI TIKET</button>
            </div>
          </div>
        </div>

        {/* Arhiva */}
        {showArchive && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold text-neutral-700 mb-2">Arhiva (poslednjih {archive.length})</h2>
            {archive.length === 0 ? (
              <div className="text-sm text-neutral-500">Još uvek nema sačuvanih stavki.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {archive.map((it, idx) => (
                  <div key={it.id + ":" + idx} className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
                    <div className="text-xs text-neutral-500">{fmtDateTime(it.at)}</div>
                    {it.kind === "single" ? (
                      <div className="mt-1">
                        <div className="text-sm font-semibold">SINGL • {it.teams}</div>
                        <div className="text-xs">{sportLabelSr(it.sport)} • {it.competition}</div>
                        <div className="text-xs">{it.market} — {it.selection}</div>
                        <div className="mt-1 text-sm tabular-nums">Ulog: {fmtMoney(it.stake)} • Kvota: {it.odds.toFixed(2)} • Pot: {fmtMoney(it.potentialPayout)}</div>
                      </div>
                    ) : (
                      <div className="mt-1">
                        <div className="text-sm font-semibold">TIKET • {it.legs} parova</div>
                        <div className="text-xs">Produkt: {fmtEu(it.product)} • Ulog: {fmtMoney(it.stake)} • Bonus: +{it.bonusPct}%</div>
                        <div className="text-xs">Isplata: {fmtMoney(it.payoutWithBonus)}</div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Kontrole za singl ulog */}
        <section className="mt-6">
          <div className="inline-flex items-center gap-2 rounded-full border px-3 py-2 bg-white">
            <label className="text-xs text-neutral-600">ULOG ZA OPKLADE U SINGLU:</label>
            <input
              type="number"
              className="w-24 text-right tabular-nums px-2 py-1 rounded border bg-neutral-50 focus-visible:outline-none focus-visible:ring-2"
              value={singleStake}
              min={10}
              step={10}
              onChange={(e) => setSingleStake(Math.max(10, Number(e.target.value || 0)))}
              onBlur={(e) => { let v = Number(e.currentTarget.value || 0); if (!Number.isFinite(v)) v = 10; v = Math.max(10, Math.round(v / 10) * 10); setSingleStake(v); }}
            />
            <span className="text-xs text-neutral-600">RSD</span>
          </div>
        </section>

        {/* Toast */}
        {showToast && (
          <div className="fixed bottom-4 right-4 z-50" role="status" aria-live="polite">
            <div className="rounded-xl bg-neutral-900 text-white px-4 py-3 shadow-xl/40 shadow-black/40">
              <div className="text-sm font-medium">{notice}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// Mount React app
// =============================================================================
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<AIBetGeneratorV2 />);

// =============================================================================
// Mini "testovi" (smoke) — ispis u konzolu
// =============================================================================
(function runSelfChecks(){
  try {
    console.groupCollapsed?.("[AIBetGeneratorV2] Self-checks");
    for (let i=7;i<=20;i++){ const a=bonusPctFor(i), b=bonusPctFor(Math.max(7,i-1)); console.assert(a>=b, `bonusPct ${a} < ${b} for legs=${i}`); }
    const p = 1_000_000; const legs = 12; const {base, total} = computePayout(p, legs, 10); console.assert(total>=base, "Total should be >= base");
    console.assert(specBounds(9).max === 2 && specBounds(10).max === 3, "Spec bounds mismatch");
    console.assert(fmtEu(1234567) === "1.234.567", "fmtEu thousands");
    console.assert(fmtEu(1234.5, 2) === "1.234,50", "fmtEu decimals");
    const mockLegs = [{event:{id:"1",sport:"Football",competition:"La Liga",teams:"A vs B",market:"Konačan ishod",selection:"1",odds:1.5,startTime:0}},{event:{id:"2",sport:"Football",competition:"La Liga",teams:"C vs D",market:"Konačan ishod",selection:"2",odds:2,startTime:0}}];
    const mockT = { legs: mockLegs, product: computeTicketProduct(mockLegs), inRange: true };
    const t2 = removeLegFromTicket(mockT, 0); console.assert(Math.abs(t2.product - computeTicketProduct(t2.legs)) < 1e-9, "product recompute mismatch");
    console.log("Self-checks: OK");
  } catch (e) { console.warn("Self-checks failure", e); }
  finally { console.groupEnd?.(); }
})();
