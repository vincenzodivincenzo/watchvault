import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
// Brand fonts, bundled locally via Fontsource so the app works offline
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource-variable/geist-mono";
// tailwind.css imports styles.css into a cascade layer; see the note there.
import "./tailwind.css";

// Default before the library (and its theme setting) loads.
document.documentElement.dataset.theme = "light";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
