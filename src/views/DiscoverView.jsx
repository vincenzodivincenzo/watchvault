import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Poster,
  VaultMark,
  Progress,
  showState,
  isCanonEpisode,
  isAiredEpisode,
 nextEpisode, epCode, } from "../ui.jsx";
import { Check, Plus } from "lucide-react";
import CatalogResults from "./CatalogResults.jsx";
import { useOpenGenre } from "../genres.js";
import { DetailCard, favoriteAction } from "../DetailCard.jsx";
import { showSignal, lastWatchedAt } from "../schedule.js";
import { img, recommendations, similar, movieDetails, tvDetails } from "../tmdb.js";
import {
  addMovieFromTmdb,
  addShowFromTmdb,
  markItemWatched,
  inLibrary,
} from "../libops.js";

// Discover is the home page: your own library up top (keep watching, new
// episodes, long-paused shows), then recommendations that refresh themselves.
const STALE_MS = 6 * 60 * 60 * 1000;
// Seeds: titles whose recommendations feed Home. SEEDS_PER_KIND are drawn
// each round from the SEED_POOL best-loved titles of each kind, so the feed
// changes between batches instead of always asking about the same ten.
const SEEDS_PER_KIND = 8;
const SEED_POOL = 24;
// Disliked titles whose recommendations are pushed down.
const NEG_SEEDS = 4;
// Dismiss this many suggestions from one "Because you watched X" and X stops
// being a seed.
const DISMISS_SEED_LIMIT = 3;
const PAUSED_AFTER_DAYS = 60;

// TMDB genre ids are stable — good enough for card tags without extra calls.
const MOVIE_GENRES = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History",
  27: "Horror", 10402: "Music", 9648: "Mystery", 10749: "Romance",
  878: "Science Fiction", 53: "Thriller", 10752: "War", 37: "Western",
};
// These must be TMDB's own TV genre names, because that is what tvMeta stores
// on each show and what the taste map is therefore keyed by. Shortening
// "Action & Adventure" to "Action" here meant every TV taste lookup for the two
// biggest show genres silently missed and returned zero.
const TV_GENRES = {
  10759: "Action & Adventure", 16: "Animation", 35: "Comedy", 80: "Crime",
  99: "Documentary", 18: "Drama", 10751: "Family", 10762: "Kids",
  9648: "Mystery", 10764: "Reality", 10765: "Sci-Fi & Fantasy", 10766: "Soap",
  10768: "War & Politics", 37: "Western",
};

export function genreNames(kindApi, ids) {
  const table = kindApi === "movie" ? MOVIE_GENRES : TV_GENRES;
  return (ids || []).map((id) => table[id]).filter(Boolean);
}

// Cards show at most two tags; scoring uses all of them.
function genreTags(kindApi, ids) {
  return genreNames(kindApi, ids).slice(0, 2);
}

function recencyBonus(iso) {
  if (!iso) return 0;
  const days = (Date.now() - new Date(iso).getTime()) / 86400000;
  if (days <= 90) return 40;
  if (days <= 365) return 15;
  return 0;
}

function showProgress(s) {
  let watched = 0;
  let total = 0;
  for (const se of s.seasons)
    for (const e of se.episodes) {
      if (!isCanonEpisode(se, e) || !isAiredEpisode(e)) continue;
      total++;
      if (e.isWatched) watched++;
    }
  return { watched, total };
}

// What one title says about your taste, from -3 (disliked) to about +5.
// Stars count both ways; for series, finishing counts and giving up counts
// against. Unwatched titles say nothing.
export function itemSignal(item, kind) {
  const r = item.rating || 0;
  let s;
  if (kind === "movie") {
    if (!item.isWatched) return 0;
    s = 1;
  } else {
    const { watched, total } = showProgress(item);
    if (!watched) return 0;
    const frac = total ? watched / total : 0;
    const last = lastWatchedAt(item, { realOnly: true });
    const stale = !last || Date.now() - new Date(last).getTime() > 180 * 86400000;
    if (item.status === "stopped") s = -2;
    else if (frac >= 0.8) s = 2;
    else if (frac < 0.3 && stale) s = -1;
    else s = 1;
  }
  if (r >= 4) s += r - 2;
  else if (r === 2) s = -2;
  else if (r === 1) s = -3;
  if (item.isFavorite) s += 2;
  return s;
}

