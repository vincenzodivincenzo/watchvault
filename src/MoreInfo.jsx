import React, { useContext, useEffect, useState } from "react";
import { Play, ExternalLink } from "lucide-react";
import { fullDetails, img } from "./tmdb.js";
import { omdbByImdb } from "./omdb.js";
import { openExternal } from "./store.js";
import { KeysContext, useOpenPerson } from "./genres.js";

// The lower half of every description sheet: ratings you can click through,
// the trailer, who made it, who is in it, and the facts. One component, so a
// film you own and a suggestion you have never seen get the same depth.
//
// `omdb` is the library's stored ratings when the title is yours; for
// anything else they are fetched live when an OMDb key is set.

const LANG = new Intl.DisplayNames(["en"], { type: "language" });
const money = (n) =>
  n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `$${Math.round(n / 1e6)}M` : `$${n.toLocaleString()}`;
const runtime = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);
const fmtDate = (d) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;

export function MoreInfo({ kind, tmdbId, omdb: stored = null }) {
  const { tmdbKey, omdbKey } = useContext(KeysContext);
  const openPerson = useOpenPerson();
  const [d, setD] = useState(null);
  const [omdb, setOmdb] = useState(stored);
  const isMovie = kind === "movie";

  useEffect(() => {
    if (!tmdbKey || !tmdbId) return;
    let live = true;
    fullDetails(tmdbKey, isMovie ? "movie" : "tv", tmdbId)
      .then((x) => live && setD(x))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [tmdbKey, tmdbId, isMovie]);

  const imdbId = d?.external_ids?.imdb_id || d?.imdb_id || null;

  useEffect(() => {
    if (stored || !omdbKey || !imdbId) return;
    let live = true;
    omdbByImdb(omdbKey, imdbId)
      .then((r) => live && r && setOmdb(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [stored, omdbKey, imdbId]);

  if (!d) return <div className="more-info loading" aria-busy="true" />;

  const title = isMovie ? d.title : d.name;
  const year = (isMovie ? d.release_date : d.first_air_date)?.slice(0, 4) || "";
  const q = encodeURIComponent(`${title} ${year}`.trim());

  const ratings = [
    d.vote_average
      ? { id: "tmdb", label: "TMDB", value: d.vote_average.toFixed(1), url: `https://www.themoviedb.org/${isMovie ? "movie" : "tv"}/${d.id}` }
      : null,
    omdb?.imdb || imdbId
      ? {
          id: "imdb",
          label: "IMDb",
          value: omdb?.imdb ? omdb.imdb.toFixed(1) : "Open",
          url: imdbId ? `https://www.imdb.com/title/${imdbId}/` : `https://www.imdb.com/find/?q=${q}`,
        }
      : null,
    omdb?.rt
      ? {
          id: "rt",
          label: "Rotten Tomatoes",
          value: `${omdb.rt}%`,
          fresh: omdb.rt >= 60,
          url: `https://www.rottentomatoes.com/search?search=${encodeURIComponent(title)}`,
        }
      : null,
    omdb?.mc
      ? { id: "mc", label: "Metacritic", value: omdb.mc, url: `https://www.metacritic.com/search/${encodeURIComponent(title)}/` }
      : null,
  ].filter(Boolean);

  const videos = d.videos?.results || [];
  const trailer =
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer" && v.official) ||
    videos.find((v) => v.site === "YouTube" && v.type === "Trailer") ||
    videos.find((v) => v.site === "YouTube" && v.type === "Teaser");

  // Crew worth naming: directors and writers for films, creators for series.
  const crew = [];
  if (isMovie) {
    const seen = new Set();
    for (const c of d.credits?.crew || []) {
      if (!["Director", "Screenplay", "Writer", "Novel"].includes(c.job)) continue;
      const k = `${c.id}-${c.job === "Director" ? "d" : "w"}`;
      if (seen.has(k)) continue;
      seen.add(k);
      crew.push({ id: c.id, name: c.name, role: c.job === "Director" ? "Director" : "Writer" });
    }
  } else {
    for (const c of d.created_by || []) crew.push({ id: c.id, name: c.name, role: "Creator" });
  }
  const roles = ["Director", "Creator", "Writer"]
    .map((role) => ({ role, people: crew.filter((c) => c.role === role).slice(0, 4) }))
    .filter((g) => g.people.length);

  const cast = isMovie
    ? (d.credits?.cast || []).slice(0, 18).map((c) => ({ id: c.id, name: c.name, part: c.character, photo: c.profile_path }))
    : (d.aggregate_credits?.cast || []).slice(0, 18).map((c) => ({
        id: c.id,
        name: c.name,
        part: c.roles?.[0]?.character,
        photo: c.profile_path,
        eps: c.total_episode_count,
      }));

  const cert = isMovie
    ? (d.release_dates?.results || [])
        .find((r) => r.iso_3166_1 === "US")
        ?.release_dates?.find((x) => x.certification)?.certification
    : (d.content_ratings?.results || []).find((r) => r.iso_3166_1 === "US")?.rating;

  const facts = [
    isMovie
      ? ["Released", fmtDate(d.release_date)]
      : ["Aired", [fmtDate(d.first_air_date), d.in_production ? "now" : fmtDate(d.last_air_date)].filter(Boolean).join(" to ")],
    isMovie
      ? ["Runtime", d.runtime ? runtime(d.runtime) : null]
      : ["Episodes", d.number_of_episodes ? `${d.number_of_seasons} season${d.number_of_seasons === 1 ? "" : "s"} · ${d.number_of_episodes} episodes` : null],
    !isMovie && d.episode_run_time?.[0] ? ["Episode length", runtime(d.episode_run_time[0])] : null,
    ["Rated", cert || null],
    ["Language", d.original_language ? LANG.of(d.original_language) : null],
    ["Country", (d.production_countries || d.origin_country || []).map((c) => c.name || c).slice(0, 3).join(", ") || null],
    !isMovie ? ["Network", (d.networks || []).map((n) => n.name).slice(0, 3).join(", ") || null] : null,
    isMovie ? ["Budget", d.budget ? money(d.budget) : null] : null,
    isMovie ? ["Box office", d.revenue ? money(d.revenue) : null] : null,
    ["Studio", (d.production_companies || []).map((c) => c.name).slice(0, 2).join(", ") || null],
    ["Status", d.status && d.status !== "Released" ? d.status : null],
    title !== (isMovie ? d.original_title : d.original_name)
      ? ["Original title", isMovie ? d.original_title : d.original_name]
      : null,
  ].filter((f) => f && f[1]);

  const person = (p) =>
    openPerson ? (
      <button className="person-link" onClick={() => openPerson(p.id, p.name)}>
        {p.name}
      </button>
    ) : (
      <span>{p.name}</span>
    );

  return (
    <div className="more-info">
      {d.tagline && <p className="tagline">{d.tagline}</p>}

      {(ratings.length > 0 || trailer) && (
        <div className="rating-row">
          {trailer && (
            <button
              className="btn primary small"
              onClick={() => openExternal(`https://www.youtube.com/watch?v=${trailer.key}`)}
            >
              <Play aria-hidden="true" fill="currentColor" /> Trailer
            </button>
          )}
          {ratings.map((r) => (
            <button
              key={r.id}
              className={`rating-pill ${r.id} ${r.fresh === false ? "rotten" : ""}`}
              title={`Open on ${r.label}`}
              onClick={() => openExternal(r.url)}
            >
              <span className="src">{r.label}</span>
              <span className="val">{r.value}</span>
              <ExternalLink aria-hidden="true" size={13} />
            </button>
          ))}
        </div>
      )}

      {roles.length > 0 && (
        <div className="crew">
          {roles.map((g) => (
            <div className="crew-group" key={g.role}>
              <span className="crew-role">{g.role}{g.people.length > 1 ? "s" : ""}</span>
              <span className="crew-names">
                {g.people.map((p, i) => (
                  <React.Fragment key={p.id}>
                    {i > 0 && ", "}
                    {person(p)}
                  </React.Fragment>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {cast.length > 0 && (
        <section>
          <h4 className="more-head">Cast</h4>
          <div className="cast-row">
            {cast.map((c) => (
              <button
                key={c.id}
                className="cast-card"
                disabled={!openPerson}
                onClick={() => openPerson?.(c.id, c.name)}
                title={`See everything with ${c.name}`}
              >
                <span className="face">
                  {c.photo ? (
                    <img src={img(c.photo, "w185")} alt="" loading="lazy" />
                  ) : (
                    <span className="initials">
                      {c.name
                        .split(" ")
                        .map((w) => w[0])
                        .slice(0, 2)
                        .join("")}
                    </span>
                  )}
                </span>
                <span className="cast-name">{c.name}</span>
                {c.part && <span className="cast-part">{c.part}</span>}
                {c.eps ? <span className="cast-part">{c.eps} ep{c.eps === 1 ? "" : "s"}</span> : null}
              </button>
            ))}
          </div>
        </section>
      )}

      {facts.length > 0 && (
        <section>
          <h4 className="more-head">Details</h4>
          <dl className="fact-grid">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
