// This is the entry point of the React app.
// It mounts the <App /> component into the HTML element with id="root"
// (which is in public/index.html)

import React from "react";
import ReactDOM from "react-dom/client";
import "./App.css"; // Global styles
import App from "./App"; // Our main component

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
