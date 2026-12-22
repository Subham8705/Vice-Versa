import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { ensureBrandDbSeeded } from "./codebook/brandDb";

ensureBrandDbSeeded().catch((err) => {
  console.error("Failed to seed offline brand index:", err);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
