import { isRouteErrorResponse, Link, useRouteError } from "react-router-dom";

/** Router-level error element: handles 404s and errors thrown by route loaders/components. */
export default function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main id="main-content" tabIndex={-1} role="alert" className="notice">
      <h1>{notFound ? "Page not found" : "Something went wrong"}</h1>
      <p>
        {notFound
          ? "The page you are looking for does not exist."
          : "An unexpected error occurred. Please try again."}
      </p>
      <p>
        <Link className="pg-pill" to="/">
          Back to home
        </Link>
      </p>
    </main>
  );
}
