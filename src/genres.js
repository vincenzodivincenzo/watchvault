// Genres as one idea across films and series.
//
// TMDB keeps two genre lists that only partly agree: films have "Science
// Fiction" and "Action", series have "Sci-Fi & Fantasy" and "Action &
// Adventure". A genre tag in the app is a name, so clicking it resolves that
// name to an id on each side, bridging the pairs below, and the genre page
// shows both halves.
import { createContext, useContext } from "react";

const MOVIE_TO_TV = {
  "Science Fiction": "Sci-Fi & Fantasy",
  Fantasy: "Sci-Fi & Fantasy",
  Action: "Action & Adventure",
  Adventure: "Action & Adventure",
  War: "War & Politics",
};
const TV_TO_MOVIE = {
  "Sci-Fi & Fantasy": "Science Fiction",
  "Action & Adventure": "Action",
  "War & Politics": "War",
  Kids: "Family",
};
// Short names the Home cards used to show.
const SHORT = { "Sci-Fi": "Science Fiction" };

export function resolveGenre(name, lists) {
  const n = SHORT[name] || name;
  const movieId = lists.movie.get(n) ?? lists.movie.get(TV_TO_MOVIE[n]) ?? null;
  const tvId = lists.tv.get(n) ?? lists.tv.get(MOVIE_TO_TV[n]) ?? null;
  return { name: n, movieId, tvId };
}

// Browsing: genre and person pages open as layers over the current screen,
// so whatever card you clicked from is still there when you press Back.
// BrowseContext carries { openGenre(name), openPerson(id, name) }; it is null
// outside the app shell, where tags and names render as plain text.
export const BrowseContext = createContext(null);
export const useOpenGenre = () => useContext(BrowseContext)?.openGenre || null;
export const useOpenPerson = () => useContext(BrowseContext)?.openPerson || null;

// Which layer a component lives on (0 = the normal screen) and which layer is
// on top. A sheet only shows while its layer is the top one; underneath, it
// stays mounted with its state, ready for Back.
export const LayerContext = createContext(0);
export const TopLayerContext = createContext(0);

// API keys for components deep in a sheet.
export const KeysContext = createContext({ tmdbKey: "", omdbKey: "" });
