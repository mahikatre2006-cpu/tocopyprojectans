import { lazy, Suspense } from "react";
import { createBrowserRouter } from "react-router-dom";
import AppLayout from "./components/AppLayout.jsx";
import RequireAuth from "./components/RequireAuth.jsx";
import RouteError from "./components/RouteError.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";

// Code splitting (PRD M13-09): the screens behind the login are loaded when first visited, and the
// whiteboard (the biggest part by far) only on /board/:boardId. AppLayout shows "Loading..." meanwhile.
// The landing page and its animation code load only at "/".
const Landing = lazy(() => import("./home/Home.jsx"));
const Boards = lazy(() => import("./pages/Boards.jsx"));
const BoardPage = lazy(() => import("./pages/BoardPage.jsx"));
const JoinPage = lazy(() => import("./pages/JoinPage.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));

// The canvas playground exists only while developing (`import.meta.env.DEV` is false in a real
// build, so this code is left out of it entirely).
const CanvasLab = import.meta.env.DEV
  ? lazy(() => import("./features/canvas/dev/CanvasLab.jsx"))
  : null;

// Route map (PRD D-28). Pages are added by their modules:
//   /  Landing (M17)   /boards Dashboard (M4)   /join/:code (M3)   /board/:boardId (M5+)
export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    children: [
      { path: "/", element: <Landing />, errorElement: <RouteError /> },
      ...(CanvasLab
        ? [
            {
              path: "/_canvas",
              element: (
                <Suspense fallback={<p role="status">Loading...</p>}>
                  <CanvasLab />
                </Suspense>
              ),
              errorElement: <RouteError />,
            },
          ]
        : []),
      { path: "/login", element: <Login />, errorElement: <RouteError /> },
      { path: "/register", element: <Register />, errorElement: <RouteError /> },
      {
        element: <RequireAuth />,
        errorElement: <RouteError />,
        children: [
          { path: "/boards", element: <Boards /> },
          { path: "/board/:boardId", element: <BoardPage /> },
          // Inside RequireAuth on purpose: a signed-out visitor is sent to /login and brought back here.
          { path: "/join/:code", element: <JoinPage /> },
          { path: "/profile", element: <Profile /> },
        ],
      },
      // Catch-all: renders RouteError with a 404.
      {
        path: "*",
        loader: () => {
          throw new Response("Not Found", { status: 404 });
        },
        errorElement: <RouteError />,
      },
    ],
  },
]);
