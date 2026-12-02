import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary.jsx";
import { router } from "./routes.jsx";
import "./styles/app.css";
import { useAuthStore } from "./store/authStore.js";

// Resume an existing session (refresh cookie) once, before/while the first screen renders.
// Guards and auth pages show a loading state until the answer is known.
useAuthStore.getState().bootstrap();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <RouterProvider router={router} />
    </ErrorBoundary>
  </StrictMode>,
);