function lastSeen(item, kind) {
  return kind === "movie" ? item.watchedAt : lastWatchedAt(item, { realOnly: true });
}

// Liked titles, best first: how much you liked it, then how recently.
function seedPool(lib, kind, blocked) {
  const list = kind === "movie" ? lib.movies : lib.shows;
  return list
    .filter((x) => x.meta?.tmdbId && !blocked.has(x.title))
    .map((x) => ({ x, sig: itemSignal(x, kind) }))
    .filter((c) => c.sig >= 2)
    .map((c) => ({ ...c, score: c.sig * 20 + recencyBonus(lastSeen(c.x, kind)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, SEED_POOL);
}

// Weighted draw without replacement: favourites come up most often, but
// every liked title in the pool gets a turn across batches.
function drawSeeds(pool, n) {
  const left = [...pool];
  const out = [];
  while (out.length < n && left.length) {
    const total = left.reduce((t, c) => t + c.score, 0);
    let r = Math.random() * total;
    let i = 0;
    while (i < left.length - 1 && (r -= left[i].score) > 0) i++;
    out.push(left.splice(i, 1)[0].x);
  }
  return out;
}

function negativeSeeds(lib) {
  const all = [
    ...lib.movies.filter((m) => m.meta?.tmdbId).map((x) => ({ x, kindApi: "movie", sig: itemSignal(x, "movie") })),
    ...lib.shows.filter((s) => s.meta?.tmdbId).map((x) => ({ x, kindApi: "tv", sig: itemSignal(x, "show") })),
  ];
  return all
    .filter((c) => c.sig <= -2)
    .sort((a, b) => (lastSeen(b.x, b.kindApi === "movie" ? "movie" : "show") || "").localeCompare(lastSeen(a.x, a.kindApi === "movie" ? "movie" : "show") || ""))
    .slice(0, NEG_SEEDS);
}

function dismissedInfo(lib) {
  const list = lib.notInterested || [];
  const ids = new Set(list.map((d) => `${d.kind}-${d.tmdbId}`));
  // Keyed by genre NAME so it can be compared against the taste map, which is
  // also keyed by name. Counting raw ids made the two incomparable.
  const byGenre = new Map();
  const bySeed = new Map();
  for (const d of list) {
    for (const g of genreNames(d.kind === "movie" ? "movie" : "tv", d.genreIds))
      byGenre.set(g, (byGenre.get(g) || 0) + 1);
    if (d.because) bySeed.set(d.because, (bySeed.get(d.because) || 0) + 1);
  }
  const blockedSeeds = new Set([...bySeed].filter(([, n]) => n >= DISMISS_SEED_LIMIT).map(([t]) => t));
  return { ids, byGenre, blockedSeeds };
}

// Taste per genre, from what you finish and how you rate, not from what you
// merely start. `net` can go negative; `liked` only counts the positives, for
// weighing dismissals against.
function tasteGenres(lib) {
  const net = new Map();
  const liked = new Map();
  const bump = (item, sig) => {
    if (!sig) return;
    for (const g of item.meta?.genres || []) {
      net.set(g, (net.get(g) || 0) + sig);
      if (sig > 0) liked.set(g, (liked.get(g) || 0) + sig);
    }
  };
  for (const m of lib.movies) bump(m, itemSignal(m, "movie"));
  for (const s of lib.shows) bump(s, itemSignal(s, "show"));
  const max = Math.max(1, ...[...net.values()].map(Math.abs));
  return { net, liked, max };
}

// Share of what you have watched, per release decade.
function eraShares(lib) {
  const counts = new Map();
  let n = 0;
  const add = (y) => {
    if (!y) return;
    const d = Math.floor(Number(y) / 10) * 10;
    counts.set(d, (counts.get(d) || 0) + 1);
    n++;
  };
  for (const m of lib.movies) if (m.isWatched) add(m.year);
  for (const s of lib.shows)
    if (showProgress(s).watched) add(s.meta?.firstAirDate?.slice(0, 4) || s.year);
  return (year) => (n && year ? (counts.get(Math.floor(Number(year) / 10) * 10) || 0) / n : 0);
}

function passesQuality(r, kindApi) {
  const votes = r.vote_count ?? 0;
  const score = r.vote_average ?? 0;
  return votes >= (kindApi === "movie" ? 200 : 50) && score >= 6;
}

function toRec(r, kindApi, seedTitle) {
  // seedTitle is the "Because you watched" title; dismissals are counted per seed.
  const kind = kindApi === "tv" ? "show" : "movie";
  return {
    id: r.id,
    kind,
    title: kindApi === "movie" ? r.title : r.name,
    year: (kindApi === "movie" ? r.release_date : r.first_air_date)?.slice(0, 4) || null,
    poster: r.poster_path,
    backdrop: r.backdrop_path,
    overview: r.overview,
    vote: r.vote_average,
    genreIds: r.genre_ids || [],
    tags: genreTags(kindApi, r.genre_ids),
    because: seedTitle,
  };
}

export async function buildDiscover(lib, key, round) {
  const dismissed = dismissedInfo(lib);
  const taste = tasteGenres(lib);
  const era = eraShares(lib);
  const page = 1 + (round % 2);
  const seeds = [
    ...drawSeeds(seedPool(lib, "show", dismissed.blockedSeeds), SEEDS_PER_KIND).map((s) => ({ kindApi: "tv", item: s })),
    ...drawSeeds(seedPool(lib, "movie", dismissed.blockedSeeds), SEEDS_PER_KIND).map((m) => ({ kindApi: "movie", item: m })),
  ];

  // Every request in parallel: recommendations for each seed, "similar" for
  // the first few of each kind, and recommendations of disliked titles.
  const fetchSeed = async (seed, i) => {
    const id = seed.item.meta.tmdbId;
    const want = [recommendations(key, seed.kindApi, id, page)];
    if (i % SEEDS_PER_KIND < 3) want.push(similar(key, seed.kindApi, id, 1));
    const lists = await Promise.allSettled(want);
    return lists.flatMap((l) => (l.status === "fulfilled" ? l.value : []));
  };
  const negs = negativeSeeds(lib);
  const [seedResults, negResults] = await Promise.all([
    Promise.all(seeds.map(fetchSeed)),
    Promise.all(
      negs.map((n) => recommendations(key, n.kindApi, n.x.meta.tmdbId, 1).catch(() => []))
    ),
  ]);
  // How often each title turns up next to things you disliked.
  const negHits = new Map();
  negResults.forEach((recs, i) => {
    const kind = negs[i].kindApi === "tv" ? "show" : "movie";
    for (const r of recs) negHits.set(`${kind}-${r.id}`, (negHits.get(`${kind}-${r.id}`) || 0) + 1);
  });

  const perSeed = [];
  const byId = new Map();
  seeds.forEach((seed, si) => {
    const items = [];
    const mine = new Set();
    for (const r of seedResults[si]) {
      if (!passesQuality(r, seed.kindApi)) continue;
      const kind = seed.kindApi === "tv" ? "show" : "movie";
      const k = `${kind}-${r.id}`;
      if (mine.has(k)) continue; // recommendations and similar can overlap
      mine.add(k);
      if (inLibrary(lib, seed.kindApi === "tv" ? "tv" : "movie", r.id)) continue;
      if (dismissed.ids.has(k)) continue;
      const rec = toRec(r, seed.kindApi, seed.item.title);
      items.push(rec);
      const cur = byId.get(k);
      if (cur) cur.hits++;
      else byId.set(k, { ...rec, hits: 1 });
      if (items.length >= 18) break;
    }
    if (items.length)
      perSeed.push({ seed: seed.item.title, kindApi: seed.kindApi, tmdbId: seed.item.meta.tmdbId, page, items });
  });

  // A dismissal is evidence against a genre only in proportion to how much you
  // have actually loved that genre. Counting dismissals absolutely meant seven
  // rejected shonen series outweighed nine years of anime, and six rejected
  // dramas outweighed Drama being the single strongest genre in the library.
  // d/(d+t) is self-normalising: it approaches the cap when there is no
  // countervailing evidence, and collapses to nearly zero when there is.
  const MAX_GENRE_PENALTY = 3;
  const namesOf = (rec) => genreNames(rec.kind === "movie" ? "movie" : "tv", rec.genreIds);
  const genrePenalty = (rec) =>
    namesOf(rec).reduce((p, name) => {
      const no = dismissed.byGenre.get(name) || 0;
      if (!no) return p;
      const yes = taste.liked.get(name) || 0;
      return p + (MAX_GENRE_PENALTY * no) / (no + yes);
    }, 0);
  // -4..+4: the average of how you feel about each of its genres.
  const tasteBoost = (rec) => {
    const names = namesOf(rec);
    if (!names.length) return 0;
    return (4 * names.reduce((t, n) => t + (taste.net.get(n) || 0) / taste.max, 0)) / names.length;
  };
  const rank = (r) =>
    r.hits * 10 +
    (r.vote || 0) +
    tasteBoost(r) +
    5 * era(r.year) -
    genrePenalty(r) -
    6 * (negHits.get(`${r.kind}-${r.id}`) || 0);

  // Top picks with a variety pass: each pick makes the next one from the same
  // main genre or the same seed a little less likely, so twelve crime dramas
  // from one show cannot fill the row.
  const claimed = new Set();
  const pool = [...byId.values()].sort((a, b) => rank(b) - rank(a)).slice(0, 80);
  const genreUsed = new Map();
  const seedUsed = new Map();
  const topPicks = [];
  while (topPicks.length < 12 && pool.length) {
    let best = 0;
    let bestScore = -Infinity;
    pool.forEach((r, i) => {
      const g = namesOf(r)[0];
      const sc = rank(r) - 3 * (genreUsed.get(g) || 0) - 4 * (seedUsed.get(r.because) || 0);
      if (sc > bestScore) {
        bestScore = sc;
        best = i;
      }
    });
    const pick = pool.splice(best, 1)[0];
    topPicks.push(pick);
    claimed.add(`${pick.kind}-${pick.id}`);
    const g = namesOf(pick)[0];
    genreUsed.set(g, (genreUsed.get(g) || 0) + 1);
    seedUsed.set(pick.because, (seedUsed.get(pick.because) || 0) + 1);
  }

  const rows = [];
  for (const ps of perSeed) {
    const items = ps.items
      .filter((x) => !claimed.has(`${x.kind}-${x.id}`))
      .sort((a, b) => rank({ ...b, hits: 0 }) - rank({ ...a, hits: 0 }))
      .slice(0, 10);
    if (items.length >= 4) {
      for (const x of items) claimed.add(`${x.kind}-${x.id}`);
      rows.push({ seed: ps.seed, kindApi: ps.kindApi, tmdbId: ps.tmdbId, page: ps.page, items });
    }
  }

  return { generatedAt: new Date().toISOString(), round, topPicks, rows };
}

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default function DiscoverView({ lib, query = "", update, notify, onOpenShow, onOpenMovie }) {
  const key = lib.settings?.tmdbKey;
  const data = lib.discover;
  const [loading, setLoading] = useState(false);
  const [moreBusy, setMoreBusy] = useState(null);
  const [openRec, setOpenRec] = useState(null);
  const [adding, setAdding] = useState(null);
  const running = useRef(false);

  const stale = !data || Date.now() - new Date(data.generatedAt).getTime() > STALE_MS;

  // The feed is cached for hours, and titles get added from the shelves and
  // search in the meantime. Filter at render so nothing you already own or
  // dismissed is ever suggested, whenever the feed was built.
  const feed = useMemo(() => {
    if (!data) return null;
    const dismissed = dismissedInfo(lib);
    const keep = (x) =>
      !dismissed.ids.has(`${x.kind}-${x.id}`) &&
      !inLibrary(lib, x.kind === "movie" ? "movie" : "tv", x.id);
    return {
      ...data,
      topPicks: data.topPicks.filter(keep),
      rows: data.rows
        .map((row) => ({ ...row, items: row.items.filter(keep) }))
        .filter((row) => row.items.length > 0),
    };
  }, [data, lib.movies, lib.shows, lib.notInterested]);

  useEffect(() => {
    if (key && stale && !running.current) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, stale]);

  async function refresh() {
    running.current = true;
    setLoading(true);
    try {
      const round = (data?.round ?? -1) + 1;
      const feed = await buildDiscover(lib, key, round);
      update((next) => {
        next.discover = feed;
      });
    } catch (e) {
      notify(`Discover refresh failed: ${String(e).slice(0, 120)}`);
    } finally {
      running.current = false;
      setLoading(false);
    }
  }

  // ＋ More on a "Because you watched" row: pull the seed's next page.
  async function loadMore(row) {
    setMoreBusy(row.seed);
    try {
      const nextPage = (row.page || 1) + 1;
      const recs = await recommendations(key, row.kindApi, row.tmdbId, nextPage);
      const dismissed = dismissedInfo(lib);
      const existing = new Set([
        ...(lib.discover?.topPicks || []).map((x) => `${x.kind}-${x.id}`),
        ...(lib.discover?.rows || []).flatMap((rw) => rw.items.map((x) => `${x.kind}-${x.id}`)),
      ]);
      const fresh = [];
      for (const r of recs) {
        if (!passesQuality(r, row.kindApi)) continue;
        const rec = toRec(r, row.kindApi, row.seed);
        const k = `${rec.kind}-${rec.id}`;
        if (existing.has(k) || dismissed.ids.has(k)) continue;
        if (inLibrary(lib, row.kindApi === "tv" ? "tv" : "movie", rec.id)) continue;
        fresh.push(rec);
        if (fresh.length >= 8) break;
      }
      if (!fresh.length) {
        notify(`No more good matches from ${row.seed} right now`);
        return;
      }
      update((next) => {
        const target = next.discover?.rows.find((rw) => rw.seed === row.seed);
        if (target) {
          target.items.push(...fresh);
          target.page = nextPage;
        }
      });
    } catch (e) {
      notify(`Could not load more: ${String(e).slice(0, 120)}`);
    } finally {
      setMoreBusy(null);
    }
  }

  function dropEverywhere(next, rec) {
    if (!next.discover) return;
    const not = (x) => !(x.kind === rec.kind && x.id === rec.id);
    next.discover.topPicks = next.discover.topPicks.filter(not);
    for (const row of next.discover.rows) row.items = row.items.filter(not);
    next.discover.rows = next.discover.rows.filter((row) => row.items.length > 0);
  }

  function dismiss(rec) {
    update((next) => {
      if (!next.notInterested) next.notInterested = [];
      next.notInterested.push({
        kind: rec.kind,
        tmdbId: rec.id,
        title: rec.title,
        genreIds: rec.genreIds || [],
        because: rec.because || null,
        at: new Date().toISOString(),
      });
      dropEverywhere(next, rec);
    });
    setOpenRec(null);
    notify(`Got it — “${rec.title}” won't be suggested again`);
  }

  // `log` is the same shape every other sheet produces: { watched, date,
  // rating, favorite }, all optional. It used to be a bare `watched` flag that
  // stamped the moment you clicked, which is why a film you saw in 2019 landed
  // in the library dated today and vanished from the year's chart.
  async function add(rec, log) {
    setAdding(`${rec.kind}-${rec.id}`);
    try {
      const { uuid, title } =
        rec.kind === "movie"
          ? await addMovieFromTmdb(update, key, rec.id)
          : await addShowFromTmdb(update, key, rec.id);
      const list = rec.kind === "movie" ? "movies" : "shows";
      const patch = (fn) =>
        update((next) => {
          const it = next[list].find((x) => x.uuid === uuid);
          if (it) fn(it);
        });
      if (log?.watched) {
        markItemWatched(update, rec.kind, uuid, {
          dateIso: new Date(`${log.date}T12:00:00`).toISOString(),
          rating: log.rating || null,
        });
      } else if (log?.rating) {
        patch((x) => (x.rating = log.rating));
      }
      if (log?.favorite) patch((x) => (x.isFavorite = true));
      // One-tap "Seen" has no real date: keep it out of the time charts the
      // same way imported history is (series episodes are already bulk).
      if (log?.quick && rec.kind === "movie") patch((x) => (x.bulk = true));
      update((next) => dropEverywhere(next, rec));
      notify(
        log?.quick
          ? `“${title}” marked as seen · rate it any time from its card`
          : log?.watched
          ? `“${title}” logged as watched${log.rating ? ` · ★ ${log.rating}` : ""}`
          : `Added “${title}” to your ${log?.favorite ? "library as a favorite" : "watchlist"}`
      );
      setOpenRec(null);
    } catch (e) {
      notify(`Could not add: ${String(e).slice(0, 120)}`);
    } finally {
      setAdding(null);
    }
  }

  // Library shelves — computed live, no network needed.
  const libraryShelves = useMemo(() => {
    const inProgress = [];
    for (const s of lib.shows) {
      if (s.status === "stopped") continue;
      const sig = showSignal(s);
      const st = showState(s);
      if (st !== "watching" && st !== "newepisodes") continue;
      const next = nextEpisode(s);
      if (!next) continue;
      inProgress.push({ s, st, sig, next, last: lastWatchedAt(s) });
    }
    inProgress.sort((a, b) => (b.last || "").localeCompare(a.last || ""));
    const cutoff = Date.now() - PAUSED_AFTER_DAYS * 86400000;
    const isPaused = (x) => !x.last || new Date(x.last).getTime() < cutoff;
    // Home carries one library shelf: what you are actually part way through.
    // "New episodes for you" and "Haven't seen in a while" are gone. The
    // classifier behind them still runs — it drives the Shows filters and the
    // badges — it just does not get a row here.
    return {
      keepWatching: inProgress
        .filter((x) => x.st === "watching" && !isPaused(x))
        .slice(0, 12),
    };
  }, [lib.shows]);

  function markNext(uuid) {
    let logged = null;
    update((next) => {
      const s = next.shows.find((x) => x.uuid === uuid);
      if (!s) return;
      const nxt = nextEpisode(s);
      if (!nxt) return;
      const se = s.seasons.find((q) => q.number === nxt.season);
      const ep = se.episodes.find((q) => q.number === nxt.episode);
      ep.isWatched = true;
      ep.watchedAt = new Date().toISOString();
      delete ep.bulk;
      logged = `${s.title} ${epCode(nxt)}`;
    });
    if (logged) notify(`✓ ${logged} logged`);
  }

  const hour = new Date().getHours();
  const greeting =
    hour < 6 ? "Up late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  if (!key) {
    return (
      <div className="welcome" style={{ height: "auto", padding: "60px 24px" }}>
        <VaultMark size={76} />
        <h1>Home</h1>
        <p>
          Your personal home feed — what to continue, what's new, and what to
          watch next. Add your free TMDB API key in Settings to turn it on.
        </p>
      </div>
    );
  }

  if (query.trim().length >= 2) {
    return (
      <HomeSearch
        lib={lib}
        query={query}
        update={update}
        notify={notify}
        onOpenShow={onOpenShow}
        onOpenMovie={onOpenMovie}
      />
    );
  }

  return (
    <div>
      <h2 className="greeting">{greeting}.</h2>
      <div className="feed-meta">
        {loading
          ? "Refreshing recommendations…"
          : data
            ? `Updated ${timeAgo(data.generatedAt)}`
            : "Building your feed…"}
        <button className="chip" onClick={refresh} disabled={loading}>
          ⟳ New batch
        </button>
        <span className="hint" style={{ margin: 0 }}>
          ✕ hides a title and nudges its genres down
        </span>
      </div>

      {libraryShelves.keepWatching.length > 0 && (
        <LibShelf
          title="Keep watching"
          rows={libraryShelves.keepWatching}
          onOpenShow={onOpenShow}
          onMarkNext={markNext}
        />
      )}


      {!data && loading && (
        <div className="shelf">
          <div className="skeleton-line" />
          <div className="shelf-row">
            {Array.from({ length: 6 }, (_, j) => (
              <div className="shelf-card skeleton-card" key={j} />
            ))}
          </div>
        </div>
      )}

      {feed?.topPicks.length > 0 && (
        <RecShelf
          title="Top picks for you"
          items={feed.topPicks}
          adding={adding}
          onOpen={setOpenRec}
          onAdd={(r) => add(r, null)}
          onSeen={(r) => add(r, { watched: true, date: new Date().toISOString().slice(0, 10), quick: true })}
          onDismiss={dismiss}
        />
      )}
      {feed?.rows.map((row) => (
        <RecShelf
          key={row.seed}
          title={`Because you watched ${row.seed}`}
          items={row.items}
          adding={adding}
          onOpen={setOpenRec}
          onAdd={(r) => add(r, null)}
          onSeen={(r) => add(r, { watched: true, date: new Date().toISOString().slice(0, 10), quick: true })}
          onDismiss={dismiss}
          onMore={row.tmdbId ? () => loadMore(row) : null}
          moreBusy={moreBusy === row.seed}
        />
      ))}



      {openRec && (
        <RecDetail
          rec={openRec}
          tmdbKey={key}
          adding={adding}
          onAdd={add}
          onDismiss={dismiss}
          onClose={() => setOpenRec(null)}
        />
      )}
    </div>
  );
}

// Home's search: anything you own first, then films and series from TMDB.
// Clicking an owned title opens it on its own shelf; a TMDB result opens the
// same sheet every catalogue result uses.
function HomeSearch({ lib, query, update, notify, onOpenShow, onOpenMovie }) {
  const q = query.trim().toLowerCase();
  const mine = useMemo(() => {
    const hit = (t) => (t || "").toLowerCase().includes(q);
    return [
      ...lib.movies.filter((m) => hit(m.title)).map((m) => ({ kind: "movie", item: m })),
      ...lib.shows.filter((s) => hit(s.title)).map((s) => ({ kind: "show", item: s })),
    ]
      .sort((a, b) => {
        // Titles that start with the query come first, then alphabetical.
        const as = a.item.title.toLowerCase().startsWith(q) ? 0 : 1;
        const bs = b.item.title.toLowerCase().startsWith(q) ? 0 : 1;
        return as - bs || a.item.title.localeCompare(b.item.title);
      })
      .slice(0, 24);
  }, [lib.movies, lib.shows, q]);

  return (
    <div>
      <section className="catalog">
        <div className="catalog-head">
          <h2>In your library</h2>
          <span className="catalog-src">{mine.length}</span>
        </div>
        {mine.length === 0 ? (
          <p className="catalog-note">Nothing you own matches “{query.trim()}”.</p>
        ) : (
          <div className="poster-grid">
            {mine.map(({ kind, item }) => (
              <div
                className="card"
                key={item.uuid}
                onClick={() => (kind === "movie" ? onOpenMovie(item.uuid) : onOpenShow(item.uuid))}
              >
                <Poster item={item} />
                <div className="info">
                  <div className="title">{item.title}</div>
                  <div className="sub">
                    <span>{item.year || item.meta?.year || ""}</span>
                    <span>{kind === "movie" ? "Movie" : "Series"}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <CatalogResults kind="all" query={query} lib={lib} update={update} notify={notify} />
    </div>
  );
}

// A shelf of your own shows: progress, next episode, one-click logging.
function LibShelf({ title, rows, onOpenShow, onMarkNext }) {
  return (
    <div className="shelf">
      <h3>{title}</h3>
      <div className="shelf-row">
        {rows.map(({ s, next }) => {
          let watched = 0;
          let total = 0;
          for (const se of s.seasons) {
            for (const e of se.episodes) {
              if (!isCanonEpisode(se, e)) continue;
              total++;
              if (e.isWatched) watched++;
            }
          }
          return (
            <div className="card shelf-card" key={s.uuid} onClick={() => onOpenShow(s.uuid)}>
              <div className="poster">
                {s.meta?.poster ? (
                  <img src={img(s.meta.poster, "w342")} alt={s.title} loading="lazy" />
                ) : (
                  <div className="fallback">
                    <span>{s.title}</span>
                  </div>
                )}
              </div>
              <div className="info">
                <div className="title">{s.title}</div>
                <div className="next-ep">Next · {epCode(next)}</div>
                <Progress value={watched} max={total} />
                <button
                  className="btn small primary card-cta"
                  title={next.name || undefined}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarkNext(s.uuid);
                  }}
                >
                  <Check aria-hidden="true" strokeWidth={2.5} /> Watched {epCode(next)}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RecShelf({ title, items, adding, onOpen, onAdd, onSeen, onDismiss, onMore, moreBusy }) {
  const openGenre = useOpenGenre();
  return (
    <div className="shelf">
      <h3>
        {title}
        {onMore && (
          <button className="chip shelf-more" disabled={moreBusy} onClick={onMore}>
            {moreBusy ? "Loading…" : "＋ More"}
          </button>
        )}
      </h3>
      <div className="shelf-row">
        {items.map((r) => (
          <div className="card shelf-card" key={`${r.kind}-${r.id}`} onClick={() => onOpen(r)}>
            <div className="poster">
              {r.poster ? (
                <img src={img(r.poster, "w342")} alt={r.title} loading="lazy" />
              ) : (
                <div className="fallback">
                  <span>{r.title}</span>
                </div>
              )}
              {r.vote ? <span className="badge fav">★ {r.vote.toFixed(1)}</span> : null}
              <button
                className="rec-dismiss visible"
                title="Not interested — never suggest again"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(r);
                }}
              >
                ✕
              </button>
            </div>
            <div className="info">
              <div className="title">{r.title}</div>
              <div className="sub">
                <span>{r.year || "—"}</span>
                <span>{r.kind === "movie" ? "Movie" : "Show"}</span>
              </div>
              {r.tags?.length ? (
                <div className="tags">
                  {r.tags.map((t) => (
                    <button
                      className="tag genre-link"
                      key={t}
                      title={`Browse ${t}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openGenre?.(t);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="card-cta card-cta-row">
                <button
                  className="btn small primary"
                  disabled={adding === `${r.kind}-${r.id}`}
                  title="Add to your watchlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdd(r);
                  }}
                >
                  {adding === `${r.kind}-${r.id}` ? (
                    "Adding…"
                  ) : (
                    <>
                      <Plus aria-hidden="true" strokeWidth={2.5} /> Watchlist
                    </>
                  )}
                </button>
                <button
                  className="btn small seen-btn"
                  disabled={adding === `${r.kind}-${r.id}`}
                  title="Already seen it: log it and stop suggesting it"
                  aria-label={`Mark ${r.title} as seen`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeen(r);
                  }}
                >
                  <Check aria-hidden="true" strokeWidth={2.75} /> Seen
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// A suggestion is either a title you have not seen or one you have. The sheet
// asks which first, and only then shows what fits: "I've seen it" swaps in the
// date, the stars and the heart, and drops Watchlist and Not interested, which
// make no sense for a title you already watched.
function RecDetail({ rec, tmdbKey, adding, onAdd, onDismiss, onClose }) {
  const [det, setDet] = useState(null);
  const [seen, setSeen] = useState(false);
  const [rating, setRating] = useState(0);
  const [fav, setFav] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    let live = true;
    (rec.kind === "movie" ? movieDetails(tmdbKey, rec.id) : tvDetails(tmdbKey, rec.id))
      .then((d) => live && setDet(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rec.id, rec.kind, tmdbKey]);

  const busy = adding === `${rec.kind}-${rec.id}`;

  const actions = seen
    ? [
        {
          id: "log",
          label: busy ? "Logging…" : `✓ Log as watched${rating ? ` · ★ ${rating}` : ""}`,
          variant: "primary",
          disabled: busy,
          onClick: () => onAdd(rec, { watched: true, date, rating, favorite: fav }),
        },
        favoriteAction(fav, () => setFav((v) => !v), { disabled: busy }),
      ]
    : [
        {
          id: "seen",
          label: "✓ I've seen it",
          variant: "primary",
          disabled: busy,
          onClick: () => setSeen(true),
        },
        {
          id: "list",
          label: busy ? "Adding…" : "＋ Add to watchlist",
          disabled: busy,
          onClick: () => onAdd(rec, null),
        },
        {
          id: "dismiss",
          label: "✕ Not interested",
          disabled: busy,
          onClick: () => onDismiss(rec),
        },
      ];

  return (
    <DetailCard
      onClose={onClose}
      title={rec.title}
      art={<Poster item={{ title: rec.title, year: rec.year, meta: { poster: rec.poster } }} />}
      backdropUrl={rec.backdrop ? img(rec.backdrop, "w780") : null}
      facts={[
        rec.year,
        rec.kind === "movie"
          ? det?.runtime
            ? `${det.runtime} min`
            : null
          : det
            ? `${det.number_of_seasons} season${det.number_of_seasons === 1 ? "" : "s"} · ${det.number_of_episodes} episodes`
            : null,
        rec.kind === "show" ? det?.status : null,
        rec.vote ? `★ ${rec.vote.toFixed(1)} on TMDB` : null,
      ]}
      notes={[`Suggested because you watched ${rec.because}.`]}
      tags={(det?.genres || []).map((g) => g.name)}
      overview={rec.overview || det?.overview || "No description available."}
      aside={
        seen ? (
          <label className="detail-date">
            Watched on{" "}
            <input
              type="date"
              value={date}
              max={today}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        ) : null
      }
      actions={actions}
      rating={seen ? { value: rating, onChange: (v) => setRating(v || 0) } : null}
      tmdb={{ kind: rec.kind, id: rec.id }}
      minorActions={
        seen ? [{ id: "back", label: "← Not seen it", disabled: busy, onClick: () => setSeen(false) }] : []
      }
      hint={
        seen && rec.kind === "show"
          ? "Logs every aired episode on that date (kept out of time charts as logged history)."
          : null
      }
    />
  );
}
