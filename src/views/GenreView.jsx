import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Poster } from "../ui.jsx";
import { genreLists, discoverGenre } from "../tmdb.js";
import { resolveGenre } from "../genres.js";
import { fromTmdb, findOwned } from "../catalog.js";
import CatalogDetail from "./CatalogDetail.jsx";

// Every film and series in one genre, from TMDB, sortable.
//
// Reached by clicking any genre tag in the app. "All" asks both halves of the
// catalogue for the same page and merges them by the chosen order, so one
// list holds films and series together. Titles you own carry a badge rather
// than disappearing, because a genre page is also where you look for what you
// have already seen.
export const SORTS = [
  { id: "popular", label: "Popular" },
  { id: "top", label: "Top rated" },
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
  { id: "votes", label: "Most voted" },
];

const TYPES = [
  { id: "all", label: "All" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "Series" },
];

const dateOf = (r) => (r.media_type === "movie" ? r.release_date : r.first_air_date) || "";

// How merged pages are ordered on the client, mirroring each server sort.
const ORDER = {
  popular: (a, b) => (b.popularity || 0) - (a.popularity || 0),
  top: (a, b) => (b.vote_average || 0) - (a.vote_average || 0),
  newest: (a, b) => dateOf(b).localeCompare(dateOf(a)),
  oldest: (a, b) => dateOf(a).localeCompare(dateOf(b)),
  votes: (a, b) => (b.vote_count || 0) - (a.vote_count || 0),
};

export default function GenreView({ name, lib, update, notify, onBack }) {
  const key = lib.settings?.tmdbKey;
  const [genre, setGenre] = useState(null);
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("popular");
  const [hideOwned, setHideOwned] = useState(false);
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const run = useRef(0);

  useEffect(() => {
    if (!key) return;
    genreLists(key)
      .then((lists) => setGenre(resolveGenre(name, lists)))
      .catch((e) => setError(String(e).slice(0, 140)));
  }, [key, name]);

  // The kinds this genre exists in, under the chosen filter.
  const kinds = useMemo(() => {
    if (!genre) return [];
    const k = [];
    if (type !== "tv" && genre.movieId) k.push(["movie", genre.movieId]);
    if (type !== "movie" && genre.tvId) k.push(["tv", genre.tvId]);
    return k;
  }, [genre, type]);

  async function load(nextPage, reset) {
    const id = ++run.current;
    setBusy(true);
    setError(null);
    try {
      const pages = await Promise.all(
        kinds.map(([kind, gid]) => discoverGenre(key, kind, gid, sort, nextPage))
      );
      if (id !== run.current) return;
      const fresh = pages.flatMap((p) => p.results).sort(ORDER[sort]).map(fromTmdb);
      setItems((prev) => {
        const seen = new Set(reset ? [] : prev.map((x) => x.id));
        return [...(reset ? [] : prev), ...fresh.filter((x) => !seen.has(x.id))];
      });
      setPage(nextPage);
      setMore(pages.some((p) => nextPage < Math.min(p.totalPages, 500)));
    } catch (e) {
      if (id === run.current) setError(String(e).slice(0, 140));
    } finally {
      if (id === run.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (kinds.length) load(1, true);
    else setItems([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kinds, sort]);

  const shown = hideOwned ? items.filter((e) => !findOwned(lib, e)) : items;

  if (!key) {
    return <p className="catalog-note">Add a TMDB API key in Settings to browse genres.</p>;
  }

  return (
    <div className="genre-page">
      <div className="chips genre-controls">
        <button className="chip" onClick={onBack}>
          <ArrowLeft aria-hidden="true" size={15} strokeWidth={2.5} /> Back
        </button>
        <div className="segmented" role="group" aria-label="Type">
          {TYPES.map((t) => (
            <button
              key={t.id}
              className={`chip ${type === t.id ? "active" : ""}`}
              aria-pressed={type === t.id}
              disabled={genre && ((t.id === "movie" && !genre.movieId) || (t.id === "tv" && !genre.tvId))}
              onClick={() => setType(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          className={`chip ${hideOwned ? "active" : ""}`}
          aria-pressed={hideOwned}
          onClick={() => setHideOwned((v) => !v)}
        >
          Hide ones I have
        </button>
        <label className="sort">
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="catalog-note">Could not load this genre: {error}</p>}
      {genre && !genre.movieId && !genre.tvId && (
        <p className="catalog-note">TMDB has no genre called “{name}”.</p>
      )}

      <div className="poster-grid">
        {shown.map((e) => {
          const owned = findOwned(lib, e);
          const seen = owned && (owned.isWatched || owned.seasons?.some((s) => s.episodes.some((ep) => ep.isWatched)));
          return (
            <div className="card" key={e.id} onClick={() => setOpen(e)}>
              <Poster
                item={owned || e}
                badge={
                  owned ? (
                    seen ? (
                      <span className="badge watched">✓ Seen</span>
                    ) : (
                      <span className="badge watched towatch">To watch</span>
                    )
                  ) : null
                }
              />
              <div className="info">
                <div className="title">{e.title}</div>
                <div className="sub">
                  <span>{e.year || "TBA"}</span>
                  <span>
                    {e.kind === "movie" ? "Movie" : "Series"}
                    {e.votes ? ` · ★ ${e.votes.toFixed(1)}` : ""}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
        {busy &&
          Array.from({ length: 6 }, (_, i) => <div className="card skeleton-card" key={`s${i}`} />)}
      </div>

      {!busy && more && (
        <div className="genre-more">
          <button className="btn" onClick={() => load(page + 1, false)}>
            Load more
          </button>
        </div>
      )}

      {open && (
        <CatalogDetail
          entry={open}
          lib={lib}
          update={update}
          notify={notify}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
