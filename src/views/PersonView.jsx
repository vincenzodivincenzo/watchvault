import React, { useContext, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Poster } from "../ui.jsx";
import { personDetails, img } from "../tmdb.js";
import { fromTmdb, findOwned } from "../catalog.js";
import { openExternal } from "../store.js";
import { KeysContext } from "../genres.js";
import CatalogDetail from "./CatalogDetail.jsx";

// Everything one person has made, from TMDB: what they acted in and what
// they made behind the camera, sortable and filterable like a genre page.
// Talk shows, news and award-show appearances are left out; they are not
// films or series anyone goes looking for.
const NOISE_GENRES = new Set([10767, 10763, 10764]); // talk, news, reality

const SORTS = [
  { id: "popular", label: "Popular" },
  { id: "top", label: "Top rated" },
  { id: "newest", label: "Newest" },
  { id: "oldest", label: "Oldest" },
];
const dateOf = (r) => (r.media_type === "movie" ? r.release_date : r.first_air_date) || "";
const ORDER = {
  popular: (a, b) => (b.vote_count || 0) * (b.popularity || 1) - (a.vote_count || 0) * (a.popularity || 1),
  top: (a, b) => ((b.vote_count || 0) >= 50) - ((a.vote_count || 0) >= 50) || (b.vote_average || 0) - (a.vote_average || 0),
  newest: (a, b) => dateOf(b).localeCompare(dateOf(a)),
  oldest: (a, b) => (dateOf(a) || "9999").localeCompare(dateOf(b) || "9999"),
};

function age(birth, death) {
  if (!birth) return null;
  const end = death ? new Date(death) : new Date();
  const b = new Date(birth);
  let a = end.getFullYear() - b.getFullYear();
  if (end < new Date(end.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
}

export default function PersonView({ id, lib, update, notify, onBack }) {
  const { tmdbKey } = useContext(KeysContext);
  const [p, setP] = useState(null);
  const [error, setError] = useState(null);
  const [role, setRole] = useState(null); // "cast" | "crew"
  const [type, setType] = useState("all");
  const [sort, setSort] = useState("popular");
  const [bioOpen, setBioOpen] = useState(false);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let live = true;
    personDetails(tmdbKey, id)
      .then((x) => {
        if (!live) return;
        setP(x);
        // Start on what they are known for.
        setRole(x.known_for_department === "Acting" ? "cast" : "crew");
      })
      .catch((e) => live && setError(String(e).slice(0, 140)));
    return () => {
      live = false;
    };
  }, [tmdbKey, id]);

  const credits = useMemo(() => {
    if (!p || !role) return [];
    const raw = p.combined_credits?.[role] || [];
    const byId = new Map();
    for (const c of raw) {
      if (c.media_type !== "movie" && c.media_type !== "tv") continue;
      if ((c.genre_ids || []).some((g) => NOISE_GENRES.has(g))) continue;
      if (role === "cast" && /\b(self|himself|herself|themselves)\b/i.test(c.character || "")) continue;
      if (type !== "all" && c.media_type !== type) continue;
      const k = `${c.media_type}-${c.id}`;
      const cur = byId.get(k);
      const part = role === "cast" ? c.character : c.job;
      if (cur) {
        if (part && !cur.parts.includes(part)) cur.parts.push(part);
      } else byId.set(k, { ...c, parts: part ? [part] : [] });
    }
    return [...byId.values()].sort(ORDER[sort]);
  }, [p, role, type, sort]);

  if (error) return <p className="catalog-note">Could not load this person: {error}</p>;
  if (!p) return <div className="person-head loading" aria-busy="true" />;

  const hasCast = (p.combined_credits?.cast || []).length > 0;
  const hasCrew = (p.combined_credits?.crew || []).length > 0;
  const years = age(p.birthday, p.deathday);
  const born = [
    p.birthday &&
      `Born ${new Date(`${p.birthday}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`,
    p.place_of_birth && `in ${p.place_of_birth}`,
  ]
    .filter(Boolean)
    .join(" ");
  const seenCount = credits.filter((c) => {
    const o = findOwned(lib, fromTmdb(c));
    return o && (o.isWatched || o.seasons?.some((s) => s.episodes.some((e) => e.isWatched)));
  }).length;

  return (
    <div className="person-page">
      <div className="chips genre-controls">
        <button className="chip" onClick={onBack}>
          <ArrowLeft aria-hidden="true" size={15} strokeWidth={2.5} /> Back
        </button>
      </div>

      <header className="person-head">
        <div className="person-photo">
          {p.profile_path ? <img src={img(p.profile_path, "h632")} alt="" /> : <span>{p.name[0]}</span>}
        </div>
        <div className="person-meta">
          <h2>{p.name}</h2>
          <p className="person-sub">
            {[p.known_for_department, born, years != null ? (p.deathday ? `died aged ${years}` : `${years} years old`) : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="person-sub strong">
            You have seen {seenCount} of the {credits.length} titles below.
          </p>
          {p.biography && (
            <p className={`person-bio ${bioOpen ? "open" : ""}`}>
              {p.biography}
            </p>
          )}
          <div className="person-actions">
            {p.biography && p.biography.length > 320 && (
              <button className="btn small" onClick={() => setBioOpen((v) => !v)}>
                {bioOpen ? "Less" : "Read more"}
              </button>
            )}
            {p.external_ids?.imdb_id && (
              <button
                className="rating-pill imdb"
                onClick={() => openExternal(`https://www.imdb.com/name/${p.external_ids.imdb_id}/`)}
              >
                <span className="src">IMDb</span>
                <ExternalLink aria-hidden="true" size={13} />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="chips genre-controls">
        {hasCast && hasCrew && (
          <div className="segmented" role="group" aria-label="Role">
            <button className={`chip ${role === "cast" ? "active" : ""}`} onClick={() => setRole("cast")}>
              Acting
            </button>
            <button className={`chip ${role === "crew" ? "active" : ""}`} onClick={() => setRole("crew")}>
              Behind the camera
            </button>
          </div>
        )}
        <div className="segmented" role="group" aria-label="Type">
          {[
            ["all", "All"],
            ["movie", "Movies"],
            ["tv", "Series"],
          ].map(([v, l]) => (
            <button key={v} className={`chip ${type === v ? "active" : ""}`} onClick={() => setType(v)}>
              {l}
            </button>
          ))}
        </div>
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

      <div className="poster-grid">
        {credits.map((c) => {
          const e = fromTmdb(c);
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
                  <span>{e.kind === "movie" ? "Movie" : "Series"}</span>
                </div>
                {c.parts.length > 0 && <div className="credit-part">{c.parts.slice(0, 2).join(", ")}</div>}
              </div>
            </div>
          );
        })}
      </div>

      {open && (
        <CatalogDetail entry={open} lib={lib} update={update} notify={notify} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
